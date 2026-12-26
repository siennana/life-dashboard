import type { CalendarEvent } from "@life/shared";
import { ScheduleTimeline } from "./ScheduleTimeline";

// Expanded-day schedule: a single-column ScheduleTimeline (the same component
// the week scan uses), so the day and week views can never show different
// schedules. `showLabel` toggles the "Schedule" heading.
export function DaySchedule({
  date,
  showLabel = true,
  showExercise,
  hiddenCalendars,
  hiddenEventTags,
  onEventContextMenu,
  onAddEvent,
}: {
  date: string;
  showLabel?: boolean;
  showExercise?: boolean;
  hiddenCalendars?: ReadonlySet<string>;
  hiddenEventTags?: ReadonlySet<number>;
  onEventContextMenu?: (e: React.MouseEvent, event: CalendarEvent) => void;
  // Opens the host's new-event dialog for this day; omit to hide the button.
  onAddEvent?: (date: string) => void;
}) {
  return (
    <div className="flex min-h-0 flex-1 flex-col">
      {showLabel && (
        <div className="flex items-center justify-between">
          <span className="text-[11px] font-medium uppercase tracking-wide text-zinc-500">
            Schedule
          </span>
          {onAddEvent && (
            <button
              type="button"
              onClick={() => onAddEvent(date)}
              className="rounded px-1.5 text-[11px] font-medium text-emerald-400 hover:bg-zinc-800 hover:text-emerald-300"
            >
              + Event
            </button>
          )}
        </div>
      )}
      <ScheduleTimeline
        dates={[date]}
        gutter={34}
        className="min-h-16 flex-1"
        showExercise={showExercise}
        hiddenCalendars={hiddenCalendars}
        hiddenEventTags={hiddenEventTags}
        onEventContextMenu={onEventContextMenu}
      />
    </div>
  );
}
