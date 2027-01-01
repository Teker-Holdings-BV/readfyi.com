import { Body, Controller, Logger, Param, Post } from '@nestjs/common';
import { SubscriberProps } from '@readfyi/shared';
import { SubscribersService } from 'src/subscribers/subscribers.service';

import { ConfigService } from '@nestjs/config';
import { EmailService } from 'src/email/email.service';
import { buildConfirmSignupEmail } from './confirmation-emails';

@Controller('subscribers')
export class SubscribersController {
  private readonly logger = new Logger(SubscribersController.name);

  constructor(
    private readonly configService: ConfigService,
    private readonly subscribersService: SubscribersService,
    private readonly emailService: EmailService,
  ) {}

  @Post('/:uuid/verify')
  async verify(@Param('uuid') uuid: SubscriberProps['uuid']) {
    const subscriber = await this.subscribersService.findOne(uuid);

    // Already verified: nothing returned, so the page does not track again.
    if (subscriber?.verifiedAt) return;

    const { fbc, fbp } = await this.subscribersService.updateOne(uuid, {
      verifiedAt: new Date(),
    });

    return { fbc, fbp };
  }

  @Post('/:email/send-verification')
  async sendVerificationEmail(@Param('email') email: SubscriberProps['email']) {
    const subscriber = await this.subscribersService.findOne(email);

    if (!subscriber) {
      this.logger.log(
        `Subscriber with email: ${email} does not exist. Cannot send verification email.`,
      );
      return;
    }

    this.logger.log(`Sending verification email for subscriber to: ${email}.`);

    const wwwHost = this.configService.get<string>('WWW_HOST');
    await this.emailService.send(buildConfirmSignupEmail(subscriber, wwwHost));

    /// TODO send verification email
  }
}
