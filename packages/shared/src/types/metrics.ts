/** Key for subscriptions whose subscriber has no known timezone. */
export const UNKNOWN_TIMEZONE = "unknown";

export interface SubscriberMetrics {
  /** Every subscription row, deleted ones included. */
  total: number;
  /** Subscriptions per subscriber IANA timezone; the counts add up to total. */
  timezones: { [key: string]: number };
}

export interface MetricsResponse {
  subscribers: SubscriberMetrics;
}
