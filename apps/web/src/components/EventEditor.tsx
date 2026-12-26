import { useEffect, useState } from "react";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { CalendarEvent, CalendarEventInput } from "@life/shared";
import { createCalendarEvent, deleteCalendarEvent, updateCalendarEvent } from "../api";

// Create / edit dialog for local calendar events (the ones stored in the
// dashboard, not iCloud). Hosts use the useEventEditor() hook: call
// `openNewEvent(date)` or `openEditEvent(event)` and render `eventEditor`
// once. The form works in local wall time and sends absolute instants; an
// event can run past its first day ("Ends on").

type EditorState = { date: string; event?: CalendarEvent };

const pad = (n: number) => String(n).padStart(2, "0");
const localDate = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const localTime = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
const addDays = (date: string, n: number) => {
  const d = new Date(`${date}T00:00:00`);
  d.setDate(d.getDate() + n);
  return localDate(d);
};
// The last day an event covers: its end is exclusive, so step back a moment.
const lastDay = (e: CalendarEvent) =>
  e.end ? localDate(new Date(new Date(e.end).getTime() - 1)) : localDate(new Date(e.start));

export function useEventEditor() {
  const [state, setState] = useState<EditorState | null>(null);
  const eventEditor = state ? (
    // Keyed so reopening for another event/day starts from fresh form state.
    <EventEditor key={state.event?.id ?? `new-${state.date}`} state={state} onClose={() => setState(null)} />
  ) : null;
  return {
    openNewEvent: (date: string) => setState({ date }),
    openEditEvent: (event: CalendarEvent) =>
      setState({ date: localDate(new Date(event.start)), event }),
    eventEditor,
    eventEditorOpen: state !== null,
  };
}

const fieldClass =
  "w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none";

function EventEditor({ state, onClose }: { state: EditorState; onClose: () => void }) {
  const editing = state.event;
  const queryClient = useQueryClient();
  const [title, setTitle] = useState(editing?.title ?? "");
  const [date, setDate] = useState(state.date);
  // Last day of the event; equal to `date` for a single-day one.
  const [endDate, setEndDate] = useState(editing ? lastDay(editing) : state.date);
  const [allDay, setAllDay] = useState(editing?.allDay ?? false);
  const [start, setStart] = useState(
    editing && !editing.allDay ? localTime(new Date(editing.start)) : "09:00",
  );
  const [end, setEnd] = useState(
    editing ? (editing.end && !editing.allDay ? localTime(new Date(editing.end)) : "") : "10:00",
  );
  const [location, setLocation] = useState(editing?.location ?? "");
  const [confirmDelete, setConfirmDelete] = useState(false);

  const done = () => {
    queryClient.invalidateQueries({ queryKey: ["calendar-events"] });
    queryClient.invalidateQueries({ queryKey: ["gayness"] });
    onClose();
  };
  const save = useMutation({
    mutationFn: (input: CalendarEventInput) =>
      editing ? updateCalendarEvent(editing.id, input) : createCalendarEvent(input),
    onSuccess: done,
  });
  const del = useMutation({
    mutationFn: () => deleteCalendarEvent(editing!.id),
    onSuccess: done,
  });

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const multiDay = endDate > date;
  // The end must come after the start: a later day, or a later time on the
  // same day. A timed event that runs past its first day needs an end time.
  const endInvalid =
    endDate < date ||
    (!allDay && (multiDay ? end === "" : end !== "" && end <= start));
  const canSave =
    title.trim() !== "" && date !== "" && endDate !== "" && (allDay || start !== "") && !endInvalid;

  function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSave) return;
    save.mutate({
      title: title.trim(),
      allDay,
      start: new Date(`${date}T${allDay ? "00:00" : start}:00`).toISOString(),
      end: allDay
        ? multiDay
          ? new Date(`${addDays(endDate, 1)}T00:00:00`).toISOString()
          : null
        : end === ""
          ? null
          : new Date(`${endDate}T${end}:00`).toISOString(),
      location: location.trim() || undefined,
    });
  }

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4"
      onPointerDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <form
        onSubmit={submit}
        className="w-full max-w-md rounded-xl border border-zinc-700 bg-zinc-900 p-5 shadow-xl"
      >
        <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-400">
          {editing ? "Edit event" : "New event"}
        </h2>
        <div className="mt-3 grid grid-cols-2 gap-3">
          <label className="col-span-2 block">
            <span className="text-xs text-zinc-500">Title</span>
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g. Dinner with friends"
              autoFocus
              className={`${fieldClass} mt-1`}
            />
          </label>
          <label className="block">
            <span className="text-xs text-zinc-500">Starts on</span>
            <input
              type="date"
              value={date}
              onChange={(e) => {
                // Moving the start keeps the event's length in days.
                const next = e.target.value;
                if (next && date && endDate) {
                  const span = Math.round(
                    (new Date(`${endDate}T00:00:00`).getTime() -
                      new Date(`${date}T00:00:00`).getTime()) /
                      86_400_000,
                  );
                  setEndDate(addDays(next, Math.max(span, 0)));
                }
                setDate(next);
              }}
              className={`${fieldClass} mt-1`}
            />
          </label>
          <label className="block">
            <span className="text-xs text-zinc-500">Ends on</span>
            <input
              type="date"
              value={endDate}
              min={date}
              onChange={(e) => setEndDate(e.target.value)}
              className={`${fieldClass} mt-1`}
            />
          </label>
          <label className="col-span-2 flex items-center gap-2 text-sm text-zinc-300">
            <input
              type="checkbox"
              checked={allDay}
              onChange={(e) => setAllDay(e.target.checked)}
              className="h-4 w-4 rounded border-zinc-600 bg-zinc-900"
            />
            All day
          </label>
          {!allDay && (
            <>
              <label className="block">
                <span className="text-xs text-zinc-500">Start time</span>
                <input
                  type="time"
                  value={start}
                  onChange={(e) => setStart(e.target.value)}
                  className={`${fieldClass} mt-1`}
                />
              </label>
              <label className="block">
                <span className="text-xs text-zinc-500">
                  {multiDay ? "End time" : "End time (optional)"}
                </span>
                <input
                  type="time"
                  value={end}
                  onChange={(e) => setEnd(e.target.value)}
                  className={`${fieldClass} mt-1`}
                />
              </label>
            </>
          )}
          <label className="col-span-2 block">
            <span className="text-xs text-zinc-500">Location (optional)</span>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              className={`${fieldClass} mt-1`}
            />
          </label>
        </div>
        {endInvalid && (
          <p className="mt-2 text-xs text-red-400">
            {!allDay && multiDay && end === ""
              ? "A multi-day event needs an end time."
              : "End must be after the start."}
          </p>
        )}
        {(save.isError || del.isError) && (
          <p className="mt-2 text-xs text-red-400">
            {((save.error ?? del.error) as Error).message}
          </p>
        )}
        <div className="mt-4 flex items-center gap-3">
          <button
            type="submit"
            disabled={!canSave || save.isPending}
            className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
          >
            {save.isPending ? "Saving…" : editing ? "Save changes" : "Add event"}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
          >
            Cancel
          </button>
          {editing && (
            <div className="ml-auto flex items-center gap-2">
              {confirmDelete ? (
                <>
                  <button
                    type="button"
                    onClick={() => del.mutate()}
                    disabled={del.isPending}
                    className="cursor-pointer rounded-lg bg-red-600 px-3 py-2 text-sm font-medium text-white hover:bg-red-500 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {del.isPending ? "Deleting…" : "Confirm"}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmDelete(false)}
                    className="rounded-lg border border-zinc-700 px-3 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
                  >
                    Keep
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmDelete(true)}
                  className="cursor-pointer rounded-lg border border-red-900/60 px-4 py-2 text-sm font-medium text-red-400 hover:bg-red-950/40"
                >
                  Delete
                </button>
              )}
            </div>
          )}
        </div>
      </form>
    </div>
  );
}
