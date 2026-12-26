import { randomUUID } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { events, eventTags, type Db } from "@life/db";
import type { CalendarEventInput } from "@life/shared";

// Calendar events created in the dashboard itself. They live in the generic
// `events` table like every manual entry: source "manual", type
// "calendar-event" (the type iCloud events use, so the calendar reads both
// with one query), externalId a randomUUID. Nothing is written to iCloud.

// The calendar name local events report (drives the Events filter checklist).
export const LOCAL_CALENDAR = "Local";

const isLocalEvent = (id: number) =>
  and(eq(events.id, id), eq(events.source, "manual"), eq(events.type, "calendar-event"));

const columns = (input: CalendarEventInput) => ({
  title: input.title,
  startTs: new Date(input.start),
  // Exclusive end. A single all-day event has none; a multi-day all-day one
  // ends at the midnight after its last day.
  endTs: input.end ? new Date(input.end) : null,
  payload: {
    allDay: input.allDay,
    calendar: LOCAL_CALENDAR,
    location: input.location || null,
  },
});

export async function createLocalEvent(db: Db, input: CalendarEventInput) {
  const row = (
    await db
      .insert(events)
      .values({
        source: "manual",
        externalId: randomUUID(),
        type: "calendar-event",
        ...columns(input),
      })
      .returning({ id: events.id })
  )[0]!;
  return { id: row.id };
}

// Full-replace edit (the form resubmits every field). Null when the id isn't
// a local event - synced iCloud events are never editable here.
export async function updateLocalEvent(db: Db, id: number, input: CalendarEventInput) {
  const rows = await db
    .update(events)
    .set({ ...columns(input), updatedAt: new Date() })
    .where(isLocalEvent(id))
    .returning({ id: events.id });
  return rows[0] ? { id: rows[0].id } : null;
}

// Deletes a local event and its tags (keyed on the externalId, which nothing
// will ever reuse). False when the id isn't a local event.
export async function deleteLocalEvent(db: Db, id: number): Promise<boolean> {
  const deleted = await db
    .delete(events)
    .where(isLocalEvent(id))
    .returning({ externalId: events.externalId });
  if (!deleted[0]) return false;
  await db.delete(eventTags).where(eq(eventTags.eventExternalId, deleted[0].externalId));
  return true;
}
