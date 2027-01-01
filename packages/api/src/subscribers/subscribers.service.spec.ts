import { SubscriptionsEntity } from 'src/subscriptions/subscriptions.entity';
import { DataSource, QueryRunner } from 'typeorm';
import { SubscribersEntity } from './subscribers.entity';
import { SubscribersService } from './subscribers.service';

const createdAfter = new Date('2027-01-01T08:00:00.000Z');
const createdUntil = new Date('2027-01-02T08:00:00.000Z');

const row = (n: number) => ({
  subscriber_uuid: `uuid-${n}`,
  subscriber_email: `${n}@example.com`,
});

describe('SubscribersService.findUnverifiedCreatedBetween', () => {
  // Never initialized: it builds real SQL and entities, but cannot connect.
  const dataSource = new DataSource({
    type: 'postgres',
    entities: [SubscribersEntity, SubscriptionsEntity],
  });
  let query: jest.Mock;
  let service: SubscribersService;

  beforeAll(async () => {
    await (
      dataSource as unknown as { buildMetadatas(): Promise<void> }
    ).buildMetadatas();
  });

  beforeEach(() => {
    // uuid-1 is subscribed to two newsletters, so the join returns it twice.
    const records = [row(1), row(1), row(2)];
    query = jest.fn(
      (_sql: string, _params: unknown[], useStructuredResult?: boolean) =>
        Promise.resolve(
          useStructuredResult ? { records, raw: records } : records,
        ),
    );
    jest.spyOn(dataSource, 'createQueryRunner').mockReturnValue({
      query,
      release: jest.fn(),
      broadcaster: { broadcast: jest.fn() },
    } as unknown as QueryRunner);
    service = new SubscribersService(
      dataSource.getRepository(SubscribersEntity),
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('queries unverified, active subscribers of the window with a subscription', async () => {
    await service.findUnverifiedCreatedBetween(createdAfter, createdUntil);

    expect(query).toHaveBeenCalledTimes(1);
    const [sql, params] = query.mock.calls[0] as [string, unknown[]];
    expect(sql).toContain('INNER JOIN "subscriptions" "subscription"');
    expect(sql).toContain('"subscription"."deletedAt" IS NULL');
    expect(sql).toContain('"subscriber"."deletedAt" IS NULL');
    expect(sql).toContain('"subscriber"."verifiedAt" IS NULL');
    expect(sql).toContain('"subscriber"."createdAt" > $1');
    expect(sql).toContain('"subscriber"."createdAt" <= $2');
    expect(params).toEqual([createdAfter, createdUntil]);
  });

  it('returns each subscriber once, however many newsletters they have', async () => {
    await expect(
      service.findUnverifiedCreatedBetween(createdAfter, createdUntil),
    ).resolves.toEqual([
      { uuid: 'uuid-1', email: '1@example.com' },
      { uuid: 'uuid-2', email: '2@example.com' },
    ]);
  });
});
