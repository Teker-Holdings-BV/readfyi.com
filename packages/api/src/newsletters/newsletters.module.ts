import { Module } from '@nestjs/common';
import { EmailModule } from 'src/email/email.module';
import { IssuesModule } from 'src/issues/issues.module';
import { PipelineModule } from 'src/pipeline/pipeline.module';
import { SubscriptionsModule } from 'src/subscriptions/subscriptions.module';
import { NewsletterSenderService } from './newsletter-sender.service';

@Module({
  imports: [SubscriptionsModule, EmailModule, IssuesModule, PipelineModule],
  providers: [NewsletterSenderService],
  exports: [NewsletterSenderService],
})
export class NewslettersModule {}
