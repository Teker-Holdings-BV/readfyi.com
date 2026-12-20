import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NewsletterEnum } from '@readfyi/shared';
import {
  CATCH_UP_SEND_CUTOFF_HOUR,
  dailyCronTime,
  PIPELINE_TIME_ZONE,
  PREPARE_CRON,
  SEND_CRON,
} from '../common/schedule';
import { IssuesService } from '../issues/issues.service';
import { NewsletterSenderService } from '../newsletters/newsletter-sender.service';
import { DayIssue, planCatchUp } from './catch-up';
import { PipelineCatchUpService } from './catch-up.service';
import { PreparePipelineService } from './prepare-pipeline.service';

const newsletters = Object.values(NewsletterEnum);
const at = (time: string) => new Date(`2026-12-20T${time}Z`);
const drafted = (sentAt: Date | null = null): DayIssue[] =>
  newsletters.map((newsletter) => ({ newsletter, sentAt }));

describe('schedule helpers', () => {
  it('derives the Prepare and Send times from the crons', () => {
    expect(dailyCronTime(PREPARE_CRON)).toEqual({ hour: 9, minute: 0 });
    expect(dailyCronTime(SEND_CRON)).toEqual({ hour: 11, minute: 0 });
    expect(dailyCronTime('30 7 * * *')).toEqual({ hour: 7, minute: 30 });
  });

  it('rejects a cron that is not daily', () => {
    expect(() => dailyCronTime('*/5 * * * *')).toThrow('Not a daily cron');
    expect(() => dailyCronTime('0 9 * * 1')).toThrow('Not a daily cron');
    expect(() => dailyCronTime('0 25 * * *')).toThrow('Not a daily cron');
  });

  it('works in UTC and stops sending at 18:00', () => {
    expect(PIPELINE_TIME_ZONE).toBe('UTC');
    expect(CATCH_UP_SEND_CUTOFF_HOUR).toBe(18);
  });
});

describe('planCatchUp', () => {
  it('does nothing before 09:00 UTC', () => {
    expect(planCatchUp(at('08:59:59'), [])).toEqual({
      prepare: false,
      missing: [],
      send: false,
      tooLateToSend: false,
    });
  });

  it('prepares every newsletter after 09:00 when no issue exists', () => {
    expect(planCatchUp(at('09:30:00'), [])).toEqual({
      prepare: true,
      missing: newsletters,
      send: false,
      tooLateToSend: false,
    });
  });

  it('prepares only the undrafted newsletters when drafts are partial', () => {
    const partial = drafted().filter((i) => i.newsletter !== NewsletterEnum.AI);
    // Drafts that exist are left for the Send time.
    expect(planCatchUp(at('09:30:00'), partial)).toMatchObject({
      prepare: true,
      missing: [NewsletterEnum.AI],
      send: false,
    });
  });

  it('does nothing between 09:00 and 11:00 when everything is drafted', () => {
    expect(planCatchUp(at('10:30:00'), drafted())).toEqual({
      prepare: false,
      missing: [],
      send: false,
      tooLateToSend: false,
    });
  });

  it('sends between 11:00 and 18:00 when drafted issues are unsent', () => {
    expect(planCatchUp(at('14:00:00'), drafted())).toEqual({
      prepare: false,
      missing: [],
      send: true,
      tooLateToSend: false,
    });
  });

  it('sends when only some issues are unsent', () => {
    const issues = drafted(new Date());
    issues[1] = { ...issues[1], sentAt: null };
    expect(planCatchUp(at('14:00:00'), issues).send).toBe(true);
  });

  it('does nothing when everything is sent', () => {
    expect(planCatchUp(at('14:00:00'), drafted(new Date()))).toEqual({
      prepare: false,
      missing: [],
      send: false,
      tooLateToSend: false,
    });
  });

  it('does not send after 18:00 and says it was too late', () => {
    expect(planCatchUp(at('18:30:00'), drafted())).toMatchObject({
      send: false,
      tooLateToSend: true,
    });
    expect(planCatchUp(at('17:59:59'), drafted()).send).toBe(true);
    expect(planCatchUp(at('18:00:00'), drafted()).tooLateToSend).toBe(true);
  });

  it('counts exactly 09:00:00 and 11:00:00 as past', () => {
    expect(planCatchUp(at('09:00:00'), []).prepare).toBe(true);
    expect(planCatchUp(at('10:59:59'), drafted()).send).toBe(false);
    expect(planCatchUp(at('11:00:00'), drafted()).send).toBe(true);
  });
});

describe('PipelineCatchUpService', () => {
  let configValue: string | undefined;
  let issuesInDb: Map<NewsletterEnum, { sentAt: Date | null }>;
  let prepareMissingDrafts: jest.Mock;
  let sendNewsletters: jest.Mock;
  let logError: jest.SpyInstance;
  let logWarn: jest.SpyInstance;
  let service: PipelineCatchUpService;

  beforeEach(() => {
    jest.spyOn(Logger.prototype, 'log').mockImplementation(() => undefined);
    logWarn = jest
      .spyOn(Logger.prototype, 'warn')
      .mockImplementation(() => undefined);
    logError = jest
      .spyOn(Logger.prototype, 'error')
      .mockImplementation(() => undefined);

    configValue = undefined;
    issuesInDb = new Map();
    // Prepare drafts every missing issue.
    prepareMissingDrafts = jest.fn(() => {
      for (const newsletter of newsletters) {
        if (!issuesInDb.has(newsletter)) {
          issuesInDb.set(newsletter, { sentAt: null });
        }
      }
      return Promise.resolve({ ran: true });
    });
    sendNewsletters = jest.fn().mockResolvedValue([]);
    service = new PipelineCatchUpService(
      { get: () => configValue } as unknown as ConfigService,
      { prepareMissingDrafts } as unknown as PreparePipelineService,
      { sendNewsletters } as unknown as NewsletterSenderService,
      {
        findForDay: jest.fn((newsletter: NewsletterEnum) =>
          Promise.resolve(issuesInDb.get(newsletter) ?? null),
        ),
      } as unknown as IssuesService,
    );
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  const flush = () => new Promise((resolve) => setImmediate(resolve));

  it('does nothing when PIPELINE_CATCH_UP is false', async () => {
    configValue = 'false';
    jest.useFakeTimers({ now: at('12:00:00'), doNotFake: ['setImmediate'] });

    service.onApplicationBootstrap();
    await flush();

    expect(prepareMissingDrafts).not.toHaveBeenCalled();
    expect(sendNewsletters).not.toHaveBeenCalled();
  });

  it('returns at once without waiting for Prepare', async () => {
    jest.useFakeTimers({ now: at('12:00:00'), doNotFake: ['setImmediate'] });
    let finishPrepare!: () => void;
    prepareMissingDrafts.mockImplementation(
      () => new Promise((resolve) => (finishPrepare = () => resolve({}))),
    );

    expect(service.onApplicationBootstrap()).toBeUndefined();
    await flush();
    expect(prepareMissingDrafts).toHaveBeenCalledTimes(1);
    expect(sendNewsletters).not.toHaveBeenCalled();

    finishPrepare();
  });

  it('logs a failing catch-up instead of throwing', async () => {
    jest.useFakeTimers({ now: at('12:00:00'), doNotFake: ['setImmediate'] });
    prepareMissingDrafts.mockRejectedValue(new Error('scrape exploded'));

    expect(() => service.onApplicationBootstrap()).not.toThrow();
    await flush();

    expect(logError).toHaveBeenCalledWith(
      'Startup catch-up failed: scrape exploded',
    );
    expect(sendNewsletters).not.toHaveBeenCalled();
  });

  it('prepares, re-reads the issues and then sends at 12:00', async () => {
    jest.useFakeTimers({ now: at('12:00:00'), doNotFake: ['setImmediate'] });

    await service.catchUp();

    expect(prepareMissingDrafts).toHaveBeenCalledTimes(1);
    expect(sendNewsletters).toHaveBeenCalledTimes(1);
    expect(prepareMissingDrafts.mock.invocationCallOrder[0]).toBeLessThan(
      sendNewsletters.mock.invocationCallOrder[0],
    );
  });

  it('only sends at 12:00 when everything is drafted and unsent', async () => {
    jest.useFakeTimers({ now: at('12:00:00'), doNotFake: ['setImmediate'] });
    newsletters.forEach((n) => issuesInDb.set(n, { sentAt: null }));

    await service.catchUp();

    expect(prepareMissingDrafts).not.toHaveBeenCalled();
    expect(sendNewsletters).toHaveBeenCalledTimes(1);
  });

  it('prepares but warns and does not send at 19:00', async () => {
    jest.useFakeTimers({ now: at('19:00:00'), doNotFake: ['setImmediate'] });

    await service.catchUp();

    expect(prepareMissingDrafts).toHaveBeenCalledTimes(1);
    expect(sendNewsletters).not.toHaveBeenCalled();
    expect(logWarn).toHaveBeenCalledWith(expect.stringContaining('past 18:00'));
  });

  it('does nothing before 09:00', async () => {
    jest.useFakeTimers({ now: at('08:00:00'), doNotFake: ['setImmediate'] });

    await service.catchUp();

    expect(prepareMissingDrafts).not.toHaveBeenCalled();
    expect(sendNewsletters).not.toHaveBeenCalled();
  });
});
