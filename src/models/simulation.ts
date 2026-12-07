/**
 * Seeded Monte Carlo of the next year, month by month (Week 5), to test hiring.
 *
 * It uses the same rules as the plan: each person's net hours per month come from the shared
 * capacity function (same buffer, same tax-season calendar), and work goes to three pools of
 * people by skill: the owner (meetings and approvals only, never return preparation), preparers
 * (preparation, review, strategy drafting) and coordination.
 *
 * Monthly event order (no decision uses future draws):
 *   1. Absences: each person misses each week of the month with a small chance.
 *   2. Returning clients' return work arrives by the season calendar (number of clients who
 *      came back was drawn once for the year: Binomial(clients, retention)).
 *   3. Strategy inquiries arrive. Each costs the owner a free first meeting; a share are a good
 *      fit and a share of those sign, with drawn hours and fee. A signed job is accepted only if
 *      the expected free hours of each pool over the next few months, after return work and
 *      everything already accepted, cover it. Otherwise it is turned away.
 *   4. Hours are spent: return work first (deadlines), then strategy jobs in order of arrival.
 *   5. Fees are earned as hours are done (percentage of completion), so work in progress at the
 *      end of the year counts for the share already done.
 * Every option runs on the same draws (common random numbers), so differences come from the
 * option, not from luck.
 */

export function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export interface Triangular {
  min: number;
  mode: number;
  max: number;
}

export function sampleTriangular(u: number, d: Triangular): number {
  const { min: a, mode: c, max: b } = d;
  if (b <= a) return a;
  const f = (c - a) / (b - a);
  return u < f ? a + Math.sqrt(u * (b - a) * (c - a)) : b - Math.sqrt((1 - u) * (b - a) * (b - c));
}

export interface DiscreteDist {
  values: number[];
  probabilities: number[];
}

export function sampleDiscrete(u: number, d: DiscreteDist): number {
  let F = 0;
  for (let i = 0; i < d.values.length; i++) {
    F += d.probabilities[i];
    if (u < F) return d.values[i];
  }
  return d.values[d.values.length - 1];
}

export type PoolId = "owner" | "prep" | "admin";
export const POOLS: PoolId[] = ["owner", "prep", "admin"];
export type PoolSplit = Record<PoolId, number>;

export interface SimPerson {
  id: string;
  pool: PoolId;
  /** Net hours per month from the shared capacity function (buffer and season applied). */
  hoursByMonth: number[];
}

export interface HireOption {
  id: string;
  label: string;
  /** Net hours per month at full speed, from the shared capacity function (all zeros = no hire). */
  hoursByMonth: number[];
  pool: PoolId;
  startMonth: number; // first month with any hours
  rampMonths: number; // months to reach full productivity
  monthlyCost: number; // salary + benefits, dollars per month once hired
}

export interface SimInput {
  months: number;
  trials: number;
  seed: number;
  weeksByMonth: number[];
  absenceRate: number; // chance a person misses a given week
  people: SimPerson[];
  /** Returning clients: count, chance each comes back, hours and fee per client, season shares by month. */
  returning: { clients: number; retention: number; hoursPerClient: number; feePerClient: number; split: PoolSplit; shareByMonth: number[] };
  /** New return clients asking in a month (only in months flagged open, before the filing deadline). */
  newReturns: { perMonth: DiscreteDist; openMonths: boolean[]; lastSeasonMonth: number[] };
  strategy: {
    inquiries: DiscreteDist; // per month
    goodFit: number;
    sign: number;
    firstMeetingHours: number; // owner hours per inquiry
    hours: Triangular;
    fee: Triangular;
    split: PoolSplit;
    lookaheadMonths: number; // acceptance check window
    willWait: number; // chance a client agrees to start after tax season when there is no room now
    laterStart: number[]; // for each month, the month index strategy work can wait until (-1 = none)
  };
  lastYearRevenue: number;
  growthTarget: number;
  options: HireOption[];
}

export interface SimSummary {
  optionId: string;
  label: string;
  meanRevenue: number;
  p10Revenue: number;
  medianRevenue: number;
  p90Revenue: number;
  meanProfit: number; // revenue - hire cost
  probGrowth: number; // share of trials with revenue >= last year x (1 + target)
  growthSE: number;
  meanTurnedAway: number;
  meanSigned: number;
  meanNewReturns: number; // new return clients taken on
  meanReturnsTurnedAway: number;
  meanWaited: number; // strategy clients started after tax season
  meanUtilization: number;
  meanDiffVsFirst: number; // profit difference vs the first option, same draws
  diffSE: number;
  probBeatsFirst: number;
}

export interface SimResult {
  summaries: SimSummary[];
  /** Revenue of every trial, per option (in trial order), for histograms. */
  revenues: number[][];
  /** Profit (revenue minus hire cost) per option per trial, same draws across options. */
  profits: number[][];
  /** Demand drawn in each trial: strategy clients who would sign plus new return clients asking. */
  demand: number[];
  trials: number;
  seed: number;
  target: number;
}

export function validateSim(s: SimInput): string[] {
  const e: string[] = [];
  if (!(s.months >= 1 && s.months <= 36)) e.push("Months must be between 1 and 36.");
  if (!(s.trials >= 1 && s.trials <= 20000)) e.push("Trials must be between 1 and 20,000.");
  for (const dist of [s.strategy.inquiries, s.newReturns.perMonth]) {
    const ps = dist.probabilities.reduce((a, b) => a + b, 0);
    if (Math.abs(ps - 1) > 1e-9) e.push(`Chances add to ${(ps * 100).toFixed(1)}%, not 100%.`);
  }
  for (const t of [s.strategy.hours, s.strategy.fee]) if (!(t.min <= t.mode && t.mode <= t.max)) e.push("Ranges need low ≤ typical ≤ high.");
  for (const p of [s.strategy.goodFit, s.strategy.sign, s.returning.retention, s.absenceRate]) if (!(p >= 0 && p <= 1)) e.push("Chances must be between 0% and 100%.");
  for (const sp of [s.returning.split, s.strategy.split]) {
    const t = POOLS.reduce((a, k) => a + sp[k], 0);
    if (Math.abs(t - 1) > 1e-6) e.push("Work split across people must add to 100%.");
  }
  if (s.options.length === 0) e.push("Add at least one option.");
  return e;
}

interface Job {
  remaining: PoolSplit;
  total: number;
  fee: number;
  start: number;
}

interface TrialDraws {
  retained: number;
  absentWeeks: number[][]; // [month][person], hire is the last column
  inquiries: { goodFit: boolean; sign: boolean; hours: number; fee: number; wait: boolean }[][];
  newReturns: number[];
}

const MAX_INQ = (d: DiscreteDist) => Math.max(...d.values);

function drawTrial(s: SimInput, rand: () => number): TrialDraws {
  let retained = 0;
  for (let i = 0; i < s.returning.clients; i++) if (rand() < s.returning.retention) retained++;
  const absentWeeks: number[][] = [];
  const inquiries: TrialDraws["inquiries"] = [];
  const newReturns: number[] = [];
  const maxInq = MAX_INQ(s.strategy.inquiries);
  for (let m = 0; m < s.months; m++) {
    const weeks = Math.max(1, Math.round(s.weeksByMonth[m] ?? 4));
    const row: number[] = [];
    for (let p = 0; p <= s.people.length; p++) {
      let k = 0;
      for (let w = 0; w < weeks; w++) if (rand() < s.absenceRate) k++;
      row.push(k / weeks);
    }
    absentWeeks.push(row);
    const n = sampleDiscrete(rand(), s.strategy.inquiries);
    const list = [];
    // Always draw the maximum so the random stream stays aligned across inputs.
    for (let k = 0; k < maxInq; k++) {
      const goodFit = rand() < s.strategy.goodFit;
      const sign = rand() < s.strategy.sign;
      const hours = sampleTriangular(rand(), s.strategy.hours);
      const fee = sampleTriangular(rand(), s.strategy.fee);
      const wait = rand() < s.strategy.willWait;
      list.push({ goodFit, sign, hours, fee, wait });
    }
    inquiries.push(list.slice(0, n));
    const nr = sampleDiscrete(rand(), s.newReturns.perMonth);
    newReturns.push(s.newReturns.openMonths[m] ? nr : 0);
  }
  return { retained, absentWeeks, inquiries, newReturns };
}

function hireHours(o: HireOption, m: number): number {
  if (m < o.startMonth) return 0;
  const k = o.rampMonths > 0 ? Math.min(1, (m - o.startMonth + 1) / o.rampMonths) : 1;
  return (o.hoursByMonth[m] ?? 0) * k;
}

/** Expected (no-absence) pool hours in month m for an option. */
function expectedPool(s: SimInput, o: HireOption, m: number): PoolSplit {
  const out: PoolSplit = { owner: 0, prep: 0, admin: 0 };
  for (const p of s.people) out[p.pool] += p.hoursByMonth[m] ?? 0;
  out[o.pool] += hireHours(o, m);
  return out;
}

function runOption(s: SimInput, d: TrialDraws, o: HireOption) {
  const R = s.returning;
  const S = s.strategy;
  const M = s.months;
  const feePerReturnHour = R.hoursPerClient > 0 ? R.feePerClient / R.hoursPerClient : 0;
  const zero = (): PoolSplit => ({ owner: 0, prep: 0, admin: 0 });
  const bySplit = (h: number): PoolSplit => ({ owner: h * R.split.owner, prep: h * R.split.prep, admin: h * R.split.admin });
  // Return work scheduled to arrive each month: the book (this trial's retention) plus accepted new clients.
  const arrivals: PoolSplit[] = Array.from({ length: M }, (_, t) => bySplit(d.retained * R.hoursPerClient * (R.shareByMonth[t] ?? 0)));
  // What the firm plans on (it does not know this year's draws): the book at the expected retention.
  const expected: PoolSplit[] = Array.from({ length: M }, (_, t) => bySplit(R.clients * R.retention * R.hoursPerClient * (R.shareByMonth[t] ?? 0)));
  const retBacklog = zero();
  const queue: Job[] = [];
  let revenue = 0;
  let cost = 0;
  let turnedAway = 0;
  let signed = 0;
  let waited = 0;
  let newTaken = 0;
  let newAway = 0;
  let worked = 0;
  let available = 0;
  /** Expected free hours of pool k from month a to month b (inclusive), as seen in month m. */
  const free = (k: PoolId, m: number, a: number, b: number): number => {
    let f = 0;
    for (let t = a; t <= Math.min(b, M - 1); t++) f += expectedPool(s, o, t)[k] - (t === m ? 0 : expected[t][k]);
    if (a === m) f -= retBacklog[k];
    for (const j of queue) if (j.start <= b) f -= j.remaining[k];
    return f;
  };
  for (let m = 0; m < M; m++) {
    // 1. Capacity this month after absences.
    const cap = zero();
    s.people.forEach((p, i) => {
      cap[p.pool] += (p.hoursByMonth[m] ?? 0) * (1 - d.absentWeeks[m][i]);
    });
    const h = hireHours(o, m);
    if (h > 0 && o.monthlyCost > 0) cost += o.monthlyCost;
    cap[o.pool] += h * (1 - d.absentWeeks[m][s.people.length]);
    available += cap.owner + cap.prep + cap.admin;
    // 2. Return work arrives.
    for (const k of POOLS) retBacklog[k] += arrivals[m][k];
    // 2b. New return clients: accept only if their work fits before the filing deadline.
    const last = s.newReturns.lastSeasonMonth[m] ?? -1;
    for (let q = 0; q < d.newReturns[m]; q++) {
      if (last < m) break;
      const need = bySplit(R.hoursPerClient);
      const fits = POOLS.every((k) => need[k] <= 1e-9 || need[k] <= free(k, m, m, last) + 1e-9);
      if (!fits) {
        newAway++;
        continue;
      }
      newTaken++;
      // Their work arrives over the rest of the season, in the season's shape.
      const w = R.shareByMonth.map((x, t) => (t >= m && t <= last ? x : 0));
      const tw = w.reduce((x, y) => x + y, 0) || 1;
      for (let t = m; t <= last; t++) {
        for (const k of POOLS) {
          const add = need[k] * (w[t] / tw);
          if (t === m) retBacklog[k] += add;
          else {
            arrivals[t][k] += add;
            expected[t][k] += add;
          }
        }
      }
    }
    // 3. Strategy inquiries: first meetings cost owner time; signed jobs start now if they fit,
    //    or after tax season if the client is willing to wait and they fit then.
    for (const q of d.inquiries[m]) {
      const meet = Math.min(S.firstMeetingHours, cap.owner);
      cap.owner -= meet;
      worked += meet;
      if (!q.goodFit || !q.sign) continue;
      signed++;
      const need: PoolSplit = { owner: q.hours * S.split.owner, prep: q.hours * S.split.prep, admin: q.hours * S.split.admin };
      const fitsFrom = (a: number) => POOLS.every((k) => need[k] <= 1e-9 || need[k] <= free(k, m, a, a + S.lookaheadMonths - 1) + 1e-9);
      if (fitsFrom(m)) queue.push({ remaining: need, total: q.hours, fee: q.fee, start: m });
      else {
        const later = S.laterStart[m] ?? -1;
        if (later > m && later < M && q.wait && fitsFrom(later)) {
          queue.push({ remaining: need, total: q.hours, fee: q.fee, start: later });
          waited++;
        } else turnedAway++;
      }
    }
    // 4 and 5. Spend hours: returns first, then strategy in order; fees earned as work is done.
    for (const k of POOLS) {
      const r = Math.min(retBacklog[k], cap[k]);
      retBacklog[k] -= r;
      cap[k] -= r;
      revenue += r * feePerReturnHour;
      worked += r;
      for (const j of queue) {
        if (cap[k] <= 1e-9) break;
        if (j.start > m) continue;
        const x = Math.min(j.remaining[k], cap[k]);
        j.remaining[k] -= x;
        cap[k] -= x;
        worked += x;
        revenue += j.total > 0 ? (x / j.total) * j.fee : 0;
      }
    }
    for (let i = queue.length - 1; i >= 0; i--) if (POOLS.every((k) => queue[i].remaining[k] <= 1e-9)) queue.splice(i, 1);
  }
  return { revenue, profit: revenue - cost, turnedAway, signed, waited, newTaken, newAway, utilization: available > 0 ? Math.min(1, worked / available) : 0 };
}

function quantile(sorted: number[], q: number): number {
  if (sorted.length === 0) return NaN;
  const pos = (sorted.length - 1) * q;
  const lo = Math.floor(pos);
  const hi = Math.ceil(pos);
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (pos - lo);
}

export function simulate(s: SimInput): SimResult {
  const errs = validateSim(s);
  if (errs.length) throw new RangeError(errs.join(" "));
  const rand = mulberry32(s.seed);
  const target = s.lastYearRevenue * (1 + s.growthTarget);
  const rev = s.options.map(() => [] as number[]);
  const prof = s.options.map(() => [] as number[]);
  const demand: number[] = [];
  const agg = s.options.map(() => ({ away: 0, signed: 0, util: 0, newTaken: 0, newAway: 0, waited: 0 }));
  for (let t = 0; t < s.trials; t++) {
    const d = drawTrial(s, rand);
    demand.push(d.inquiries.reduce((a, l) => a + l.filter((q) => q.goodFit && q.sign).length, 0) + d.newReturns.reduce((a, x) => a + x, 0));
    s.options.forEach((o, i) => {
      const r = runOption(s, d, o);
      rev[i].push(r.revenue);
      prof[i].push(r.profit);
      agg[i].away += r.turnedAway;
      agg[i].signed += r.signed;
      agg[i].util += r.utilization;
      agg[i].newTaken += r.newTaken;
      agg[i].newAway += r.newAway;
      agg[i].waited += r.waited;
    });
  }
  const n = s.trials;
  const mean = (a: number[]) => a.reduce((x, y) => x + y, 0) / Math.max(1, a.length);
  const summaries: SimSummary[] = s.options.map((o, i) => {
    const sorted = [...rev[i]].sort((a, b) => a - b);
    const diffs = prof[i].map((p, k) => p - prof[0][k]);
    const md = mean(diffs);
    const vd = diffs.reduce((a, x) => a + (x - md) ** 2, 0) / Math.max(1, n - 1);
    const pg = rev[i].filter((x) => x >= target).length / n;
    return {
      optionId: o.id,
      label: o.label,
      meanRevenue: mean(rev[i]),
      p10Revenue: quantile(sorted, 0.1),
      medianRevenue: quantile(sorted, 0.5),
      p90Revenue: quantile(sorted, 0.9),
      meanProfit: mean(prof[i]),
      probGrowth: pg,
      growthSE: Math.sqrt((pg * (1 - pg)) / n),
      meanTurnedAway: agg[i].away / n,
      meanSigned: agg[i].signed / n,
      meanNewReturns: agg[i].newTaken / n,
      meanReturnsTurnedAway: agg[i].newAway / n,
      meanWaited: agg[i].waited / n,
      meanUtilization: agg[i].util / n,
      meanDiffVsFirst: md,
      diffSE: Math.sqrt(vd / n),
      probBeatsFirst: i === 0 ? 0 : diffs.filter((x) => x > 0).length / n,
    };
  });
  return { summaries, revenues: rev, profits: prof, demand, trials: n, seed: s.seed, target };
}

/** One run with every random quantity at its expected or typical value (for hand checks). */
export function runDeterministic(s: SimInput, optIndex = 0) {
  const d: TrialDraws = {
    retained: Math.round(s.returning.clients * s.returning.retention),
    absentWeeks: Array.from({ length: s.months }, () => Array(s.people.length + 1).fill(0)),
    inquiries: Array.from({ length: s.months }, () =>
      Array.from({ length: s.strategy.inquiries.values[0] }, () => ({ goodFit: true, sign: true, hours: s.strategy.hours.mode, fee: s.strategy.fee.mode, wait: true })),
    ),
    newReturns: Array.from({ length: s.months }, (_, m) => (s.newReturns.openMonths[m] ? s.newReturns.perMonth.values[0] : 0)),
  };
  return runOption(s, d, s.options[optIndex]);
}
