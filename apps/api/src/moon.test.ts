import { describe, expect, it } from "vitest";
import { moonElongation, moonPhaseForDay } from "./moon";

const utcDay = (y: number, m: number, d: number) =>
  moonPhaseForDay(Date.UTC(y, m - 1, d), Date.UTC(y, m - 1, d + 1));

// Smallest angular distance between two bearings, in degrees.
const apart = (a: number, b: number) => Math.abs(((a - b + 540) % 360) - 180);

describe("moonElongation", () => {
  // Published instants of principal phases (UTC); the series is good to
  // ~0.3 degrees, so 1 degree (about 2 hours) is a comfortable bound.
  it("is ~0 at a new moon", () => {
    expect(apart(moonElongation(Date.UTC(2024, 3, 8, 18, 21)), 0)).toBeLessThan(1);
    expect(apart(moonElongation(Date.UTC(2000, 0, 6, 18, 14)), 0)).toBeLessThan(1);
  });
  it("is ~180 at a full moon", () => {
    expect(apart(moonElongation(Date.UTC(2024, 3, 23, 23, 49)), 180)).toBeLessThan(1);
    expect(apart(moonElongation(Date.UTC(2025, 2, 14, 6, 55)), 180)).toBeLessThan(1);
  });
  it("is ~90 at a first quarter", () => {
    expect(apart(moonElongation(Date.UTC(2024, 3, 15, 19, 13)), 90)).toBeLessThan(1);
  });
});

describe("moonPhaseForDay", () => {
  it("names the day containing a principal phase", () => {
    expect(utcDay(2024, 4, 8)).toMatchObject({ phase: "new", principal: true });
    expect(utcDay(2024, 4, 15)).toMatchObject({ phase: "first-quarter", principal: true });
    expect(utcDay(2025, 3, 14)).toMatchObject({ phase: "full", label: "Full moon" });
  });

  it("gives neighbouring days the intermediate phase", () => {
    expect(utcDay(2024, 4, 7)).toMatchObject({ phase: "waning-crescent", principal: false });
    expect(utcDay(2024, 4, 9)).toMatchObject({ phase: "waxing-crescent", principal: false });
    expect(utcDay(2025, 3, 13).phase).toBe("waxing-gibbous");
    expect(utcDay(2025, 3, 15).phase).toBe("waning-gibbous");
  });

  it("reports illumination between 0 and 1", () => {
    expect(utcDay(2024, 4, 8).illumination).toBeLessThan(0.02);
    expect(utcDay(2025, 3, 14).illumination).toBeGreaterThan(0.98);
  });

  it("has exactly one day per principal phase across a lunation", () => {
    const names: string[] = [];
    for (let d = 1; d <= 30; d++) {
      const r = utcDay(2026, 6, d);
      if (r.principal) names.push(r.phase);
    }
    expect(new Set(names).size).toBe(names.length);
    expect(names.length).toBeGreaterThanOrEqual(4);
  });
});
