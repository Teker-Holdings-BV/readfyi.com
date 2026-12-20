"use client";

import { useMetrics } from "@readfyi/shared";
import Stats, { type StatItem } from "./Stats";

/** Measured by hand, so they are fixed here rather than read from the API. */
const OPEN_RATE: StatItem = {
  label: "Open rate",
  value: 35.76,
  decimals: 2,
  suffix: "%",
};
const CTR: StatItem = { label: "CTR", value: 4.07, decimals: 2, suffix: "%" };

/** Subscribers from GET /metrics, next to the fixed open rate and CTR. */
const AudienceStats: React.FC = () => {
  const { metrics, isFetching } = useMetrics();
  const total = metrics?.subscribers.total;

  // A failed request or an empty list: leave the count out rather than show 0.
  const showSubscribers = isFetching || !!total;
  const subscribers: StatItem = {
    label: "Subscribers",
    value: isFetching ? undefined : total,
  };

  return (
    <Stats
      items={showSubscribers ? [subscribers, OPEN_RATE, CTR] : [OPEN_RATE, CTR]}
    />
  );
};

export default AudienceStats;
