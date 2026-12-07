import { describe, it, expect, beforeAll } from "vitest";
import type { Solver } from "../../src/models/lp";
import { seedWorkspace } from "../../src/domain/seed";
import { buildSchedule } from "../../src/domain/planInputs";
import { solveSchedule } from "../../src/models/schedule";
import { nodeSolver } from "../helpers/solver";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

describe("schedule on the demo data with real step deadlines (Wed Dec 9)", () => {
  it("meets the three deadlines inside the window, each exactly on its day", async () => {
    const b = buildSchedule(seedWorkspace("2026-12-09"));
    const due = Object.fromEntries(b.input.tasks.filter((t) => t.due !== null && t.due !== undefined).map((t) => [t.id, t.due]));
    expect(due).toEqual({ "eng-okafor--review": 2, "eng-greenleaf--signoff": 3, "eng-patel--signoff": 1 });
    const r = await solveSchedule(solver, b.input);
    expect(r.status).toBe("optimal");
    expect(r.message).toMatch(/All 3 steps with a deadline in these days meet it/);
    for (const [id, d] of Object.entries(due)) expect(r.plans.find((p) => p.id === id)!.finishDay).toBeLessThanOrEqual(d as number);
    // Hand check: Okafor prep is 10 h and Marcus has 5.78 h a day, so prep ends day 1 and review can only be day 2: the deadline binds.
    expect(r.plans.find((p) => p.id === "eng-okafor--prep")!.finishDay).toBe(1);
    expect(r.plans.find((p) => p.id === "eng-okafor--review")!.finishDay).toBe(2);
    expect(r.plans.every((p) => p.carriedHours === 0)).toBe(true);
  });

  it("an impossible deadline is reported late by the right amount, never moved", async () => {
    const b = buildSchedule(seedWorkspace("2026-12-09"));
    b.input.tasks.find((t) => t.id === "eng-okafor--review")!.due = 1;
    const r = await solveSchedule(solver, b.input);
    const late = r.plans.filter((p) => p.lateDays > 0);
    expect(late.map((p) => [p.id, p.lateDays])).toEqual([["eng-okafor--review", 1]]);
    expect(r.issues.some((i) => i.kind === "deadline" && i.taskIds.includes("eng-okafor--review"))).toBe(true);
  });
});
