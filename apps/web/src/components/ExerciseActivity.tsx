import { useMemo, useRef, useState } from "react";
import { EXERCISE_TYPES, type ExerciseRow, type ExerciseType } from "@life/shared";
import { GRID, INK_MUTED, TipBox, useMeasuredWidth, type Tip } from "../lib/finance";
import { TAG_HEX } from "../lib/tags";
import { periodBuckets, type PeriodBucket, type PeriodNav } from "../lib/timeframe";

// The exercise activity widget — "days logged" tile + per-type stacked trend
// chart — shared by the Exercise and Health pages. The caller owns the period
// nav (and renders its PeriodHeader), so Health can drive this and the weight
// chart off the same window.

// Fixed hue per exercise type for the trend chart + legend, drawn from the
// app's tag palette (the established categorical set — see Bank's Tag trend).
// Skips TAG_HEX.blue: too close to sky when the two land side by side.
const TYPE_HEX: Record<ExerciseType, string> = {
  run: TAG_HEX.sky,
  gym: TAG_HEX.violet,
  yoga: TAG_HEX.emerald,
  aerial: TAG_HEX.pink,
  bike: TAG_HEX.red,
  hike: TAG_HEX.amber,
  custom: TAG_HEX.zinc,
};

// Stacked columns, one bar per bucket split by exercise type: one fixed hue
// per type (color follows the entity), integer day-count ticks, cursor
// tooltip per segment, legend below. Types with no days anywhere in the
// window drop out.
function TypeChart({ rows, buckets }: { rows: ExerciseRow[]; buckets: PeriodBucket[] }) {
  const [tip, setTip] = useState<Tip>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const { ref: chartRef, width: measured } = useMeasuredWidth<HTMLDivElement>();

  // Distinct workout days per type per bucket.
  const counts = useMemo(
    () =>
      buckets.map((b) => {
        const inB = rows.filter((r) => r.date >= b.start && r.date <= b.end);
        const m = new Map<ExerciseType, number>();
        for (const t of EXERCISE_TYPES)
          m.set(t, new Set(inB.filter((r) => r.type === t).map((r) => r.date)).size);
        return m;
      }),
    [rows, buckets],
  );
  const series = EXERCISE_TYPES.filter((t) => counts.some((m) => (m.get(t) ?? 0) > 0));

  const W = Math.max(measured, 240);
  const H = 150;
  // Gutters match the Health page's WeightChart so the two plots share an
  // x axis when stacked.
  const PAD_L = 34;
  const PAD_B = 20;
  const PAD_T = 12;
  const plotW = W - PAD_L - 12;
  const plotH = H - PAD_T - PAD_B;
  // Stacked columns, so the scale is the largest bucket's total days.
  const max = Math.max(...counts.map((m) => series.reduce((s, t) => s + (m.get(t) ?? 0), 0)), 0);
  // Even integer top so the half tick is a whole day count.
  const top = Math.max(2 * Math.ceil(max / 2), 2);
  const ticks = [0, top / 2, top];
  const barW = Math.min(24, (plotW / Math.max(buckets.length, 1)) * 0.6);

  function showTip(e: React.PointerEvent, lines: [string, string]) {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top - 6, lines });
  }

  if (series.length === 0) {
    return <div className="mt-1 text-sm text-zinc-500">No workouts in this window.</div>;
  }

  // Bars sit on a linear time scale — each at its bucket's time midpoint —
  // not in evenly divided slots, so a bar lands directly under the same
  // dates on the weight line above it. Clipped edge buckets (month view's
  // partial first/last weeks) just sit nearer the plot edge.
  const noon = (d: string) => new Date(`${d}T12:00:00`).getTime();
  const t0 = noon(buckets[0]!.start);
  const t1 = noon(buckets[buckets.length - 1]!.end);
  const xMid = (b: PeriodBucket) =>
    PAD_L + (t1 > t0 ? ((noon(b.start) + noon(b.end)) / 2 - t0) / (t1 - t0) : 0.5) * plotW;

  return (
    <>
      <div ref={boxRef} className="relative">
        <TipBox tip={tip} />
        <div ref={chartRef}>
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className="mt-2 w-full"
            role="img"
            aria-label="Workout days per type"
          >
            {ticks.map((t) => {
              const y = PAD_T + plotH * (1 - t / top);
              return (
                <g key={t}>
                  <line x1={PAD_L} x2={W - 12} y1={y} y2={y} stroke={GRID} strokeWidth={1} />
                  <text x={PAD_L - 6} y={y + 3.5} textAnchor="end" fontSize={10} fill={INK_MUTED}>
                    {t}
                  </text>
                </g>
              );
            })}
            {buckets.map((b, i) => {
              const cx = xMid(b);
              // Segments stack bottom-up in series (enum) order with a 2px
              // surface gap, so each type keeps a stable position in the bar.
              let yCursor = PAD_T + plotH;
              return (
                <g key={b.key}>
                  {series.map((t) => {
                    const days = counts[i]!.get(t) ?? 0;
                    if (days <= 0) return null;
                    const h = (days / top) * plotH;
                    const yTop = yCursor - h;
                    const seg = (
                      <rect
                        key={t}
                        x={cx - barW / 2}
                        y={yTop}
                        width={barW}
                        height={h}
                        rx={1.5}
                        fill={TYPE_HEX[t]}
                        onPointerMove={(e) =>
                          showTip(e, [`${days} ${days === 1 ? "day" : "days"}`, `${t} · ${b.name}`])
                        }
                        onPointerLeave={() => setTip(null)}
                      />
                    );
                    yCursor = yTop - 2;
                    return seg;
                  })}
                  <text x={cx} y={H - 6} textAnchor="middle" fontSize={10} fill={INK_MUTED}>
                    {b.label}
                  </text>
                </g>
              );
            })}
          </svg>
        </div>
      </div>
      {/* Legend — multi-hue chart, so every series is named. */}
      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
        {series.map((t) => (
          <span key={t} className="flex items-center gap-1.5 capitalize">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: TYPE_HEX[t] }} />
            {t}
          </span>
        ))}
      </div>
    </>
  );
}

// Days-per-type totals over the viewed week / month / year, computed from the
// already-loaded exercises (no extra fetch).
export function ActivityCards({
  rows,
  nav,
  daysTile = true,
  allDates,
}: {
  rows: ExerciseRow[];
  nav: PeriodNav;
  // Health drops the days-logged tile (chart only, full width) and passes
  // allDates = weight + exercise dates so the "all" view's year span covers
  // both series — keeping its x axis identical to the weight chart's.
  daysTile?: boolean;
  allDates?: string[];
}) {
  const daysByType = useMemo(() => {
    const inPeriod = rows.filter((r) => nav.inPeriod(r.date));
    // Distinct days per type, most days first (ties keep the enum's order —
    // sort is stable); types with no entries in the period are omitted.
    return EXERCISE_TYPES.map((t) => ({
      type: t,
      days: new Set(inPeriod.filter((r) => r.type === t).map((r) => r.date)).size,
    }))
      .filter((x) => x.days > 0)
      .sort((a, b) => b.days - a.days);
  }, [rows, nav.inPeriod]);

  const chart = useMemo(
    () => periodBuckets(nav.period, nav.anchor, allDates ?? rows.map((r) => r.date)),
    [rows, allDates, nav.period, nav.anchor],
  );

  const chartCard = (className = "") => (
    <div className={`rounded-xl border border-zinc-800 bg-zinc-900 p-4 ${className}`}>
      <div className="text-xs uppercase tracking-wide text-zinc-500">{chart.title}</div>
      <TypeChart rows={rows} buckets={chart.buckets} />
    </div>
  );

  if (!daysTile) return <section className="mt-3">{chartCard()}</section>;

  return (
    <section className="mt-4 grid grid-cols-3 gap-3">
      {/* One tile for every type's day count (Stat's shell, grid inside). */}
      <div className="rounded-xl border border-zinc-800 bg-zinc-900 p-4">
        <div className="text-xs uppercase tracking-wide text-zinc-500">Days logged</div>
        {daysByType.length === 0 ? (
          <div className="mt-1 text-lg font-semibold text-zinc-100">0</div>
        ) : (
          <ul className="mt-3 space-y-2">
            {daysByType.map((x) => (
              <li key={x.type} className="flex items-center gap-3 text-sm">
                <span className="min-w-0 flex-1 truncate capitalize text-zinc-200">{x.type}</span>
                <span className="shrink-0 text-right tabular-nums text-zinc-100">{x.days}</span>
              </li>
            ))}
          </ul>
        )}
      </div>
      {chartCard("col-span-2")}
    </section>
  );
}
