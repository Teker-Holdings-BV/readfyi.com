import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NewsletterEnum } from '@readfyi/shared';
import { EmailService, SendEmailParams } from 'src/email/email.service';
import { buildIssueMarkdown } from 'src/issues/issue-content';
import { IssuesEntity } from 'src/issues/issues.entity';
import { IssuesService } from 'src/issues/issues.service';
import { PreparePipelineService } from 'src/pipeline/prepare-pipeline.service';
import { SubscriptionsService } from 'src/subscriptions/subscriptions.service';
import { NewsletterSenderService } from './newsletter-sender.service';

const recipientsByNewsletter: Record<
  NewsletterEnum,
  { subscriberUuid: string; email: string }[]
> = {
  [NewsletterEnum.AI]: [{ subscriberUuid: 'uuid-1', email: 'one@example.com' }],
  [NewsletterEnum.Founder]: [
    { subscriberUuid: 'uuid-3', email: 'three@example.com' },
  ],
  [NewsletterEnum.Marketer]: [
    { subscriberUuid: 'uuid-1', email: 'one@example.com' },
    { subscriberUuid: 'uuid-2', email: 'two@example.com' },
  ],
};

const article = (n: number, title = `Article ${n}`) => ({
  title,
  url: `https://example.com/${n}`,
});

const articles = Array.from({ length: 10 }, (_, i) => article(i + 1));

const issueFor = (
  newsletter: NewsletterEnum,
  overrides: Partial<IssuesEntity> = {},
) =>
  ({
    uuid: `issue-${newsletter}`,
    newsletter,
    issueDate: '2026-12-19',
    title: 'Saturday, December 19, 2026',
    markdown: buildIssueMarkdown(articles),
    sentAt: null,
    ...overrides,
  }) as IssuesEntity;

const baseConfig: Record<string, string | undefined> = {
  API_HOST: 'https://api.readfyi.com',
  WWW_HOST: 'https://readfyi.com',
  NEWSLETTER_SEND_RATE: '1000', // keep tests fast
};

describe('NewsletterSenderService', () => {
  const originalEnv = process.env.NODE_ENV;
  let send: jest.Mock;
  let findActiveRecipients: jest.Mock;
  let findForDay: jest.Mock;
  let markSent: jest.Mock;
  let prepareMissingDrafts: jest.Mock;
  let logError: jest.SpyInstance;
  let config: Record<string, string | undefined>;
  let service: NewsletterSenderService;

  const sentEmails = () => send.mock.calls.map(([p]: [SendEmailParams]) => p);

  beforeEach(() => {
    process.env.NODE_ENV = 'production';
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    jest.spyOn(Logger.prototype, 'warn').mockImplementation(() => undefined);
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    config = { ...baseConfig };
    send = jest.fn().mockResolvedValue({ messageId: 'id' });
    findActiveRecipients = jest.fn((n: NewsletterEnum) =>
      Promise.resolve(recipientsByNewsletter[n]),
    );
    findForDay = jest.fn((newsletter: NewsletterEnum) =>
      Promise.resolve(issueFor(newsletter)),
    );
    markSent = jest.fn().mockResolvedValue(undefined);
    prepareMissingDrafts = jest.fn().mockResolvedValue({ ran: true });
    service = new NewsletterSenderService(
      { get: (key: string) => config[key] } as unknown as ConfigService,
      { findActiveRecipients } as unknown as SubscriptionsService,
      { send } as unknown as EmailService,
      { findForDay, markSent } as unknown as IssuesService,
      { prepareMissingDrafts } as unknown as PreparePipelineService,
    );
  });

  afterEach(() => {
    process.env.NODE_ENV = originalEnv;
    jest.restoreAllMocks();
  });

  it('runs daily at 11:00 UTC', () => {
    // Metadata key @nestjs/schedule stores the @Cron options under.
    const handler = Object.getOwnPropertyDescriptor(
      NewsletterSenderService.prototype,
      'sendNewsletters',
    )?.value as object;
    const options = Reflect.getMetadata('SCHEDULE_CRON_OPTIONS', handler) as {
      cronTime: string;
      timeZone: string;
    };
    expect(options.cronTime).toBe('0 11 * * *');
    expect(options.timeZone).toBe('UTC');
  });

  it("uses the issue title as the subject and looks up the UTC day's issue", async () => {
    // Late in the UTC day: the issue day is still Dec 19 (UTC calendar day).
    jest.useFakeTimers({
      now: new Date('2026-12-19T23:30:00Z'),
      advanceTimers: true,
    });
    try {
      await service.sendNewsletters();
    } finally {
      jest.useRealTimers();
    }

    for (const newsletter of Object.values(NewsletterEnum)) {
      expect(findForDay).toHaveBeenCalledWith(newsletter, '2026-12-19');
    }
    const subjects = new Set(sentEmails().map((e) => e.subject));
    expect([...subjects]).toEqual(['Saturday, December 19, 2026']);
  });

  it('sends every newsletter to its own active subscribers', async () => {
    const summaries = await service.sendNewsletters();

    expect(
      findActiveRecipients.mock.calls.map(([n]: [NewsletterEnum]) => n),
    ).toEqual([
      NewsletterEnum.AI,
      NewsletterEnum.Founder,
      NewsletterEnum.Marketer,
    ]);
    expect(sentEmails().map((e) => [e.fromName, e.to[0].email])).toEqual([
      ['FYI: AI', 'one@example.com'],
      ['FYI: Founder', 'three@example.com'],
      ['FYI: Marketer', 'one@example.com'],
      ['FYI: Marketer', 'two@example.com'],
    ]);
    expect(summaries).toEqual([
      { newsletter: 'ai', recipients: 1, sent: 1, failed: 0, stopped: false },
      {
        newsletter: 'founder',
        recipients: 1,
        sent: 1,
        failed: 0,
        stopped: false,
      },
      {
        newsletter: 'marketer',
        recipients: 2,
        sent: 2,
        failed: 0,
        stopped: false,
      },
    ]);
  });

  it('never puts more than one recipient on an email', async () => {
    await service.sendNewsletters();
    for (const email of sentEmails()) {
      expect(email.to).toHaveLength(1);
      expect(email.cc).toBeUndefined();
      expect(email.bcc).toBeUndefined();
    }
  });

  const sendOn = async (now: string) => {
    jest.useFakeTimers({ now: new Date(now), advanceTimers: true });
    try {
      return await service.sendNewsletters();
    } finally {
      jest.useRealTimers();
    }
  };

  it('sends the header links, the rendered issue, the PS and the unsubscribe footer', async () => {
    await sendOn('2026-12-19T11:00:00Z');
    const email = sentEmails()[0];

    expect(email.htmlBody).toMatch(
      /^<div style="display:none[^>]*>Article 1(&#847;&zwnj;&nbsp;)+<\/div><p style="text-align:center;color:#666"><a [^>]+>Subscribe<\/a> \| <a [^>]+>Advertise<\/a> \| <a [^>]+>View online<\/a><\/p>\n(<p><strong><a href="[^"]+">[^<]+<\/a><\/strong><\/p>\n){10}<p><a href="https:\/\/www\.linkedin\.com\/in\/halil-teker">Halil<\/a> from FYI<\/p>\n<p>PS: How would you rate this issue [^<]+<\/p><p style="font-size:12px;color:#666">You receive this because you subscribed to FYI: AI\.<\/p><p style="font-size:12px;color:#666"><a href="https:\/\/readfyi\.com\/manage-subscriptions\?token=uuid-1" style="color:#666">Manage your subscriptions<\/a> \| <a href="https:\/\/readfyi\.com\/manage-subscriptions\?token=uuid-1" style="color:#666">Unsubscribe<\/a><\/p>$/,
    );
    expect(email.htmlBody).toContain(
      '<p><strong><a href="https://example.com/1">Article 1</a></strong></p>',
    );
    expect(email.plainTextContent).toMatch(
      /^Subscribe: https:\/\/readfyi\.com\/newsletters\/ai\nAdvertise: https:\/\/readfyi\.com\/advertise\nView online: https:\/\/readfyi\.com\/newsletters\/ai\/issues\/2026-12-19\n\nArticle 1\nhttps:\/\/example\.com\/1\n\nArticle 2\n/,
    );
    expect(email.plainTextContent).toMatch(
      /Article 10\nhttps:\/\/example\.com\/10\n\nHalil from FYI\n\n--\nPS: How would you rate this issue [^\n]+\nYou receive this because you subscribed to FYI: AI\.\n\nManage your subscriptions or unsubscribe: https:\/\/readfyi\.com\/manage-subscriptions\?token=uuid-1\n$/,
    );
  });

  it('links to the signup page, /advertise and the issue, with UTM parameters', async () => {
    await sendOn('2026-12-19T11:00:00Z');

    const newsletters = ['ai', 'founder', 'marketer', 'marketer'];
    sentEmails().forEach(({ htmlBody }, i) => {
      const id = newsletters[i];
      const utm = `utm_source=newsletter&amp;utm_medium=email&amp;utm_campaign=${id}-2026-12-19&amp;utm_content=`;
      expect(htmlBody).toContain(
        `<a href="https://readfyi.com/newsletters/${id}?${utm}header-subscribe" style="color:#666">Subscribe</a>`,
      );
      expect(htmlBody).toContain(
        `<a href="https://readfyi.com/advertise?${utm}header-advertise" style="color:#666">Advertise</a>`,
      );
      expect(htmlBody).toContain(
        `<a href="https://readfyi.com/newsletters/${id}/issues/2026-12-19?${utm}header-view-online" style="color:#666">View online</a>`,
      );
    });
  });

  it('renders once per newsletter, so every recipient gets the same issue', async () => {
    await service.sendNewsletters();

    const [first, second] = sentEmails().filter(
      (e) => e.fromName === 'FYI: Marketer',
    );
    expect(first.htmlBody.split('<p>PS:')[0]).toBe(
      second.htmlBody.split('<p>PS:')[0],
    );
    expect(findForDay).toHaveBeenCalledTimes(3);
  });

  it('escapes raw HTML in the issue markdown', async () => {
    findForDay.mockImplementation((n: NewsletterEnum) =>
      Promise.resolve(
        issueFor(n, {
          markdown:
            'Hi <script>alert(1)</script>\n\n1. [Ads & <b>x</b>](https://example.com/?a=1&b=2)',
        }),
      ),
    );
    await service.sendNewsletters();
    const { htmlBody } = sentEmails()[0];

    expect(htmlBody).toContain('&lt;script&gt;alert(1)&lt;/script&gt;');
    expect(htmlBody).not.toContain('<script');
    expect(htmlBody).toContain(
      '<a href="https://example.com/?a=1&amp;b=2">Ads &amp; &lt;b&gt;x&lt;/b&gt;</a>',
    );
  });

  it('does not send a newsletter without an issue for today', async () => {
    findForDay.mockImplementation((n: NewsletterEnum) =>
      Promise.resolve(n === NewsletterEnum.AI ? null : issueFor(n)),
    );
    const summaries = await service.sendNewsletters();

    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining(`"${NewsletterEnum.AI}"`),
    );
    expect(sentEmails().map((e) => e.fromName)).toEqual([
      'FYI: Founder',
      'FYI: Marketer',
      'FYI: Marketer',
    ]);
    expect(summaries[0]).toMatchObject({ sent: 0, skipped: 'no-issue' });
    expect(markSent).not.toHaveBeenCalledWith(`issue-${NewsletterEnum.AI}`);
    expect(markSent).toHaveBeenCalledTimes(2);
  });

  it('skips an issue that was already sent', async () => {
    findForDay.mockImplementation((n: NewsletterEnum) =>
      Promise.resolve(
        issueFor(n, {
          sentAt: n === NewsletterEnum.Founder ? new Date() : null,
        }),
      ),
    );
    const summaries = await service.sendNewsletters();

    expect(sentEmails().map((e) => e.fromName)).toEqual([
      'FYI: AI',
      'FYI: Marketer',
      'FYI: Marketer',
    ]);
    expect(summaries[1]).toMatchObject({ sent: 0, skipped: 'already-sent' });
    expect(markSent).not.toHaveBeenCalledWith(
      `issue-${NewsletterEnum.Founder}`,
    );
  });

  it('marks each issue as sent once, after sending it', async () => {
    await service.sendNewsletters();

    expect(markSent.mock.calls).toEqual([
      ['issue-ai'],
      ['issue-founder'],
      ['issue-marketer'],
    ]);
  });

  it('marks the issue as sent right after the first successful email', async () => {
    const calls: string[] = [];
    send.mockImplementation(({ fromName, to }: SendEmailParams) => {
      calls.push(`${fromName} ${to[0].email}`);
      return Promise.resolve({ messageId: 'id' });
    });
    markSent.mockImplementation((uuid: string) => {
      calls.push(uuid);
      return Promise.resolve();
    });
    await service.sendNewsletters();

    expect(calls.slice(-3)).toEqual([
      'FYI: Marketer one@example.com',
      'issue-marketer',
      'FYI: Marketer two@example.com',
    ]);
  });

  it('tries again after the last email when marking the issue as sent failed', async () => {
    markSent.mockRejectedValueOnce(new Error('db down'));
    await service.sendNewsletters();

    expect(
      markSent.mock.calls.filter(([uuid]: [string]) => uuid === 'issue-ai'),
    ).toHaveLength(2);
  });

  it('marks the issue as sent when an account-level error stops the run midway', async () => {
    send
      .mockResolvedValueOnce({ messageId: 'id' }) // ai
      .mockResolvedValueOnce({ messageId: 'id' }) // founder
      .mockResolvedValueOnce({ messageId: 'id' }) // marketer #1
      .mockRejectedValueOnce(
        Object.assign(new Error('x'), { name: 'SendingPausedException' }),
      );
    const summaries = await service.sendNewsletters();

    expect(summaries[2]).toMatchObject({ sent: 1, failed: 1, stopped: true });
    expect(markSent).toHaveBeenCalledWith('issue-marketer');
  });

  it('does not mark the issue as sent when every send failed', async () => {
    send.mockRejectedValue(
      Object.assign(new Error('bad'), { name: 'MessageRejected' }),
    );
    await service.sendNewsletters();

    expect(markSent).not.toHaveBeenCalled();
  });

  it('still returns the summary when marking the issue as sent fails', async () => {
    markSent.mockRejectedValue(new Error('db down'));
    const summaries = await service.sendNewsletters();

    expect(summaries.map((s) => s.sent)).toEqual([1, 1, 2]);
    expect(logError).toHaveBeenCalledWith(
      expect.stringContaining('could not mark'),
    );
  });

  it('does not look up an issue when there are no subscribers', async () => {
    findActiveRecipients.mockResolvedValue([]);
    const summaries = await service.sendNewsletters();

    expect(findForDay).not.toHaveBeenCalled();
    expect(send).not.toHaveBeenCalled();
    expect(summaries[0]).toMatchObject({ skipped: 'no-subscribers' });
  });

  it('adds a personal unsubscribe link and one-click headers', async () => {
    await service.sendNewsletters();
    const email = sentEmails().find(
      (e) => e.to[0].email === 'two@example.com',
    )!;

    expect(email.htmlBody).toContain(
      'https://readfyi.com/manage-subscriptions?token=uuid-2',
    );
    expect(email.plainTextContent).toContain(
      'https://readfyi.com/manage-subscriptions?token=uuid-2',
    );
    expect(email.headers).toEqual({
      'List-Unsubscribe':
        '<https://api.readfyi.com/subscriptions/unsubscribe?token=uuid-2&newsletter=marketer>',
      'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
    });
  });

  it('keeps sending after a single recipient fails', async () => {
    send.mockRejectedValueOnce(
      Object.assign(new Error('bad'), { name: 'MessageRejected' }),
    );
    const summaries = await service.sendNewsletters();

    expect(send).toHaveBeenCalledTimes(4);
    expect(summaries[0]).toMatchObject({ sent: 0, failed: 1, stopped: false });
    expect(summaries[2]).toMatchObject({ sent: 2, failed: 0, stopped: false });
  });

  it.each(['SendingPausedException', 'AccountSuspendedException'])(
    'stops the whole run on %s',
    async (name) => {
      send.mockRejectedValueOnce(Object.assign(new Error('x'), { name }));
      const summaries = await service.sendNewsletters();

      expect(send).toHaveBeenCalledTimes(1);
      expect(summaries).toHaveLength(1);
      expect(summaries[0]).toMatchObject({ sent: 0, failed: 1, stopped: true });
    },
  );

  it.each(['API_HOST', 'WWW_HOST'])(
    'refuses to send in production without %s',
    async (key) => {
      config[key] = undefined;
      await expect(service.sendNewsletters()).resolves.toEqual([]);
      expect(findActiveRecipients).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    },
  );

  it('skips a run while the previous one is still in progress', async () => {
    let release!: () => void;
    findActiveRecipients.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve([]);
        }),
    );

    const first = service.sendNewsletters();
    await expect(service.sendNewsletters()).resolves.toEqual([]);
    release();
    await first;

    // A later run works again.
    send.mockClear();
    await service.sendNewsletters();
    expect(send).toHaveBeenCalledTimes(4);
  });

  describe('when an issue is missing', () => {
    /** The given newsletters have no issue until Prepare has run. */
    const missingUntilPrepared = (...missing: NewsletterEnum[]) => {
      let prepared = false;
      prepareMissingDrafts.mockImplementation(() => {
        prepared = true;
        return Promise.resolve({ ran: true });
      });
      findForDay.mockImplementation((n: NewsletterEnum) =>
        Promise.resolve(!prepared && missing.includes(n) ? null : issueFor(n)),
      );
    };

    it('does not run Prepare when every issue exists', async () => {
      await service.sendNewsletters();

      expect(prepareMissingDrafts).not.toHaveBeenCalled();
    });

    it('runs Prepare once, before any email, then sends all newsletters', async () => {
      missingUntilPrepared(NewsletterEnum.AI, NewsletterEnum.Founder);
      send.mockImplementation(() => {
        expect(prepareMissingDrafts).toHaveBeenCalledTimes(1);
        return Promise.resolve({ messageId: 'id' });
      });

      const summaries = await service.sendNewsletters();

      expect(prepareMissingDrafts).toHaveBeenCalledTimes(1);
      expect(summaries.map((s) => s.sent)).toEqual([1, 1, 2]);
      expect(markSent).toHaveBeenCalledTimes(3);
    });

    it('logs an error and skips an issue that is still missing after Prepare', async () => {
      findForDay.mockImplementation((n: NewsletterEnum) =>
        Promise.resolve(n === NewsletterEnum.AI ? null : issueFor(n)),
      );

      const summaries = await service.sendNewsletters();

      expect(prepareMissingDrafts).toHaveBeenCalledTimes(1);
      expect(logError).toHaveBeenCalledWith(
        expect.stringContaining('No issue was drafted'),
      );
      expect(summaries[0]).toMatchObject({ sent: 0, skipped: 'no-issue' });
      expect(sentEmails().map((e) => e.fromName)).toEqual([
        'FYI: Founder',
        'FYI: Marketer',
        'FYI: Marketer',
      ]);
    });

    it('does not run Prepare for a newsletter without subscribers', async () => {
      findActiveRecipients.mockImplementation((n: NewsletterEnum) =>
        Promise.resolve(
          n === NewsletterEnum.AI ? [] : recipientsByNewsletter[n],
        ),
      );
      findForDay.mockImplementation((n: NewsletterEnum) =>
        Promise.resolve(n === NewsletterEnum.AI ? null : issueFor(n)),
      );

      await service.sendNewsletters();

      expect(prepareMissingDrafts).not.toHaveBeenCalled();
    });

    it('still sends the newsletters that have issues when Prepare fails', async () => {
      prepareMissingDrafts.mockRejectedValue(new Error('scrape exploded'));
      findForDay.mockImplementation((n: NewsletterEnum) =>
        Promise.resolve(n === NewsletterEnum.Founder ? null : issueFor(n)),
      );

      const summaries = await service.sendNewsletters();

      expect(logError).toHaveBeenCalledWith(
        'Prepare before sending failed: scrape exploded',
      );
      expect(summaries[1]).toMatchObject({ skipped: 'no-issue' });
      expect(sentEmails().map((e) => e.fromName)).toEqual([
        'FYI: AI',
        'FYI: Marketer',
        'FYI: Marketer',
      ]);
    });
  });
});
