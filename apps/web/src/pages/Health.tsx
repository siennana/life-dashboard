import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useMemo, useRef, useState } from "react";
import type { WeightRow } from "@life/shared";
import { deleteWeight, getExercises, getWeights, saveWeight } from "../api";
import { ActivityCards } from "../components/ExerciseActivity";
import {
  ACCENT,
  dayLabel,
  GRID,
  INK_MUTED,
  rangeTicks,
  TipBox,
  useMeasuredWidth,
  type Tip,
} from "../lib/finance";
import { localToday as today, PeriodHeader, periodBuckets, usePeriodNav } from "../lib/timeframe";

const lb = (n: number) => `${Number(n.toFixed(1))} lb`;

const fieldClass =
  "rounded-lg border border-zinc-700 bg-zinc-800 px-2 py-1 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none";

// Weight over time as a single-series line (HistoryChart's form, measured
// width like TypeChart). The x domain is the viewed period's full window —
// not the data extent — so the line stays horizontally aligned with the
// activity chart's buckets below it.
function WeightChart({ rows, start, end }: { rows: WeightRow[]; start: string; end: string }) {
  const [tip, setTip] = useState<Tip>(null);
  const [cross, setCross] = useState<number | null>(null);
  const ref = useRef<SVGSVGElement>(null);
  const { ref: boxRef, width: measured } = useMeasuredWidth<HTMLDivElement>();

  const W = Math.max(measured, 240);
  const H = 170;
  const PAD_L = 34;
  const PAD_B = 20;
  const PAD_T = 12;
  const plotW = W - PAD_L - 12;
  const plotH = H - PAD_T - PAD_B;

  if (rows.length === 0) {
    return (
      <div ref={boxRef}>
        <div className="mt-2 text-sm text-zinc-500">No weigh-ins in this window.</div>
      </div>
    );
  }

  const values = rows.map((r) => r.weightLbs);
  const min = Math.min(...values);
  const max = Math.max(...values);
  // At least a ±1 lb band so a flat/single-point series doesn't collapse.
  const pad = Math.max((max - min) * 0.2, 1);
  const lo = min - pad;
  const hi = max + pad;
  const ticks = rangeTicks(lo, hi);

  const t0 = new Date(`${start}T12:00:00`).getTime();
  const t1 = new Date(`${end}T12:00:00`).getTime();
  const x = (d: string) => {
    const t = new Date(`${d}T12:00:00`).getTime();
    return PAD_L + (t1 > t0 ? ((t - t0) / (t1 - t0)) * plotW : plotW / 2);
  };
  const y = (v: number) => PAD_T + plotH * (1 - (v - lo) / (hi - lo));

  const linePath = rows
    .map((p, i) => `${i === 0 ? "M" : "L"} ${x(p.date)} ${y(p.weightLbs)}`)
    .join(" ");
  const last = rows[rows.length - 1]!;

  function onMove(e: React.PointerEvent<SVGSVGElement>) {
    if (!ref.current) return;
    const rect = ref.current.getBoundingClientRect();
    const px = ((e.clientX - rect.left) / rect.width) * W;
    const nearest = rows.reduce((a, b) => (Math.abs(x(b.date) - px) < Math.abs(x(a.date) - px) ? b : a));
    setCross(x(nearest.date));
    setTip({
      x: (x(nearest.date) / W) * rect.width,
      y: (y(nearest.weightLbs) / H) * rect.height,
      lines: [lb(nearest.weightLbs), dayLabel(nearest.date)],
    });
  }

  // x labels mark the window edges (the domain, not the data).
  const xLabels = [
    { date: start, anchor: "start" as const },
    { date: end, anchor: "end" as const },
  ];

  return (
    <div ref={boxRef} className="relative">
      <TipBox tip={tip} />
      <svg
        ref={ref}
        viewBox={`0 0 ${W} ${H}`}
        className="mt-2 w-full"
        role="img"
        aria-label="Weight over time"
        onPointerMove={onMove}
        onPointerLeave={() => {
          setTip(null);
          setCross(null);
        }}
      >
        {ticks.map((t) => (
          <g key={t}>
            <line x1={PAD_L} x2={W - 12} y1={y(t)} y2={y(t)} stroke={GRID} strokeWidth={1} />
            <text x={PAD_L - 6} y={y(t) + 3.5} textAnchor="end" fontSize={10} fill={INK_MUTED}>
              {Number(t.toFixed(1))}
            </text>
          </g>
        ))}
        {xLabels.map((p) => (
          <text
            key={p.anchor}
            x={x(p.date)}
            y={H - 5}
            textAnchor={p.anchor}
            fontSize={10}
            fill={INK_MUTED}
          >
            {dayLabel(p.date)}
          </text>
        ))}
        {cross != null && (
          <line x1={cross} x2={cross} y1={PAD_T} y2={PAD_T + plotH} stroke={INK_MUTED} strokeWidth={1} />
        )}
        <path
          d={linePath}
          fill="none"
          stroke={ACCENT}
          strokeWidth={2}
          strokeLinejoin="round"
          strokeLinecap="round"
        />
        {/* Dots mark the actual weigh-ins (sparse, irregular days); the last
            one gets the 2px surface ring. */}
        {rows.map((p) => (
          <circle key={p.date} cx={x(p.date)} cy={y(p.weightLbs)} r={3} fill={ACCENT} />
        ))}
        <circle cx={x(last.date)} cy={y(last.weightLbs)} r={6} fill="#18181b" />
        <circle cx={x(last.date)} cy={y(last.weightLbs)} r={4} fill={ACCENT} />
      </svg>
    </div>
  );
}

// Entry form + line chart + collapsed per-entry list. Posting an existing
// date overwrites it (that's also how a typo'd value gets fixed); the list's
// x deletes an entry outright.
function WeightCard({
  weights,
  nav,
  allDates,
}: {
  weights: WeightRow[];
  nav: ReturnType<typeof usePeriodNav>;
  // Weight + exercise dates combined — the window must span both series so
  // this chart's x axis matches the activity chart's below it.
  allDates: string[];
}) {
  const queryClient = useQueryClient();
  const [date, setDate] = useState(today());
  const [pounds, setPounds] = useState("");

  const save = useMutation({
    mutationFn: () => saveWeight({ date, weightLbs: Number(pounds) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["weights"] });
      setPounds("");
      setDate(today());
    },
  });
  const del = useMutation({
    mutationFn: (d: string) => deleteWeight(d),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["weights"] }),
  });

  // The chart's x window: the viewed period's bucket span (whole calendar
  // years for "all"), computed from the same dates the activity chart uses,
  // so the two plots cover the identical range.
  const window = useMemo(() => {
    const { buckets } = periodBuckets(nav.period, nav.anchor, allDates);
    return buckets.length > 0
      ? { start: buckets[0]!.start, end: buckets[buckets.length - 1]!.end }
      : null;
  }, [nav.period, nav.anchor, allDates]);

  const inWindow = useMemo(
    () => (window ? weights.filter((w) => w.date >= window.start && w.date <= window.end) : []),
    [weights, window],
  );

  // Change across the window (last − first weigh-in), only once there are two.
  const delta =
    inWindow.length >= 2 ? inWindow[inWindow.length - 1]!.weightLbs - inWindow[0]!.weightLbs : null;

  return (
    <section className="mt-4 rounded-xl border border-zinc-800 bg-zinc-900 p-4">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <div className="text-xs uppercase tracking-wide text-zinc-500">Weight</div>
        {inWindow.length > 0 && (
          <div className="text-sm text-zinc-300">
            {lb(inWindow[inWindow.length - 1]!.weightLbs)}
            {delta != null && (
              <span className="ml-2 text-xs text-zinc-500">
                {delta >= 0 ? "+" : "−"}
                {lb(Math.abs(delta))} this window
              </span>
            )}
          </div>
        )}
        <form
          className="ml-auto flex items-center gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (pounds !== "") save.mutate();
          }}
        >
          <input
            type="date"
            required
            value={date}
            onChange={(e) => setDate(e.target.value)}
            aria-label="Weigh-in date"
            className={fieldClass}
          />
          <input
            type="number"
            min="1"
            step="0.1"
            required
            value={pounds}
            onChange={(e) => setPounds(e.target.value)}
            placeholder="lb"
            aria-label="Weight in pounds"
            className={`${fieldClass} w-20 text-right`}
          />
          <button
            type="submit"
            disabled={save.isPending || pounds === ""}
            className="cursor-pointer rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : "Log"}
          </button>
        </form>
      </div>
      {save.isError && (
        <div className="mt-2 text-sm text-red-400">{(save.error as Error).message}</div>
      )}

      {window ? (
        <WeightChart rows={inWindow} start={window.start} end={window.end} />
      ) : (
        <div className="mt-2 text-sm text-zinc-500">No weigh-ins yet — log your first above.</div>
      )}

      {weights.length > 0 && (
        <details className="mt-3">
          <summary className="cursor-pointer text-xs text-zinc-500 hover:text-zinc-300">
            All entries ({weights.length})
          </summary>
          <ul className="mt-2 max-h-48 divide-y divide-zinc-800/50 overflow-y-auto">
            {[...weights].reverse().map((w) => (
              <li key={w.date} className="flex items-center gap-3 py-1.5 text-sm">
                <span className="text-zinc-400">{dayLabel(w.date)}</span>
                <span className="tabular-nums text-zinc-200">{lb(w.weightLbs)}</span>
                <button
                  type="button"
                  onClick={() => del.mutate(w.date)}
                  disabled={del.isPending}
                  aria-label={`Delete weigh-in on ${w.date}`}
                  className="ml-auto cursor-pointer px-1 text-zinc-600 hover:text-red-400 disabled:cursor-not-allowed"
                >
                  ×
                </button>
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}

export function Health() {
  const exercises = useQuery({ queryKey: ["exercises"], queryFn: getExercises });
  const weightsQuery = useQuery({ queryKey: ["weights"], queryFn: getWeights });
  const nav = usePeriodNav();

  const weights = weightsQuery.data?.weights ?? [];
  const exerciseRows = exercises.data?.exercises ?? [];
  // Both charts derive their window from the same date pool, so their x axes
  // stay identical (matters in the "all" view, where the span is data-driven).
  const allDates = useMemo(
    () => [...weights.map((w) => w.date), ...exerciseRows.map((r) => r.date)],
    [weights, exerciseRows],
  );

  return (
    <div>
      {/* One period switcher drives both charts, so weight reads against the
          same window as the exercise it's being compared to. */}
      <PeriodHeader nav={nav} />
      {weightsQuery.isError && (
        <p className="mt-4 text-red-400">
          Couldn't load weigh-ins — {(weightsQuery.error as Error).message}
        </p>
      )}
      <WeightCard weights={weights} nav={nav} allDates={allDates} />
      {exercises.isError && (
        <p className="mt-4 text-red-400">
          Couldn't load exercises — {(exercises.error as Error).message}
        </p>
      )}
      <ActivityCards rows={exerciseRows} nav={nav} daysTile={false} allDates={allDates} />
    </div>
  );
}
