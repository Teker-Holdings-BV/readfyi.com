import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { OmitBase, SubscriberProps } from '@readfyi/shared';
import { SubscribersEntity } from './subscribers.entity';
import { Raw, Repository } from 'typeorm';
import { normalizeEmail } from 'src/email/normalize-email';
import { validate as isUuid } from 'uuid';

@Injectable()
export class SubscribersService {
  private readonly logger = new Logger(SubscribersService.name);

  constructor(
    @InjectRepository(SubscribersEntity)
    private subscribersRepository: Repository<SubscribersEntity>,
  ) {}

  async create(
    subscriber: OmitBase<SubscriberProps>,
  ): Promise<SubscribersEntity> {
    const data = { ...subscriber, email: normalizeEmail(subscriber.email) };
    this.logger.log(`Creating subscriber: ${JSON.stringify(data)}`);
    return this.subscribersRepository.save(data);
  }

  findOne(uuidOrEmail: string): Promise<SubscriberProps | null> {
    return this.subscribersRepository.findOne({
      where: isUuid(uuidOrEmail)
        ? [{ uuid: uuidOrEmail }]
        : // Case-insensitive so rows saved before normalization still match.
          [
            {
              email: Raw((column) => `LOWER(${column}) = :email`, {
                email: normalizeEmail(uuidOrEmail),
              }),
            },
          ],
    });
  }

  /**
   * Subscribers who have not confirmed their email and signed up after
   * `createdAfter`, up to and including `createdUntil`. The join on
   * subscriptions skips people who removed all newsletters; getMany returns
   * each person once, however many newsletters they have.
   */
  async findUnverifiedCreatedBetween(
    createdAfter: Date,
    createdUntil: Date,
  ): Promise<{ uuid: string; email: string }[]> {
    const subscribers = await this.subscribersRepository
      .createQueryBuilder('subscriber')
      .innerJoin('subscriber.subscriptions', 'subscription')
      .select(['subscriber.uuid', 'subscriber.email'])
      .where('subscriber.verifiedAt IS NULL')
      .andWhere('subscriber.deletedAt IS NULL')
      .andWhere('subscriber.createdAt > :createdAfter', { createdAfter })
      .andWhere('subscriber.createdAt <= :createdUntil', { createdUntil })
      .orderBy('subscriber.createdAt', 'ASC')
      .getMany();

    return subscribers.map(({ uuid, email }) => ({ uuid, email }));
  }

  async findOneOrCreate(email: string): Promise<SubscriberProps> {
    let subscriber = await this.findOne(email);

    if (!subscriber) {
      subscriber = await this.create({ email });
    }

    return subscriber;
  }

  async updateOne(
    uuidOrEmail: string,
    data: Omit<OmitBase<SubscriberProps>, 'email' | 'deletedAt'>,
  ) {
    const subscriber = await this.findOne(uuidOrEmail);

    if (!subscriber) throw new NotFoundException();

    return this.subscribersRepository.save(Object.assign(subscriber, data));
  }
}
