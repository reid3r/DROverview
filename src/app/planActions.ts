import type { PlanRun, Scenario, ScheduleRun, Workspace, Engagement, Employee, PlanSettings } from "../domain/types";
import { buildSelection, buildSchedule, hashInput, planView, totalHours, engagementOf, startOf } from "../domain/planInputs";
import { audit, newId, stamp, WorkflowError, roleLabel, notify } from "../domain/workflow";
import { runSelection, runSchedule } from "./solverClient";
import { act, getState, setBusy, toast } from "./store";

export function selectionHash(ws: Workspace): string {
  const view = planView(ws);
  const b = buildSelection(view);
  return hashInput({ i: b.input, base: view.plan.baseline });
}

export function currentRun(ws: Workspace): PlanRun | null {
  if (ws.activeScenarioId === "live") return ws.liveRun;
  return ws.scenarios.find((s) => s.id === ws.activeScenarioId)?.lastRun ?? null;
}

export async function runPlan(): Promise<void> {
  const { ws } = getState();
  const view = planView(ws);
  const built = buildSelection(view);
  const inputHash = hashInput({ i: built.input, base: view.plan.baseline });
  setBusy("plan", true);
  try {
    const { result, baseline } = await runSelection(built.input, view.plan.baseline);
    const all = [...built.candidates, ...built.commitments];
    // Strategy prospects come as start-month variants; report one outcome per engagement.
    const uniq = (ids: string[]) => [...new Set(ids.map(engagementOf))];
    const byEng = new Map<string, (typeof result.outcomes)[number]>();
    for (const o of result.outcomes) {
      const id = engagementOf(o.id);
      const prev = byEng.get(id);
      if (!prev || (o.selected && !prev.selected)) byEng.set(id, o);
    }
    const run: PlanRun = {
      id: newId("run"),
      at: stamp(ws),
      inputHash,
      scenarioId: ws.activeScenarioId,
      status: result.status,
      message: result.message,
      objective: result.objective,
      selectedIds: uniq(result.selectedIds),
      baseline: baseline ? { policy: view.plan.baseline, ...baseline, selectedIds: uniq(baseline.selectedIds) } : null,
      outcomes: [...byEng.values()].map((o) => {
        const id = engagementOf(o.id);
        const info = all.find((c) => c.engagement.id === id);
        const st = startOf(o.id);
        return {
          id,
          start: st === null ? null : (built.months[st]?.label ?? null),
          selected: o.selected,
          kind: o.kind,
          reason: o.reason,
          flipDelta: o.flipDelta ?? null,
          extraHours: o.extraHoursToAdd ?? null,
          value: info?.value ?? 0,
          hours: info ? totalHours(info.hours) : 0,
        };
      }),
      usage: result.usage,
      alternative: result.alternativeOptimum ? uniq(result.alternativeOptimum) : null,
      shortfall: result.shortfall,
      solves: result.solves,
      millis: Math.round(result.millis),
      mode: view.plan.capacityMode,
    };
    act((w) => {
      let next: Workspace;
      if (w.activeScenarioId === "live") next = { ...w, liveRun: run };
      else next = { ...w, scenarios: w.scenarios.map((s) => (s.id === w.activeScenarioId ? { ...s, lastRun: run } : s)) };
      return next;
    });
    if (result.status === "optimal") toast("Recommendation ready.", "success");
    else toast(result.message, "error");
  } catch (e) {
    toast(`The optimizer could not run: ${e instanceof Error ? e.message : String(e)}`, "error");
  } finally {
    setBusy("plan", false);
  }
}

/** Approved prospects move to "proposal" (selected is not the same as signed). Only on live data. */
export function applyPlan(approvedIds: string[]) {
  act(
    (ws, role) => {
      if (role.kind !== "manager") throw new WorkflowError("Only a manager can apply a plan.");
      if (ws.activeScenarioId !== "live") throw new WorkflowError("Switch to live data to apply a plan. Scenarios never change real work.");
      const run = ws.liveRun;
      if (!run || run.status !== "optimal") throw new WorkflowError("Run the plan first.");
      if (run.inputHash !== selectionHash(ws)) throw new WorkflowError("Inputs changed since this plan was run. Rerun it before applying.");
      const ok = new Set(run.selectedIds);
      const ids = approvedIds.filter((id) => ok.has(id));
      if (!ids.length) throw new WorkflowError("Choose at least one selected engagement to approve.");
      let next: Workspace = {
        ...ws,
        engagements: ws.engagements.map((e) => (ids.includes(e.id) && (e.stage === "prospect" || e.stage === "screening") ? { ...e, stage: "proposal" } : e)),
      };
      next = audit(next, roleLabel(ws, role), "Applied plan", `${ids.length} engagement${ids.length > 1 ? "s" : ""} moved to proposal. Run ${run.id}.`);
      return next;
    },
    { success: `Moved ${approvedIds.length} to proposal. Mark each one signed when the client agrees.`, undoLabel: "apply plan" },
  );
}

/* ----- Scenarios ----- */

export function createScenario(name: string) {
  act(
    (ws) => {
      const clean = name.trim().slice(0, 40) || `Scenario ${ws.scenarios.length + 1}`;
      const base = ws.scenarios.find((s) => s.id === ws.activeScenarioId);
      const sc: Scenario = {
        id: newId("sc"),
        name: clean,
        createdAt: stamp(ws),
        overrides: base ? structuredClone(base.overrides) : { engagements: {}, employees: {}, plan: {} },
        lastRun: null,
      };
      return { ...ws, scenarios: [...ws.scenarios, sc], activeScenarioId: sc.id };
    },
    { success: "Scenario created. Edits here do not change live data." },
  );
}

export function switchScenario(id: string) {
  act((ws) => ({ ...ws, activeScenarioId: id === "live" || ws.scenarios.some((s) => s.id === id) ? id : "live" }));
}

export function deleteScenario(id: string) {
  act((ws) => ({ ...ws, scenarios: ws.scenarios.filter((s) => s.id !== id), activeScenarioId: ws.activeScenarioId === id ? "live" : ws.activeScenarioId }), {
    success: "Scenario deleted.",
    undoLabel: "delete scenario",
  });
}

type EngPatch = Partial<Pick<Engagement, "fee" | "probability" | "effortOverrideMinutes" | "decision" | "eligibility">>;

/** Edit economics in the plan: writes to the active scenario, or to live data when on live. */
export function editPlanEngagement(id: string, patch: EngPatch, liveUpdate: (ws: Workspace) => Workspace) {
  act((ws) => {
    if (ws.activeScenarioId === "live") return liveUpdate(ws);
    return {
      ...ws,
      scenarios: ws.scenarios.map((s) =>
        s.id === ws.activeScenarioId ? { ...s, overrides: { ...s.overrides, engagements: { ...s.overrides.engagements, [id]: { ...s.overrides.engagements[id], ...patch } } } } : s,
      ),
    };
  });
}

export function editPlanEmployee(id: string, patch: Partial<Pick<Employee, "weeklyHours" | "productiveShare">>) {
  act((ws, role) => {
    if (role.kind !== "manager") throw new WorkflowError("Only a manager can change capacity.");
    if (patch.weeklyHours !== undefined && (!Number.isFinite(patch.weeklyHours) || patch.weeklyHours < 0 || patch.weeklyHours > 80))
      throw new WorkflowError("Weekly hours must be between 0 and 80.");
    if (patch.productiveShare !== undefined && (!(patch.productiveShare >= 0) || patch.productiveShare > 1))
      throw new WorkflowError("Client-work share must be between 0% and 100%.");
    if (ws.activeScenarioId === "live") return { ...ws, employees: ws.employees.map((e) => (e.id === id ? { ...e, ...patch } : e)) };
    return {
      ...ws,
      scenarios: ws.scenarios.map((s) =>
        s.id === ws.activeScenarioId ? { ...s, overrides: { ...s.overrides, employees: { ...s.overrides.employees, [id]: { ...s.overrides.employees[id], ...patch } } } } : s,
      ),
    };
  });
}

export function editPlanSettings(patch: Partial<PlanSettings>) {
  act((ws) => {
    if (patch.horizonMonths !== undefined && (!Number.isInteger(patch.horizonMonths) || patch.horizonMonths < 3 || patch.horizonMonths > 18))
      throw new WorkflowError("Planning period must be 3 to 18 months.");
    if (patch.reserveShare !== undefined && (!(patch.reserveShare >= 0) || patch.reserveShare >= 1)) throw new WorkflowError("Reserve must be between 0% and 99%.");
    if (patch.extraHourCost !== undefined && !(patch.extraHourCost >= 0 && patch.extraHourCost <= 2000)) throw new WorkflowError("Cost of an extra hour must be between $0 and $2,000.");
    if (ws.activeScenarioId === "live") return { ...ws, plan: { ...ws.plan, ...patch } };
    return { ...ws, scenarios: ws.scenarios.map((s) => (s.id === ws.activeScenarioId ? { ...s, overrides: { ...s.overrides, plan: { ...s.overrides.plan, ...patch } } } : s)) };
  });
}

/* ----- Schedule ----- */

export function scheduleHash(ws: Workspace): string {
  return hashInput(buildSchedule(ws).input);
}

export async function runScheduleAction(): Promise<void> {
  const { ws } = getState();
  const built = buildSchedule(ws);
  const inputHash = hashInput(built.input);
  setBusy("schedule", true);
  try {
    const r = await runSchedule(built.input);
    const run: ScheduleRun = {
      id: newId("sch"),
      at: stamp(ws),
      inputHash,
      status: r.status,
      message: r.message,
      days: built.input.days,
      plans: r.plans,
      load: r.loadByEmployee,
      issues: r.issues,
      blocked: built.blocked,
      millis: Math.round(r.millis),
      appliedAt: null,
    };
    act((w) => ({ ...w, lastSchedule: run }));
    toast(r.status === "optimal" ? `Schedule proposal ready in ${Math.max(1, Math.round(r.millis))} ms.` : r.message, r.status === "optimal" ? "success" : "error");
  } catch (e) {
    toast(`The scheduler could not run: ${e instanceof Error ? e.message : String(e)}`, "error");
  } finally {
    setBusy("schedule", false);
  }
}

/** Apply approved assignments from the proposal. Locked and in-progress work keeps its owner. */
export function applySchedule(taskIds: string[]): boolean {
  return act(
    (ws, role) => {
      if (role.kind !== "manager") throw new WorkflowError("Only a manager can approve assignments.");
      const run = ws.lastSchedule;
      if (!run) throw new WorkflowError("Propose a schedule first.");
      if (run.inputHash !== scheduleHash(ws)) throw new WorkflowError("Work changed since this proposal. Propose again before approving.");
      if (run.status !== "optimal") throw new WorkflowError("This proposal is not a valid schedule. Fix the issues shown and propose again.");
      if (run.appliedAt) throw new WorkflowError("This proposal was already approved. Propose again to plan the next changes.");
      const ids = new Set(taskIds);
      let changed = 0;
      let next: Workspace = {
        ...ws,
        tasks: ws.tasks.map((t) => {
          const p = run.plans.find((x) => x.id === t.id);
          if (!p || !ids.has(t.id) || !p.assignee) return t;
          const scheduled: Record<string, number> = {};
          p.hoursByDay.forEach((h, i) => {
            if (h > 0) scheduled[run.days[i]] = h;
          });
          if (t.assigneeId !== p.assignee) changed++;
          return { ...t, assigneeId: p.assignee, scheduled };
        }),
      };
      for (const p of run.plans) {
        if (!ids.has(p.id) || !p.assignee) continue;
        const t = ws.tasks.find((x) => x.id === p.id);
        if (t && t.assigneeId !== p.assignee)
          next = notify(next, { to: { kind: "employee", id: p.assignee }, channel: "in-app", text: `New assignment: ${t.name}`, key: `sched:${run.id}:${p.id}` });
      }
      const proposedChanges = run.plans.filter((p) => p.assignee && ws.tasks.find((t) => t.id === p.id)?.assigneeId !== p.assignee).map((p) => p.id);
      const partial = proposedChanges.some((id) => !ids.has(id));
      next = { ...next, lastSchedule: { ...run, appliedAt: stamp(ws), inputHash: "", approvedIds: [...ids], partial } };
      next = { ...next, lastSchedule: { ...next.lastSchedule!, inputHash: scheduleHash(next) } };
      return audit(next, roleLabel(ws, role), "Approved schedule", `${ids.size} tasks, ${changed} reassigned. Proposal ${run.id}.`);
    },
    { success: `Approved ${taskIds.length} assignments.`, undoLabel: "approve schedule" },
  );
}
