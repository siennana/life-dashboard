import { useMemo } from "react";
import { useQuery } from "@tanstack/react-query";
import type { CalendarEvent, ExerciseRow } from "@life/shared";
import { getCalendarEvents, getExercises } from "../api";
import { durationLabel } from "./duration";
import { TagMarks } from "./tags";

// Shared calendar building blocks used by BOTH the full Calendar page and the
// Home "this week" widget, so fetching, grouping, and chip rendering live once.

export const WEEKDAYS = ["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"];

export const dateKey = (y: number, m: number, d: number) =>
  `${y}-${String(m + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;

// "30m gym" / "32m 45s run" when a duration was logged, otherwise just "gym".
export const chipLabel = (e: ExerciseRow) =>
  e.totalTime != null ? `${durationLabel(e.totalTime)} ${e.type}` : e.type;

const localKey = (d: Date) => dateKey(d.getFullYear(), d.getMonth(), d.getDate());

// Every local calendar day an event covers, first to last. `end` is exclusive
// (an all-day event ends at the midnight after its last day; a timed event
// ending exactly at midnight doesn't reach into the next day), and a missing
// end means the start day only.
export function eventDays(e: CalendarEvent): string[] {
  const start = new Date(e.start);
  const days = [localKey(start)];
  if (!e.end) return days;
  const last = localKey(new Date(new Date(e.end).getTime() - 1));
  const d = new Date(start.getFullYear(), start.getMonth(), start.getDate());
  // Capped so a malformed end can't spin out thousands of days.
  for (let i = 0; i < 366 && days[days.length - 1]! < last; i++) {
    d.setDate(d.getDate() + 1);
    days.push(localKey(d));
  }
  return days;
}

// The days an event gets a month-grid chip on: every day it covers, except
// that a timed event shorter than 24h (a late night running past midnight)
// stays on its start day — the schedule timeline still shows its tail.
export function eventChipDays(e: CalendarEvent): string[] {
  const days = eventDays(e);
  const short =
    !e.allDay &&
    e.end != null &&
    new Date(e.end).getTime() - new Date(e.start).getTime() < 24 * 3600_000;
  return short ? days.slice(0, 1) : days;
}

// "9:30 AM Dentist" for a timed event on its start day; just the title for
// all-day events and for the later days of a multi-day one (`day` = the cell
// being labelled; omit for the start day).
export const eventLabel = (e: CalendarEvent, day?: string) =>
  e.allDay || (day != null && day !== localKey(new Date(e.start)))
    ? e.title
    : `${new Date(e.start).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })} ${e.title}`;

// Hover tooltip for an event chip/block: location plus any tags, so tagged
// events are identifiable even where the hashtag marks don't fit.
export const eventHoverTitle = (e: CalendarEvent) =>
  [e.location, e.tags.map((t) => `#${t.name}`).join(" ")].filter(Boolean).join("\n") ||
  undefined;

// Calendar events on one local day, split into all-day and timed (timed sorted
// by start). Shares the ["calendar-events"] query — no extra fetch.
export function useCalendarEventsOn(date: string) {
  const events = useQuery({ queryKey: ["calendar-events"], queryFn: getCalendarEvents });
  return useMemo(() => {
    const allDay: CalendarEvent[] = [];
    const timed: CalendarEvent[] = [];
    for (const e of events.data?.events ?? []) {
      if (!eventDays(e).includes(date)) continue;
      (e.allDay ? allDay : timed).push(e);
    }
    timed.sort((a, b) => a.start.localeCompare(b.start));
    return { allDay, timed };
  }, [events.data, date]);
}

// Fetches exercises + iCloud events once (React Query dedupes across mounts)
// and groups both by YYYY-MM-DD.
export function useDayData() {
  const exercises = useQuery({ queryKey: ["exercises"], queryFn: getExercises });
  const calEvents = useQuery({ queryKey: ["calendar-events"], queryFn: getCalendarEvents });

  const byDay = useMemo(() => {
    const map = new Map<string, ExerciseRow[]>();
    for (const e of exercises.data?.exercises ?? []) {
      const list = map.get(e.date) ?? [];
      list.push(e);
      map.set(e.date, list);
    }
    return map;
  }, [exercises.data]);

  // Events per local day (a multi-day event lands on each day it covers);
  // the API returns them start-ordered.
  const eventsByDay = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    for (const e of calEvents.data?.events ?? []) {
      for (const key of eventChipDays(e)) {
        const list = map.get(key) ?? [];
        list.push(e);
        map.set(key, list);
      }
    }
    return map;
  }, [calEvents.data]);

  return { byDay, eventsByDay, exercises, calEvents };
}

// The chips for a single day: violet iCloud events first, then blue exercises.
// `onEventContextMenu` (Calendar page only) opens the event tag menu on
// right-click; event chips show a hashtag mark per applied tag.
export function DayChips({
  date,
  dayEvents,
  entries,
  onEventContextMenu,
}: {
  // The day these chips sit on — lets a multi-day event drop its start time
  // on the days after the first.
  date?: string;
  dayEvents: CalendarEvent[];
  entries: ExerciseRow[];
  onEventContextMenu?: (e: React.MouseEvent, event: CalendarEvent) => void;
}) {
  if (dayEvents.length === 0 && entries.length === 0) return null;
  return (
    <div className="mt-1 space-y-1">
      {dayEvents.map((e) => (
        <div
          key={`cal-${e.id}`}
          title={eventHoverTitle(e)}
          onContextMenu={onEventContextMenu ? (ev) => onEventContextMenu(ev, e) : undefined}
          className="flex items-center gap-1 rounded bg-violet-500/15 px-1.5 py-0.5 text-xs text-violet-300 ring-1 ring-inset ring-violet-500/30"
        >
          <span className="min-w-0 flex-1 truncate">{eventLabel(e, date)}</span>
          {e.tags.length > 0 && <TagMarks tags={e.tags} />}
        </div>
      ))}
      {entries.map((e) => (
        <div
          key={e.id}
          title={e.description ?? undefined}
          className="truncate rounded bg-blue-500/15 px-1.5 py-0.5 text-xs text-blue-300 ring-1 ring-inset ring-blue-500/30"
        >
          {chipLabel(e)}
        </div>
      ))}
    </div>
  );
}
