/**
 * Translate practice data (people, engagements, tasks) into model inputs.
 * This is the only place where business data meets the math, so every derived number
 * carries a breakdown the UI can show.
 */
import type { Employee, Engagement, Scenario, Workspace, PlanSettings, Task } from "./types";
import type { SelectionInput, SelectionCandidate } from "../models/selection";
import type { ScheduleInput, ScheduleTask } from "../models/schedule";
import { addDays, workdaysFrom, workdaysBetween, weekday } from "./dates";

export interface CapacityLine {
  employeeId: string;
  name: string;
  paidHours: number;
  timeOffHours: number;
  productiveShare: number;
  productiveHours: number;
  reserveHours: number;
  netHours: number;
}

/** Apply a scenario's overrides without touching operational data. */
export function applyScenario(ws: Workspace, scenario: Scenario | null): Workspace {
  if (!scenario) return ws;
  const o = scenario.overrides;
  return {
    ...ws,
    plan: { ...ws.plan, ...o.plan },
    engagements: ws.engagements.map((e) => (o.engagements[e.id] ? { ...e, ...o.engagements[e.id] } : e)),
    employees: ws.employees.map((e) => (o.employees[e.id] ? { ...e, ...o.employees[e.id] } : e)),
  };
}

export function activeScenario(ws: Workspace): Scenario | null {
  return ws.scenarios.find((s) => s.id === ws.activeScenarioId) ?? null;
}

/** The workspace as the plan sees it (live data or a scenario copy). */
export function planView(ws: Workspace): Workspace {
  return applyScenario(ws, activeScenario(ws));
}

export function capacityLines(ws: Workspace, plan: PlanSettings = ws.plan): CapacityLine[] {
  const end = addDays(ws.today, plan.horizonWeeks * 7 - 1);
  return ws.employees
    .filter((e) => e.active)
    .map((e) => {
      const paid = e.weeklyHours * plan.horizonWeeks;
      const off = e.timeOff.filter((t) => t.date >= ws.today && t.date <= end).reduce((s, t) => s + t.hours, 0);
      const productive = Math.max(0, (paid - off) * e.productiveShare);
      const reserve = productive * plan.reserveShare;
      return {
        employeeId: e.id,
        name: e.name,
        paidHours: round1(paid),
        timeOffHours: round1(off),
        productiveShare: e.productiveShare,
        productiveHours: round1(productive),
        reserveHours: round1(reserve),
        netHours: round1(productive - reserve),
      };
    });
}

/** Remaining staff hours by skill for an engagement (open tasks only). */
export function remainingHoursBySkill(ws: Workspace, e: Engagement): Record<string, number> {
  const out: Record<string, number> = {};
  for (const t of ws.tasks) {
    if (t.engagementId !== e.id || t.actor !== "staff" || !t.skill) continue;
    if (t.state === "done" || t.state === "canceled") continue;
    const remaining = t.state === "in-progress" ? Math.max(t.estimateMinutes - t.actualMinutes, 15) : t.estimateMinutes;
    out[t.skill] = (out[t.skill] ?? 0) + remaining / 60;
  }
  for (const k of Object.keys(out)) out[k] = round2(out[k]);
  return out;
}

export function totalHours(h: Record<string, number>): number {
  return round2(Object.values(h).reduce((s, x) => s + x, 0));
}

export const CANDIDATE_STAGES: Engagement["stage"][] = ["prospect", "screening"];

export interface CandidateInfo {
  engagement: Engagement;
  clientName: string;
  value: number | null; // null when it cannot be computed yet
  hours: Record<string, number>;
  missing: string[]; // fields needed before a recommendation is possible
  probability: number; // used value
  probabilityAssumed: boolean;
}

/**
 * Value = fee - direct cost. Prospects are evaluated as if they sign when proposed: a chance-of-signing
 * guess with no history behind it would reorder recommendations with false precision. Proposal outcomes
 * are counted on Performance so a real acceptance rate can be introduced once there is data.
 */
export function candidateInfo(ws: Workspace, e: Engagement): CandidateInfo {
  const client = ws.clients.find((c) => c.id === e.clientId);
  const missing: string[] = [];
  if (e.fee === null) missing.push("fee");
  const hours = remainingHoursBySkill(ws, e);
  if (Object.keys(hours).length === 0 && !e.templateId) missing.push("effort");
  const p = 1;
  return {
    engagement: e,
    clientName: client?.name ?? "Unknown client",
    value: e.fee === null ? null : round2(p * (e.fee - e.directCost)),
    hours,
    missing,
    probability: p,
    probabilityAssumed: true,
  };
}

export interface BuiltSelection {
  input: SelectionInput;
  capacity: CapacityLine[];
  candidates: CandidateInfo[];
  commitments: CandidateInfo[];
  excluded: CandidateInfo[]; // cannot be evaluated yet (missing data)
}

export function buildSelection(wsIn: Workspace): BuiltSelection {
  const ws = wsIn;
  const plan = ws.plan;
  const capacity = capacityLines(ws, plan);
  const active = ws.engagements.filter((e) => e.stage === "active");
  const open = ws.engagements.filter((e) => CANDIDATE_STAGES.includes(e.stage));
  const commitments = active.map((e) => candidateInfo(ws, e));
  const all = open.map((e) => candidateInfo(ws, e));
  const candidates = all.filter((c) => c.missing.length === 0);
  const excluded = all.filter((c) => c.missing.length > 0);
  const emp = (id: string) => ws.employees.find((e) => e.id === id)!;

  const pooled = plan.capacityMode === "pooled";
  const resources = pooled
    ? [{ id: "pool", name: "All staff (pooled)", capacity: round2(capacity.reduce((s, c) => s + c.netHours, 0)), skills: ["any"], costPerHour: avgCost(ws.employees) }]
    : capacity.map((c) => ({ id: c.employeeId, name: c.name, capacity: c.netHours, skills: emp(c.employeeId).skills, costPerHour: emp(c.employeeId).loadedHourlyCost }));
  const toHours = (h: Record<string, number>) => (pooled ? { any: totalHours(h) } : h);

  const sc: SelectionCandidate[] = [
    ...commitments.map((c, i) => ({ id: c.engagement.id, name: `${c.clientName}: ${c.engagement.name}`, value: c.engagement.fee ?? 0, hours: toHours(c.hours), committed: true, order: -1000 + i })),
    ...candidates.map((c) => ({
      id: c.engagement.id,
      name: `${c.clientName}: ${c.engagement.name}`,
      value: c.value!,
      hours: toHours(c.hours),
      eligible: c.engagement.eligibility !== "ineligible",
      force: c.engagement.decision === "force-in" ? ("in" as const) : c.engagement.decision === "force-out" ? ("out" as const) : undefined,
      group: c.engagement.offerGroup ?? undefined,
      order: Date.parse(c.engagement.createdAt) || 0,
    })),
  ];
  return { input: { resources, candidates: sc, chargeLabor: plan.chargeLabor }, capacity, candidates, commitments, excluded };
}

function avgCost(es: Employee[]): number {
  const a = es.filter((e) => e.active);
  return a.length ? round2(a.reduce((s, e) => s + e.loadedHourlyCost, 0) / a.length) : 0;
}

/** Stable hash for staleness checks. */
export function hashInput(x: unknown): string {
  const s = JSON.stringify(x);
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36);
}

/* ----- Schedule input ----- */

export const SCHEDULE_DAYS = 10;

export interface BuiltSchedule {
  input: ScheduleInput;
  blocked: { id: string; reason: string }[];
  taskIds: string[];
}

export function dailyCapacity(e: Employee, date: string): number {
  if (!e.active || !e.workdays.includes(weekday(date))) return 0;
  const perDay = e.weeklyHours / Math.max(1, e.workdays.length);
  const off = e.timeOff.filter((t) => t.date === date).reduce((s, t) => s + t.hours, 0);
  return round2(Math.max(0, perDay - off) * e.productiveShare);
}

export function buildSchedule(ws: Workspace): BuiltSchedule {
  const days = workdaysFrom(ws.today, SCHEDULE_DAYS);
  const employees = ws.employees.filter((e) => e.active);
  const active = new Set(ws.engagements.filter((e) => e.stage === "active").map((e) => e.id));
  const byId = new Map(ws.tasks.map((t) => [t.id, t]));
  const blocked: { id: string; reason: string }[] = [];
  const include = new Set<string>();
  const memo = new Map<string, string | null>(); // task -> blocking reason or null if schedulable

  const reasonFor = (t: Task): string | null => {
    if (memo.has(t.id)) return memo.get(t.id)!;
    memo.set(t.id, "cycle");
    let r: string | null = null;
    if (t.state === "blocked") r = `Flagged: ${t.blockedReason ?? "blocked"}`;
    else if (t.actor === "client") {
      r = t.state === "waiting-client" ? "Waiting on client" : t.state === "in-review" ? "Client submission waiting for review" : "Client step not open yet";
    } else {
      for (const d of t.dependsOn) {
        const p = byId.get(d);
        if (!p || p.state === "done" || p.state === "canceled") continue;
        const pr = reasonFor(p);
        if (pr) {
          r = p.actor === "client" ? `After client step: ${p.name}` : pr;
          break;
        }
      }
    }
    memo.set(t.id, r);
    return r;
  };

  const tasks: ScheduleTask[] = [];
  for (const t of ws.tasks) {
    if (!active.has(t.engagementId) || t.actor !== "staff" || ["done", "canceled"].includes(t.state)) continue;
    const r = reasonFor(t);
    if (r) {
      blocked.push({ id: t.id, reason: r });
      continue;
    }
    include.add(t.id);
  }
  for (const id of include) {
    const t = byId.get(id)!;
    const remaining = t.state === "in-progress" ? Math.max(t.estimateMinutes - t.actualMinutes, 15) : t.estimateMinutes;
    let due: number | null = null;
    const dueDate = t.dueDate ?? ws.engagements.find((e) => e.id === t.engagementId)?.dueDate ?? null;
    if (dueDate) {
      const k = days.indexOf(dueDate);
      if (k >= 0) due = k;
      else if (dueDate < days[0]) due = 0; // already overdue: as soon as possible (reported)
      else if (dueDate <= days[days.length - 1]) due = Math.max(0, workdaysBetween(days[0], dueDate));
    }
    tasks.push({
      id: t.id,
      name: `${ws.clients.find((c) => c.id === ws.engagements.find((e) => e.id === t.engagementId)?.clientId)?.name ?? ""}: ${t.name}`,
      engagementId: t.engagementId,
      skill: t.skill ?? "any",
      hours: round2(remaining / 60),
      release: 0,
      due,
      predecessors: t.dependsOn.filter((d) => include.has(d)),
      lockedAssignee: t.state === "in-progress" || t.locked ? (t.assigneeId ?? undefined) : undefined,
      currentAssignee: t.assigneeId ?? undefined,
    });
  }
  return {
    input: {
      days,
      employees: employees.map((e) => ({ id: e.id, name: e.name, skills: e.skills, capacityByDay: days.map((d) => dailyCapacity(e, d)), costPerHour: e.loadedHourlyCost })),
      tasks,
    },
    blocked,
    taskIds: [...include],
  };
}

function round1(n: number) {
  return Math.round(n * 10) / 10;
}
function round2(n: number) {
  return Math.round(n * 100) / 100;
}
