"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { useCountUp } from "../../hooks/use-count-up";
import styles from "./Stats.module.css";

export interface StatItem {
  label: string;
  /** Undefined while the value is still loading: a placeholder is shown. */
  value: number | undefined;
  decimals?: number;
  suffix?: string;
}

/** True once the element has scrolled into view. Never goes back to false. */
const useInViewOnce = (ref: React.RefObject<HTMLElement | null>) => {
  const [inView, setInView] = useState(false);

  useEffect(() => {
    const element = ref.current;
    if (!element) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { threshold: 0.5 },
    );
    observer.observe(element);

    return () => observer.disconnect();
  }, [ref]);

  return inView;
};

const Stat: React.FC<{ item: StatItem }> = ({ item }) => {
  const { label, value: target, decimals = 0, suffix = "" } = item;
  const ref = useRef<HTMLDivElement>(null);
  const inView = useInViewOnce(ref);
  const value = useCountUp(target, { decimals, enabled: inView });

  const formatter = useMemo(
    () =>
      new Intl.NumberFormat("en-US", {
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }),
    [decimals],
  );
  if (target === undefined) {
    return (
      <div ref={ref} className={styles.stat}>
        <dt className={styles.label}>{label}</dt>
        <dd>
          <span className={styles.placeholder} aria-label={`Loading ${label}`} />
        </dd>
      </div>
    );
  }

  const finalText = formatter.format(target) + suffix;
  const currentText = formatter.format(value) + suffix;

  return (
    <div ref={ref} className={styles.stat}>
      <dt className={styles.label}>{label}</dt>
      <dd>
        <span
          className={styles.value}
          aria-hidden="true"
          data-done={value === target}
        >
          {/* The ghost holds the final width, so the number does not grow as it counts. */}
          <span className={styles.ghost}>{finalText}</span>
          <span className={styles.live}>{currentText}</span>
        </span>
        <span className={styles.srOnly}>{finalText}</span>
      </dd>
    </div>
  );
};

/** Big count-up numbers with a small label each. Counts once, when in view. */
const Stats: React.FC<{ items: StatItem[] }> = ({ items }) => (
  <dl className={styles.root}>
    {items.map((item) => (
      <Stat key={item.label} item={item} />
    ))}
  </dl>
);

export default Stats;
