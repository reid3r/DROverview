/**
 * Builds the hiring simulation's input from the same data and rules as the plan:
 * people's net hours per month from the shared capacity function (same buffer, same season),
 * the owner in the "owner" pool only (no return preparation), and the returning-client book.
 */
import type { Employee, Workspace } from "./types";
import { ASSUMPTIONS as A } from "./assumptions";
import { planMonths, personMonthHours } from "./planInputs";
import { netHours } from "../models/capacity";
import type { HireOption, PoolId, PoolSplit, SimInput } from "../models/simulation";

export interface HireSpec {
  id: string;
  label: string;
  weeklyHours: number;
  productiveShare: number;
  startMonth: number;
  rampMonths: number;
  monthlyCost: number;
  pool: PoolId;
  /** Works only January to April (a seasonal preparer). */
  seasonal?: boolean;
  /** Start in the next occurrence of this calendar month (0 = January) instead of startMonth. */
  startCalendarMonth?: number;
}

/** Placeholder hire costs and ramp, to confirm with David. */
export const DEFAULT_HIRES: HireSpec[] = [
  { id: "none", label: "Current team", weeklyHours: 0, productiveShare: 0, startMonth: 0, rampMonths: 0, monthlyCost: 0, pool: "prep" },
  { id: "season", label: "Seasonal preparer (Jan to Apr)", weeklyHours: 40, productiveShare: 0.85, startMonth: 1, rampMonths: 1, monthlyCost: 6000, pool: "prep", seasonal: true },
  { id: "pt", label: "Part-time preparer (all year)", weeklyHours: 24, productiveShare: 0.85, startMonth: 1, rampMonths: 2, monthlyCost: 3300, pool: "prep" },
  { id: "ft", label: "Full-time associate", weeklyHours: 40, productiveShare: 0.85, startMonth: 1, rampMonths: 3, monthlyCost: 6500, pool: "prep" },
];

/** Seasonal help booked only once demand is known: starts in February, so it misses January. */
export const LATE_HIRE: HireSpec = { id: "late", label: "Seasonal help, booked late", weeklyHours: 40, productiveShare: 0.85, startMonth: 1, startCalendarMonth: 1, rampMonths: 1, monthlyCost: 6000, pool: "prep", seasonal: true };

const SKILL_POOL: Record<string, PoolId> = { signoff: "owner", advisory: "owner", admin: "admin", prep: "prep", review: "prep", planning: "prep" };

export function poolOf(e: Employee): PoolId {
  if (e.isOwner && !A.ownerPreparesReturns.value) return "owner";
  if (e.skills.includes("prep") || e.skills.includes("review")) return "prep";
  if (e.skills.includes("signoff") || e.skills.includes("advisory")) return "owner";
  return "admin";
}

function templateSplit(ws: Workspace, ids: string[], weights: number[]): { hours: number; fee: number; split: PoolSplit } {
  const split: PoolSplit = { owner: 0, prep: 0, admin: 0 };
  let hours = 0;
  let fee = 0;
  let w = 0;
  ids.forEach((id, i) => {
    const t = ws.templates.find((x) => x.id === id);
    if (!t) return;
    for (const k of t.tasks) {
      if (k.actor !== "staff" || !k.skill) continue;
      const h = (k.minutes / 60) * weights[i];
      split[SKILL_POOL[k.skill] ?? "prep"] += h;
      hours += h;
    }
    fee += (t.defaultFee ?? 0) * weights[i];
    w += weights[i];
  });
  const total = split.owner + split.prep + split.admin || 1;
  return { hours: w ? hours / w : 0, fee: w ? fee / w : 0, split: { owner: split.owner / total, prep: split.prep / total, admin: split.admin / total } };
}

export interface HiringSettings {
  trials: number;
  hires: HireSpec[];
  inquiries: { values: number[]; probabilities: number[] };
  signRate: number;
  growthTarget: number;
  lastYearRevenue: number;
}

export function defaultHiringSettings(): HiringSettings {
  return {
    trials: 2000,
    hires: DEFAULT_HIRES.map((h) => ({ ...h })),
    inquiries: structuredClone(A.inquiriesPerMonth.value),
    signRate: A.signRate.value,
    growthTarget: A.growthTarget.value,
    lastYearRevenue: A.lastYearRevenue.value,
  };
}

export function buildSim(ws: Workspace, st: HiringSettings): SimInput {
  const plan = { ...ws.plan, horizonMonths: 12 };
  const months = planMonths(ws, plan);
  const people = ws.employees
    .filter((e) => e.active)
    .map((e) => ({ id: e.id, pool: poolOf(e), hoursByMonth: months.map((m) => personMonthHours(e, m, plan.reserveShare).net) }));
  const nInd = A.returningIndividualReturns.value;
  const nBiz = A.returningBusinessReturns.value;
  const ret = templateSplit(ws, ["tpl-individual", "tpl-business"], [nInd, nBiz]);
  const strat = templateSplit(ws, ["tpl-strategy"], [1]);
  const options: HireOption[] = st.hires.map((h) => ({
    id: h.id,
    label: h.label,
    pool: h.pool,
    startMonth: h.startCalendarMonth === undefined ? h.startMonth : (months.find((m) => m.index > 0 && m.calendarMonth === h.startCalendarMonth)?.index ?? h.startMonth),
    rampMonths: h.rampMonths,
    monthlyCost: h.monthlyCost,
    hoursByMonth: months.map((m) => (h.weeklyHours > 0 && (!h.seasonal || m.calendarMonth <= 3) ? netHours({ weeklyHours: h.weeklyHours, productiveShare: h.productiveShare, workdaysPerWeek: 5 }, m.workdays, m.seasonFactor, plan.reserveShare).net : 0)),
  }));
  return {
    months: months.length,
    trials: st.trials,
    seed: A.simulationSeed.value,
    weeksByMonth: months.map((m) => m.workdays / 5),
    absenceRate: A.absenceRate.value,
    people,
    returning: {
      clients: nInd + nBiz,
      retention: A.retention.value,
      hoursPerClient: ret.hours,
      feePerClient: ret.fee,
      split: ret.split,
      shareByMonth: months.map((m) => m.returnShare),
    },
    strategy: {
      inquiries: st.inquiries,
      goodFit: A.goodFitRate.value,
      sign: st.signRate,
      firstMeetingHours: A.firstMeetingHours.value,
      hours: A.strategyHours.value,
      fee: A.strategyFee.value,
      split: strat.split,
      lookaheadMonths: 3,
      willWait: A.willWait.value,
      laterStart: months.map((m) => {
        if (!(m.calendarMonth <= 3 || m.calendarMonth === 11)) return -1;
        return months.find((x) => x.index > m.index && x.calendarMonth === A.laterStartCalendarMonth.value)?.index ?? -1;
      }),
    },
    newReturns: {
      perMonth: A.newReturnInquiries.value,
      openMonths: months.map((m) => m.calendarMonth <= 2 || m.calendarMonth === 11),
      // New return work must be done by the April deadline (the month index of the next April).
      lastSeasonMonth: months.map((m) => months.find((x) => x.index >= m.index && x.calendarMonth === 3)?.index ?? -1),
    },
    lastYearRevenue: st.lastYearRevenue,
    growthTarget: st.growthTarget,
    options,
  };
}
