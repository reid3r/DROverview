/**
 * Translate practice data (people, engagements, tasks) into model inputs.
 * This is the only place where business data meets the math, so every derived number
 * carries a breakdown the UI can show.
 *
 * Planning works in calendar months (a rolling horizon, 12 months by default). Each person's net
 * hours per month come from the shared capacity function (src/models/capacity.ts), and each
 * engagement's hours are spread over the months it actually runs:
 *  - active work: evenly over working days from today to its target date;
 *  - new return work (compliance or mixed): in the filing season, like every returning client;
 *  - new strategy work: starts after signing and runs for a few months.
 * Returning clients' return work is a commitment inside the model (it is most of tax season).
 */
import type { Employee, Engagement, Scenario, Workspace, PlanSettings, Task } from "./types";
import type { SelectionInput, SelectionCandidate } from "../models/selection";
import type { ScheduleInput, ScheduleTask } from "../models/schedule";
import { buildMonths, netHours, spreadHours, workdaysInWindow, type MonthSpec } from "../models/capacity";
import { ASSUMPTIONS as A } from "./assumptions";
import { workdaysFrom, workdaysBetween, weekday, addWorkdays } from "./dates";

export interface CapacityMonth {
  key: string;
  short: string;
  label: string;
  paid: number;
  net: number;
}

export interface CapacityLine {
  employeeId: string;
  name: string;
  paidHours: number;
  timeOffHours: number;
  productiveShare: number;
  productiveHours: number;
  reserveHours: number;
  netHours: number;
  months: CapacityMonth[];
}

export const BOOK_ID = "book-returning";
export const HORIZON_CHOICES = [6, 12] as const;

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

/** Calendar months in the planning horizon (first one partial). */
export function planMonths(ws: Workspace, plan: PlanSettings = ws.plan, extra = 0): MonthSpec[] {
  return buildMonths(ws.today, plan.horizonMonths + extra, A.seasonHoursFactor.value, A.seasonReturnShare.value);
}

/** The one capacity rule, applied to one person and one month. */
export function personMonthHours(e: Employee, m: MonthSpec, reserveShare: number) {
  const off = e.timeOff.filter((t) => t.date >= m.start && t.date <= m.end).reduce((s, t) => s + t.hours, 0);
  return netHours({ weeklyHours: e.weeklyHours, productiveShare: e.productiveShare, workdaysPerWeek: e.workdays.length || 5 }, m.workdays, m.seasonFactor, reserveShare, off);
}

export function capacityLines(ws: Workspace, plan: PlanSettings = ws.plan): CapacityLine[] {
  const months = planMonths(ws, plan);
  return ws.employees
    .filter((e) => e.active)
    .map((e) => {
      const per = months.map((m) => ({ m, c: personMonthHours(e, m, plan.reserveShare) }));
      const sum = (k: "paid" | "timeOff" | "productive" | "reserve" | "net") => round1(per.reduce((s, x) => s + x.c[k], 0));
      return {
        employeeId: e.id,
        name: e.name,
        paidHours: sum("paid"),
        timeOffHours: sum("timeOff"),
        productiveShare: e.productiveShare,
        productiveHours: sum("productive"),
        reserveHours: sum("reserve"),
        netHours: sum("net"),
        months: per.map(({ m, c }) => ({ key: m.key, short: m.short, label: m.label, paid: round1(c.paid), net: round2(c.net) })),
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

export interface Timing {
  /** Weight per horizon month; share of the work inside the horizon = sum(weights) / total. */
  weights: number[];
  total: number;
  label: string;
}

/** When an engagement's hours fall, month by month. */
export function engagementTiming(ws: Workspace, e: Engagement, months: MonthSpec[], startAt?: number): Timing {
  if (e.stage === "active") {
    const due = e.dueDate && e.dueDate > ws.today ? e.dueDate : addWorkdays(ws.today, 10);
    const weights = workdaysInWindow(months, ws.today, due);
    const total = Math.max(1, workdaysBetween(ws.today, due) + 1);
    return { weights, total, label: `Now to ${due.slice(5).replace("-", "/")}` };
  }
  if (e.serviceType === "compliance" || e.serviceType === "mixed") {
    // New return work arrives with everyone else's: next filing season, by the season shape.
    const weights = months.map((m) => (m.index >= 1 ? (A.seasonReturnShare.value[m.calendarMonth] ?? 0) : 0));
    return { weights, total: 1, label: "Tax season, like returning clients" };
  }
  const startIdx = startAt ?? A.advisoryStartsInMonths.value;
  const dur = A.advisoryDurationMonths.value;
  const long = buildMonths(ws.today, startIdx + dur + 1, A.seasonHoursFactor.value, A.seasonReturnShare.value);
  const inWindow = (i: number) => i >= startIdx && i < startIdx + dur;
  const weights = months.map((m) => (inWindow(m.index) ? m.fullWorkdays : 0));
  const total = long.filter((m) => inWindow(m.index)).reduce((s, m) => s + m.fullWorkdays, 0);
  const from = long[startIdx]?.short ?? "";
  const to = long[startIdx + dur - 1]?.short ?? "";
  return { weights, total, label: `${from} to ${to}` };
}

/** Strategy work can start next month or wait until after tax season; returns fall in the season either way. */
export function startOptions(e: Engagement, months: MonthSpec[]): number[] {
  if (e.stage === "active" || e.serviceType === "compliance" || e.serviceType === "mixed") return [-1];
  const first = A.advisoryStartsInMonths.value;
  const out = [first];
  const later = months.find((m) => m.index > first && m.calendarMonth === A.laterStartCalendarMonth.value);
  if (later && later.index + A.advisoryDurationMonths.value <= months.length) out.push(later.index);
  return out;
}

export const VARIANT_SEP = "#start";
export function engagementOf(candidateId: string): string {
  return candidateId.split(VARIANT_SEP)[0];
}
export function startOf(candidateId: string): number | null {
  const p = candidateId.split(VARIANT_SEP)[1];
  return p === undefined ? null : Number(p);
}

/** Hours of one engagement by month, inside the horizon. */
export function hoursByMonth(hours: Record<string, number>, t: Timing): Record<string, number>[] {
  return spreadHours(hours, t.weights, t.total);
}

export function shareInHorizon(t: Timing): number {
  return t.total > 0 ? Math.min(1, t.weights.reduce((s, w) => s + w, 0) / t.total) : 0;
}

export const CANDIDATE_STAGES: Engagement["stage"][] = ["prospect", "screening"];

export interface CandidateInfo {
  engagement: Engagement;
  clientName: string;
  value: number | null; // fee - direct cost (whole engagement); null when it cannot be computed yet
  hours: Record<string, number>; // whole engagement, by skill
  missing: string[]; // fields needed before a recommendation is possible
  probability: number; // used value
  probabilityAssumed: boolean;
  timing: Timing | null;
  monthHours: number[]; // total hours per horizon month
  inHorizon: number; // share of the work inside the horizon
}

/**
 * Value = fee - direct cost. Prospects are evaluated as if they sign when proposed: a chance-of-signing
 * guess with no history behind it would reorder recommendations with false precision. Proposal outcomes
 * are counted on Performance so a real acceptance rate can be introduced once there is data.
 */
export function candidateInfo(ws: Workspace, e: Engagement, months: MonthSpec[] = planMonths(ws)): CandidateInfo {
  const client = ws.clients.find((c) => c.id === e.clientId);
  const missing: string[] = [];
  if (e.fee === null) missing.push("fee");
  const hours = remainingHoursBySkill(ws, e);
  if (Object.keys(hours).length === 0 && !e.templateId) missing.push("effort");
  const p = 1;
  const timing = engagementTiming(ws, e, months);
  const byMonth = hoursByMonth(hours, timing);
  return {
    engagement: e,
    clientName: client?.name ?? "Unknown client",
    value: e.fee === null ? null : round2(p * (e.fee - e.directCost)),
    hours,
    missing,
    probability: p,
    probabilityAssumed: true,
    timing,
    monthHours: byMonth.map((h) => totalHours(h)),
    inHorizon: shareInHorizon(timing),
  };
}

export interface BookInfo {
  clients: number;
  hours: Record<string, number>;
  monthHours: number[];
  value: number;
  inHorizon: number;
}

/** Returning clients' return work for the next filing year (the existing book, after retention). */
export function bookInfo(ws: Workspace, months: MonthSpec[] = planMonths(ws)): BookInfo {
  const tplMinutes = (id: string) => {
    const t = ws.templates.find((x) => x.id === id);
    const out: Record<string, number> = {};
    for (const k of t?.tasks ?? []) if (k.actor === "staff" && k.skill) out[k.skill] = (out[k.skill] ?? 0) + k.minutes;
    return { minutes: out, fee: t?.defaultFee ?? 0, direct: t?.defaultDirectCost ?? 0 };
  };
  const ind = tplMinutes("tpl-individual");
  const biz = tplMinutes("tpl-business");
  const r = A.retention.value;
  const nInd = A.returningIndividualReturns.value * r;
  const nBiz = A.returningBusinessReturns.value * r;
  const hours: Record<string, number> = {};
  for (const [s, m] of Object.entries(ind.minutes)) hours[s] = (hours[s] ?? 0) + (nInd * m) / 60;
  for (const [s, m] of Object.entries(biz.minutes)) hours[s] = (hours[s] ?? 0) + (nBiz * m) / 60;
  for (const k of Object.keys(hours)) hours[k] = round2(hours[k]);
  const weights = months.map((m) => m.returnShare);
  const timing: Timing = { weights, total: 1, label: "Tax season" };
  const share = shareInHorizon(timing);
  return {
    clients: Math.round(nInd + nBiz),
    hours,
    monthHours: hoursByMonth(hours, timing).map((h) => totalHours(h)),
    value: round2((nInd * (ind.fee - ind.direct) + nBiz * (biz.fee - biz.direct)) * share),
    inHorizon: share,
  };
}

export interface BuiltSelection {
  input: SelectionInput;
  months: MonthSpec[];
  capacity: CapacityLine[];
  candidates: CandidateInfo[];
  commitments: CandidateInfo[];
  book: BookInfo;
  excluded: CandidateInfo[]; // cannot be evaluated yet (missing data)
}

const at = (x: string, m: MonthSpec) => `${x}@${m.key}`;

/** Resource ids are person@yyyy-mm; this returns the person (or pool) part. */
export function resourcePerson(id: string): string {
  return id.split("@")[0];
}
export function resourceMonth(id: string): string {
  return id.split("@")[1] ?? "";
}

export function buildSelection(wsIn: Workspace): BuiltSelection {
  const ws = wsIn;
  const plan = ws.plan;
  const months = planMonths(ws, plan);
  const capacity = capacityLines(ws, plan);
  const active = ws.engagements.filter((e) => e.stage === "active");
  const open = ws.engagements.filter((e) => CANDIDATE_STAGES.includes(e.stage));
  const commitments = active.map((e) => candidateInfo(ws, e, months));
  const all = open.map((e) => candidateInfo(ws, e, months));
  const candidates = all.filter((c) => c.missing.length === 0);
  const excluded = all.filter((c) => c.missing.length > 0);
  const book = bookInfo(ws, months);
  const emp = (id: string) => ws.employees.find((e) => e.id === id)!;

  const pooled = plan.capacityMode === "pooled";
  const resources = pooled
    ? months.map((m, i) => ({
        id: `pool@${m.key}`,
        name: `All staff · ${m.label}`,
        capacity: round2(capacity.reduce((s, c) => s + c.months[i].net, 0)),
        skills: [at("any", m)],
        costPerHour: avgCost(ws.employees),
      }))
    : capacity.flatMap((c) =>
        months.map((m, i) => ({
          id: at(c.employeeId, m),
          name: `${c.name} · ${m.label}`,
          capacity: c.months[i].net,
          skills: emp(c.employeeId).skills.map((s) => at(s, m)),
          costPerHour: emp(c.employeeId).loadedHourlyCost,
        })),
      );

  /** Hours keyed skill@month (or any@month when pooled). */
  const keyed = (hours: Record<string, number>, timing: Timing): Record<string, number> => {
    const out: Record<string, number> = {};
    hoursByMonth(hours, timing).forEach((h, i) => {
      for (const [s, v] of Object.entries(h)) {
        const k = at(pooled ? "any" : s, months[i]);
        out[k] = round2((out[k] ?? 0) + v);
      }
    });
    return out;
  };

  const bookTiming: Timing = { weights: months.map((m) => m.returnShare), total: 1, label: "Tax season" };
  const sc: SelectionCandidate[] = [
    { id: BOOK_ID, name: `Returning clients (${book.clients} returns)`, value: book.value, hours: keyed(book.hours, bookTiming), committed: true, order: -2000 },
    ...commitments.map((c, i) => ({ id: c.engagement.id, name: `${c.clientName}: ${c.engagement.name}`, value: c.engagement.fee ?? 0, hours: keyed(c.hours, c.timing!), committed: true, order: -1000 + i })),
    ...candidates.flatMap((c) => {
      // A required engagement keeps one start (next month): requiring both variants would be contradictory.
      const all = startOptions(c.engagement, months);
      const starts = c.engagement.decision === "force-in" ? all.slice(0, 1) : all;
      return starts.map((st) => {
        const timing = st < 0 ? c.timing! : engagementTiming(ws, c.engagement, months, st);
        const wait = st < 0 ? 0 : Math.max(0, st - A.advisoryStartsInMonths.value);
        const variant = starts.length > 1;
        return {
          id: variant ? `${c.engagement.id}${VARIANT_SEP}${st}` : c.engagement.id,
          name: `${c.clientName}: ${c.engagement.name}${variant ? ` (starts ${months[st]?.short})` : ""}`,
          // Fees count in proportion to the work done inside the horizon (same rule as the hiring simulation),
          // less a small cost for each month a strategy client waits.
          value: round2(c.value! * shareInHorizon(timing) * (1 - A.waitCostPerMonth.value * wait)),
          hours: keyed(c.hours, timing),
          eligible: c.engagement.eligibility !== "ineligible",
          force: c.engagement.decision === "force-in" ? ("in" as const) : c.engagement.decision === "force-out" ? ("out" as const) : undefined,
          group: variant ? (c.engagement.offerGroup ?? c.engagement.id) : (c.engagement.offerGroup ?? undefined),
          family: variant ? c.engagement.id : undefined,
          order: Date.parse(c.engagement.createdAt) || 0,
        };
      });
    }),
  ];
  return { input: { resources, candidates: sc, chargeLabor: plan.chargeLabor }, months, capacity, candidates, commitments, book, excluded };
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

export function dailyCapacity(e: Employee, date: string, reserveShare: number = A.reserveShare.value): number {
  if (!e.active || !e.workdays.includes(weekday(date))) return 0;
  // Same rule as the plan and the hiring simulation: one workday, season hours, same buffer.
  const cm = Number(date.slice(5, 7)) - 1;
  const off = e.timeOff.filter((t) => t.date === date).reduce((s, t) => s + t.hours, 0);
  const c = netHours({ weeklyHours: e.weeklyHours, productiveShare: e.productiveShare, workdaysPerWeek: e.workdays.length || 5 }, 1, A.seasonHoursFactor.value[cm] ?? 1, reserveShare, off);
  return round2(c.net);
}

/**
 * Map a calendar due date onto the schedule's working days.
 * - Inside the window: the last working day on or before the date (a Saturday deadline means Friday).
 * - Before the first day: already overdue. It must be done on day 0 and is reported as past due, never as on time.
 * - After the last day: not enforced here (outside this short window), so null.
 */
export function scheduleDue(days: string[], dueDate: string | null): { due: number | null; pastDue: boolean } {
  if (!dueDate || days.length === 0) return { due: null, pastDue: false };
  if (dueDate < days[0]) return { due: 0, pastDue: true };
  if (dueDate > days[days.length - 1]) return { due: null, pastDue: false };
  let k = 0;
  for (let i = 0; i < days.length; i++) if (days[i] <= dueDate) k = i;
  return { due: k, pastDue: false };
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
    const { due, pastDue } = scheduleDue(days, t.dueDate ?? ws.engagements.find((e) => e.id === t.engagementId)?.dueDate ?? null);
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
      pastDue,
    });
  }
  return {
    input: {
      days,
      employees: employees.map((e) => ({ id: e.id, name: e.name, skills: e.skills, capacityByDay: days.map((d) => dailyCapacity(e, d, ws.plan.reserveShare)), costPerHour: e.loadedHourlyCost })),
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
