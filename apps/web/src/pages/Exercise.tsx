import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import {
  EXERCISE_TYPES,
  type ExerciseInput,
  type ExerciseRow,
  type ExerciseType,
} from "@life/shared";
import { addExercise, deleteExercise, getExercises, updateExercise } from "../api";
import { ActivityCards } from "../components/ExerciseActivity";
import { SlideDown } from "../components/SlideDown";
import { durationLabel } from "../lib/duration";
import { localToday as today, PeriodHeader, usePeriodNav } from "../lib/timeframe";
import { useInlineEdit } from "../lib/useInlineEdit";

const prettyDate = (d: string) =>
  new Date(`${d}T12:00:00`).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    year: "numeric",
  });

// "09:00" -> "9:00 AM"
const prettyTime = (t: string) => {
  const [h, m] = t.split(":").map(Number);
  const d = new Date();
  d.setHours(h ?? 0, m ?? 0, 0, 0);
  return d.toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" });
};

const fieldClass =
  "w-full rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-zinc-500 focus:outline-none";

// Segmented hh:mm:ss duration field — the format is structural (like the
// native time input next to it), so nothing invalid can be typed: digit-only
// segments, mm/ss clamped to 59, focus auto-advances after two digits.
// All-empty = no duration. Emits MINUTES (seconds in the fraction) to match
// how exercise durations are stored.
function DurationInput({
  value,
  onChange,
}: {
  value: number | null;
  onChange: (mins: number | null) => void;
}) {
  const [h, setH] = useState("");
  const [m, setM] = useState("");
  const [s, setS] = useState("");
  const mRef = useRef<HTMLInputElement>(null);
  const sRef = useRef<HTMLInputElement>(null);

  // Adopt external value changes (edit prefill, clear-on-save) without
  // fighting in-progress typing: skip when the prop is what we last emitted.
  const lastEmitted = useRef<number | null>(null);
  useEffect(() => {
    if (value === lastEmitted.current) return;
    lastEmitted.current = value;
    if (value == null) {
      setH("");
      setM("");
      setS("");
      return;
    }
    const total = Math.round(value * 60);
    const hh = Math.floor(total / 3600);
    setH(hh > 0 ? String(hh) : "");
    setM(String(Math.floor((total % 3600) / 60)).padStart(2, "0"));
    setS(String(total % 60).padStart(2, "0"));
  }, [value]);

  function emit(hs: string, ms: string, ss: string) {
    const next =
      hs === "" && ms === "" && ss === ""
        ? null
        : Number(hs || 0) * 60 + Number(ms || 0) + Number(ss || 0) / 60;
    lastEmitted.current = next;
    onChange(next);
  }

  const handle =
    (which: "h" | "m" | "s") => (e: React.ChangeEvent<HTMLInputElement>) => {
      let v = e.target.value.replace(/\D/g, "").slice(0, 2);
      if (which !== "h" && v !== "" && Number(v) > 59) v = "59";
      const [nh, nm, ns] =
        which === "h" ? [v, m, s] : which === "m" ? [h, v, s] : [h, m, v];
      setH(nh);
      setM(nm);
      setS(ns);
      emit(nh, nm, ns);
      if (v.length === 2) {
        const next = which === "h" ? mRef.current : which === "m" ? sRef.current : null;
        next?.focus();
        next?.select();
      }
    };

  // Pad to two digits on blur so a lone "5" settles as "05", like the native
  // control (display only — the emitted minutes don't change). Functional
  // update, because auto-advance blurs the segment in the same tick as its
  // last change and a captured value would stomp it.
  const pad = (set: React.Dispatch<React.SetStateAction<string>>) => () =>
    set((v) => (v.length === 1 ? `0${v}` : v));

  const segClass =
    "w-7 bg-transparent text-center tabular-nums text-zinc-100 placeholder:text-zinc-500 focus:outline-none";
  return (
    <div className="mt-1 flex items-center rounded-lg border border-zinc-700 bg-zinc-800 px-3 py-2 text-sm focus-within:border-zinc-500">
      <input
        type="text"
        inputMode="numeric"
        value={h}
        onChange={handle("h")}
        placeholder="hh"
        aria-label="Hours"
        className={segClass}
      />
      <span className="text-zinc-500">:</span>
      <input
        ref={mRef}
        type="text"
        inputMode="numeric"
        value={m}
        onChange={handle("m")}
        onBlur={pad(setM)}
        placeholder="mm"
        aria-label="Minutes"
        className={segClass}
      />
      <span className="text-zinc-500">:</span>
      <input
        ref={sRef}
        type="text"
        inputMode="numeric"
        value={s}
        onChange={handle("s")}
        onBlur={pad(setS)}
        placeholder="ss"
        aria-label="Seconds"
        className={segClass}
      />
    </div>
  );
}

function LogForm({
  editing,
  onDone,
  inline = false,
}: {
  editing: ExerciseRow | null;
  onDone: () => void;
  inline?: boolean;
}) {
  const queryClient = useQueryClient();
  const [type, setType] = useState<ExerciseType>("run");
  const [date, setDate] = useState(today());
  const [time, setTime] = useState("");
  const [description, setDescription] = useState("");
  const [elapsed, setElapsed] = useState<number | null>(null); // minutes
  const [distance, setDistance] = useState("");
  const [calories, setCalories] = useState("");

  function clearForm() {
    setType("run");
    setDate(today());
    setTime("");
    setDescription("");
    setElapsed(null);
    setDistance("");
    setCalories("");
  }

  // Entering edit mode prefills the form with the chosen workout.
  useEffect(() => {
    if (!editing) return;
    setType(editing.type);
    setDate(editing.date);
    setTime(editing.time ?? "");
    setDescription(editing.description ?? "");
    setElapsed(editing.totalTime ?? null);
    setDistance(editing.distanceMiles != null ? String(editing.distanceMiles) : "");
    setCalories(editing.caloriesBurned != null ? String(editing.caloriesBurned) : "");
  }, [editing]);

  const add = useMutation({
    mutationFn: (input: ExerciseInput) =>
      editing ? updateExercise(editing.id, input) : addExercise(input),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["exercises"] });
      clearForm();
      onDone();
    },
  });

  const [confirmDelete, setConfirmDelete] = useState(false);
  const del = useMutation({
    mutationFn: () => deleteExercise(editing!.id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ["exercises"] });
      onDone();
    },
  });

  function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    const input: ExerciseInput = {
      type,
      date,
      ...(time !== "" ? { time } : {}),
      ...(description.trim() ? { description: description.trim() } : {}),
      ...(elapsed != null ? { totalTime: elapsed } : {}),
      ...(distance !== "" ? { distanceMiles: Number(distance) } : {}),
      ...(calories !== "" ? { caloriesBurned: Number(calories) } : {}),
    };
    add.mutate(input);
  }

  return (
    <form
      onSubmit={onSubmit}
      className={`rounded-xl border border-zinc-800 p-5 ${inline ? "bg-zinc-950/60" : "mt-3 bg-zinc-900"}`}
    >
      <h2 className="text-sm font-medium uppercase tracking-wide text-zinc-400">
        {editing ? "Edit workout" : "Log a workout"}
      </h2>
      <div className="mt-4 grid grid-cols-1 gap-4 sm:grid-cols-2">
        <label className="block">
          <span className="text-xs text-zinc-500">Type *</span>
          <select
            value={type}
            onChange={(e) => setType(e.target.value as ExerciseType)}
            className={`${fieldClass} mt-1 capitalize`}
          >
            {EXERCISE_TYPES.map((t) => (
              <option key={t} value={t} className="capitalize">
                {t}
              </option>
            ))}
          </select>
        </label>
        <div className="grid grid-cols-2 gap-2">
          <label className="block">
            <span className="text-xs text-zinc-500">Date *</span>
            <input
              type="date"
              required
              value={date}
              onChange={(e) => setDate(e.target.value)}
              className={`${fieldClass} mt-1`}
            />
          </label>
          <label className="block">
            <span className="text-xs text-zinc-500">Time of day</span>
            <input
              type="time"
              value={time}
              onChange={(e) => setTime(e.target.value)}
              className={`${fieldClass} mt-1`}
            />
          </label>
        </div>
        <label className="block sm:col-span-2">
          <span className="text-xs text-zinc-500">Log</span>
          <input
            type="text"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="e.g. 5k tempo run, felt strong"
            className={`${fieldClass} mt-1`}
          />
        </label>
        <label className="block">
          <span className="text-xs text-zinc-500">Time elapsed</span>
          <DurationInput value={elapsed} onChange={setElapsed} />
        </label>
        <label className="block">
          <span className="text-xs text-zinc-500">Distance (mi)</span>
          <input
            type="number"
            min="0"
            step="any"
            value={distance}
            onChange={(e) => setDistance(e.target.value)}
            placeholder="3.1"
            className={`${fieldClass} mt-1`}
          />
        </label>
        <label className="block">
          <span className="text-xs text-zinc-500">Calories burned</span>
          <input
            type="number"
            min="0"
            step="any"
            value={calories}
            onChange={(e) => setCalories(e.target.value)}
            placeholder="300"
            className={`${fieldClass} mt-1`}
          />
        </label>
      </div>
      <div className="mt-4 flex items-center gap-3">
        <button
          type="submit"
          disabled={add.isPending}
          className="cursor-pointer rounded-lg bg-emerald-600 px-4 py-2 text-sm font-medium text-white hover:bg-emerald-500 disabled:cursor-not-allowed disabled:opacity-50"
        >
          {add.isPending ? "Saving…" : editing ? "Save changes" : "Add entry"}
        </button>
        <button
          type="button"
          onClick={() => {
            clearForm();
            onDone();
          }}
          className="rounded-lg border border-zinc-700 px-4 py-2 text-sm text-zinc-300 hover:bg-zinc-800"
        >
          Cancel
        </button>
        {add.isError && <span className="text-sm text-red-400">{(add.error as Error).message}</span>}
        {editing && (
          <div className="ml-auto flex items-center gap-2">
            {del.isError && (
              <span className="text-xs text-red-400">{(del.error as Error).message}</span>
            )}
            {confirmDelete ? (
              <>
                <span className="text-xs text-zinc-400">Delete this workout?</span>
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
  );
}

export function Exercise() {
  const exercises = useQuery({ queryKey: ["exercises"], queryFn: getExercises });
  const rows = exercises.data?.exercises ?? [];
  const [formOpen, setFormOpen] = useState(false);
  const nav = usePeriodNav();
  // The table shows only the viewed period's workouts (same window as the stats).
  const visible = useMemo(() => rows.filter((r) => nav.inPeriod(r.date)), [rows, nav.inPeriod]);
  const { editing, closing, open: openEdit, close: closeEdit } = useInlineEdit<ExerciseRow>();

  return (
    // Desktop pins the page to the viewport (main's py-10 = 5rem) so the
    // stats/form stay put and the table scrolls inside its own card; mobile
    // keeps the normal page scroll.
    <div className="flex flex-col md:h-[calc(100dvh-5rem)]">
      {/* Calendar-style control row above the cards, not inside them. */}
      <PeriodHeader nav={nav}>
        {!formOpen && (
          <button
            type="button"
            onClick={() => setFormOpen(true)}
            className="rounded-lg bg-emerald-600 px-3 py-1.5 text-sm font-medium text-white hover:bg-emerald-500"
          >
            + Add Entry
          </button>
        )}
      </PeriodHeader>
      <ActivityCards rows={rows} nav={nav} />

      {formOpen && <LogForm editing={null} onDone={() => setFormOpen(false)} />}

      <section className="mt-3 flex min-h-0 flex-1 flex-col">
        {exercises.isPending && <p className="text-zinc-400">Loading…</p>}
        {exercises.isError && (
          <p className="text-red-400">Couldn't load exercises — {(exercises.error as Error).message}</p>
        )}
        {exercises.isSuccess && rows.length === 0 && (
          <p className="text-zinc-400">No workouts logged yet — add your first above.</p>
        )}
        {rows.length > 0 && visible.length === 0 && (
          <p className="text-zinc-400">No workouts in {nav.label}.</p>
        )}

        {visible.length > 0 && (
          // max-h-full (not flex-1) so a short list keeps a snug border while
          // a long one caps at the leftover height and scrolls internally.
          <div className="max-h-full overflow-x-auto overflow-y-auto rounded-xl border border-zinc-800">
            <table className="w-full text-sm">
              {/* Sticky within the card's scroll, solid bg so rows pass under. */}
              <thead className="sticky top-0 z-10 bg-zinc-900">
                <tr className="border-b border-zinc-800 text-left text-xs uppercase tracking-wide text-zinc-500">
                  <th className="px-4 py-3 font-medium">Date</th>
                  <th className="px-4 py-3 font-medium">Type</th>
                  <th className="px-4 py-3 font-medium">Log</th>
                  <th className="px-4 py-3 text-right font-medium">Duration</th>
                  <th className="px-4 py-3 text-right font-medium">Distance</th>
                  <th className="px-4 py-3 text-right font-medium">Calories</th>
                  <th className="px-4 py-3" />
                </tr>
              </thead>
              <tbody>
                {visible.map((r) => {
                  const isEditing = editing?.id === r.id;
                  return (
                    <Fragment key={r.id}>
                      <tr
                        className={`border-b border-zinc-800/50 last:border-0 ${
                          isEditing ? "bg-zinc-800/40" : ""
                        }`}
                      >
                        <td className="whitespace-nowrap px-4 py-3 text-zinc-300">
                          <div>{prettyDate(r.date)}</div>
                          {r.time != null && (
                            <div className="text-xs text-zinc-500">{prettyTime(r.time)}</div>
                          )}
                        </td>
                        <td className="px-4 py-3">
                          <span className="rounded-full bg-zinc-800 px-2 py-0.5 text-xs capitalize text-zinc-200">
                            {r.type}
                          </span>
                        </td>
                        <td className="px-4 py-3 text-zinc-300">{r.description ?? "—"}</td>
                        <td className="px-4 py-3 text-right tabular-nums text-zinc-300">
                          {r.totalTime == null ? "—" : durationLabel(r.totalTime)}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-zinc-300">
                          {r.distanceMiles == null ? "—" : `${r.distanceMiles} mi`}
                        </td>
                        <td className="px-4 py-3 text-right tabular-nums text-zinc-300">
                          {r.caloriesBurned == null ? "—" : `${r.caloriesBurned} cal`}
                        </td>
                        <td className="px-4 py-3 text-right">
                          <button
                            type="button"
                            onClick={() => (isEditing ? closeEdit() : openEdit(r))}
                            className="text-xs text-zinc-500 hover:text-zinc-200"
                          >
                            {isEditing ? "Close" : "Edit"}
                          </button>
                        </td>
                      </tr>
                      {isEditing && (
                        <tr className="bg-zinc-800/40">
                          <td colSpan={7} className="p-0">
                            <SlideDown open={!closing}>
                              <div className="px-3 pb-3">
                                <LogForm inline editing={r} onDone={closeEdit} />
                              </div>
                            </SlideDown>
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
