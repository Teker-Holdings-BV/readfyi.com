import { MetricsController } from './metrics.controller';
import { SubscriptionsService } from 'src/subscriptions/subscriptions.service';

describe('MetricsController', () => {
  it('returns the subscription counts per timezone as subscribers', async () => {
    const subscribers = {
      total: 42,
      timezones: { 'Europe/Amsterdam': 30, unknown: 12 },
    };
    const countByTimezone = jest.fn().mockResolvedValue(subscribers);
    const controller = new MetricsController({
      countByTimezone,
    } as unknown as SubscriptionsService);

    await expect(controller.getMetrics()).resolves.toEqual({ subscribers });
    expect(countByTimezone).toHaveBeenCalled();
  });
});
