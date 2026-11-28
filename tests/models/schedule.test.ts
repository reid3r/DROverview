import { describe, it, expect, beforeAll } from "vitest";
import { solveSchedule, findCycle, type ScheduleInput } from "../../src/models/schedule";
import type { Solver } from "../../src/models/lp";
import { nodeSolver } from "../helpers/solver";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

/** Independent checker: verifies a returned plan against every constraint, without the solver. */
function checkPlan(input: ScheduleInput, plans: Awaited<ReturnType<typeof solveSchedule>>["plans"], enforceDeadlines = true) {
  const T = input.days.length;
  const byId = new Map(plans.map((p) => [p.id, p]));
  for (const e of input.employees) {
    for (let t = 0; t < T; t++) {
      const used = plans.filter((p) => p.assignee === e.id).reduce((s, p) => s + p.hoursByDay[t], 0);
      expect(used).toBeLessThanOrEqual(e.capacityByDay[t] + 1e-6);
    }
  }
  for (const task of input.tasks) {
    const p = byId.get(task.id)!;
    expect(p.assignee).not.toBeNull();
    const emp = input.employees.find((e) => e.id === p.assignee)!;
    expect(emp.skills).toContain(task.skill);
    const worked = p.hoursByDay.reduce((s, x) => s + x, 0);
    expect(worked).toBeLessThanOrEqual(task.hours + 1e-6);
    for (let t = 0; t < (task.release ?? 0); t++) expect(p.hoursByDay[t]).toBe(0);
    for (const pre of task.predecessors ?? []) {
      const pp = byId.get(pre)!;
      const firstWork = p.hoursByDay.findIndex((x) => x > 1e-6);
      if (firstWork >= 0) {
        expect(pp.finishDay).not.toBeNull();
        expect(firstWork).toBeGreaterThan(pp.finishDay!);
      }
    }
    if (enforceDeadlines && task.due !== null && task.due !== undefined && task.due < T) {
      expect(p.finishDay).not.toBeNull();
      expect(p.finishDay!).toBeLessThanOrEqual(task.due);
    }
    if (task.lockedAssignee) expect(p.assignee).toBe(task.lockedAssignee);
  }
}

function specAssignment(e1Day2 = 4): ScheduleInput {
  return {
    days: ["d1", "d2"],
    employees: [
      { id: "E1", name: "E1", skills: ["prep", "review"], capacityByDay: [4, e1Day2], costPerHour: 90 },
      { id: "E2", name: "E2", skills: ["prep"], capacityByDay: [4, 4], costPerHour: 45 },
    ],
    tasks: [
      { id: "prep", name: "Preparation", skill: "prep", hours: 4, due: 1 },
      { id: "rev", name: "Review", skill: "review", hours: 2, due: 1, predecessors: ["prep"] },
    ],
  };
}

describe("schedule: spec assignment fixture", () => {
  it("assigns preparation to E2 and review to E1, review after preparation", async () => {
    const input = specAssignment();
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("optimal");
    const prep = r.plans.find((p) => p.id === "prep")!;
    const rev = r.plans.find((p) => p.id === "rev")!;
    expect(prep.assignee).toBe("E2");
    expect(rev.assignee).toBe("E1");
    expect(prep.finishDay).toBe(0);
    expect(rev.finishDay).toBe(1);
    checkPlan(input, r.plans);
  });

  it("is infeasible when E1 has no time for review after preparation, and says which deadline fails", async () => {
    const input = specAssignment(0);
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("infeasible");
    expect(r.issues.some((i) => i.kind === "deadline" && i.taskIds.includes("rev"))).toBe(true);
  });

  it("never double books an employee", async () => {
    const input: ScheduleInput = {
      days: ["d1"],
      employees: [{ id: "E", name: "E", skills: ["prep"], capacityByDay: [5], costPerHour: 50 }],
      tasks: [
        { id: "a", name: "A", skill: "prep", hours: 3, due: 0 },
        { id: "b", name: "B", skill: "prep", hours: 3, due: 0 },
      ],
    };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("infeasible");
    checkPlan(input, r.plans, false);
  });

  it("rejects cyclic dependencies before solving", async () => {
    const input: ScheduleInput = {
      days: ["d1", "d2"],
      employees: [{ id: "E", name: "E", skills: ["prep"], capacityByDay: [8, 8], costPerHour: 50 }],
      tasks: [
        { id: "a", name: "A", skill: "prep", hours: 1, predecessors: ["b"] },
        { id: "b", name: "B", skill: "prep", hours: 1, predecessors: ["a"] },
      ],
    };
    expect(findCycle(input.tasks)).not.toBeNull();
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("invalid");
    expect(r.issues[0].kind).toBe("cycle");
  });

  it("rejects a task nobody is qualified for", async () => {
    const r = await solveSchedule(solver, {
      days: ["d1"],
      employees: [{ id: "E", name: "E", skills: ["prep"], capacityByDay: [8], costPerHour: 50 }],
      tasks: [{ id: "a", name: "Owner sign-off", skill: "owner", hours: 1 }],
    });
    expect(r.status).toBe("invalid");
    expect(r.issues[0].kind).toBe("no-eligible");
  });

  it("keeps locked assignments even when someone cheaper is free", async () => {
    const input: ScheduleInput = {
      days: ["d1"],
      employees: [
        { id: "A", name: "A", skills: ["prep"], capacityByDay: [8], costPerHour: 100 },
        { id: "B", name: "B", skills: ["prep"], capacityByDay: [8], costPerHour: 10 },
      ],
      tasks: [{ id: "t", name: "T", skill: "prep", hours: 2, lockedAssignee: "A" }],
    };
    const r = await solveSchedule(solver, input);
    expect(r.plans[0].assignee).toBe("A");
    checkPlan(input, r.plans);
  });

  it("spreads a long task across days and carries over what does not fit", async () => {
    const input: ScheduleInput = {
      days: ["d1", "d2"],
      employees: [{ id: "E", name: "E", skills: ["prep"], capacityByDay: [3, 3], costPerHour: 50 }],
      tasks: [{ id: "t", name: "Big return", skill: "prep", hours: 10, due: null }],
    };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("optimal");
    expect(r.plans[0].hoursByDay).toEqual([3, 3]);
    expect(r.plans[0].carriedHours).toBe(4);
    expect(r.plans[0].finishDay).toBeNull();
  });

  it("respects release dates and prefers the current owner when costs are equal", async () => {
    const input: ScheduleInput = {
      days: ["d1", "d2", "d3"],
      employees: [
        { id: "A", name: "A", skills: ["prep"], capacityByDay: [8, 8, 8], costPerHour: 50 },
        { id: "B", name: "B", skills: ["prep"], capacityByDay: [8, 8, 8], costPerHour: 50 },
      ],
      tasks: [{ id: "t", name: "T", skill: "prep", hours: 2, release: 1, currentAssignee: "B" }],
    };
    const r = await solveSchedule(solver, input);
    expect(r.plans[0].assignee).toBe("B");
    expect(r.plans[0].hoursByDay[0]).toBe(0);
    expect(r.plans[0].finishDay).toBe(1);
    checkPlan(input, r.plans);
  });

  it("handles a realistic 24-task, 4-person, 10-day instance quickly and validly", async () => {
    const days = Array.from({ length: 10 }, (_, i) => `d${i}`);
    const employees = [
      { id: "O", name: "Owner", skills: ["advisory", "review", "signoff", "prep"], capacityByDay: days.map(() => 5), costPerHour: 150 },
      { id: "P", name: "Senior", skills: ["prep", "review"], capacityByDay: days.map(() => 7), costPerHour: 60 },
      { id: "M", name: "Preparer", skills: ["prep"], capacityByDay: days.map(() => 7), costPerHour: 40 },
      { id: "J", name: "Part-time", skills: ["prep", "admin"], capacityByDay: days.map((_, i) => (i % 2 ? 0 : 4)), costPerHour: 30 },
    ];
    const tasks = [];
    for (let k = 0; k < 8; k++) {
      tasks.push({ id: `p${k}`, name: `Prep ${k}`, skill: "prep", hours: 3 + (k % 3), due: 9 });
      tasks.push({ id: `r${k}`, name: `Review ${k}`, skill: "review", hours: 1, due: 9, predecessors: [`p${k}`] });
      tasks.push({ id: `s${k}`, name: `Sign ${k}`, skill: "signoff", hours: 0.5, due: 9, predecessors: [`r${k}`] });
    }
    const input = { days, employees, tasks };
    const r = await solveSchedule(solver, input);
    expect(r.status).toBe("optimal");
    checkPlan(input, r.plans);
    expect(r.millis).toBeLessThan(10000);
  });
});
