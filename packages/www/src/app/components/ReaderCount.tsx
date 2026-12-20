"use client";

import { useMetrics } from "@readfyi/shared";
import { useCountUp } from "../hooks/use-count-up";
import styles from "./ReaderCount.module.css";

const formatter = new Intl.NumberFormat("en-US");

/** "Join 1,234 readers" with the count from GET /metrics. */
const ReaderCount: React.FC = () => {
  const { metrics, isFetching } = useMetrics();
  const target = metrics?.subscribers.total;
  const value = useCountUp(target);

  // A failed request or an empty list reads better as the old wording.
  if (!isFetching && !target) return <>Join other readers</>;

  const finalText = target !== undefined ? formatter.format(target) : "";

  return (
    <span className={styles.root}>
      Join
      {isFetching ? (
        <span className={styles.placeholder} aria-label="Loading reader count" />
      ) : (
        <span
          className={styles.count}
          data-done={value === target}
          // Reserve the final width up front so the line does not grow as it counts.
          style={{ minWidth: `${finalText.length}ch` }}
          aria-label={finalText}
        >
          {formatter.format(value)}
        </span>
      )}
      readers
    </span>
  );
};

export default ReaderCount;
