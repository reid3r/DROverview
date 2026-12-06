/**
 * One capacity definition for every model (plan, day schedule, hiring simulation).
 *
 *   paid       = weeklyHours / workdaysPerWeek x workdays x seasonFactor
 *   productive = max(0, paid - timeOff) x productiveShare
 *   net        = productive x (1 - reserveShare)
 *
 * The month calendar uses calendar months (tax season is February to April, extensions in
 * September and October), starting with the rest of the current month.
 * Pure functions: no UI or domain imports.
 */

export interface CapacityPerson {
  weeklyHours: number;
  productiveShare: number;
  workdaysPerWeek: number;
}

export interface CapacityBreakdown {
  paid: number;
  timeOff: number;
  productive: number;
  reserve: number;
  net: number;
}

export function netHours(p: CapacityPerson, workdays: number, seasonFactor: number, reserveShare: number, timeOff = 0): CapacityBreakdown {
  const paid = (p.weeklyHours / Math.max(1, p.workdaysPerWeek)) * workdays * seasonFactor;
  const productive = Math.max(0, paid - timeOff) * p.productiveShare;
  const reserve = productive * reserveShare;
  return { paid, timeOff, productive, reserve, net: productive - reserve };
}

export interface MonthSpec {
  key: string; // yyyy-mm
  index: number; // 0 = current (partial) month
  calendarMonth: number; // 0 = January
  label: string; // "Jan 2027"
  short: string; // "Jan"
  start: string; // first day counted (today for month 0)
  end: string; // last day of the month
  workdays: number; // Mon-Fri days from start to end
  fullWorkdays: number; // Mon-Fri days in the whole month
  seasonFactor: number;
  returnShare: number; // share of the year's return work done in this (possibly partial) month
}

const SHORT = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

function d(iso: string): Date {
  const [y, m, day] = iso.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}
function iso(x: Date): string {
  return x.toISOString().slice(0, 10);
}
function countWorkdays(from: Date, to: Date): number {
  let n = 0;
  const x = new Date(from.getTime());
  while (x.getTime() <= to.getTime()) {
    const w = x.getUTCDay();
    if (w !== 0 && w !== 6) n++;
    x.setUTCDate(x.getUTCDate() + 1);
  }
  return n;
}

/**
 * Calendar months from `today`, the first one partial. `seasonFactor[m]` and `returnShare[m]` are by
 * calendar month (0 = January). A partial month gets its share in proportion to its remaining workdays.
 */
export function buildMonths(today: string, count: number, seasonFactor: number[], returnShare: number[]): MonthSpec[] {
  const out: MonthSpec[] = [];
  const t = d(today);
  for (let i = 0; i < count; i++) {
    const first = new Date(Date.UTC(t.getUTCFullYear(), t.getUTCMonth() + i, 1));
    const last = new Date(Date.UTC(first.getUTCFullYear(), first.getUTCMonth() + 1, 0));
    const start = i === 0 ? t : first;
    const cm = first.getUTCMonth();
    const full = countWorkdays(first, last);
    const wd = countWorkdays(start, last);
    out.push({
      key: iso(first).slice(0, 7),
      index: i,
      calendarMonth: cm,
      label: `${SHORT[cm]} ${first.getUTCFullYear()}`,
      short: SHORT[cm],
      start: iso(start),
      end: iso(last),
      workdays: wd,
      fullWorkdays: full,
      seasonFactor: seasonFactor[cm] ?? 1,
      returnShare: (returnShare[cm] ?? 0) * (full > 0 ? wd / full : 0),
    });
  }
  return out;
}

/** Workdays of each month that fall inside [from, to] (inclusive). */
export function workdaysInWindow(months: MonthSpec[], from: string, to: string): number[] {
  return months.map((m) => {
    const a = from > m.start ? from : m.start;
    const b = to < m.end ? to : m.end;
    if (a > b) return 0;
    return countWorkdays(d(a), d(b));
  });
}

/**
 * Spread hours by skill across periods in proportion to `weights`. Weights need not sum to 1:
 * the share of work inside the horizon is sum(weights) / totalWeight (capped at 1).
 */
export function spreadHours(hours: Record<string, number>, weights: number[], totalWeight = weights.reduce((s, w) => s + w, 0)): Record<string, number>[] {
  const out = weights.map(() => ({}) as Record<string, number>);
  if (totalWeight <= 0) return out;
  weights.forEach((w, i) => {
    if (w <= 0) return;
    for (const [s, h] of Object.entries(hours)) {
      const v = (h * w) / totalWeight;
      if (v > 1e-9) out[i][s] = Math.round(v * 100) / 100;
    }
  });
  return out;
}
