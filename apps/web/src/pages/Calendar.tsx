import { useEffect, useMemo, useRef, useState } from "react";
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  getCalendarLastUpdated,
  getCashflow,
  getGayness,
  getMoon,
  getGithubCommits,
  getLoggedDays,
  getWeather,
  togglePeriodDay,
} from "../api";
import { useTags } from "../lib/tags";
import type { CashflowDay, GaynessDay, MoonDay, Tag } from "@life/shared";
import { DayChips, dateKey, useDayData, WEEKDAYS } from "../lib/calendar";
import {
  BloodDropIcon,
  ChevronRightIcon,
  CodeIcon,
  ExerciseIcon,
  FunnelIcon,
  PencilIcon,
} from "../components/icons";
import { useEventTagMenu } from "../components/EventTagMenu";
import { GayRainbow } from "../components/GayRainbow";
import { MoonGlyph } from "../components/MoonGlyph";
import { useEventEditor } from "../components/EventEditor";
import { quietBtnClass } from "../lib/controls";
import { weatherEmoji } from "../lib/weather";
import { usePeriodDays } from "../lib/period";
import { useIsMobile } from "../lib/useIsMobile";
import { DayForm } from "../components/DayForm";
import { DayLog } from "../components/DayLog";
import { WeekSchedule } from "../components/WeekSchedule";
import { JournalSearch } from "../components/JournalSearch";

const MONTHS = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

// One cell of the 6x7 grid; `inMonth` is false for the dimmed lead-in/lead-out
// days of the previous/next month.
type Cell = { year: number; month: number; day: number; inMonth: boolean };

function buildGrid(year: number, month: number): Cell[] {
  // Monday-start week: shift JS's Sunday-first getDay() (Sun=0) so Mon=0.
  const firstDow = (new Date(year, month, 1).getDay() + 6) % 7;
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const daysInPrev = new Date(year, month, 0).getDate();
  const cells: Cell[] = [];
  for (let i = 0; i < 42; i++) {
    const offset = i - firstDow + 1;
    if (offset < 1) {
      const d = new Date(year, month - 1, daysInPrev + offset);
      cells.push({ year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), inMonth: false });
    } else if (offset > daysInMonth) {
      const d = new Date(year, month + 1, offset - daysInMonth);
      cells.push({ year: d.getFullYear(), month: d.getMonth(), day: d.getDate(), inMonth: false });
    } else {
      cells.push({ year, month, day: offset, inMonth: true });
    }
  }
  return cells;
}

const cellKey = (c: Cell) => dateKey(c.year, c.month, c.day);

// Hover tooltip for a day-number circle: "9 September 2026".
const dayTitle = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return `${d} ${MONTHS[m - 1]} ${y}`;
};

// Full weekday name for an expanded day's header ("Monday").
const weekdayName = (key: string) => {
  const [y, m, d] = key.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString(undefined, { weekday: "long" });
};
const weekdayLabelClass = "text-xs font-medium text-zinc-400";

// Gay-view cell tooltip: the label plus the receipts ("+1 homebody", ...).
const gayTitle = (g: GaynessDay) =>
  [g.label, ...g.breakdown.map((b) => `${b.points > 0 ? "+" : ""}${b.points} ${b.rule}`)].join("\n");

// Moon-view cell tooltip: phase name + how much of the disc is lit.
const moonTitle = (m: MoonDay) => `${m.label}\n${Math.round(m.illumination * 100)}% illuminated`;

// True when a click landed on an interactive control, so container-level
// "click empty space to collapse" handlers leave it alone.
const isControlClick = (e: React.MouseEvent) =>
  (e.target as HTMLElement).closest("input, textarea, button, select, a") !== null;

// Controls share Bank's quiet-button style (quietBtnClass). Month/year are
// native <select>s styled to match — the current value reads as the label,
// and field-sizing trims each to its selected option so the row stays evenly
// spaced (unsupported browsers just get slack after short month names).
const selectClass =
  "field-sizing-content appearance-none rounded-md bg-transparent px-2 py-1 text-sm font-medium text-zinc-100 hover:bg-zinc-800 focus:outline-none";
const arrowClass = quietBtnClass;
const todayClass = `${quietBtnClass} text-sm`;

// Left gutter (px) reserved for hour labels; the week-scan header/schedule/log
// bands all offset by it so their day columns line up.
const SCAN_GUTTER = 30;

// Circle style for a day number: green = today, dimmed outside the current
// month. `small` for the compressed rows of collapsed weeks.
function dayNumClass(opts: { isToday: boolean; inMonth: boolean; small: boolean }) {
  const size = opts.small ? "h-4 w-4 text-[10px]" : "h-6 w-6 text-xs";
  const color = opts.isToday
    ? "bg-emerald-600 font-semibold text-white"
    : opts.inMonth
      ? "text-zinc-300"
      : "text-zinc-600";
  // Animate width/height/font-size so the circle eases between full and small
  // as its week row expands/compresses (matches the row's flex-grow easing).
  return `inline-flex shrink-0 items-center justify-center rounded-full transition-all duration-300 ${size} ${color}`;
}

// Shared size for the datalet marks (period droplet, workout figure, code
// brackets, log pencil).
const MARK_SIZE = "h-3.5 w-3.5";
const dropletClass = `${MARK_SIZE} shrink-0 text-red-500`;
const exerciseClass = `${MARK_SIZE} shrink-0 text-blue-400`;
const codeClass = `${MARK_SIZE} shrink-0 text-emerald-400`;
// The pencil's art fills its viewBox corner-to-corner, so at MARK_SIZE it
// reads taller than the other marks — one notch smaller evens them out.
const pencilClass = "h-3 w-3 shrink-0 text-amber-400";

type DataletFlags = { period: boolean; exercise: boolean; commits: boolean; logged: boolean };

// One datalet mark with its hover tooltip. The `title` attribute doesn't
// produce a native tooltip on <svg> elements, so a wrapping span carries it.
function Mark({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <span title={title} className="flex shrink-0 items-center">
      {children}
    </span>
  );
}

// The four datalet marks in their fixed order (droplet, exercise figure, code
// brackets, pencil), each with a tooltip naming what it means.
function DataletMarks({ period, exercise, commits, logged }: DataletFlags) {
  return (
    <>
      {period && (
        <Mark title="Period day">
          <BloodDropIcon className={dropletClass} />
        </Mark>
      )}
      {exercise && (
        <Mark title="Exercise logged">
          <ExerciseIcon className={exerciseClass} />
        </Mark>
      )}
      {commits && (
        <Mark title="GitHub commits">
          <CodeIcon className={codeClass} />
        </Mark>
      )}
      {logged && (
        <Mark title="Day logged">
          <PencilIcon className={pencilClass} />
        </Mark>
      )}
    </>
  );
}

// The datalet marks grouped at a cell's bottom-left corner. Parent cell must
// be `relative`. Renders nothing when all are off — compressed/squeezed cells
// pass false for all so no marks show, matching how the weather/cashflow
// badges disappear there. The span keeps pointer events (needed for the
// tooltips); clicks on it still bubble to the cell button.
function CornerMarks({ period, exercise, commits, logged }: DataletFlags) {
  if (!period && !exercise && !commits && !logged) return null;
  return (
    <span className="absolute bottom-0.5 left-0.5 flex items-center gap-0.5">
      <DataletMarks period={period} exercise={exercise} commits={commits} logged={logged} />
    </span>
  );
}

// The same datalet marks rendered inline — for the expanded-day header, where
// they group next to the weather/cashflow badges instead of in a corner.
function DataletBadges(flags: DataletFlags) {
  return <DataletMarks {...flags} />;
}

// Checkbox that supports a visual indeterminate state (native `indeterminate`
// is a DOM property, not an attribute/prop, so it needs a ref + effect) — used
// for the CalDAV parent row when only some of its calendars are shown.
function TriCheckbox({
  label,
  checked,
  indeterminate = false,
  onChange,
  small = false,
  icon,
}: {
  label: string;
  checked: boolean;
  indeterminate?: boolean;
  onChange: () => void;
  small?: boolean;
  // The row's calendar mark, shown left of the label (Datalet rows) so the
  // toggle is matched to the glyph it controls.
  icon?: React.ReactNode;
}) {
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate;
  }, [indeterminate]);
  return (
    <label className="flex cursor-pointer items-center gap-2 rounded px-1 py-1 hover:bg-zinc-700/50">
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        className="h-3.5 w-3.5 shrink-0 cursor-pointer rounded border-zinc-600 bg-zinc-800 text-blue-500 focus:ring-0 focus:ring-offset-0"
      />
      {icon && (
        <span className="flex w-4 shrink-0 items-center justify-center">{icon}</span>
      )}
      <span className={`truncate text-zinc-200 ${small ? "text-xs" : "text-sm"}`}>{label}</span>
    </label>
  );
}

// A collapsible tag checklist for the filter dropdown: a tri-state "Tags"
// parent row (mirroring the CalDAV row) with a rotating chevron at its right
// edge; the per-tag checkboxes only render while expanded. Shared by the
// Events section (hide tagged events) and the Cashflow section (exclude
// tagged merchants from the day sums) — same UI, different semantics.
function CollapsibleTagChecklist({
  tags,
  hidden,
  open,
  onToggleOpen,
  onToggleAll,
  onToggleTag,
}: {
  tags: Tag[];
  hidden: Set<number>;
  open: boolean;
  onToggleOpen: () => void;
  onToggleAll: () => void;
  onToggleTag: (id: number) => void;
}) {
  if (tags.length === 0) return null;
  return (
    <>
      <div className="flex items-center gap-0.5">
        <div className="min-w-0 flex-1">
          <TriCheckbox
            label="Tags"
            checked={hidden.size === 0}
            indeterminate={hidden.size > 0 && hidden.size < tags.length}
            onChange={onToggleAll}
          />
        </div>
        <button
          type="button"
          onClick={onToggleOpen}
          aria-label={open ? "Collapse tags" : "Expand tags"}
          aria-expanded={open}
          className="flex h-5 w-5 shrink-0 items-center justify-center rounded text-zinc-500 hover:bg-zinc-700/50 hover:text-zinc-300"
        >
          <ChevronRightIcon
            className={`h-3 w-3 transition-transform duration-150 ${open ? "rotate-90" : ""}`}
          />
        </button>
      </div>
      {open && (
        <div className="ml-2 space-y-0.5 border-l border-zinc-700/60 pl-2">
          {tags.map((tag) => (
            <TriCheckbox
              key={tag.id}
              label={`#${tag.name}`}
              small
              checked={!hidden.has(tag.id)}
              onChange={() => onToggleTag(tag.id)}
            />
          ))}
        </div>
      )}
    </>
  );
}

// One unified border around the whole drag range: every selected cell draws
// the top/bottom edges and the two ends add their outer edge — inset shadows,
// so the cells' real borders and layout don't shift while dragging.
const DRAG_EDGE = "rgb(59 130 246 / 0.8)"; // blue-500
function dragSelShadow(isFirst: boolean, isLast: boolean) {
  const edges = [`inset 0 2px 0 0 ${DRAG_EDGE}`, `inset 0 -2px 0 0 ${DRAG_EDGE}`];
  if (isFirst) edges.push(`inset 2px 0 0 0 ${DRAG_EDGE}`);
  if (isLast) edges.push(`inset -2px 0 0 0 ${DRAG_EDGE}`);
  return edges.join(", ");
}

// Compact net-cashflow chip: "-$55" (money out, red) / "+$1,200" (money in,
// green), rounded to whole dollars to stay narrow in a cell. A covered day with
// no movement shows a grey "$0". `covered` is false outside the Plaid history
// window (before the first transaction, or in the future) — those render
// nothing rather than a misleading $0.
function CashflowBadge({ day, covered }: { day: CashflowDay | undefined; covered: boolean }) {
  if (!covered) return null;
  const net = day?.net ?? 0;
  const label = net === 0 ? "$0" : `${net < 0 ? "-" : "+"}$${Math.abs(Math.round(net)).toLocaleString()}`;
  const color = net < 0 ? "text-red-400" : net > 0 ? "text-emerald-400" : "text-zinc-500";
  const parts = [
    day && day.spend > 0 ? `Spent $${Math.round(day.spend).toLocaleString()}` : null,
    day && day.income > 0 ? `Income $${Math.round(day.income).toLocaleString()}` : null,
    day && day.recurring > 0
      ? `$${Math.round(day.recurring).toLocaleString()} recurring excluded`
      : null,
  ].filter(Boolean);
  const title = parts.length > 0 ? parts.join(" · ") : "No transactions";
  return (
    <span title={title} className={`shrink-0 text-[11px] tabular-nums ${color}`}>
      {label}
    </span>
  );
}

// Plain-text head of a day's log, filling whatever vertical space the cell's
// chips leave and ellipsizing at the last line that fully fits. CSS line-clamp
// needs a fixed line count, so measure the box (ResizeObserver — cell heights
// animate during week expansion) and derive the count from its line-height.
function LogPreview({ text }: { text: string }) {
  const boxRef = useRef<HTMLSpanElement>(null);
  const [lines, setLines] = useState(2);
  useEffect(() => {
    const box = boxRef.current;
    if (!box) return;
    const update = () => {
      const cs = getComputedStyle(box);
      const lineHeight = parseFloat(cs.lineHeight) || 14;
      const avail =
        box.clientHeight - (parseFloat(cs.paddingTop) || 0) - (parseFloat(cs.paddingBottom) || 0);
      setLines(Math.max(1, Math.floor(avail / lineHeight)));
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(box);
    return () => ro.disconnect();
  }, []);
  return (
    // pb clears the corner datalet marks; overflow-hidden backstops the cut
    // when not even one line fits.
    <span
      ref={boxRef}
      className="mt-0.5 block min-h-0 flex-1 overflow-hidden pb-3.5 text-[10px] leading-snug text-zinc-500"
    >
      <span
        className="overflow-hidden"
        style={{ display: "-webkit-box", WebkitBoxOrient: "vertical", WebkitLineClamp: lines }}
      >
        {text}
      </span>
    </span>
  );
}

// The filter dropdown's choices, persisted per machine so they survive
// navigating away (the page unmounts) and reloads. Sets serialize as arrays;
// stale entries (deleted tags, renamed calendars) are harmless — they simply
// stop matching anything.
const CALENDAR_FILTERS_KEY = "calendar.filters";

type StoredCalendarFilters = {
  showExercise: boolean;
  showExerciseMark: boolean;
  showCommitsMark: boolean;
  showLoggedMark: boolean;
  showCashflow: boolean;
  showHealth: boolean;
  showWeather: boolean;
  includeRecurring: boolean;
  hiddenCalendars: string[];
  excludedTags: number[];
  hiddenEventTags: number[];
  // Whether the two collapsible tag checklists are expanded.
  eventTagsOpen: boolean;
  cashflowTagsOpen: boolean;
  // Gay view: cells show only the day number + the gayness rainbow/label.
  gayView: boolean;
  // Moon view: cells show only the day number + the moon's phase.
  moonView: boolean;
};

function readStoredFilters(): Partial<StoredCalendarFilters> {
  try {
    const raw = JSON.parse(localStorage.getItem(CALENDAR_FILTERS_KEY) ?? "{}") as unknown;
    return raw != null && typeof raw === "object" ? (raw as Partial<StoredCalendarFilters>) : {};
  } catch {
    return {};
  }
}

export function CalendarPage() {
  const now = new Date();
  const isMobile = useIsMobile();
  const [year, setYear] = useState(now.getFullYear());
  const [month, setMonth] = useState(now.getMonth());
  // The expanded week row; that row grows, the others compress.
  const [expandedWeek, setExpandedWeek] = useState<number | null>(null);
  // Contiguous drag-selected days within the expanded week. The scan view
  // shows exactly these days; the row's other cells squeeze aside.
  const [selection, setSelection] = useState<string[] | null>(null);
  // A single fully-open day (DayForm); may sit on top of a selection.
  const [expandedDay, setExpandedDay] = useState<string | null>(null);
  // How the day was opened, so collapsing knows how far back to go:
  // "selection" → return to the selected-days scan; "month" → all the way out.
  const [dayExpandedFrom, setDayExpandedFrom] = useState<"selection" | "month" | null>(null);
  // Live drag range (cell highlighting only; day indices within one week).
  const [dragSel, setDragSel] = useState<{ week: number; a: number; b: number } | null>(null);
  const dragRef = useRef<object | null>(null);
  // Desktop grid container, for collapsing the expansion on outside clicks.
  const gridRef = useRef<HTMLDivElement | null>(null);
  // Set while the click that trails a finished drag fires, so it doesn't also
  // open a day on top of the selection the drag just made.
  const suppressClickRef = useRef(false);

  function openDaySingle(wi: number, key: string) {
    setExpandedWeek(wi);
    setSelection(null);
    setExpandedDay(key);
    setDayExpandedFrom("month");
  }

  function openDayInSelection(wi: number, key: string) {
    setExpandedWeek(wi);
    setExpandedDay(key);
    setDayExpandedFrom("selection");
  }

  // Collapse the open day: back to its selection scan if it came from one,
  // else all the way back to the month grid. Called on any click inside an
  // expanded day that isn't on a control (input/button/etc.).
  function collapseExpandedDay() {
    if (dayExpandedFrom !== "selection") {
      setExpandedWeek(null);
      setSelection(null);
    }
    setExpandedDay(null);
    setDayExpandedFrom(null);
  }

  // Fully reset expansion (used when the visible month changes).
  function collapseAll() {
    setExpandedWeek(null);
    setSelection(null);
    setExpandedDay(null);
    setDayExpandedFrom(null);
  }

  const { byDay, eventsByDay, exercises, calEvents } = useDayData();
  const weather = useQuery({ queryKey: ["weather"], queryFn: () => getWeather() });
  const lastUpdated = useQuery({
    queryKey: ["calendar-last-updated"],
    queryFn: getCalendarLastUpdated,
  });
  const { periodDays } = usePeriodDays();
  const lastSavedText = lastUpdated.data?.updatedAt
    ? new Date(lastUpdated.data.updatedAt).toLocaleString(undefined, {
        month: "short",
        day: "numeric",
        hour: "numeric",
        minute: "2-digit",
      })
    : null;

  // What's shown on the calendar: Events (exercise, CalDAV — the latter as
  // a set of *excluded* calendar names, so newly-synced calendars default to
  // visible) and Data (cashflow/health/weather badges). All on by default;
  // choices persist in localStorage (per machine) — there's no save button,
  // the effect below writes on every change and unmount resets nothing.
  const [stored] = useState(readStoredFilters);
  const [showExercise, setShowExercise] = useState(stored.showExercise ?? true);
  const [hiddenCalendars, setHiddenCalendars] = useState<Set<string>>(
    new Set(stored.hiddenCalendars ?? []),
  );
  const [showCashflow, setShowCashflow] = useState(stored.showCashflow ?? true);
  const [showHealth, setShowHealth] = useState(stored.showHealth ?? true);
  const [showWeather, setShowWeather] = useState(stored.showWeather ?? true);
  // Cashflow section: whether confirmed recurring charges (rent, subscriptions)
  // count in the day chips. Off by default — the calendar view is for
  // discretionary spend, not the monthly Netflix charge.
  const [includeRecurring, setIncludeRecurring] = useState(stored.includeRecurring ?? false);
  // Tags excluded from the cashflow sums (their merchants' transactions are
  // dropped server-side — ?excludeTags on the cashflow endpoint — so a
  // merchant carrying two excluded tags isn't subtracted twice).
  const [excludedTags, setExcludedTags] = useState<Set<number>>(
    new Set(stored.excludedTags ?? []),
  );
  // Events section: events carrying any of these tags are hidden from chips,
  // dots, and the schedule (client-side — events already carry their tags).
  const [hiddenEventTags, setHiddenEventTags] = useState<Set<number>>(
    new Set(stored.hiddenEventTags ?? []),
  );
  // The two tag checklists collapse (chevron) so a long tag list doesn't
  // swallow the dropdown; open state persists with the rest of the filters.
  const [eventTagsOpen, setEventTagsOpen] = useState(stored.eventTagsOpen ?? false);
  const [cashflowTagsOpen, setCashflowTagsOpen] = useState(stored.cashflowTagsOpen ?? false);
  // Gay view replaces every cell's content with the day's gayness rating —
  // no other data, per spec. Its own toggle button, not a filter checkbox.
  const [gayView, setGayView] = useState(stored.gayView ?? false);
  // Moon view is the same kind of cells-only view (each day's moon phase);
  // the two are mutually exclusive.
  const [moonView, setMoonView] = useState((stored.moonView ?? false) && !stored.gayView);
  const cellsOnly = gayView || moonView;
  const tagsQuery = useTags();
  const tagList = tagsQuery.data?.tags ?? [];

  const toggleInSet = (set: (fn: (prev: Set<number>) => Set<number>) => void, id: number) =>
    set((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const toggleExcludedTag = (id: number) => toggleInSet(setExcludedTags, id);
  const toggleHiddenEventTag = (id: number) => toggleInSet(setHiddenEventTags, id);

  // Keyed on the exclusion set (sorted for key stability); previous data
  // holds the chips steady while the filtered response loads.
  const excludedTagKey = [...excludedTags].sort((a, b) => a - b);
  const cashflow = useQuery({
    queryKey: ["cashflow", excludedTagKey.join(",")],
    queryFn: () => getCashflow(excludedTagKey),
    placeholderData: keepPreviousData,
  });
  // The corner dumbbell marker — independent of the Events "Exercise" toggle
  // (which controls chips/dots/schedule blocks), so a day can show the marker
  // without the entries, or vice versa.
  const [showExerciseMark, setShowExerciseMark] = useState(stored.showExerciseMark ?? true);
  // Code-brackets mark on days with GitHub commits (Datalet > Commits).
  const [showCommitsMark, setShowCommitsMark] = useState(stored.showCommitsMark ?? true);
  // Pencil mark on days with a filled-out log (Datalet > Logged).
  const [showLoggedMark, setShowLoggedMark] = useState(stored.showLoggedMark ?? true);
  const [filterOpen, setFilterOpen] = useState(false);
  const filterRef = useRef<HTMLDivElement>(null);
  // Journal search field + its results dropdown; clicks inside it must not
  // count as "outside the grid" (which would collapse the open day).
  const searchRef = useRef<HTMLDivElement>(null);

  // Autosave every filter change (cheap; runs once per toggle).
  useEffect(() => {
    localStorage.setItem(
      CALENDAR_FILTERS_KEY,
      JSON.stringify({
        showExercise,
        showExerciseMark,
        showCommitsMark,
        showLoggedMark,
        showCashflow,
        showHealth,
        showWeather,
        includeRecurring,
        hiddenCalendars: [...hiddenCalendars],
        excludedTags: [...excludedTags],
        hiddenEventTags: [...hiddenEventTags],
        eventTagsOpen,
        cashflowTagsOpen,
        gayView,
        moonView,
      } satisfies StoredCalendarFilters),
    );
  }, [
    showExercise,
    showExerciseMark,
    showCommitsMark,
    showLoggedMark,
    showCashflow,
    showHealth,
    showWeather,
    includeRecurring,
    hiddenCalendars,
    excludedTags,
    hiddenEventTags,
    eventTagsOpen,
    cashflowTagsOpen,
    gayView,
    moonView,
  ]);

  // Commit days for the datalet mark — shares the ["github-commits"] query
  // with the Projects page; local calendar day derived from each commit ts.
  const commits = useQuery({ queryKey: ["github-commits"], queryFn: getGithubCommits });
  const commitDays = useMemo(() => {
    const set = new Set<string>();
    for (const c of commits.data?.commits ?? []) {
      const d = new Date(c.ts);
      set.add(dateKey(d.getFullYear(), d.getMonth(), d.getDate()));
    }
    return set;
  }, [commits.data]);
  const hasCommits = (key: string) => commitDays.has(key);

  // Days with a non-blank log, for the pencil mark. The log's autosave
  // invalidates ["logged-days"], so the mark appears as soon as a day is
  // first written.
  const loggedDaysQuery = useQuery({ queryKey: ["logged-days"], queryFn: getLoggedDays });
  const loggedDays = useMemo(
    () => new Set(loggedDaysQuery.data?.days ?? []),
    [loggedDaysQuery.data],
  );
  const hasLog = (key: string) => loggedDays.has(key);
  // Head of each day's log, previewed in the month cell's leftover space.
  const logSnippets = loggedDaysQuery.data?.snippets ?? {};

  // Distinct CalDAV calendar names seen in the fetched events (e.g. "Family",
  // "Calendar"), sorted for a stable dropdown order.
  const calendarNames = useMemo(() => {
    const set = new Set<string>();
    for (const e of calEvents.data?.events ?? []) set.add(e.calendar ?? "Other");
    return [...set].sort();
  }, [calEvents.data]);

  function toggleHiddenCalendar(name: string) {
    setHiddenCalendars((prev) => {
      const next = new Set(prev);
      if (next.has(name)) next.delete(name);
      else next.add(name);
      return next;
    });
  }

  // Tri-state for the CalDAV parent row: checked when nothing is hidden,
  // unchecked when every known calendar is, indeterminate in between.
  const allCalendarsShown = hiddenCalendars.size === 0;
  const noCalendarsShown =
    calendarNames.length > 0 && calendarNames.every((n) => hiddenCalendars.has(n));
  const filtersActive =
    !showExercise ||
    !showExerciseMark ||
    !showCommitsMark ||
    !showLoggedMark ||
    !showCashflow ||
    !showHealth ||
    !showWeather ||
    includeRecurring ||
    excludedTags.size > 0 ||
    hiddenEventTags.size > 0 ||
    hiddenCalendars.size > 0;

  useEffect(() => {
    if (!filterOpen) return;
    const onDown = (e: PointerEvent) => {
      if (filterRef.current?.contains(e.target as Node)) return;
      setFilterOpen(false);
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [filterOpen]);

  // Right-click menu on a calendar event (chips + schedule blocks): the Tags
  // checklist. Event right-clicks stopPropagation so the day menu stays out.
  // Local events are created from the expanded day's "+ Event" button and
  // edited from that same right-click menu (its "Edit event" entry).
  const { openNewEvent, openEditEvent, eventEditor, eventEditorOpen } = useEventEditor();
  const { openEventMenu, eventTagMenu, eventMenuOpen } = useEventTagMenu(openEditEvent);

  // Right-click context menu for toggling a day as menstruating.
  const [menu, setMenu] = useState<{ x: number; y: number; date: string } | null>(null);
  const queryClient = useQueryClient();
  const toggle = useMutation({
    mutationFn: togglePeriodDay,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["periods"] });
      setMenu(null);
    },
  });

  useEffect(() => {
    if (!menu) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenu(null);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menu]);

  // Desktop: clicking anywhere outside the calendar grid collapses whatever
  // is expanded (mobile navigates with breadcrumbs instead). Skipped while
  // the period context menu is open — its overlay click just closes the menu.
  useEffect(() => {
    if (isMobile || expandedWeek === null) return;
    const onDown = (e: PointerEvent) => {
      if (menu || eventMenuOpen || eventEditorOpen) return;
      if (gridRef.current?.contains(e.target as Node)) return;
      if (searchRef.current?.contains(e.target as Node)) return;
      collapseAll();
    };
    document.addEventListener("pointerdown", onDown);
    return () => document.removeEventListener("pointerdown", onDown);
  }, [isMobile, expandedWeek, menu, eventMenuOpen, eventEditorOpen]);

  function openContextMenu(e: React.MouseEvent, date: string) {
    e.preventDefault();
    const width = 190;
    const height = 90;
    setMenu({
      x: Math.min(e.clientX, window.innerWidth - width - 8),
      y: Math.min(e.clientY, window.innerHeight - height - 8),
      date,
    });
  }

  // The 42 cells chunked into 6 week rows so each row can expand/compress.
  const weeks = useMemo(() => {
    const cells = buildGrid(year, month);
    return Array.from({ length: 6 }, (_, i) => cells.slice(i * 7, i * 7 + 7));
  }, [year, month]);
  const todayKey = dateKey(now.getFullYear(), now.getMonth(), now.getDate());

  // Gay view's per-day scores for the visible 6x7 grid, fetched only while
  // the view is on. The API clips to today (future days have no data).
  const gridFrom = cellKey(weeks[0][0]);
  const gridTo = cellKey(weeks[5][6]);
  const gayness = useQuery({
    queryKey: ["gayness", gridFrom, gridTo],
    queryFn: () => getGayness(gridFrom, gridTo),
    enabled: gayView,
    placeholderData: keepPreviousData,
  });
  const gaynessByDay = useMemo(() => {
    const map = new Map<string, GaynessDay>();
    for (const d of gayness.data?.days ?? []) map.set(d.date, d);
    return map;
  }, [gayness.data]);

  // Moon view's phase per day for the same grid, fetched only while it's on.
  const moon = useQuery({
    queryKey: ["moon", gridFrom, gridTo],
    queryFn: () => getMoon(gridFrom, gridTo),
    enabled: moonView,
    placeholderData: keepPreviousData,
  });
  const moonByDay = useMemo(() => {
    const map = new Map<string, MoonDay>();
    for (const d of moon.data?.days ?? []) map.set(d.date, d);
    return map;
  }, [moon.data]);

  function openSelection(wi: number, a: number, b: number) {
    const keys = weeks[wi].slice(a, b + 1).map(cellKey);
    setExpandedWeek(wi);
    setSelection(keys);
    setExpandedDay(null);
    setDayExpandedFrom(null);
  }

  // A plain click/tap on a day cell (also the landing spot for a single-cell
  // drag). From a selection scan it opens the day on top of the selection;
  // otherwise it opens the day directly from the month grid.
  function cellClick(wi: number, key: string) {
    if (expandedWeek === wi && expandedDay === null && selection) openDayInSelection(wi, key);
    else if (expandedWeek === wi && expandedDay !== null) setExpandedDay(key);
    else openDaySingle(wi, key);
  }
  function handleCellClick(wi: number, key: string) {
    // Gay / moon views are cells-only: no day/week expansion.
    if (cellsOnly) return;
    if (!suppressClickRef.current) cellClick(wi, key);
  }

  // Jump to a date from outside the grid (journal search): switch the visible
  // month to it and open that day on its own. The week index is computed from
  // the target month's grid, not the current `weeks`, since both change in
  // the same render.
  function jumpToDay(key: string) {
    const [y, m] = key.split("-").map(Number);
    const idx = buildGrid(y, m - 1).findIndex((c) => cellKey(c) === key);
    if (idx < 0) return;
    setYear(y);
    setMonth(m - 1);
    if (gayView) setGayView(false);
    if (moonView) setMoonView(false);
    openDaySingle(Math.floor(idx / 7), key);
  }

  // Press-drag day selection across a week. Mouse: press and drag. Touch:
  // long-press (350ms) engages selection first — moving before it fires is a
  // scroll and cancels. Listeners attach per-gesture on window; the hovered
  // cell comes from elementFromPoint (not enter events) because touch pointer
  // events stay captured on the cell where the gesture started.
  function beginDrag(e: React.PointerEvent, wi: number, di: number) {
    if (cellsOnly) return; // no drag selection either — see handleCellClick
    if (dragRef.current) return;
    if (e.pointerType === "mouse" && e.button !== 0) return;
    const isTouch = e.pointerType !== "mouse";
    const drag = {
      startIdx: di,
      endIdx: di,
      startX: e.clientX,
      startY: e.clientY,
      active: false,
      timer: 0,
    };
    dragRef.current = drag;

    const setRange = () =>
      setDragSel({
        week: wi,
        a: Math.min(drag.startIdx, drag.endIdx),
        b: Math.max(drag.startIdx, drag.endIdx),
      });
    const activate = () => {
      drag.active = true;
      document.body.style.userSelect = "none";
      setRange();
    };
    if (isTouch) drag.timer = window.setTimeout(activate, 350);

    const onMove = (ev: PointerEvent) => {
      if (!drag.active) {
        const dist = Math.hypot(ev.clientX - drag.startX, ev.clientY - drag.startY);
        if (isTouch) {
          // Finger moved before the long-press fired — treat as a scroll.
          if (dist > 10) cleanup();
          return;
        }
        if (dist <= 6) return;
        activate();
      }
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const cell = el?.closest<HTMLElement>("[data-di]");
      if (!cell || Number(cell.dataset.wi) !== wi) return;
      const cdi = Number(cell.dataset.di);
      if (cdi === drag.endIdx) return;
      drag.endIdx = cdi;
      setRange();
    };
    const onUp = () => {
      const { active, startIdx, endIdx } = drag;
      cleanup();
      if (!active) return; // plain click/tap — the cell's onClick handles it
      suppressClickRef.current = true;
      setTimeout(() => (suppressClickRef.current = false), 0);
      const a = Math.min(startIdx, endIdx);
      const b = Math.max(startIdx, endIdx);
      if (a === b) {
        cellClick(wi, cellKey(weeks[wi][a]));
      } else {
        openSelection(wi, a, b);
      }
    };
    // Scroll can only be blocked from a real non-passive touch listener, and
    // only once selection mode is engaged.
    const onTouchMove = (ev: TouchEvent) => {
      if (drag.active) ev.preventDefault();
    };
    function cleanup() {
      window.clearTimeout(drag.timer);
      document.body.style.userSelect = "";
      dragRef.current = null;
      setDragSel(null);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", cleanup);
      document.removeEventListener("touchmove", onTouchMove);
    }
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", cleanup);
    document.addEventListener("touchmove", onTouchMove, { passive: false });
  }

  // Forecast high + code by day. The API already trims `daily` to today
  // forward (~7 days), so any cell whose key is in the map gets weather —
  // no row/week gating needed, it just naturally stops after a week out.
  const weatherByDay = useMemo(() => {
    const map = new Map<string, { code: number; tempMax: number }>();
    for (const d of weather.data?.daily ?? []) map.set(d.date, { code: d.code, tempMax: d.tempMax });
    return map;
  }, [weather.data]);

  // Net cashflow per day (income − spend). Shown on any day with movement,
  // regardless of month — unlike weather, which is a current-week forecast.
  // With the Recurring filter off (default), confirmed-series charges are
  // subtracted from each day's spend/net here — the API sends the recurring
  // portion per day, so toggling never refetches. The adjusted day's
  // `recurring` field is repurposed as "amount excluded from these figures"
  // (0 when included) for the badge tooltip.
  const cashflowByDay = useMemo(() => {
    const map = new Map<string, CashflowDay>();
    for (const d of cashflow.data?.days ?? []) {
      if (includeRecurring || d.recurring === 0) {
        map.set(d.date, { ...d, recurring: 0 });
        continue;
      }
      const spend = Math.round((d.spend - d.recurring) * 100) / 100;
      map.set(d.date, {
        ...d,
        spend,
        net: Math.round((d.income - spend) * 100) / 100,
      });
    }
    return map;
  }, [cashflow.data, includeRecurring]);
  // A day is "covered" (eligible for a $0) only from the first transaction
  // through today — days are returned oldest-first, so [0] is the earliest.
  const firstCashDate = cashflow.data?.days[0]?.date ?? null;
  const isCashCovered = (key: string) =>
    firstCashDate != null && key >= firstCashDate && key <= todayKey;

  // Day-number circle class with the per-day flags derived in one place.
  const dayNum = (key: string, inMonth: boolean, small: boolean) =>
    dayNumClass({ isToday: key === todayKey, inMonth, small });

  // The weather + cashflow badge pair every day header shows — both gated by
  // the filter dropdown's Data section. `dense` is the compact 10px form for
  // tight columns.
  const dayBadges = (key: string, dense = false) => {
    const wx = showWeather ? weatherByDay.get(key) : undefined;
    return (
      <>
        {wx && (
          <span
            className={`flex shrink-0 items-center text-zinc-400 ${
              dense ? "gap-0.5 text-[10px]" : "gap-1.5 text-[11px]"
            }`}
          >
            <span className="leading-none">{weatherEmoji(wx.code)}</span>
            <span className="tabular-nums">{wx.tempMax}°</span>
          </span>
        )}
        {showCashflow && (
          <CashflowBadge day={cashflowByDay.get(key)} covered={isCashCovered(key)} />
        )}
      </>
    );
  };

  // Events (CalDAV + exercise) visible for one day, gated by the filter
  // dropdown's Events section (calendar + tag checklists) — feeds DayChips
  // and the month-cell dots.
  const visibleEventsFor = (key: string) =>
    (eventsByDay.get(key) ?? []).filter(
      (e) =>
        !hiddenCalendars.has(e.calendar ?? "Other") &&
        !e.tags.some((t) => hiddenEventTags.has(t.id)),
    );
  const visibleExercisesFor = (key: string) => (showExercise ? (byDay.get(key) ?? []) : []);
  // Marker presence is independent of the Events "Exercise" toggle — it reads
  // the raw data, gated only by its own `showExerciseMark`.
  const hasExercise = (key: string) => (byDay.get(key)?.length ?? 0) > 0;

  // A window of years around now; widens automatically if data falls outside it.
  const years = useMemo(() => {
    const ys = new Set<number>();
    for (let y = now.getFullYear() - 10; y <= now.getFullYear() + 2; y++) ys.add(y);
    for (const key of byDay.keys()) ys.add(Number(key.slice(0, 4)));
    return [...ys].sort();
  }, [byDay, now]);

  function shiftMonth(delta: number) {
    const d = new Date(year, month + delta, 1);
    setYear(d.getFullYear());
    setMonth(d.getMonth());
    collapseAll();
  }

  // Mobile (below md): no flex-grow compression — month, week, and day are
  // three views that each fill the whole component, with a breadcrumb row
  // above the grid to navigate back up. A render function (not a nested
  // component) so the day form's inputs keep identity across re-renders.
  function renderMobile() {
    const week = expandedWeek !== null ? weeks[expandedWeek] : null;
    // Tap = day view directly; drag-selection = week view over those days.
    // Day view opened from a selection keeps the selection crumb beneath it.
    const view = expandedDay !== null ? "day" : week && selection ? "week" : "month";
    const fmtCell = (c: Cell) =>
      new Date(c.year, c.month, c.day).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      });
    const selCells =
      week && selection ? week.filter((c) => selection.includes(cellKey(c))) : null;
    const weekLabel =
      selCells && selCells.length > 0
        ? selCells.length === 1
          ? fmtCell(selCells[0])
          : `${fmtCell(selCells[0])} – ${fmtCell(selCells[selCells.length - 1])}`
        : "";
    let dayLabel = "";
    if (expandedDay) {
      const [y, m, d] = expandedDay.split("-").map(Number);
      dayLabel = new Date(y, m - 1, d).toLocaleDateString(undefined, {
        weekday: "short",
        month: "short",
        day: "numeric",
      });
    }
    const crumbClass = "text-zinc-400 active:text-zinc-200";

    // The expanded day's cell (for the dimmed out-of-month treatment); the day
    // always belongs to the expanded week, so this only misses if state drifts.
    const expandedCell = week?.find((c) => cellKey(c) === expandedDay);

    return (
      <>
        {view !== "month" && (
          <nav aria-label="Calendar breadcrumb" className="mt-4 flex items-center gap-2 text-sm">
            <button type="button" onClick={collapseAll} className={crumbClass}>
              {MONTHS[month]}
            </button>
            <span className="text-zinc-600">/</span>
            {view === "day" ? (
              <>
                {selection && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        setExpandedDay(null);
                        setDayExpandedFrom(null);
                      }}
                      className={crumbClass}
                    >
                      {weekLabel}
                    </button>
                    <span className="text-zinc-600">/</span>
                  </>
                )}
                <span className="font-medium text-zinc-100">{dayLabel}</span>
              </>
            ) : (
              <span className="font-medium text-zinc-100">{weekLabel}</span>
            )}
          </nav>
        )}

        {/* Full-bleed: -mx-4 escapes the page's px-4 so the grid spans edge to
            edge (Apple Calendar style); border-y only, no rounded frame. */}
        <div className="-mx-4 mt-3 border-y border-zinc-800">
          {view === "month" && (
            <>
              <div className="grid grid-cols-7 border-b border-zinc-800 bg-zinc-900">
                {WEEKDAYS.map((d) => (
                  <div
                    key={d}
                    className="py-1.5 text-center text-[10px] font-medium uppercase tracking-wide text-zinc-500"
                  >
                    {d}
                  </div>
                ))}
              </div>
              {weeks.map((weekRow, wi) => (
                <div
                  key={wi}
                  className={`grid grid-cols-7 ${wi < 5 ? "border-b border-zinc-800/60" : ""}`}
                >
                  {weekRow.map((cell, di) => {
                    const key = cellKey(cell);
                    const dayEvents = visibleEventsFor(key);
                    const entries = visibleExercisesFor(key);
                    const inDragSel =
                      dragSel !== null && dragSel.week === wi && di >= dragSel.a && di <= dragSel.b;
                    return (
                      <button
                        type="button"
                        key={key}
                        data-wi={wi}
                        data-di={di}
                        onPointerDown={(e) => beginDrag(e, wi, di)}
                        onClick={() => handleCellClick(wi, key)}
                        aria-label={`Open ${key}`}
                        style={
                          dragSel && inDragSel
                            ? { boxShadow: dragSelShadow(di === dragSel.a, di === dragSel.b) }
                            : undefined
                        }
                        className={`relative flex h-[4.75rem] min-w-0 select-none flex-col items-center gap-0.5 overflow-hidden border-r border-zinc-800/60 px-0.5 py-1 [-webkit-touch-callout:none] last:border-r-0 ${
                          cell.inMonth ? "bg-zinc-900" : "bg-zinc-950/60"
                        }`}
                      >
                        {!cellsOnly && (
                          <CornerMarks
                            period={showHealth && periodDays.has(key)}
                            exercise={showExerciseMark && hasExercise(key)}
                            commits={showCommitsMark && hasCommits(key)}
                            logged={showLoggedMark && hasLog(key)}
                          />
                        )}
                        <span title={dayTitle(key)} className={dayNum(key, cell.inMonth, false)}>
                          {cell.day}
                        </span>
                        {gayView ? (
                          // Gay view: rainbow + label only (see the desktop
                          // grid for the full comment).
                          (() => {
                            const gd = gaynessByDay.get(key);
                            return gd ? (
                              <span
                                title={gayTitle(gd)}
                                className={`flex min-h-0 flex-1 flex-col items-center justify-center ${
                                  cell.inMonth ? "" : "opacity-50"
                                }`}
                              >
                                <GayRainbow score={gd.score} className="h-6 w-12 max-w-full" />
                                {/* 7px: "exceptionally" must fit a ~50px cell. */}
                                <span
                                  className={`text-center text-[7px] leading-tight ${
                                    gd.score === 5
                                      ? "font-semibold text-zinc-100"
                                      : "text-zinc-400"
                                  }`}
                                >
                                  {gd.label}
                                </span>
                              </span>
                            ) : null;
                          })()
                        ) : moonView ? (
                          (() => {
                            const md = moonByDay.get(key);
                            return md ? (
                              <span
                                title={moonTitle(md)}
                                className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-0.5 ${
                                  cell.inMonth ? "" : "opacity-50"
                                }`}
                              >
                                <MoonGlyph elongation={md.elongation} className="h-6 w-6" />
                                <span
                                  className={`text-center text-[7px] leading-tight ${
                                    md.principal ? "font-semibold text-zinc-100" : "text-zinc-400"
                                  }`}
                                >
                                  {md.label}
                                </span>
                              </span>
                            ) : null;
                          })()
                        ) : (
                          <>
                            {dayBadges(key, true)}
                            {(dayEvents.length > 0 || entries.length > 0) && (
                              // Apple-style dots instead of text chips: violet =
                              // events, blue = exercises (capped, no counts).
                              <span className="flex shrink-0 items-center gap-0.5">
                                {dayEvents.slice(0, 3).map((_, i) => (
                                  <span key={`e${i}`} className="h-1 w-1 rounded-full bg-violet-400" />
                                ))}
                                {entries.slice(0, 2).map((_, i) => (
                                  <span key={`x${i}`} className="h-1 w-1 rounded-full bg-blue-400" />
                                ))}
                              </span>
                            )}
                          </>
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </>
          )}

          {view === "week" && week && selection && (
            <div className="flex h-[calc(100dvh-14rem)] min-h-96 flex-col">
              <div className="flex shrink-0 border-b border-zinc-800/60 bg-zinc-900 py-1">
                <div style={{ width: SCAN_GUTTER }} className="shrink-0" />
                {week.map((cell, i) => {
                  const key = cellKey(cell);
                  if (!selection.includes(key)) return null;
                  return (
                    <button
                      type="button"
                      key={key}
                      onClick={() => {
                        setExpandedDay(key);
                        setDayExpandedFrom("selection");
                      }}
                      aria-label={`Open ${key}`}
                      className="relative flex min-w-0 flex-1 flex-col items-center gap-0.5 overflow-hidden px-0.5 py-0.5"
                    >
                      <CornerMarks
                        period={showHealth && periodDays.has(key)}
                        exercise={showExerciseMark && hasExercise(key)}
                        commits={showCommitsMark && hasCommits(key)}
                        logged={showLoggedMark && hasLog(key)}
                      />
                      <span className="text-[10px] uppercase tracking-wide text-zinc-500">
                        {WEEKDAYS[i]}
                      </span>
                      <span title={dayTitle(key)} className={dayNum(key, cell.inMonth, false)}>
                        {cell.day}
                      </span>
                      {dayBadges(key, true)}
                    </button>
                  );
                })}
              </div>
              <WeekSchedule
                dates={selection}
                gutter={SCAN_GUTTER}
                showExercise={showExercise}
                hiddenCalendars={hiddenCalendars}
                hiddenEventTags={hiddenEventTags}
                onEventContextMenu={openEventMenu}
              />
            </div>
          )}

          {view === "day" && expandedDay && (
            <div className="flex flex-col gap-2 p-3">
              <div className="flex items-center justify-between gap-1">
                <span className="flex items-center gap-1.5" title={dayTitle(expandedDay)}>
                  <span className={weekdayLabelClass}>{weekdayName(expandedDay)}</span>
                  <span className={dayNum(expandedDay, expandedCell?.inMonth ?? true, false)}>
                    {Number(expandedDay.slice(8))}
                  </span>
                </span>
                <span className="flex min-w-0 items-center gap-1.5">
                  <DataletBadges
                    period={showHealth && periodDays.has(expandedDay)}
                    exercise={showExerciseMark && hasExercise(expandedDay)}
                    commits={showCommitsMark && hasCommits(expandedDay)}
                    logged={showLoggedMark && hasLog(expandedDay)}
                  />
                  {dayBadges(expandedDay, true)}
                </span>
              </div>
              <DayForm
                date={expandedDay}
                showExercise={showExercise}
                hiddenCalendars={hiddenCalendars}
                hiddenEventTags={hiddenEventTags}
                onEventContextMenu={openEventMenu}
                onAddEvent={openNewEvent}
              />
            </div>
          )}
        </div>
      </>
    );
  }

  return (
    <>
      {/* "Last saved" pinned top-right; beneath it a single control row — the
          ← August 2026 → switcher left, Today right — so all buttons align. */}
      {lastSavedText && (
        <div className="mt-1 text-right text-xs text-zinc-500 md:mt-6">
          Last saved {lastSavedText}
        </div>
      )}
      <div
        className={`${lastSavedText ? "mt-0.5" : "mt-1 md:mt-6"} flex flex-wrap items-center gap-1`}
      >
        <button
          type="button"
          aria-label="Previous month"
          onClick={() => shiftMonth(-1)}
          className={arrowClass}
        >
          ←
        </button>
        <select
          aria-label="Month"
          value={month}
          onChange={(e) => {
            setMonth(Number(e.target.value));
            collapseAll();
          }}
          className={selectClass}
        >
          {MONTHS.map((name, i) => (
            <option key={name} value={i}>
              {name}
            </option>
          ))}
        </select>
        <select
          aria-label="Year"
          value={year}
          onChange={(e) => {
            setYear(Number(e.target.value));
            collapseAll();
          }}
          className={selectClass}
        >
          {years.map((y) => (
            <option key={y} value={y}>
              {y}
            </option>
          ))}
        </select>
        <button
          type="button"
          aria-label="Next month"
          onClick={() => shiftMonth(1)}
          className={arrowClass}
        >
          →
        </button>
        <div ref={filterRef} className="relative">
          <button
            type="button"
            onClick={() => setFilterOpen((v) => !v)}
            aria-label="Filter what's shown on the calendar"
            aria-expanded={filterOpen}
            className={`flex items-center gap-1.5 ${quietBtnClass}`}
          >
            <FunnelIcon className="h-3.5 w-3.5" />
            <span className="text-sm">Filter</span>
            {filtersActive && <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-500" />}
          </button>
          {filterOpen && (
            <div className="absolute left-0 top-full z-30 mt-1 w-56 rounded-lg border border-zinc-700 bg-zinc-800 p-2 shadow-xl">
              <div className="px-1 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                Events
              </div>
              <div className="mt-1">
                <TriCheckbox
                  label="Exercise"
                  checked={showExercise}
                  onChange={() => setShowExercise((v) => !v)}
                />
                <TriCheckbox
                  label="CalDAV"
                  checked={allCalendarsShown}
                  indeterminate={!allCalendarsShown && !noCalendarsShown}
                  onChange={() =>
                    setHiddenCalendars(allCalendarsShown ? new Set(calendarNames) : new Set())
                  }
                />
                {calendarNames.length > 0 && (
                  <div className="ml-2 space-y-0.5 border-l border-zinc-700/60 pl-2">
                    {calendarNames.map((name) => (
                      <TriCheckbox
                        key={name}
                        label={name}
                        small
                        checked={!hiddenCalendars.has(name)}
                        onChange={() => toggleHiddenCalendar(name)}
                      />
                    ))}
                  </div>
                )}
                {/* Unchecking a tag hides events carrying it (chips, dots,
                    schedule blocks). */}
                <CollapsibleTagChecklist
                  tags={tagList}
                  hidden={hiddenEventTags}
                  open={eventTagsOpen}
                  onToggleOpen={() => setEventTagsOpen((v) => !v)}
                  onToggleAll={() =>
                    setHiddenEventTags(
                      hiddenEventTags.size === 0 ? new Set(tagList.map((t) => t.id)) : new Set(),
                    )
                  }
                  onToggleTag={toggleHiddenEventTag}
                />
              </div>
              <div className="mt-2 px-1 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                Datalet
              </div>
              <div className="mt-1">
                <TriCheckbox
                  label="Exercise"
                  icon={<ExerciseIcon className={exerciseClass} />}
                  checked={showExerciseMark}
                  onChange={() => setShowExerciseMark((v) => !v)}
                />
                <TriCheckbox
                  label="Commits"
                  icon={<CodeIcon className={codeClass} />}
                  checked={showCommitsMark}
                  onChange={() => setShowCommitsMark((v) => !v)}
                />
                <TriCheckbox
                  label="Logged"
                  icon={<PencilIcon className={pencilClass} />}
                  checked={showLoggedMark}
                  onChange={() => setShowLoggedMark((v) => !v)}
                />
                <TriCheckbox
                  label="Cashflow"
                  icon={
                    <span className="text-[11px] font-medium tabular-nums text-red-400">-$</span>
                  }
                  checked={showCashflow}
                  onChange={() => setShowCashflow((v) => !v)}
                />
                <TriCheckbox
                  label="Health"
                  icon={<BloodDropIcon className={dropletClass} />}
                  checked={showHealth}
                  onChange={() => setShowHealth((v) => !v)}
                />
                <TriCheckbox
                  label="Weather"
                  icon={<span className="text-[11px] leading-none">{weatherEmoji(0)}</span>}
                  checked={showWeather}
                  onChange={() => setShowWeather((v) => !v)}
                />
              </div>
              <div className="mt-2 px-1 text-[10px] font-medium uppercase tracking-wide text-zinc-500">
                Cashflow
              </div>
              <div className="mt-1">
                <TriCheckbox
                  label="Recurring"
                  checked={includeRecurring}
                  onChange={() => setIncludeRecurring((v) => !v)}
                />
                {/* Unchecking a tag drops its merchants' transactions from the
                    day sums. Tri-state parent mirrors the CalDAV row. */}
                <CollapsibleTagChecklist
                  tags={tagList}
                  hidden={excludedTags}
                  open={cashflowTagsOpen}
                  onToggleOpen={() => setCashflowTagsOpen((v) => !v)}
                  onToggleAll={() =>
                    setExcludedTags(
                      excludedTags.size === 0 ? new Set(tagList.map((t) => t.id)) : new Set(),
                    )
                  }
                  onToggleTag={toggleExcludedTag}
                />
              </div>
            </div>
          )}
        </div>
        {/* Gay view toggle: the whole grid flips to day number + gayness
            rainbow only. Collapses any expansion — gay view is cells-only. */}
        <button
          type="button"
          onClick={() => {
            setGayView((v) => !v);
            setMoonView(false);
            collapseAll();
          }}
          aria-label={gayView ? "Exit gay view" : "Gay view"}
          aria-pressed={gayView}
          title="Gay view"
          className={`flex items-center ${quietBtnClass} ${gayView ? "bg-zinc-800" : ""}`}
        >
          <GayRainbow score={5} className={`h-3 w-6 ${gayView ? "" : "opacity-60"}`} />
        </button>
        {/* Moon view toggle: same cells-only flip, showing each day's moon
            phase. Turning one view on turns the other off. */}
        <button
          type="button"
          onClick={() => {
            setMoonView((v) => !v);
            setGayView(false);
            collapseAll();
          }}
          aria-label={moonView ? "Exit moon view" : "Moon view"}
          aria-pressed={moonView}
          title="Moon view"
          className={`flex items-center ${quietBtnClass} ${moonView ? "bg-zinc-800" : ""}`}
        >
          <MoonGlyph elongation={45} className={`h-4 w-4 ${moonView ? "" : "opacity-60"}`} />
        </button>
        <button
          type="button"
          onClick={() => {
            setYear(now.getFullYear());
            setMonth(now.getMonth());
            collapseAll();
          }}
          className={`ml-auto md:order-last md:ml-0 ${todayClass}`}
        >
          Today
        </button>
        {/* Journal search: full-width second line on mobile; on desktop it
            fills all the room between the view toggle and Today. */}
        <div ref={searchRef} className="mt-1 min-w-0 basis-full md:ml-1 md:mt-0 md:flex-1 md:basis-0">
          <JournalSearch onSelect={jumpToDay} />
        </div>
      </div>

      {exercises.isError && (
        <p className="mt-4 text-sm text-red-400">
          Couldn't load exercises — {(exercises.error as Error).message}
        </p>
      )}

      {isMobile ? (
        renderMobile()
      ) : (
      <div ref={gridRef} className="mt-4">
        <div className="rounded-xl border border-zinc-800">
          <div className="grid grid-cols-7 rounded-t-xl border-b border-zinc-800 bg-zinc-900">
            {WEEKDAYS.map((d) => (
              <div
                key={d}
                className="px-2 py-2 text-center text-xs font-medium uppercase tracking-wide text-zinc-500"
              >
                {d}
              </div>
            ))}
          </div>
          {/* Fixed-height stack: expanding a row redistributes space via
              flex-grow (1 -> 25), so the calendar's overall height never
              changes: expanded = 45rem, compressed rows = 1.8rem (one LH). */}
          <div className="flex h-[54rem] flex-col">
          {weeks.map((week, wi) => {
            const isExpanded = expandedWeek === wi;
            const isCompressed = expandedWeek !== null && !isExpanded;
            return (
              <div
                key={wi}
                className={`relative flex min-h-0 basis-0 transition-[flex-grow] duration-300 ${
                  isExpanded ? "grow-[25]" : "grow"
                }`}
              >
                {/* flex (not grid) so an expanded day can widen via flex-grow.
                    The blue outline marks the selection: on the scan block, or
                    on the picked day cell below. */}
                <div
                  className={`flex min-w-0 flex-1 ${
                    wi < 5 ? "border-b border-zinc-800/60" : "overflow-hidden rounded-b-xl"
                  }`}
                >
                  {isExpanded && expandedDay === null && selection ? (
                    // Selected-days scan: the drag-selected days share one
                    // schedule scrollbar (top ~60%) with a per-day log row
                    // below (~40%); unselected cells squeeze to slim strips.
                    // Clicking non-control space in the scan collapses it.
                    week.map((cell) => {
                      const key = cellKey(cell);
                      const selIdx = selection.indexOf(key);
                      if (selIdx > 0) return null; // covered by the scan block
                      if (selIdx === -1) {
                        return (
                          <button
                            type="button"
                            key={key}
                            onClick={() => handleCellClick(wi, key)}
                            onContextMenu={(e) => openContextMenu(e, key)}
                            aria-label={key}
                            className={`flex grow-0 basis-6 flex-col overflow-hidden border-r border-zinc-800/60 p-0.5 text-left last:border-r-0 hover:bg-zinc-800/40 ${
                              cell.inMonth ? "bg-zinc-900" : "bg-zinc-950/60"
                            }`}
                          >
                            {/* Squeezed sliver: no datalet marks (same as compressed cells). */}
                            <span title={dayTitle(key)} className={dayNum(key, cell.inMonth, true)}>
                              {cell.day}
                            </span>
                          </button>
                        );
                      }
                      const selCells = week.filter((c) => selection.includes(cellKey(c)));
                      return (
                        <div
                          key={key}
                          onClick={(e) => {
                            if (isControlClick(e)) return;
                            collapseAll();
                          }}
                          className="flex min-h-0 min-w-0 flex-1 flex-col gap-1 px-0.5 py-1 outline outline-2 -outline-offset-2 outline-blue-500"
                        >
                          {/* Header band over the selected days' number/badge
                              row, bled past the scan block's px-0.5 py-1. */}
                          <div className="-mx-0.5 -mt-1 flex shrink-0 border-b border-zinc-800/60 bg-zinc-950/40 px-0.5 pt-1 pb-1">
                            <div style={{ width: SCAN_GUTTER }} className="shrink-0" />
                            {selCells.map((c) => {
                              const k = cellKey(c);
                              return (
                                <div
                                  key={k}
                                  onContextMenu={(e) => openContextMenu(e, k)}
                                  className="flex min-w-0 flex-1 items-center justify-between gap-1 px-0.5"
                                >
                                  <button
                                    type="button"
                                    aria-label={`Open ${k}`}
                                    title={dayTitle(k)}
                                    onClick={() => openDayInSelection(wi, k)}
                                    className={`${dayNum(k, c.inMonth, false)} hover:opacity-80`}
                                  >
                                    {c.day}
                                  </button>
                                  <span className="flex min-w-0 items-center gap-1">
                                    <DataletBadges
                                      period={showHealth && periodDays.has(k)}
                                      exercise={showExerciseMark && hasExercise(k)}
                                      commits={showCommitsMark && hasCommits(k)}
                                      logged={showLoggedMark && hasLog(k)}
                                    />
                                    {dayBadges(k, true)}
                                  </span>
                                </div>
                              );
                            })}
                          </div>
                          <div className="flex min-h-0 grow-[3] basis-0 flex-col">
                            <WeekSchedule
                              dates={selection}
                              gutter={SCAN_GUTTER}
                              onDateContextMenu={openContextMenu}
                              onEventContextMenu={openEventMenu}
                              showExercise={showExercise}
                              hiddenCalendars={hiddenCalendars}
                              hiddenEventTags={hiddenEventTags}
                            />
                          </div>
                          <div className="flex min-h-0 grow-[2] basis-0">
                            <div style={{ width: SCAN_GUTTER }} className="shrink-0" />
                            {selCells.map((c) => {
                              const k = cellKey(c);
                              return (
                                <div
                                  key={k}
                                  className="flex min-w-0 flex-1 flex-col border-l border-zinc-800/60 px-0.5"
                                >
                                  <DayLog date={k} showLabel={false} />
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })
                  ) : (
                    week.map((cell, di) => {
                    const key = cellKey(cell);
                    const inDragSel =
                      dragSel !== null && dragSel.week === wi && di >= dragSel.a && di <= dragSel.b;
                    const entries = visibleExercisesFor(key);
                    const dayEvents = visibleEventsFor(key);
                    const isDayExpanded = isExpanded && expandedDay === key;
                    // Siblings of an expanded day squeeze to a fixed width that
                    // fits just the (small) day number (basis-6 = number +
                    // padding), so the expanded day gets as much width as
                    // possible. Squeezed siblings use the same small number as
                    // the compressed week rows.
                    const isDaySqueezed = isExpanded && expandedDay !== null && !isDayExpanded;
                    const dayNumberClass = dayNum(key, cell.inMonth, isCompressed || isDaySqueezed);
                    // Weather (current-week forecast) then cashflow, right-aligned.
                    // Gay / moon views hide them — cells carry only the glyph.
                    const rightBadges = !cellsOnly && !isCompressed && !isDaySqueezed && (
                      <span className="flex min-w-0 items-center gap-1.5">{dayBadges(key)}</span>
                    );
                    const gayDay = gayView ? gaynessByDay.get(key) : undefined;
                    const moonDay = moonView ? moonByDay.get(key) : undefined;

                    // The expanded day hosts a form with real inputs (the log
                    // textarea), which can't safely live inside a <button> — so
                    // it renders as a div; only the day number toggles collapse.
                    if (isDayExpanded) {
                      // Events + exercises both show in the Schedule pane below
                      // (DayForm), so no chips are needed in the expanded header.
                      return (
                        <div
                          key={key}
                          onContextMenu={(e) => openContextMenu(e, key)}
                          // Clicking anywhere in the expanded day collapses it,
                          // except on a control (typing in the log, hitting a
                          // button). Origin decides how far back collapsing goes.
                          onClick={(e) => {
                            if (isControlClick(e)) return;
                            collapseExpandedDay();
                          }}
                          aria-label={key}
                          // gap-2 (8px) between sections matches the p-2 frame
                          // for an even, consistent rhythm on every edge.
                          className={`flex min-h-0 grow basis-0 flex-col gap-2 overflow-hidden border-r border-zinc-800/60 p-2 text-left outline outline-2 -outline-offset-2 outline-blue-500 last:border-r-0 ${
                            cell.inMonth ? "bg-zinc-900" : "bg-zinc-950/60"
                          }`}
                        >
                          {/* Datalets sit inline with weather/cashflow up here,
                              not as corner marks (expanded-day layout). */}
                          {/* Same header band as the month cell, bled past the
                              expanded day's p-2 frame. */}
                          <div className="-mx-2 -mt-2 flex shrink-0 items-center justify-between gap-1 border-b border-zinc-800/60 bg-zinc-950/40 px-2 py-1.5">
                            <button
                              type="button"
                              aria-label={`Collapse ${key}`}
                              title={dayTitle(key)}
                              onClick={collapseExpandedDay}
                              className="flex shrink-0 items-center gap-1.5 hover:opacity-80"
                            >
                              <span className={weekdayLabelClass}>{weekdayName(key)}</span>
                              <span className={dayNumberClass}>{cell.day}</span>
                            </button>
                            {/* Order: datalets then dayBadges (weather, cashflow),
                                so cashflow lands on the far right. */}
                            <span className="flex min-w-0 items-center gap-1.5">
                              <DataletBadges
                                period={showHealth && periodDays.has(key)}
                                exercise={showExerciseMark && hasExercise(key)}
                        commits={showCommitsMark && hasCommits(key)}
                        logged={showLoggedMark && hasLog(key)}
                              />
                              {dayBadges(key)}
                            </span>
                          </div>
                          <DayForm
                            date={key}
                            showExercise={showExercise}
                            hiddenCalendars={hiddenCalendars}
                            hiddenEventTags={hiddenEventTags}
                            onEventContextMenu={openEventMenu}
                            onAddEvent={openNewEvent}
                          />
                        </div>
                      );
                    }

                    return (
                      <button
                        type="button"
                        key={key}
                        data-wi={wi}
                        data-di={di}
                        onPointerDown={(e) => beginDrag(e, wi, di)}
                        onClick={() => handleCellClick(wi, key)}
                        onContextMenu={(e) => openContextMenu(e, key)}
                        aria-label={key}
                        style={
                          dragSel && inDragSel
                            ? { boxShadow: dragSelShadow(di === dragSel.a, di === dragSel.b) }
                            : undefined
                        }
                        className={`relative flex select-none flex-col overflow-hidden border-r border-zinc-800/60 text-left transition-[flex-grow,flex-basis,padding] duration-300 [-webkit-touch-callout:none] last:border-r-0 hover:bg-zinc-800/40 ${
                          isDaySqueezed ? "grow-0 basis-6" : "grow basis-0"
                        } ${isCompressed || isDaySqueezed ? "p-0.5" : "p-1.5"} ${
                          cell.inMonth ? "bg-zinc-900" : "bg-zinc-950/60"
                        }`}
                      >
                        {/* Corner marks hide in compressed/squeezed cells, same
                            as the weather/cashflow badges — and in gay / moon view. */}
                        {!cellsOnly && !isCompressed && !isDaySqueezed && (
                          <CornerMarks
                            period={showHealth && periodDays.has(key)}
                            exercise={showExerciseMark && hasExercise(key)}
                        commits={showCommitsMark && hasCommits(key)}
                        logged={showLoggedMark && hasLog(key)}
                          />
                        )}
                        {/* Header band: darker strip behind the day number +
                            badges with a bottom border separating it from the
                            chips. Negative margins bleed it past the cell's
                            p-1.5 to the edges; compressed/squeezed cells (which
                            already hide badges) keep the bare row. */}
                        <div
                          className={`flex items-center justify-between gap-1 ${
                            isCompressed || isDaySqueezed
                              ? ""
                              : "-mx-1.5 -mt-1.5 mb-0.5 border-b border-zinc-800/60 bg-zinc-950/40 px-1.5 py-1"
                          }`}
                        >
                          <span title={dayTitle(key)} className={dayNumberClass}>
                            {cell.day}
                          </span>
                          {rightBadges}
                        </div>
                        {gayView ? (
                          // Just the rainbow: rings fill with the score, label
                          // beneath, breakdown in the tooltip. Days without a
                          // score (future / pre-history) stay bare.
                          gayDay &&
                          !isCompressed &&
                          !isDaySqueezed && (
                            <span
                              title={gayTitle(gayDay)}
                              className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-1 ${
                                cell.inMonth ? "" : "opacity-50"
                              }`}
                            >
                              <GayRainbow score={gayDay.score} className="h-10 w-20 max-w-full" />
                              <span
                                className={`px-0.5 text-center text-[10px] leading-tight ${
                                  gayDay.score === 5
                                    ? "font-bold text-zinc-100"
                                    : "text-zinc-400"
                                }`}
                              >
                                {gayDay.label}
                              </span>
                            </span>
                          )
                        ) : moonView ? (
                          // Just the moon: disc drawn from the day's
                          // elongation, phase name beneath (bold on the day a
                          // principal phase falls), illumination in the tooltip.
                          moonDay &&
                          !isCompressed &&
                          !isDaySqueezed && (
                            <span
                              title={moonTitle(moonDay)}
                              className={`flex min-h-0 flex-1 flex-col items-center justify-center gap-1 ${
                                cell.inMonth ? "" : "opacity-50"
                              }`}
                            >
                              <MoonGlyph elongation={moonDay.elongation} className="h-10 w-10" />
                              <span
                                className={`px-0.5 text-center text-[10px] leading-tight ${
                                  moonDay.principal ? "font-bold text-zinc-100" : "text-zinc-400"
                                }`}
                              >
                                {moonDay.label}
                              </span>
                            </span>
                          )
                        ) : (
                          <>
                            <DayChips
                              date={key}
                              dayEvents={dayEvents}
                              entries={entries}
                              onEventContextMenu={openEventMenu}
                            />
                            {!isCompressed && !isDaySqueezed && logSnippets[key] && (
                              <LogPreview text={logSnippets[key]} />
                            )}
                          </>
                        )}
                      </button>
                    );
                    })
                  )}
                </div>
              </div>
            );
          })}
          </div>
        </div>
      </div>
      )}

      {menu && (
        <>
          {/* Click-away / right-click-away overlay to dismiss the menu. */}
          <div
            className="fixed inset-0 z-40"
            onClick={() => setMenu(null)}
            onContextMenu={(e) => {
              e.preventDefault();
              setMenu(null);
            }}
          />
          <div
            className="fixed z-50 w-52 overflow-hidden rounded-lg border border-zinc-700 bg-zinc-800 py-1 text-sm shadow-xl"
            style={{ top: menu.y, left: menu.x }}
          >
            <button
              type="button"
              disabled={toggle.isPending}
              onClick={() => toggle.mutate({ date: menu.date })}
              className="flex w-full cursor-pointer items-center gap-2 px-3 py-1.5 text-left text-zinc-200 hover:bg-zinc-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              <BloodDropIcon
                className={`h-3.5 w-3.5 shrink-0 ${
                  periodDays.has(menu.date) ? "text-red-500" : "text-zinc-500"
                }`}
              />
              menstruating
            </button>
          </div>
        </>
      )}
      {eventTagMenu}
      {eventEditor}
    </>
  );
}
