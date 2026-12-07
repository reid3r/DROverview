import { describe, it, expect, beforeAll } from "vitest";
import { act, getState, resetDemo } from "../../src/app/store";
import { applySchedule, scheduleHash } from "../../src/app/planActions";
import { buildSchedule } from "../../src/domain/planInputs";
import { solveSchedule } from "../../src/models/schedule";
import type { ScheduleRun } from "../../src/domain/types";
import type { Solver } from "../../src/models/lp";
import { nodeSolver } from "../helpers/solver";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

async function propose(): Promise<ScheduleRun> {
  const ws = getState().ws;
  const built = buildSchedule(ws);
  const r = await solveSchedule(solver, built.input);
  return { id: "sch-test", at: "2026-12-09T10:00:00", inputHash: scheduleHash(ws), status: r.status, message: r.message, days: built.input.days, plans: r.plans, load: r.loadByEmployee, issues: r.issues, blocked: built.blocked, millis: 1, appliedAt: null };
}
const setRun = (run: ScheduleRun) => act((w) => ({ ...w, lastSchedule: run }));

describe("schedule approval rules", () => {
  it("refuses an invalid proposal", async () => {
    resetDemo();
    const run = await propose();
    setRun({ ...run, status: "infeasible" });
    expect(applySchedule(run.plans.map((p) => p.id))).toBe(false);
    expect(getState().ws.lastSchedule?.appliedAt).toBeNull();
  });

  it("refuses a stale proposal after work changes", async () => {
    resetDemo();
    const run = await propose();
    setRun(run);
    act((w) => ({ ...w, employees: w.employees.map((e, i) => (i === 1 ? { ...e, weeklyHours: e.weeklyHours - 5 } : e)) }));
    expect(applySchedule(run.plans.map((p) => p.id))).toBe(false);
    expect(getState().ws.lastSchedule?.appliedAt).toBeNull();
  });

  it("marks a partial approval and refuses approving the same proposal twice", async () => {
    resetDemo();
    const run = await propose();
    setRun(run);
    const ws = getState().ws;
    const changed = run.plans.filter((p) => p.assignee && ws.tasks.find((t) => t.id === p.id)?.assigneeId !== p.assignee).map((p) => p.id);
    const all = run.plans.map((p) => p.id);
    const approve = changed.length ? all.filter((id) => id !== changed[0]) : all;
    expect(applySchedule(approve)).toBe(true);
    const after = getState().ws.lastSchedule!;
    expect(after.appliedAt).not.toBeNull();
    expect(after.partial).toBe(changed.length > 0);
    if (changed.length) expect(getState().ws.tasks.find((t) => t.id === changed[0])?.assigneeId).toBe(ws.tasks.find((t) => t.id === changed[0])?.assigneeId);
    expect(applySchedule(all)).toBe(false);
  });
});
