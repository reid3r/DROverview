import { describe, it, expect, beforeAll } from "vitest";
import { netHours, buildMonths, spreadHours } from "../../src/models/capacity";
import { solveSelection, type SelectionInput } from "../../src/models/selection";
import type { Solver } from "../../src/models/lp";
import { nodeSolver } from "../helpers/solver";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

describe("shared capacity function", () => {
  it("40 h a week, 20 workdays, season x1.2, 12 h off, 85% productive, 15% buffer = 130.05 h", () => {
    const r = netHours({ weeklyHours: 40, productiveShare: 0.85, workdaysPerWeek: 5 }, 20, 1.2, 0.15, 12);
    expect(r.paid).toBeCloseTo(192, 9); // 8 h x 20 x 1.2
    expect(r.productive).toBeCloseTo(153, 9); // (192 - 12) x 0.85
    expect(r.reserve).toBeCloseTo(22.95, 9);
    expect(r.net).toBeCloseTo(130.05, 9);
  });
  it("time off larger than paid hours gives zero, never negative", () => {
    expect(netHours({ weeklyHours: 10, productiveShare: 1, workdaysPerWeek: 5 }, 5, 1, 0, 99).net).toBe(0);
  });
  it("months start today: Dec 4 2026 (a Friday) leaves 20 of December's 23 workdays", () => {
    const share = Array(12).fill(1 / 12);
    const m = buildMonths("2026-12-04", 3, Array(12).fill(1), share);
    expect(m.map((x) => x.key)).toEqual(["2026-12", "2027-01", "2027-02"]);
    expect(m[0].fullWorkdays).toBe(23);
    expect(m[0].workdays).toBe(20);
    expect(m[1].workdays).toBe(21); // January 2027
    expect(m[2].workdays).toBe(20); // February 2027
    // The partial month gets its share in proportion to its remaining workdays.
    expect(m[0].returnShare).toBeCloseTo((1 / 12) * (20 / 23), 12);
    expect(m[1].returnShare).toBeCloseTo(1 / 12, 12);
  });
  it("spreading hours by weights keeps the total", () => {
    expect(spreadHours({ prep: 30 }, [1, 2, 3])).toEqual([{ prep: 5 }, { prep: 10 }, { prep: 15 }]);
    // Weights covering only part of the work (the rest falls outside the horizon).
    expect(spreadHours({ prep: 30 }, [1, 0], 3)).toEqual([{ prep: 10 }, {}]);
  });
});

describe("monthly plan: start-month choice (hand solved)", () => {
  // Owner has 10 h in January and 20 h in May. X needs 15 owner hours: it can start in January
  // (worth $1,000) or wait until May (worth $990, 1% less). Y needs 8 h in January, worth $800.
  // X in January does not fit (15 > 10), so the best plan is Y in January and X in May: $1,790.
  const input = (): SelectionInput => ({
    resources: [
      { id: "owner@2027-01", name: "Owner Jan", capacity: 10, skills: ["owner@2027-01"] },
      { id: "owner@2027-05", name: "Owner May", capacity: 20, skills: ["owner@2027-05"] },
    ],
    candidates: [
      { id: "X#start1", name: "X", value: 1000, hours: { "owner@2027-01": 15 }, group: "X", family: "X" },
      { id: "X#start5", name: "X", value: 990, hours: { "owner@2027-05": 15 }, group: "X", family: "X" },
      { id: "Y", name: "Y", value: 800, hours: { "owner@2027-01": 8 } },
    ],
  });
  it("picks Y now and X in May for $1,790", async () => {
    const r = await solveSelection(solver, input());
    expect(r.status).toBe("optimal");
    expect([...r.selectedIds].sort()).toEqual(["X#start5", "Y"]);
    expect(r.objective).toBe(1790);
  });
  it("with 25 h in January both start now for $1,800", async () => {
    const s = input();
    s.resources[0].capacity = 25;
    const r = await solveSelection(solver, s);
    expect([...r.selectedIds].sort()).toEqual(["X#start1", "Y"]);
    expect(r.objective).toBe(1800);
  });
  it("never runs two start months of the same engagement", async () => {
    const s = input();
    s.resources.forEach((x) => (x.capacity = 100));
    const r = await solveSelection(solver, s);
    expect(r.selectedIds.filter((id) => id.startsWith("X#")).length).toBe(1);
  });
});
