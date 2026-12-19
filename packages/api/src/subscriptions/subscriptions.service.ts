import { Injectable, Logger } from '@nestjs/common';
import {
  NewsletterEnum,
  SubscriberMetrics,
  SubscriptionProps,
  UNKNOWN_TIMEZONE,
} from '@readfyi/shared';
import { SubscribersService } from 'src/subscribers/subscribers.service';
import { SubscriptionsEntity } from './subscriptions.entity';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';

@Injectable()
export class SubscriptionsService {
  private readonly logger = new Logger(SubscriptionsService.name);

  subscriptions: SubscriptionProps[] = [];

  constructor(
    @InjectRepository(SubscriptionsEntity)
    private subscriptionsRepository: Repository<SubscriptionsEntity>,
    private readonly subscribersService: SubscribersService,
  ) {}

  async findOne(
    subscription: Pick<SubscriptionProps, 'subscriberUuid' | 'newsletter'>,
  ): Promise<SubscriptionsEntity | null> {
    return this.subscriptionsRepository.findOne({
      where: {
        subscriber: { uuid: subscription.subscriberUuid },
        newsletter: subscription.newsletter,
      },
    });
  }

  /**
   * Recipients for a newsletter send: subscriptions that are not deleted, of
   * subscribers that are not deleted and confirmed their email (double opt-in).
   */
  async findActiveRecipients(
    newsletter: NewsletterEnum,
  ): Promise<{ subscriberUuid: string; email: string }[]> {
    const subscriptions = await this.subscriptionsRepository
      .createQueryBuilder('subscription')
      .innerJoin('subscription.subscriber', 'subscriber')
      .select(['subscription.uuid', 'subscriber.uuid', 'subscriber.email'])
      .where('subscription.newsletter = :newsletter', { newsletter })
      .andWhere('subscriber.verifiedAt IS NOT NULL')
      .andWhere('subscriber.deletedAt IS NULL')
      .orderBy('subscriber.createdAt', 'ASC')
      .getMany();

    return subscriptions.map((s) => ({
      subscriberUuid: s.subscriber.uuid,
      email: s.subscriber.email,
    }));
  }

  /**
   * Counts every subscription row, including deleted ones, grouped by the
   * subscriber's IANA timezone. Rows without a timezone count under
   * UNKNOWN_TIMEZONE, so the timezone counts add up to the total.
   */
  async countByTimezone(): Promise<SubscriberMetrics> {
    const rows: { timezone: string | null; count: string }[] =
      await this.subscriptionsRepository
        .createQueryBuilder('subscription')
        .withDeleted()
        .innerJoin('subscription.subscriber', 'subscriber')
        .select('subscriber.timezone', 'timezone')
        .addSelect('COUNT(*)', 'count')
        .groupBy('subscriber.timezone')
        .getRawMany();

    const timezones: Record<string, number> = {};
    let total = 0;
    for (const row of rows) {
      const count = Number(row.count);
      const key = row.timezone ?? UNKNOWN_TIMEZONE;
      timezones[key] = (timezones[key] ?? 0) + count;
      total += count;
    }
    return { total, timezones };
  }

  async findBySubscriberUuid(
    subscriberUuid: string,
  ): Promise<SubscriptionsEntity[]> {
    return this.subscriptionsRepository.find({
      where: {
        subscriber: {
          uuid: subscriberUuid,
        },
      },
      loadEagerRelations: false,
    });
  }

  async create(
    subscription: Pick<SubscriptionProps, 'subscriberUuid' | 'newsletter'>,
  ): Promise<SubscriptionsEntity> {
    this.logger.log(`Creating subscription: ${JSON.stringify(subscription)}`);

    const subscriber = await this.subscribersService.findOne(
      subscription.subscriberUuid,
    );

    if (!subscriber) {
      throw new Error(
        `There is not subscriber with uuid: ${subscription.subscriberUuid}`,
      );
    }

    return this.subscriptionsRepository.save({
      subscriber: { uuid: subscriber.uuid },
      newsletter: subscription.newsletter,
    });
  }

  async findOneOrCreate(
    subscription: Pick<SubscriptionProps, 'subscriberUuid' | 'newsletter'>,
  ): Promise<SubscriptionsEntity> {
    let _subscription = await this.findOne(subscription);

    if (!_subscription) {
      _subscription = await this.create(subscription);
    }

    return _subscription;
  }

  async delete(
    subscription: Pick<SubscriptionProps, 'subscriberUuid' | 'newsletter'>,
  ) {
    return this.subscriptionsRepository.softDelete({
      subscriber: { uuid: subscription.subscriberUuid },
      newsletter: subscription.newsletter,
    });
  }
}
