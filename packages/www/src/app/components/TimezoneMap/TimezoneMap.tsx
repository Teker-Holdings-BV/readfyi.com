"use client";

import { useMetrics } from "@readfyi/shared";
import { geoNaturalEarth1, geoPath, GeoProjection } from "d3-geo";
import { select } from "d3-selection";
import "d3-transition";
import { zoom, ZoomBehavior, zoomIdentity, ZoomTransform } from "d3-zoom";
import type { Feature, FeatureCollection, MultiLineString } from "geojson";
import { useEffect, useMemo, useRef, useState } from "react";
import { feature, mesh } from "topojson-client";
import type { GeometryCollection, Topology } from "topojson-specification";
import styles from "./TimezoneMap.module.css";
import { TIMEZONE_LOCATIONS } from "./timezone-locations";

/** Map size in SVG units; the SVG scales to the column width. */
const WIDTH = 960;
const MAX_ZOOM = 12;
const ZOOM_STEP = 1.6;
const ANTARCTICA = "010";
const TOP_COUNT = 5;

const numberFormat = new Intl.NumberFormat("en-US");
const percentFormat = new Intl.NumberFormat("en-US", {
  style: "percent",
  maximumFractionDigits: 1,
});
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });

interface World {
  countries: Feature[];
  borders: MultiLineString;
  projection: GeoProjection;
  height: number;
}

/** A place on the map: the timezones that share one city, added up. */
interface Spot {
  key: string;
  city: string;
  country: string;
  count: number;
  x: number;
  y: number;
}

/** "America/Argentina/Buenos_Aires" → "Buenos Aires". */
const cityName = (zone: string) =>
  zone.slice(zone.lastIndexOf("/") + 1).replace(/_/g, " ");

const countryName = (code: string) => {
  try {
    return regionNames.of(code) ?? code;
  } catch {
    return code;
  }
};

const prefersReducedMotion = () =>
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Loads the country shapes (about 100 KB) only when the map is shown. */
const useWorld = (): World | undefined => {
  const [world, setWorld] = useState<World>();

  useEffect(() => {
    let cancelled = false;
    import("world-atlas/countries-110m.json").then((module) => {
      if (cancelled) return;
      const topology = (module.default ?? module) as unknown as Topology<{
        countries: GeometryCollection;
      }>;
      const all = feature(topology, topology.objects.countries)
        .features as Feature[];
      // Antarctica has no readers and would take a fifth of the height.
      const countries = all.filter((f) => f.id !== ANTARCTICA);
      const borders = mesh(
        topology,
        topology.objects.countries,
        (a, b) => a !== b,
      ) as MultiLineString;

      const collection: FeatureCollection = {
        type: "FeatureCollection",
        features: countries,
      };
      const projection = geoNaturalEarth1().fitWidth(WIDTH, collection);
      const [[, top], [, bottom]] = geoPath(projection).bounds(collection);
      projection.translate([
        projection.translate()[0],
        projection.translate()[1] - top,
      ]);
      setWorld({
        countries,
        borders,
        projection,
        height: Math.ceil(bottom - top),
      });
    });
    return () => {
      cancelled = true;
    };
  }, []);

  return world;
};

/** Places the counts per timezone on the map; the rest has no location. */
const toSpots = (
  timezones: Record<string, number>,
  projection: GeoProjection,
) => {
  const byPlace = new Map<string, Spot & { topZoneCount: number }>();
  let unplaced = 0;

  for (const [zone, count] of Object.entries(timezones)) {
    const location = TIMEZONE_LOCATIONS[zone];
    const point = location && projection([location[0], location[1]]);
    if (!location || !point) {
      unplaced += count;
      continue;
    }
    // Aliases such as Asia/Calcutta and Asia/Kolkata share one place.
    const key = `${location[0]},${location[1]}`;
    const spot = byPlace.get(key);
    if (!spot) {
      byPlace.set(key, {
        key,
        city: cityName(zone),
        country: countryName(location[2]),
        count,
        x: point[0],
        y: point[1],
        topZoneCount: count,
      });
    } else {
      spot.count += count;
      if (count > spot.topZoneCount) {
        spot.city = cityName(zone);
        spot.topZoneCount = count;
      }
    }
  }

  const spots = [...byPlace.values()].sort((a, b) => a.count - b.count);
  return { spots, unplaced };
};

const Skeleton: React.FC = () => (
  <div className={styles.root}>
    <div
      className={`${styles.frame} ${styles.skeleton}`}
      style={{ aspectRatio: `${WIDTH} / 470` }}
      aria-label="Loading the reader map"
    />
  </div>
);

/** World map of where readers are, as a heatmap of their timezones. */
const TimezoneMap: React.FC = () => {
  const { metrics, isFetching } = useMetrics();
  const world = useWorld();

  if (isFetching || (metrics && !world)) return <Skeleton />;
  // Nothing to show: leave the page as it was.
  if (!metrics || !world || metrics.subscribers.total === 0) return null;

  return (
    <HeatMap
      world={world}
      timezones={metrics.subscribers.timezones}
      total={metrics.subscribers.total}
    />
  );
};

const HeatMap: React.FC<{
  world: World;
  timezones: Record<string, number>;
  total: number;
}> = ({ world, timezones, total }) => {
  const { countries, borders, projection, height } = world;
  const svgRef = useRef<SVGSVGElement>(null);
  const frameRef = useRef<HTMLDivElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown>>(null);
  const [transform, setTransform] = useState<ZoomTransform>(zoomIdentity);
  const [active, setActive] = useState<string>();
  // Screen pixels per SVG unit, to place the tooltip over the SVG.
  const [pixelScale, setPixelScale] = useState(1);

  const path = useMemo(() => geoPath(projection), [projection]);
  const countryPaths = useMemo(
    () => countries.map((c, i) => ({ key: String(c.id ?? i), d: path(c) })),
    [countries, path],
  );
  const borderPath = useMemo(() => path(borders), [borders, path]);
  const outline = useMemo(() => path({ type: "Sphere" }), [path]);

  const { spots, unplaced } = useMemo(
    () => toSpots(timezones, projection),
    [timezones, projection],
  );
  const max = spots.length ? spots[spots.length - 1].count : 1;
  // Shares are of the readers on the map: most older signups have no
  // timezone, and counting them would make every place look tiny.
  const placed = total - unplaced;
  const top = useMemo(() => [...spots].reverse().slice(0, TOP_COUNT), [spots]);

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return;
    const behavior = zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, MAX_ZOOM])
      .translateExtent([
        [0, 0],
        [WIDTH, height],
      ])
      // A plain scroll wheel keeps scrolling the page; Ctrl/⌘ + scroll and
      // trackpad pinches (which browsers send as Ctrl + wheel) zoom the map.
      .filter((event: MouseEvent | WheelEvent | TouchEvent) =>
        event.type === "wheel"
          ? event.ctrlKey || (event as WheelEvent).metaKey
          : !(event as MouseEvent).button,
      )
      .on("zoom", (event) => setTransform(event.transform));
    zoomRef.current = behavior;
    select(svg).call(behavior);
    return () => {
      select(svg).on(".zoom", null);
    };
  }, [height]);

  useEffect(() => {
    const frame = frameRef.current;
    if (!frame) return;
    const observer = new ResizeObserver(([entry]) =>
      setPixelScale(entry.contentRect.width / WIDTH),
    );
    observer.observe(frame);
    return () => observer.disconnect();
  }, []);

  const zoomBy = (factor: number | null) => {
    const svg = svgRef.current;
    const behavior = zoomRef.current;
    if (!svg || !behavior) return;
    const selection = select(svg)
      .transition()
      .duration(prefersReducedMotion() ? 0 : 300);
    if (factor === null) behavior.transform(selection, zoomIdentity);
    else behavior.scaleBy(selection, factor);
  };

  const k = transform.k;
  const activeSpot = spots.find((s) => s.key === active);
  const tooltip = activeSpot && (() => {
    const [x, y] = transform.apply([activeSpot.x, activeSpot.y]);
    const left = x * pixelScale;
    const width = WIDTH * pixelScale;
    const topPx = y * pixelScale;
    // Keep the tooltip inside the map near its edges.
    const shift = left < 90 ? "0%" : left > width - 90 ? "-100%" : "-50%";
    const below = topPx < 90;
    return (
      <div
        className={styles.tooltip}
        style={{
          left,
          top: topPx,
          transform: below
            ? `translate(${shift}, 12px)`
            : `translate(${shift}, calc(-100% - 12px))`,
        }}
        role="status"
      >
        <strong>{activeSpot.city}</strong>
        <span className={styles.tooltipCountry}>{activeSpot.country}</span>
        <span>
          {numberFormat.format(activeSpot.count)} readers ·{" "}
          {percentFormat.format(activeSpot.count / placed)}
        </span>
      </div>
    );
  })();

  return (
    <figure className={styles.root}>
      <div className={styles.frame} ref={frameRef}>
        <svg
          ref={svgRef}
          className={styles.map}
          viewBox={`0 0 ${WIDTH} ${height}`}
          role="img"
          aria-label={`World map of our ${numberFormat.format(total)} readers by timezone`}
          onPointerLeave={() => setActive(undefined)}
        >
          <defs>
            <radialGradient id="timezone-heat">
              <stop offset="0%" stopColor="#fffde7" stopOpacity={1} />
              <stop offset="25%" stopColor="#ffeb3b" stopOpacity={0.85} />
              <stop offset="60%" stopColor="#ff9800" stopOpacity={0.3} />
              <stop offset="100%" stopColor="#ff5722" stopOpacity={0} />
            </radialGradient>
          </defs>
          {/* Catches drags on the ocean too. */}
          <rect width={WIDTH} height={height} fill="transparent" />
          <g transform={transform.toString()}>
            <path d={outline ?? undefined} className={styles.sphere} />
            <g className={styles.countries}>
              {countryPaths.map((c) => (
                <path key={c.key} d={c.d ?? undefined} />
              ))}
            </g>
            <path d={borderPath ?? undefined} className={styles.borders} />
            <g className={styles.heat}>
              {spots.map((spot) => {
                const share = Math.sqrt(spot.count / max);
                return (
                  <circle
                    key={spot.key}
                    cx={spot.x}
                    cy={spot.y}
                    // Same size on screen at any zoom, so close cities
                    // come apart as you zoom in.
                    r={(10 + 26 * share) / k}
                    fill="url(#timezone-heat)"
                    opacity={0.3 + 0.7 * share}
                  />
                );
              })}
            </g>
            <g>
              {spots.map((spot) => (
                <g key={spot.key}>
                  <circle
                    cx={spot.x}
                    cy={spot.y}
                    r={(spot.key === active ? 3.5 : 2) / k}
                    className={styles.dot}
                    data-active={spot.key === active}
                  />
                  <circle
                    cx={spot.x}
                    cy={spot.y}
                    r={9 / k}
                    className={styles.hit}
                    tabIndex={0}
                    aria-label={`${spot.city}, ${spot.country}: ${numberFormat.format(spot.count)} readers`}
                    onPointerEnter={() => setActive(spot.key)}
                    onFocus={() => setActive(spot.key)}
                    onBlur={() => setActive(undefined)}
                  />
                </g>
              ))}
            </g>
          </g>
        </svg>
        {tooltip}
        <div className={styles.controls}>
          <button
            type="button"
            data-variant="outlined"
            aria-label="Zoom in"
            disabled={k >= MAX_ZOOM}
            onClick={() => zoomBy(ZOOM_STEP)}
          >
            +
          </button>
          <button
            type="button"
            data-variant="outlined"
            aria-label="Zoom out"
            disabled={k <= 1}
            onClick={() => zoomBy(1 / ZOOM_STEP)}
          >
            −
          </button>
          <button
            type="button"
            data-variant="outlined"
            aria-label="Reset zoom"
            disabled={k === 1 && transform.x === 0 && transform.y === 0}
            onClick={() => zoomBy(null)}
          >
            ⟲
          </button>
        </div>
      </div>

      <figcaption className={styles.caption}>
        <div className={styles.legend}>
          <span>Fewer</span>
          <span className={styles.legendBar} aria-hidden />
          <span>More readers</span>
        </div>
        <span>Drag to move · pinch, double-click or Ctrl/⌘ + scroll to zoom</span>
      </figcaption>

      {/* <ol
        className={styles.top}
        aria-label="Share of readers with a known timezone, top places"
      >
        {top.map((spot) => (
          <li key={spot.key}>
            <span className={styles.topName}>
              {spot.city}
              <span className={styles.topCountry}>{spot.country}</span>
            </span>
            <span className={styles.topBar}>
              <span style={{ width: `${(spot.count / max) * 100}%` }} />
            </span>
            <span className={styles.topShare}>
              {percentFormat.format(spot.count / placed)}
            </span>
          </li>
        ))}
      </ol> */}
      {unplaced > 0 && (
        <p className={styles.note}>
          {numberFormat.format(unplaced)} of{" "}
          {numberFormat.format(total)} readers have no known timezone and
          aren&apos;t on the map.
        </p>
      )}
    </figure>
  );
};

export default TimezoneMap;
