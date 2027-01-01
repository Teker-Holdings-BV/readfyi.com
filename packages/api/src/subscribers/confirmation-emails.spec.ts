import * as fs from 'fs';
import * as path from 'path';
import { ConfigService } from '@nestjs/config';
import { InsertEvent } from 'typeorm';
import { EmailService, SendEmailParams } from 'src/email/email.service';
import {
  buildConfirmSignupEmail,
  buildVerificationReminderEmail,
} from './confirmation-emails';
import { SubscribersController } from './subscribers.controller';
import { SubscribersEntity } from './subscribers.entity';
import { SubscribersService } from './subscribers.service';
import { SubscribersSubscriber } from './subscribers.subscriber';

const readTemplate = (name: string) =>
  fs.readFileSync(
    path.join(__dirname, '../assets/email-templates', name),
    'utf-8',
  );

const subscriber = { uuid: 'uuid-1', email: 'one@example.com' };
const wwwHost = 'https://readfyi.com';
const confirmLink = 'https://readfyi.com/subscribers/verify?token=uuid-1';
const manageLink = 'https://readfyi.com/manage-subscriptions?token=uuid-1';

const plainText = (opening: string, action: string) =>
  [
    'Hi,',
    '',
    opening,
    '',
    action,
    confirmLink,
    '',
    '📩 Reply to this email with “YES”. It tells your inbox you want our emails, so FYI lands in your inbox instead of spam or promotions.',
    '',
    'Best,',
    '',
    'FYI Newsletter',
    '',
    `Didn't signup? Please manage your subscriptions or unsubscribe: ${manageLink}`,
    '',
  ].join('\n');

const expectSingleRecipientWithoutHeaders = (email: SendEmailParams) => {
  expect(email.to).toEqual([{ email: 'one@example.com', name: '' }]);
  expect(email.cc).toBeUndefined();
  expect(email.bcc).toBeUndefined();
  expect(email.headers).toBeUndefined();
};

const expectFilledLinks = (email: SendEmailParams) => {
  for (const body of [email.htmlBody, email.plainTextContent]) {
    expect(body).not.toContain('{{');
    expect(body).toContain(confirmLink);
    expect(body).toContain(manageLink);
  }
};

describe('buildConfirmSignupEmail', () => {
  const email = buildConfirmSignupEmail(subscriber, wwwHost);

  it('keeps the subject and HTML of the signup email', () => {
    expect(email.subject).toBe('Confirm your FYI subscription (5 seconds)');
    expect(email.htmlBody).toBe(
      readTemplate('confirm-signup.html')
        .split('{{confirmSignupLink}}')
        .join(confirmLink)
        .split('{{manageSubscriptionsLink}}')
        .join(manageLink),
    );
    expectSingleRecipientWithoutHeaders(email);
  });

  it('has a plain-text version with both links', () => {
    expectFilledLinks(email);
    expect(email.plainTextContent).toBe(
      plainText(
        'One last step to start receiving FYI newsletters.',
        '👉 Click the link below to confirm your subscription.',
      ),
    );
  });
});

describe('buildVerificationReminderEmail', () => {
  const email = buildVerificationReminderEmail(subscriber, wwwHost);

  it('has the reminder subject and opening text', () => {
    expect(email.subject).toBe('Reminder: confirm your FYI subscription');
    expect(email.htmlBody).toContain(
      "Just a reminder: your FYI subscription isn't confirmed yet.",
    );
    expect(email.htmlBody).toContain(
      '👉 Click the button below to confirm it.',
    );
    expectSingleRecipientWithoutHeaders(email);
  });

  it('has a plain-text version with both links', () => {
    expectFilledLinks(email);
    expect(email.plainTextContent).toBe(
      plainText(
        "Just a reminder: your FYI subscription isn't confirmed yet.",
        '👉 Click the link below to confirm it.',
      ),
    );
  });

  it('differs from the signup template only in title and opening lines', () => {
    const replacements = [
      [
        '<title>Confirm your FYI subscription (5 seconds)</title>',
        '<title>Reminder: confirm your FYI subscription</title>',
      ],
      [
        'One last step to start receiving FYI newsletters.',
        "Just a reminder: your FYI subscription isn't confirmed yet.",
      ],
      [
        '👉 Click the button below to confirm your subscription.',
        '👉 Click the button below to confirm it.',
      ],
    ];

    let expected = readTemplate('confirm-signup.html');
    for (const [from, to] of replacements) {
      expect(expected).toContain(from);
      expected = expected.replace(from, to);
    }

    expect(readTemplate('verification-reminder.html')).toBe(expected);
  });
});

describe('signup call sites', () => {
  const originalWwwHost = process.env.WWW_HOST;
  let send: jest.Mock;
  let emailService: EmailService;

  beforeEach(() => {
    send = jest.fn().mockResolvedValue({ messageId: 'id' });
    emailService = { send } as unknown as EmailService;
  });

  afterEach(() => {
    if (originalWwwHost === undefined) delete process.env.WWW_HOST;
    else process.env.WWW_HOST = originalWwwHost;
    jest.restoreAllMocks();
  });

  it('SubscribersSubscriber.afterInsert sends the signup email', async () => {
    process.env.WWW_HOST = wwwHost;

    await new SubscribersSubscriber(emailService).afterInsert({
      entity: subscriber,
    } as unknown as InsertEvent<SubscribersEntity>);

    expect(send.mock.calls).toEqual([
      [buildConfirmSignupEmail(subscriber, wwwHost)],
    ]);
  });

  it('SubscribersController.sendVerificationEmail sends the signup email', async () => {
    const controller = new SubscribersController(
      { get: () => wwwHost } as unknown as ConfigService,
      {
        findOne: jest.fn().mockResolvedValue(subscriber),
      } as unknown as SubscribersService,
      emailService,
    );
    jest.spyOn(controller['logger'], 'log').mockImplementation(() => undefined);

    await controller.sendVerificationEmail(subscriber.email);

    expect(send.mock.calls).toEqual([
      [buildConfirmSignupEmail(subscriber, wwwHost)],
    ]);
  });
});
