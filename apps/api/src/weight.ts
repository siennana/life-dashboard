import { and, eq } from "drizzle-orm";
import { metrics, type Db } from "@life/db";
import type { WeightInput, WeightRow } from "@life/shared";

// Daily weigh-ins live in the generic `metrics` table: source "manual",
// name "weight", unit "lb", one row per day. Upserts key on the date, so
// re-entering a day's weight corrects it rather than duplicating.

export async function upsertWeight(db: Db, input: WeightInput): Promise<WeightRow> {
  const value = String(input.weightLbs);
  await db
    .insert(metrics)
    .values({ source: "manual", name: "weight", value, unit: "lb", date: input.date })
    .onConflictDoUpdate({
      target: [metrics.source, metrics.name, metrics.date],
      set: { value },
    });
  return { date: input.date, weightLbs: input.weightLbs };
}

// Returns false when no weigh-in exists on that date (so the route can 404).
export async function deleteWeight(db: Db, date: string): Promise<boolean> {
  const deleted = await db
    .delete(metrics)
    .where(and(eq(metrics.source, "manual"), eq(metrics.name, "weight"), eq(metrics.date, date)))
    .returning({ id: metrics.id });
  return deleted.length > 0;
}

export async function listWeights(db: Db): Promise<WeightRow[]> {
  const rows = await db
    .select()
    .from(metrics)
    .where(and(eq(metrics.source, "manual"), eq(metrics.name, "weight")));
  return rows
    .map((r) => ({ date: r.date, weightLbs: Number(r.value) }))
    .sort((a, b) => a.date.localeCompare(b.date));
}
