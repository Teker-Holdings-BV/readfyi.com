import { Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { NewsletterEnum } from '@readfyi/shared';
import {
  dailyCronTime,
  PIPELINE_TIME_ZONE,
  PREPARE_CRON,
  SEND_CRON,
} from '../common/schedule';
import { IssuesService } from '../issues/issues.service';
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

  it('works in UTC', () => {
    expect(PIPELINE_TIME_ZONE).toBe('UTC');
  });
});

describe('planCatchUp', () => {
  const nothing = { prepare: false, missing: [], unsent: [] };

  it('does nothing before 09:00 UTC', () => {
    expect(planCatchUp(at('08:59:59'), [])).toEqual(nothing);
  });

  it('prepares every newsletter from 09:00 when no issue exists', () => {
    expect(planCatchUp(at('09:00:00'), [])).toEqual({
      prepare: true,
      missing: newsletters,
      unsent: [],
    });
  });

  it('prepares only the undrafted newsletters when drafts are partial', () => {
    const partial = drafted().filter((i) => i.newsletter !== NewsletterEnum.AI);
    expect(planCatchUp(at('09:30:00'), partial)).toEqual({
      prepare: true,
      missing: [NewsletterEnum.AI],
      unsent: [],
    });
  });

  it('reports unsent drafts only from 11:00', () => {
    expect(planCatchUp(at('10:59:59'), drafted())).toEqual(nothing);
    expect(planCatchUp(at('11:00:00'), drafted())).toEqual({
      ...nothing,
      unsent: newsletters,
    });
  });

  it('reports only the newsletters that are unsent', () => {
    const issues = drafted(new Date());
    issues[1] = { ...issues[1], sentAt: null };
    expect(planCatchUp(at('14:00:00'), issues).unsent).toEqual([
      issues[1].newsletter,
    ]);
  });

  it('does nothing when everything is sent', () => {
    expect(planCatchUp(at('14:00:00'), drafted(new Date()))).toEqual(nothing);
  });
});

describe('PipelineCatchUpService', () => {
  let configValue: string | undefined;
  let issuesInDb: Map<NewsletterEnum, { sentAt: Date | null }>;
  let prepareMissingDrafts: jest.Mock;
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
    service = new PipelineCatchUpService(
      { get: () => configValue } as unknown as ConfigService,
      { prepareMissingDrafts } as unknown as PreparePipelineService,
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
  });

  it('prepares after 11:00 and reports the issues as unsent', async () => {
    jest.useFakeTimers({ now: at('12:00:00'), doNotFake: ['setImmediate'] });

    await service.catchUp();

    expect(prepareMissingDrafts).toHaveBeenCalledTimes(1);
    expect(logWarn).toHaveBeenLastCalledWith(
      expect.stringContaining('a restart never sends them'),
    );
  });

  it('only reports when everything is drafted and unsent', async () => {
    jest.useFakeTimers({ now: at('12:00:00'), doNotFake: ['setImmediate'] });
    newsletters.forEach((n) => issuesInDb.set(n, { sentAt: null }));

    await service.catchUp();

    expect(prepareMissingDrafts).not.toHaveBeenCalled();
    expect(logWarn).toHaveBeenCalledTimes(1);
  });

  it('has no way to send: the sender is not among its dependencies', () => {
    const types = Reflect.getMetadata(
      'design:paramtypes',
      PipelineCatchUpService,
    ) as { name: string }[];
    expect(types.map((type) => type.name)).toEqual([
      'ConfigService',
      'PreparePipelineService',
      'IssuesService',
    ]);
  });

  it('does nothing before 09:00', async () => {
    jest.useFakeTimers({ now: at('08:00:00'), doNotFake: ['setImmediate'] });

    await service.catchUp();

    expect(prepareMissingDrafts).not.toHaveBeenCalled();
  });
});
