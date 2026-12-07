import { describe, it, expect, beforeAll } from "vitest";
import { solveSchedule, cleanHours, HOUR_TOLERANCE, type ScheduleInput } from "../../src/models/schedule";
import { scheduleDue } from "../../src/domain/planInputs";
import type { Solver } from "../../src/models/lp";
import { nodeSolver } from "../helpers/solver";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

const emp = (id: string, skills: string[], caps: number[], cost = 50) => ({ id, name: id, skills, capacityByDay: caps, costPerHour: cost });

describe("schedule: hours tolerance", () => {
  it("treats solver noise as zero but keeps genuine small allocations", () => {
    expect(cleanHours(3e-7)).toBe(0);
    expect(cleanHours(HOUR_TOLERANCE / 2)).toBe(0);
    expect(cleanHours(0.05)).toBe(0.05); // 3 minutes is real work, never shown as 0
    expect(cleanHours(1.23456)).toBe(1.2346);
  });

  it("a 3 minute task is scheduled with its real hours and loads reconcile with plans", async () => {
    const input: ScheduleInput = { days: ["d1", "d2"], employees: [emp("A", ["admin"], [4, 4])], tasks: [{ id: "t", name: "File memo", skill: "admin", hours: 0.05 }] };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("optimal");
    const p = r.plans[0];
    expect(p.hoursByDay.reduce((s, x) => s + x, 0)).toBeCloseTo(0.05, 6);
    expect(p.hoursByDay.every((h) => h === 0 || h >= HOUR_TOLERANCE)).toBe(true);
    const load = r.loadByEmployee[0];
    expect(load.total).toBeCloseTo(0.05, 6);
    expect(load.capacityByDay).toEqual([4, 4]);
    load.byDay.forEach((h, t) => expect(h).toBeCloseTo(r.plans.reduce((s, q) => s + (q.assignee === "A" ? q.hoursByDay[t] : 0), 0), 6));
  });
});

describe("schedule: zero-hour milestones", () => {
  it("cannot complete before its predecessor finishes or before its release day", async () => {
    const input: ScheduleInput = {
      days: ["d1", "d2", "d3", "d4", "d5"],
      employees: [emp("P", ["prep"], [3, 3, 3, 3, 3]), emp("O", ["signoff"], [2, 2, 2, 2, 2])],
      tasks: [
        { id: "prep", name: "Prepare return", skill: "prep", hours: 5 }, // needs two days: finishes day 1
        { id: "ok", name: "Owner approval", skill: "signoff", hours: 0, predecessors: ["prep"] },
        { id: "rel", name: "Released milestone", skill: "signoff", hours: 0, release: 3 },
      ],
    };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("optimal");
    const prep = r.plans.find((p) => p.id === "prep")!;
    const ok = r.plans.find((p) => p.id === "ok")!;
    const rel = r.plans.find((p) => p.id === "rel")!;
    expect(prep.finishDay).toBe(1);
    expect(ok.finishDay).toBe(2); // next working day after the predecessor, never the same day
    expect(ok.hoursByDay.every((h) => h === 0)).toBe(true);
    expect(rel.finishDay).toBe(3);
  });
});

describe("schedule: deadlines", () => {
  const days = ["2026-12-09", "2026-12-10", "2026-12-11", "2026-12-14", "2026-12-15"]; // Wed..Tue, weekend between
  it("maps a weekend deadline to the last working day before it", () => {
    expect(scheduleDue(days, "2026-12-12")).toEqual({ due: 2, pastDue: false }); // Saturday -> Friday
    expect(scheduleDue(days, "2026-12-13")).toEqual({ due: 2, pastDue: false }); // Sunday -> Friday
    expect(scheduleDue(days, "2026-12-14")).toEqual({ due: 3, pastDue: false });
  });
  it("flags overdue work and leaves deadlines after the window unenforced", () => {
    expect(scheduleDue(days, "2026-12-01")).toEqual({ due: 0, pastDue: true });
    expect(scheduleDue(days, "2027-01-15")).toEqual({ due: null, pastDue: false });
    expect(scheduleDue(days, null)).toEqual({ due: null, pastDue: false });
  });
  it("never reports past-due work as on time", async () => {
    const input: ScheduleInput = { days: ["d1", "d2"], employees: [emp("A", ["prep"], [8, 8])], tasks: [{ id: "t", name: "Late return", skill: "prep", hours: 2, due: 0, pastDue: true }] };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("optimal");
    expect(r.plans[0].pastDue).toBe(true);
    expect(r.plans[0].finishDay).toBe(0);
    expect(r.message).toMatch(/past due/);
    expect(r.message).not.toMatch(/Every step meets its deadline/);
    expect(r.issues.some((i) => i.kind === "deadline" && i.taskIds.includes("t"))).toBe(true);
  });
  it("reports work that cannot meet its deadline as a repair proposal, not as feasible", async () => {
    const input: ScheduleInput = { days: ["d1", "d2"], employees: [emp("A", ["prep"], [2, 2])], tasks: [{ id: "t", name: "Big return", skill: "prep", hours: 6, due: 1 }] };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("infeasible");
    expect(r.plans[0].lateDays).toBeGreaterThan(0);
    expect(r.message).toMatch(/cannot all be met/);
  });
});

describe("schedule: capacity, qualification, locks", () => {
  it("respects time off (zero capacity days) and only qualified people", async () => {
    const input: ScheduleInput = {
      days: ["d1", "d2", "d3"],
      employees: [emp("R", ["review"], [0, 4, 4], 90), emp("P", ["prep"], [8, 8, 8], 40)],
      tasks: [{ id: "rv", name: "Technical review", skill: "review", hours: 3 }],
    };
    const r = await solveSchedule(solver, input);
    expect(r.plans[0].assignee).toBe("R");
    expect(r.plans[0].hoursByDay[0]).toBe(0);
    expect(r.plans[0].finishDay).toBe(1);
  });
  it("is invalid (not optimal) when a locked owner is not qualified", async () => {
    const input: ScheduleInput = { days: ["d1"], employees: [emp("A", ["prep"], [8]), emp("B", ["review"], [8])], tasks: [{ id: "t", name: "Review", skill: "review", hours: 1, lockedAssignee: "A" }] };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("invalid");
    expect(r.plans).toHaveLength(0);
  });
});

/** Independent exhaustive check on a tiny instance: try every owner pair and every whole-hour split. */
describe("schedule: exhaustive cross-check", () => {
  it("finds the same earliest finish as brute force", async () => {
    const caps = { A: [2, 2, 2], B: [3, 0, 3] };
    const input: ScheduleInput = {
      days: ["d1", "d2", "d3"],
      employees: [emp("A", ["prep"], caps.A), emp("B", ["prep"], caps.B)],
      tasks: [{ id: "x", name: "X", skill: "prep", hours: 3 }, { id: "y", name: "Y", skill: "prep", hours: 3 }],
    };
    const r = await solveSchedule(solver, input);
    const finish = (h: number, cap: number[], start = 0) => { let left = h; for (let t = start; t < cap.length; t++) { left -= cap[t]; if (left <= 1e-9) return t; } return Infinity; };
    // brute force: both on one person (shared capacity, X first) or one each
    let best = Infinity;
    for (const ox of ["A", "B"] as const) for (const oy of ["A", "B"] as const) {
      let sum: number;
      if (ox !== oy) sum = finish(3, caps[ox]) + finish(3, caps[oy]);
      else { const c = caps[ox]; const fx = finish(3, c); const rest = c.map((v, t) => (t < fx ? 0 : t === fx ? v - (3 - c.slice(0, t).reduce((s, q) => s + q, 0)) : v)); sum = fx + finish(3, rest); }
      best = Math.min(best, sum);
    }
    const got = r.plans.reduce((s, p) => s + (p.finishDay ?? Infinity), 0);
    expect(got).toBe(best);
  });
});

describe("schedule: work is front-loaded, no slivers", () => {
  it("a 6 h step with 5 h a day is split 5 then 1, not into an arbitrary sliver", async () => {
    const input: ScheduleInput = {
      days: ["d1", "d2", "d3"],
      employees: [emp("A", ["prep"], [5, 5, 5])],
      tasks: [
        { id: "x", name: "Prepare", skill: "prep", hours: 6 },
        { id: "y", name: "Small", skill: "prep", hours: 1 },
      ],
    };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("optimal");
    // Both finish as early as the hours allow: 7 h of work in 5 + 2.
    expect(r.loadByEmployee[0].byDay).toEqual([5, 2, 0]);
    for (const p of r.plans) for (const h of p.hoursByDay) expect(h === 0 || h >= 0.5).toBe(true);
  });

  it("the tie-break never overrides a cheaper qualified person", async () => {
    const input: ScheduleInput = {
      days: ["d1", "d2"],
      employees: [emp("cheap", ["prep"], [0, 4], 40), emp("dear", ["prep"], [4, 4], 160)],
      tasks: [{ id: "x", name: "Prepare", skill: "prep", hours: 3 }],
    };
    const r = await solveSchedule(solver, input);
    // Waiting a day costs one open step-day (10); the dear person costs 0.05 × 120 × 3 = 18 more. Cheap wins, on day 2.
    expect(r.plans[0].assignee).toBe("cheap");
    expect(r.plans[0].hoursByDay).toEqual([0, 3]);
  });
});
