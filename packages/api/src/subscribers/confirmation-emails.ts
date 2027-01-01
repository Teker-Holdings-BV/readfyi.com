import type { SubscriberProps } from '@readfyi/shared';
import * as fs from 'fs';
import * as path from 'path';
import type { SendEmailParams } from 'src/email/email.service';

/** The two emails that ask a subscriber to confirm their address. */

const readTemplate = (name: string) =>
  fs.readFileSync(
    path.join(__dirname, '../assets/email-templates', name),
    'utf-8',
  );

interface ConfirmationEmailContent {
  subject: string;
  htmlTemplate: string;
  /** First opening line of the plain text; the same as in the HTML. */
  opening: string;
  /** Second opening line; says "link" where the HTML says "button". */
  action: string;
}

const confirmSignup: ConfirmationEmailContent = {
  subject: 'Confirm your FYI subscription (5 seconds)',
  htmlTemplate: readTemplate('confirm-signup.html'),
  opening: 'One last step to start receiving FYI newsletters.',
  action: '👉 Click the link below to confirm your subscription.',
};

const verificationReminder: ConfirmationEmailContent = {
  subject: 'Reminder: confirm your FYI subscription',
  htmlTemplate: readTemplate('verification-reminder.html'),
  opening: "Just a reminder: your FYI subscription isn't confirmed yet.",
  action: '👉 Click the link below to confirm it.',
};

type Subscriber = Pick<SubscriberProps, 'uuid' | 'email'>;

function buildEmail(
  { subject, htmlTemplate, opening, action }: ConfirmationEmailContent,
  { uuid, email }: Subscriber,
  wwwHost: string | undefined,
): SendEmailParams {
  const confirmSignupLink = `${wwwHost}/subscribers/verify?token=${uuid}`;
  const manageSubscriptionsLink = `${wwwHost}/manage-subscriptions?token=${uuid}`;

  return {
    to: [{ email, name: '' }],
    subject,
    htmlBody: htmlTemplate
      .replace(/{{confirmSignupLink}}/g, confirmSignupLink)
      .replace(/{{manageSubscriptionsLink}}/g, manageSubscriptionsLink),
    plainTextContent: [
      'Hi,',
      '',
      opening,
      '',
      action,
      confirmSignupLink,
      '',
      '📩 Reply to this email with “YES”. It tells your inbox you want our emails, so FYI lands in your inbox instead of spam or promotions.',
      '',
      'Best,',
      '',
      'FYI Newsletter',
      '',
      `Didn't signup? Please manage your subscriptions or unsubscribe: ${manageSubscriptionsLink}`,
      '',
    ].join('\n'),
  };
}

/** Sent right after signup, and again on request. */
export const buildConfirmSignupEmail = (
  subscriber: Subscriber,
  wwwHost: string | undefined,
) => buildEmail(confirmSignup, subscriber, wwwHost);

/** Sent once to people who have not confirmed a day after signing up. */
export const buildVerificationReminderEmail = (
  subscriber: Subscriber,
  wwwHost: string | undefined,
) => buildEmail(verificationReminder, subscriber, wwwHost);
