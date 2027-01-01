import { Global, Logger, Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { ScheduleModule, SchedulerRegistry } from '@nestjs/schedule';
import { Test } from '@nestjs/testing';
import { EmailService, SendEmailParams } from 'src/email/email.service';
import { MailProvider } from 'src/email/mail-provider';
import { SubscriptionsEntity } from 'src/subscriptions/subscriptions.entity';
import { DataSource } from 'typeorm';
import { buildVerificationReminderEmail } from './confirmation-emails';
import { SubscribersEntity } from './subscribers.entity';
import { SubscribersModule } from './subscribers.module';
import { SubscribersService } from './subscribers.service';
import { VerificationReminderService } from './verification-reminder.service';

const recipients = [
  { uuid: 'uuid-1', email: 'one@example.com' },
  { uuid: 'uuid-2', email: 'two@example.com' },
];

const baseConfig: Record<string, string | undefined> = {
  WWW_HOST: 'https://readfyi.com',
  NEWSLETTER_SEND_RATE: '1000', // keep tests fast
};

const sesError = (name: string) => Object.assign(new Error('x'), { name });

describe('VerificationReminderService', () => {
  const originalEnv = process.env.NODE_ENV;
  let send: jest.Mock;
  let findUnverified: jest.Mock;
  let log: jest.SpyInstance;
  let logError: jest.SpyInstance;
  let config: Record<string, string | undefined>;
  let service: VerificationReminderService;

  const sentEmails = () => send.mock.calls.map(([p]: [SendEmailParams]) => p);

  /** Runs the job as if it was now `now`; returns the queried window. */
  const windowAt = async (now: string) => {
    jest.useFakeTimers({ now: new Date(now), advanceTimers: true });
    try {
      await service.sendReminders();
    } finally {
      jest.useRealTimers();
    }
    const [from, until] = findUnverified.mock.lastCall as [Date, Date];
    return [from.toISOString(), until.toISOString()];
  };

  beforeEach(() => {
    process.env.NODE_ENV = 'production';
    log = jest
      .spyOn(Logger.prototype, 'log')
      .mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    config = { ...baseConfig };
    send = jest.fn().mockResolvedValue({ messageId: 'id' });
    findUnverified = jest.fn().mockResolvedValue(recipients);
    service = new VerificationReminderService(
      { get: (key: string) => config[key] } as unknown as ConfigService,
      {
        findUnverifiedCreatedBetween: findUnverified,
      } as unknown as SubscribersService,
      { send } as unknown as EmailService,
    );
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    jest.restoreAllMocks();
  });

  it('runs daily at 08:00 UTC under the name verification-reminder', () => {
    // Metadata key @nestjs/schedule stores the @Cron options under.
    const handler = Object.getOwnPropertyDescriptor(
      VerificationReminderService.prototype,
      'sendReminders',
    )?.value as object;
    expect(Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', handler)).toMatchObject(
      {
        cronTime: '0 8 * * *',
        timeZone: 'UTC',
        name: 'verification-reminder',
      },
    );
  });

  it.each(['2027-01-03T08:00:00.200Z', '2027-01-03T14:37:00.000Z'])(
    'measures the window from 08:00 UTC when run at %s',
    async (now) => {
      findUnverified.mockResolvedValue([]);

      await expect(windowAt(now)).resolves.toEqual([
        '2027-01-01T08:00:00.000Z',
        '2027-01-02T08:00:00.000Z',
      ]);
    },
  );

  it('continues the next day exactly where the window ended', async () => {
    findUnverified.mockResolvedValue([]);

    const [, until] = await windowAt('2027-01-03T08:00:00.200Z');
    const [nextFrom] = await windowAt('2027-01-04T08:00:00.050Z');

    expect(nextFrom).toBe(until);
  });

  it('sends each recipient their own reminder', async () => {
    await expect(service.sendReminders()).resolves.toEqual({
      recipients: 2,
      sent: 2,
      failed: 0,
      stopped: false,
    });

    expect(sentEmails()).toEqual(
      recipients.map((r) =>
        buildVerificationReminderEmail(r, 'https://readfyi.com'),
      ),
    );
    for (const email of sentEmails()) {
      expect(email.to).toHaveLength(1);
      expect(email.cc).toBeUndefined();
      expect(email.bcc).toBeUndefined();
    }
    expect(log.mock.calls.join()).not.toContain('@');
  });

  it('sends nothing when nobody is waiting to confirm', async () => {
    findUnverified.mockResolvedValue([]);

    await expect(service.sendReminders()).resolves.toEqual({
      recipients: 0,
      sent: 0,
      failed: 0,
      stopped: false,
    });
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps sending after a single recipient fails, without retrying', async () => {
    send.mockRejectedValueOnce(sesError('MessageRejected'));

    await expect(service.sendReminders()).resolves.toEqual({
      recipients: 2,
      sent: 1,
      failed: 1,
      stopped: false,
    });
    expect(sentEmails().map((e) => e.to[0].email)).toEqual([
      'one@example.com',
      'two@example.com',
    ]);
  });

  it.each(['SendingPausedException', 'AccountSuspendedException'])(
    'stops the run on %s',
    async (name) => {
      send.mockRejectedValueOnce(sesError(name));

      await expect(service.sendReminders()).resolves.toEqual({
        recipients: 2,
        sent: 0,
        failed: 1,
        stopped: true,
      });
      expect(send).toHaveBeenCalledTimes(1);
    },
  );

  it('refuses to send in production without WWW_HOST', async () => {
    config.WWW_HOST = undefined;

    await expect(service.sendReminders()).resolves.toBeNull();
    expect(logError).toHaveBeenCalledWith(expect.stringContaining('WWW_HOST'));
    expect(findUnverified).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
  });

  it('skips a run while the previous one is still in progress', async () => {
    let release!: () => void;
    findUnverified.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve([]);
        }),
    );

    const first = service.sendReminders();
    await expect(service.sendReminders()).resolves.toBeNull();
    release();
    await first;
    expect(findUnverified).toHaveBeenCalledTimes(1);

    // A later run works again.
    await service.sendReminders();
    expect(send).toHaveBeenCalledTimes(2);
  });

  it('works again after a run whose query failed', async () => {
    findUnverified.mockRejectedValueOnce(new Error('db down'));

    await expect(service.sendReminders()).rejects.toThrow('db down');
    await service.sendReminders();

    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe('SubscribersModule', () => {
  it('registers the verification-reminder cron', async () => {
    // Never initialized, so nothing can connect to a database.
    const dataSource = new DataSource({
      type: 'postgres',
      entities: [SubscribersEntity, SubscriptionsEntity],
    });
    await (
      dataSource as unknown as { buildMetadatas(): Promise<void> }
    ).buildMetadatas();

    @Global()
    @Module({
      providers: [{ provide: DataSource, useValue: dataSource }],
      exports: [DataSource],
    })
    class DatabaseModule {}

    const moduleRef = await Test.createTestingModule({
      imports: [
        ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true }),
        ScheduleModule.forRoot(),
        DatabaseModule,
        SubscribersModule,
      ],
    })
      .overrideProvider(MailProvider)
      .useValue({ send: jest.fn() })
      .compile();

    try {
      await moduleRef.init();
      const job = moduleRef
        .get(SchedulerRegistry)
        .getCronJob('verification-reminder');
      expect(job.cronTime.source).toBe('0 8 * * *');
    } finally {
      await moduleRef.close();
    }
  });
});
