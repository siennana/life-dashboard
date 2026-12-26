import { useQuery } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import type { GithubCommit, GithubRepo, WakatimeResponse, WakatimeSlice } from "@life/shared";
import { getContributions, getGithubCommits, getGithubRepos, getWakatime } from "../api";
import { Heatmap } from "../components/Heatmap";
import { ACCENT, INK_MUTED, TipBox, type Tip } from "../lib/finance";
import { TAG_HEX } from "../lib/tags";
import {
  PeriodHeader,
  periodBuckets,
  usePeriodNav,
  type PeriodBucket,
  type PeriodNav,
} from "../lib/timeframe";

// Seconds -> "3h 24m" / "24m" (coding durations).
function fmtDuration(seconds: number) {
  const h = Math.floor(seconds / 3600);
  const m = Math.round((seconds % 3600) / 60);
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

// Projects: the expanded GitHub view. Same generic Heatmap as Home but
// selectable — clicking a day shows that day's commits (with GitHub links) —
// plus per-repo commit counts and coding time. One period switcher (week /
// month / year / all) windows the commit list, the repo bars and the
// coding-time card; the heatmap always shows the trailing year, and clicking
// one of its days narrows the commit list to that day. Private repos the read:user
// token can't read are counted in the heatmap but absent from repo/commit
// detail (see connectors/github.ts).

const localDay = (iso: string) => new Date(iso).toLocaleDateString("en-CA");

const headerDate = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "long",
    month: "short",
    day: "numeric",
  });

const commitTime = (iso: string) =>
  new Date(iso).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });

// Single measure (commits per repo) -> single accent hue, SectorBars form.
// "All" shows each repo's synced past-year count; a narrower window counts
// the synced commits whose local day falls inside it.
function RepoBars({ nav, commits }: { nav: PeriodNav; commits: GithubCommit[] }) {
  const repos = useQuery({ queryKey: ["github-repos"], queryFn: getGithubRepos });
  const all = repos.data?.repos ?? [];
  const list = useMemo((): Pick<GithubRepo, "name" | "url" | "commitsPastYear">[] => {
    if (nav.period === "all") return all;
    const counts = new Map<string, number>();
    for (const c of commits)
      if (nav.inPeriod(localDay(c.ts))) counts.set(c.repo, (counts.get(c.repo) ?? 0) + 1);
    return [...counts.entries()]
      .map(([name, n]) => ({
        name,
        url: all.find((r) => r.name === name)?.url ?? `https://github.com/${name}`,
        commitsPastYear: n,
      }))
      .sort((a, b) => b.commitsPastYear - a.commitsPastYear);
  }, [all, commits, nav.period, nav.inPeriod]);
  const max = Math.max(...list.map((r) => r.commitsPastYear), 1);

  return (
    // Fixed card height shared with the day-commits panel; the list scrolls
    // inside (min-h-0 so the flex child can actually shrink).
    <section className="flex h-80 flex-col rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <div className="flex shrink-0 items-baseline justify-between">
        <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-400">
          Commits by repo
        </h2>
        <span className="text-xs text-zinc-500">
          {nav.period === "all" ? "past year" : nav.label}
        </span>
      </div>
      {repos.isPending && <p className="mt-3 text-zinc-400">Loading…</p>}
      {repos.isError && (
        <p className="mt-3 text-red-400">
          Couldn't load repos — {(repos.error as Error).message}
        </p>
      )}
      <ul className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
        {list.map((r) => (
          <li key={r.name} className="flex items-center gap-3 text-sm">
            <a
              href={r.url}
              target="_blank"
              rel="noreferrer"
              className="w-44 shrink-0 truncate text-zinc-300 hover:text-zinc-100"
              title={r.name}
            >
              {r.name.split("/")[1] ?? r.name}
            </a>
            <span className="relative h-3.5 min-w-0 flex-1">
              <span
                className="absolute inset-y-0 left-0 rounded-r-[4px]"
                style={{ width: `${(r.commitsPastYear / max) * 100}%`, background: ACCENT }}
              />
            </span>
            <span className="w-12 shrink-0 text-right tabular-nums text-zinc-100">
              {r.commitsPastYear}
            </span>
          </li>
        ))}
        {repos.isSuccess && list.length === 0 && (
          <li className="text-sm text-zinc-500">
            {all.length === 0 ? "No repos synced yet." : `No commits in ${nav.label}.`}
          </li>
        )}
      </ul>
    </section>
  );
}

const shortDay = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString(undefined, { month: "short", day: "numeric" });

// Synced commits, newest first: the period window's by default, or a single
// day's when one is picked on the heatmap (`date`; `onClear` returns to the
// window). Window rows lead with the day, single-day rows with just the time.
function CommitList({
  date,
  windowLabel,
  commits,
  onClear,
}: {
  date: string | null;
  windowLabel: string;
  commits: GithubCommit[];
  onClear: () => void;
}) {
  return (
    // Same fixed height as the repo card; the commit list scrolls inside.
    <section className="flex h-80 flex-col rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <div className="flex shrink-0 items-baseline justify-between gap-3">
        <h2 className="truncate text-sm font-medium uppercase tracking-wide text-zinc-400">
          {date ? headerDate(date) : "Commits"}
        </h2>
        <span className="shrink-0 text-xs text-zinc-500">
          {commits.length} commit{commits.length === 1 ? "" : "s"}
          {date ? (
            <button
              type="button"
              onClick={onClear}
              className="ml-2 rounded-md px-1.5 py-0.5 text-zinc-400 hover:bg-zinc-800 hover:text-zinc-100"
            >
              show {windowLabel}
            </button>
          ) : (
            ` · ${windowLabel}`
          )}
        </span>
      </div>
      {commits.length === 0 ? (
        <p className="mt-3 text-sm text-zinc-500">
          {date
            ? "No synced commits this day — contributions can also be PRs, reviews, issues, or commits in repos this token can't read."
            : `No synced commits in ${windowLabel}.`}
        </p>
      ) : (
        <ul className="mt-3 min-h-0 flex-1 space-y-2 overflow-y-auto">
          {commits.map((c) => (
            <li key={c.sha} className="flex items-baseline gap-3 text-sm">
              <span
                className={`${date ? "w-16" : "w-36"} shrink-0 whitespace-nowrap text-xs tabular-nums text-zinc-500`}
              >
                {date ? commitTime(c.ts) : `${shortDay(localDay(c.ts))} ${commitTime(c.ts)}`}
              </span>
              <div className="min-w-0 flex-1">
                <a
                  href={c.url}
                  target="_blank"
                  rel="noreferrer"
                  className="block truncate text-zinc-200 hover:text-zinc-100"
                  title={c.message}
                >
                  {c.message}
                </a>
                <div className="truncate text-xs text-zinc-500">
                  {c.repo.split("/")[1] ?? c.repo}
                  <span className="ml-2 font-mono">{c.sha.slice(0, 7)}</span>
                </div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

// Window breakdown bars (languages or projects) — single measure, one accent.
function WakaBars({ title, slices }: { title: string; slices: WakatimeSlice[] }) {
  const max = Math.max(...slices.map((s) => s.seconds), 1);
  return (
    <div>
      <h3 className="text-xs font-medium uppercase tracking-wide text-zinc-500">{title}</h3>
      <ul className="mt-2 space-y-2">
        {slices.map((s) => (
          <li key={s.name} className="flex items-center gap-3 text-sm">
            <span className="w-28 shrink-0 truncate text-zinc-300" title={s.name}>
              {s.name}
            </span>
            <span className="relative h-3.5 min-w-0 flex-1">
              <span
                className="absolute inset-y-0 left-0 rounded-r-[4px]"
                style={{ width: `${(s.seconds / max) * 100}%`, background: ACCENT }}
              />
            </span>
            <span className="w-20 shrink-0 whitespace-nowrap text-right tabular-nums text-zinc-100">
              {fmtDuration(s.seconds)}
            </span>
          </li>
        ))}
        {slices.length === 0 && <li className="text-sm text-zinc-500">Nothing in this period.</li>}
      </ul>
    </div>
  );
}

type CodingDay = WakatimeResponse["days"][number];

// One column per day, or per sub-bucket of a longer window, split by project.
type CodingBar = {
  key: string;
  label: string;
  name: string;
  seconds: number;
  segments: Map<string, number>; // series name -> seconds
};

// Categorical hues for the stacked coding columns, from the app's tag palette
// (same set and order as the exercise chart; skips blue — too close to sky).
const PROJECT_HEXES = [
  TAG_HEX.sky,
  TAG_HEX.violet,
  TAG_HEX.emerald,
  TAG_HEX.pink,
  TAG_HEX.amber,
  TAG_HEX.red,
];
const OTHER = "Other";

// Series for the stacked columns: the most-coded projects across the whole
// stored series each get a fixed hue (ranked all-time, not per window, so a
// project keeps its color as the period changes); everything else — smaller
// projects and time the stored split doesn't attribute — folds into "Other".
function projectSeries(days: CodingDay[]): Map<string, string> {
  const totals = new Map<string, number>();
  for (const d of days)
    for (const p of d.projects) totals.set(p.name, (totals.get(p.name) ?? 0) + p.seconds);
  const ranked = [...totals.entries()].sort((a, b) => b[1] - a[1]).map(([name]) => name);
  const colors = new Map<string, string>();
  ranked.slice(0, PROJECT_HEXES.length).forEach((name, i) => colors.set(name, PROJECT_HEXES[i]!));
  colors.set(OTHER, TAG_HEX.zinc);
  return colors;
}

// The viewed window as coding-time columns: a week or month shows its days,
// a year its months, "all" its years (the `periodBuckets` split). Days with no
// stored row count as zero.
function codingBars(nav: PeriodNav, days: CodingDay[], series: Map<string, string>): CodingBar[] {
  const bar = (key: string, label: string, name: string, inBar: CodingDay[]): CodingBar => {
    const segments = new Map<string, number>();
    let seconds = 0;
    for (const d of inBar) {
      seconds += d.seconds;
      let named = 0;
      for (const p of d.projects) {
        named += p.seconds;
        const k = series.has(p.name) && p.name !== OTHER ? p.name : OTHER;
        segments.set(k, (segments.get(k) ?? 0) + p.seconds);
      }
      // Time beyond the stored top-8 split.
      if (d.seconds > named) segments.set(OTHER, (segments.get(OTHER) ?? 0) + d.seconds - named);
    }
    return { key, label, name, seconds, segments };
  };
  if (nav.period === "month" && nav.bounds) {
    const byDate = new Map(days.map((d) => [d.date, d]));
    const last = Number(nav.bounds.end.slice(8));
    return Array.from({ length: last }, (_, i) => {
      const date = `${nav.bounds!.start.slice(0, 8)}${String(i + 1).padStart(2, "0")}`;
      const d = byDate.get(date);
      return bar(
        date,
        String(i + 1),
        new Date(`${date}T12:00:00`).toLocaleDateString(undefined, {
          weekday: "short",
          month: "short",
          day: "numeric",
        }),
        d ? [d] : [],
      );
    });
  }
  return periodBuckets(nav.period, nav.anchor, days.map((d) => d.date)).buckets.map((b) =>
    bar(b.key, b.label, b.name, days.filter((d) => d.date >= b.start && d.date <= b.end)),
  );
}

// Coding-time columns stacked by project: one fixed hue per project (color
// follows the entity), segments bottom-up in series order with a surface gap,
// cursor tooltip per segment, legend below. Zero columns get a 2px stub so
// "tracked, nothing coded" stays visible.
function CodingBars({ bars, series }: { bars: CodingBar[]; series: Map<string, string> }) {
  const [tip, setTip] = useState<Tip>(null);
  const boxRef = useRef<HTMLDivElement>(null);
  const W = 640;
  const H = 130;
  const PAD_T = 8;
  const PAD_B = 16;
  const plotH = H - PAD_T - PAD_B;
  // Floor the scale at 1h so a lone 5-minute day doesn't render as a skyline.
  const max = Math.max(...bars.map((d) => d.seconds), 3600);
  const slot = W / bars.length;
  const barW = Math.min(slot - 4, 34);
  // Only the series present in this window, in rank order ("Other" last).
  const shown = [...series.keys()].filter((k) => bars.some((b) => (b.segments.get(k) ?? 0) > 0));

  function showTip(e: React.PointerEvent, lines: [string, string]) {
    const rect = boxRef.current?.getBoundingClientRect();
    if (!rect) return;
    setTip({ x: e.clientX - rect.left, y: e.clientY - rect.top, lines });
  }

  return (
    <>
      <div ref={boxRef} className="relative">
        <TipBox tip={tip} />
        <svg viewBox={`0 0 ${W} ${H}`} className="mt-3 w-full" role="img" aria-label="Coding time by project">
          {bars.map((d, i) => {
            const x = i * slot + (slot - barW) / 2;
            let yCursor = PAD_T + plotH;
            return (
              <g key={d.key}>
                {d.seconds <= 0 && (
                  <rect x={x} y={PAD_T + plotH - 2} width={barW} height={2} rx={1} fill="#3f3f46" />
                )}
                {shown.map((k) => {
                  const secs = d.segments.get(k) ?? 0;
                  if (secs <= 0) return null;
                  const h = (secs / max) * plotH;
                  const yTop = yCursor - h;
                  yCursor = yTop;
                  // 1.5px surface gap between segments, kept inside each
                  // segment's own height so the column total stays to scale.
                  const drawn = Math.max(h - 1.5, 1);
                  return (
                    <rect
                      key={k}
                      x={x}
                      y={yTop + (h - drawn)}
                      width={barW}
                      height={drawn}
                      rx={1.5}
                      fill={series.get(k)}
                      onPointerMove={(e) =>
                        showTip(e, [fmtDuration(secs), `${k} · ${d.name} (${fmtDuration(d.seconds)} total)`])
                      }
                      onPointerLeave={() => setTip(null)}
                    />
                  );
                })}
                <text
                  x={i * slot + slot / 2}
                  y={H - 4}
                  textAnchor="middle"
                  fontSize={9}
                  fill={INK_MUTED}
                >
                  {d.label}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      {/* Legend — multi-hue chart, so every series is named. */}
      {shown.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-zinc-400">
          {shown.map((k) => (
            <span key={k} className="flex items-center gap-1.5">
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: series.get(k) }} />
              {k}
            </span>
          ))}
        </div>
      )}
    </>
  );
}

// Coding time from WakaTime over the viewed window (the DB keeps what the
// free API window forgets): columns + language/project bars. The breakdowns
// are aggregated server-side, so the query is keyed on the window.
function WakatimeCard({ nav }: { nav: PeriodNav }) {
  const waka = useQuery({
    queryKey: ["wakatime", nav.bounds?.start ?? null, nav.bounds?.end ?? null],
    queryFn: () => getWakatime(nav.bounds),
    placeholderData: (prev) => prev, // keep the card steady while stepping periods
  });
  const d = waka.data;
  const series = useMemo(() => projectSeries(d?.days ?? []), [d?.days]);
  const bars = useMemo(
    () => codingBars(nav, d?.days ?? [], series),
    [nav.period, nav.anchor, d?.days, series],
  );
  const total = bars.reduce((a, b) => a + b.seconds, 0);

  return (
    <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
      <div className="flex items-baseline justify-between">
        <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-400">Coding time</h2>
        {d && d.days.length > 0 && (
          <span className="text-xs text-zinc-500">
            {d.todaySeconds != null ? `today ${fmtDuration(d.todaySeconds)} · ` : ""}
            {nav.label} {fmtDuration(total)}
          </span>
        )}
      </div>
      {waka.isPending && <p className="mt-3 text-zinc-400">Loading…</p>}
      {waka.isError && (
        <p className="mt-3 text-red-400">
          Couldn't load WakaTime — {(waka.error as Error).message}
        </p>
      )}
      {d && !d.configured && (
        <p className="mt-3 text-sm text-zinc-400">
          Set <code>WAKATIME_API_KEY</code> in <code>.env</code> to track coding time.
        </p>
      )}
      {d && d.configured && d.days.length === 0 && (
        <p className="mt-3 text-sm text-zinc-400">
          No coding time synced yet — the first sync runs on API boot, then every 5 minutes.
        </p>
      )}
      {d && d.days.length > 0 && (
        <>
          {bars.length > 0 && <CodingBars bars={bars} series={series} />}
          <div className="mt-4 grid gap-6 border-t border-zinc-800 pt-4 sm:grid-cols-2">
            <WakaBars title="Languages" slices={d.languages} />
            <WakaBars title="Projects" slices={d.projects} />
          </div>
        </>
      )}
    </section>
  );
}

export function Projects() {
  const contributions = useQuery({
    queryKey: ["github-contributions"],
    queryFn: getContributions,
  });
  const commits = useQuery({ queryKey: ["github-commits"], queryFn: getGithubCommits });
  // A heatmap day narrows the commit list to that day; null = the period
  // window. Clicking the picked day again, or moving the window, clears it.
  const [selected, setSelected] = useState<string | null>(null);
  const nav = usePeriodNav();
  useEffect(() => setSelected(null), [nav.period, nav.anchor]);

  const days = contributions.data?.days ?? [];
  const total = days.reduce((a, d) => a + d.count, 0);
  const allCommits = commits.data?.commits ?? [];
  const listed = useMemo(
    () =>
      allCommits.filter((c) =>
        selected ? localDay(c.ts) === selected : nav.inPeriod(localDay(c.ts)),
      ),
    [allCommits, selected, nav.inPeriod],
  );

  return (
    <div className="flex flex-col gap-3">
      <h1 className="text-2xl font-semibold">Projects</h1>

      <section className="rounded-xl border border-zinc-800 bg-zinc-900 p-5">
        <div className="flex items-baseline justify-between">
          <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-400">GitHub</h2>
          {days.length > 0 && (
            <span className="text-xs text-zinc-500">
              {total.toLocaleString()} contributions in the last year · click a day for its commits
            </span>
          )}
        </div>
        {contributions.isPending && <p className="mt-3 text-zinc-400">Loading…</p>}
        {contributions.isError && (
          <p className="mt-3 text-red-400">
            Couldn't load contributions — {(contributions.error as Error).message}
          </p>
        )}
        {contributions.data && !contributions.data.configured && (
          <p className="mt-3 text-sm text-zinc-400">
            Set <code>GITHUB_TOKEN</code> in <code>.env</code> to sync your GitHub activity.
          </p>
        )}
        {days.length > 0 && (
          <Heatmap
            days={days.map((d) => ({ date: d.date, value: d.count }))}
            formatValue={(v) => `${v} contribution${v === 1 ? "" : "s"}`}
            selectedDate={selected}
            onSelectDay={(d) => setSelected((cur) => (cur === d ? null : d))}
          />
        )}
      </section>

      {/* Everything below follows the period switcher; the heatmap above
          stays on the trailing year. */}
      <PeriodHeader nav={nav} />
      <div className="grid gap-3 lg:grid-cols-2">
        <CommitList
          date={selected}
          windowLabel={nav.label}
          commits={listed}
          onClear={() => setSelected(null)}
        />
        <RepoBars nav={nav} commits={allCommits} />
      </div>
      <WakatimeCard nav={nav} />
    </div>
  );
}
