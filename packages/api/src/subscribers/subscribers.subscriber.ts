import { EntitySubscriberInterface, InsertEvent } from 'typeorm';
import { SubscribersEntity } from './subscribers.entity';
import { EmailService } from '../email/email.service';
import { Injectable } from '@nestjs/common';
import { buildConfirmSignupEmail } from './confirmation-emails';

@Injectable()
export class SubscribersSubscriber implements EntitySubscriberInterface<SubscribersEntity> {
  constructor(private readonly emailService: EmailService) {}

  listenTo() {
    return SubscribersEntity;
  }

  async afterInsert(event: InsertEvent<SubscribersEntity>) {
    const wwwHost = process.env.WWW_HOST;
    await this.emailService.send(
      buildConfirmSignupEmail(event.entity, wwwHost),
    );
  }
}
