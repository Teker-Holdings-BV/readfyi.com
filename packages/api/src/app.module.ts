import { Module } from '@nestjs/common';
import { AppController } from './app.controller';
import { AppService } from './app.service';
import { SubscribersModule } from './subscribers/subscribers.module';
import { SubscriptionsModule } from './subscriptions/subscriptions.module';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { join } from 'path';
import { EmailModule } from './email/email.module';
import { IpModule } from './ip/ip.module';
import { ScheduleModule } from '@nestjs/schedule';
import { NewslettersModule } from './newsletters/newsletters.module';
import { MetricsModule } from './metrics/metrics.module';
import { IssuesModule } from './issues/issues.module';
import { PipelineModule } from './pipeline/pipeline.module';
import { CatchUpModule } from './pipeline/catch-up.module';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true }),
    ScheduleModule.forRoot(),
    TypeOrmModule.forRootAsync({
      imports: [ConfigModule],
      inject: [ConfigService],
      useFactory: (configService: ConfigService) => ({
        type: 'postgres',
        // DATABASE_URL (set on the VPS) takes precedence over the POSTGRES_* values.
        url: configService.get<string>('DATABASE_URL') || undefined,
        host: configService.get<string>('POSTGRES_HOST'),
        port: Number(configService.get<number>('POSTGRES_PORT')),
        database: configService.get<string>('POSTGRES_DB'),
        username: configService.get<string>('POSTGRES_USER'),
        password: configService.get<string>('POSTGRES_PASSWORD'),
        entities: [join(__dirname, '**', '*.entity.{ts,js}')],
        synchronize: configService.get<string>('SYNCHRONIZE_DB') === 'true',
      }),
    }),
    SubscribersModule,
    SubscriptionsModule,
    EmailModule,
    IpModule,
    NewslettersModule,
    MetricsModule,
    IssuesModule,
    PipelineModule,
    CatchUpModule,
  ],
  controllers: [AppController],
  providers: [AppService],
})
export class AppModule {}
