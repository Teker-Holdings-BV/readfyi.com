import { Repository } from 'typeorm';
import { SubscriptionsService } from './subscriptions.service';
import { SubscriptionsEntity } from './subscriptions.entity';
import { SubscribersService } from 'src/subscribers/subscribers.service';

describe('SubscriptionsService.countByTimezone', () => {
  const serviceFor = (rows: { timezone: string | null; count: string }[]) => {
    const builder = {
      withDeleted: jest.fn().mockReturnThis(),
      innerJoin: jest.fn().mockReturnThis(),
      select: jest.fn().mockReturnThis(),
      addSelect: jest.fn().mockReturnThis(),
      groupBy: jest.fn().mockReturnThis(),
      getRawMany: jest.fn().mockResolvedValue(rows),
    };
    const repository = {
      createQueryBuilder: jest.fn().mockReturnValue(builder),
    } as unknown as Repository<SubscriptionsEntity>;
    return {
      service: new SubscriptionsService(
        repository,
        {} as unknown as SubscribersService,
      ),
      builder,
    };
  };

  it('counts deleted subscriptions too, grouped by timezone', async () => {
    const { service, builder } = serviceFor([
      { timezone: 'Europe/Amsterdam', count: '30' },
      { timezone: 'Europe/Istanbul', count: '5' },
      { timezone: null, count: '7' },
    ]);

    await expect(service.countByTimezone()).resolves.toEqual({
      total: 42,
      timezones: {
        'Europe/Amsterdam': 30,
        'Europe/Istanbul': 5,
        unknown: 7,
      },
    });
    expect(builder.withDeleted).toHaveBeenCalled();
  });

  it('returns zero and no timezones when there are no subscriptions', async () => {
    const { service } = serviceFor([]);

    await expect(service.countByTimezone()).resolves.toEqual({
      total: 0,
      timezones: {},
    });
  });
});
