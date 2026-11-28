/**
 * Seeded Monte Carlo for capacity and hiring decisions (Week 5).
 *
 * Weekly event order (no policy uses future knowledge):
 *   1. Staff availability is drawn (each person absent with a probability for the week).
 *   2. New hire hours become available after the start delay, ramping up linearly.
 *   3. Compliance work arrives (seasonal hours) and is added to the compliance backlog.
 *   4. Advisory inquiries arrive (count drawn); each has a drawn effort and value.
 *      The policy accepts an inquiry if the projected advisory backlog in weeks stays under the
 *      acceptance limit; otherwise it is declined (lost contribution, counted).
 *   5. Hours are allocated: compliance backlog first (it carries deadlines), then advisory backlog.
 *   6. Contribution is recognized when an engagement's hours are completed.
 * Every policy is run on the same random draws (common random numbers), so differences come from
 * the policy, not from luck. All distributions are editable assumptions, not fitted data.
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

export interface SimStaff {
  id: string;
  weeklyHours: number;
  absenceProbability: number; // chance of missing a whole week
}

export interface HireOption {
  id: string;
  label: string;
  weeklyHours: number; // 0 = no hire
  startWeek: number; // first week with any hours
  rampWeeks: number; // weeks to reach full productivity
  weeklyCost: number; // salary + benefits + onboarding spread, dollars per week once hired
  canDoAdvisory: boolean; // if false, the hire only covers compliance hours
}

export interface SimInput {
  weeks: number;
  trials: number;
  seed: number;
  staff: SimStaff[];
  /** Share of each existing person's hours that can do advisory work (owner-heavy). */
  advisoryShare: number;
  complianceHoursPerWeek: number[]; // seasonal pattern, cycled if shorter than weeks
  advisoryInquiries: DiscreteDist; // inquiries per week
  advisoryHours: Triangular; // per engagement
  advisoryValue: Triangular; // contribution per engagement, dollars
  complianceValuePerHour: number;
  acceptLimitWeeks: number; // accept new advisory only if backlog / advisory capacity <= this
  options: HireOption[];
}

export interface SimSummary {
  optionId: string;
  label: string;
  mean: number;
  median: number;
  p10: number;
  p90: number;
  meanAdvisoryAccepted: number;
  meanAdvisoryDeclined: number;
  meanComplianceBacklogEnd: number;
  probComplianceBacklog: number; // share of trials with compliance backlog at end > 0
  meanUtilization: number;
  /** Mean contribution difference vs the first option on the same draws. */
  meanDiffVsFirst: number;
  diffP10: number;
  diffP90: number;
  probBeatsFirst: number;
  standardError: number;
}

export interface SimResult {
  summaries: SimSummary[];
  trials: number;
  seed: number;
  /** Running mean of the first option's difference, used for convergence display. */
  convergence: { trials: number; meanDiff: number }[];
}

export function validateSim(s: SimInput): string[] {
  const e: string[] = [];
  if (!(s.weeks >= 1 && s.weeks <= 104)) e.push("Weeks must be between 1 and 104.");
  if (!(s.trials >= 1 && s.trials <= 20000)) e.push("Trials must be between 1 and 20,000.");
  const ps = s.advisoryInquiries.probabilities.reduce((a, b) => a + b, 0);
  if (Math.abs(ps - 1) > 1e-9) e.push(`Inquiry probabilities add to ${ps.toFixed(3)}, not 1.`);
  for (const t of [s.advisoryHours, s.advisoryValue]) if (!(t.min <= t.mode && t.mode <= t.max)) e.push("Ranges need min ≤ most likely ≤ max.");
  if (s.advisoryShare < 0 || s.advisoryShare > 1) e.push("Advisory share must be between 0% and 100%.");
  if (s.options.length === 0) e.push("Add at least one option.");
  return e;
}

interface TrialDraws {
  absent: boolean[][]; // [week][staff]
  inquiries: number[];
  engagements: { hours: number; value: number }[][]; // [week][k]
}

function drawTrial(s: SimInput, rand: () => number): TrialDraws {
  const absent: boolean[][] = [];
  const inquiries: number[] = [];
  const engagements: { hours: number; value: number }[][] = [];
  const maxInq = Math.max(...s.advisoryInquiries.values);
  for (let w = 0; w < s.weeks; w++) {
    absent.push(s.staff.map((p) => rand() < p.absenceProbability));
    const n = sampleDiscrete(rand(), s.advisoryInquiries);
    inquiries.push(n);
    const list = [];
    // Always draw maxInq engagements so the random stream stays aligned across inputs.
    for (let k = 0; k < maxInq; k++) {
      const h = sampleTriangular(rand(), s.advisoryHours);
      const v = sampleTriangular(rand(), s.advisoryValue);
      list.push({ hours: h, value: v });
    }
    engagements.push(list.slice(0, n));
  }
  return { absent, inquiries, engagements };
}

function runPolicy(s: SimInput, d: TrialDraws, opt: HireOption) {
  let compBacklog = 0;
  const advQueue: { remaining: number; value: number }[] = [];
  let contribution = 0;
  let accepted = 0;
  let declined = 0;
  let worked = 0;
  let available = 0;
  for (let w = 0; w < s.weeks; w++) {
    let base = 0;
    s.staff.forEach((p, i) => {
      if (!d.absent[w][i]) base += p.weeklyHours;
    });
    let hire = 0;
    if (opt.weeklyHours > 0 && w >= opt.startWeek) {
      const k = opt.rampWeeks > 0 ? Math.min(1, (w - opt.startWeek + 1) / opt.rampWeeks) : 1;
      hire = opt.weeklyHours * k;
      contribution -= opt.weeklyCost;
    }
    const advCap = base * s.advisoryShare + (opt.canDoAdvisory ? hire * s.advisoryShare : 0);
    const totalCap = base + hire;
    available += totalCap;
    const comp = s.complianceHoursPerWeek[w % s.complianceHoursPerWeek.length] ?? 0;
    compBacklog += comp;
    // Acceptance uses only current backlog and current capacity.
    for (const e of d.engagements[w]) {
      const backlog = advQueue.reduce((a, q) => a + q.remaining, 0);
      const weeksOfWork = advCap > 0 ? (backlog + e.hours) / advCap : Infinity;
      if (weeksOfWork <= s.acceptLimitWeeks) {
        advQueue.push({ remaining: e.hours, value: e.value });
        accepted++;
      } else declined++;
    }
    // Allocation: compliance first (non-advisory hours can do compliance; advisory-capable can too)
    let cap = totalCap;
    const compDone = Math.min(compBacklog, cap);
    compBacklog -= compDone;
    cap -= compDone;
    contribution += compDone * s.complianceValuePerHour;
    worked += compDone;
    let advLeft = Math.min(cap, advCap);
    while (advLeft > 1e-9 && advQueue.length) {
      const q = advQueue[0];
      const x = Math.min(q.remaining, advLeft);
      q.remaining -= x;
      advLeft -= x;
      worked += x;
      if (q.remaining <= 1e-9) {
        contribution += q.value;
        advQueue.shift();
      }
    }
  }
  return { contribution, accepted, declined, compBacklog, utilization: available > 0 ? worked / available : 0 };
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
  const per = s.options.map(() => ({ c: [] as number[], acc: 0, dec: 0, back: 0, backPos: 0, util: 0 }));
  const diffs = s.options.map(() => [] as number[]);
  const convergence: SimResult["convergence"] = [];
  let runningDiff = 0;
  for (let t = 0; t < s.trials; t++) {
    const d = drawTrial(s, rand);
    const res = s.options.map((o) => runPolicy(s, d, o));
    res.forEach((r, i) => {
      per[i].c.push(r.contribution);
      per[i].acc += r.accepted;
      per[i].dec += r.declined;
      per[i].back += r.compBacklog;
      per[i].backPos += r.compBacklog > 1e-6 ? 1 : 0;
      per[i].util += r.utilization;
      diffs[i].push(r.contribution - res[0].contribution);
    });
    if (s.options.length > 1) {
      runningDiff += res[s.options.length - 1].contribution - res[0].contribution;
      const n = t + 1;
      if (n <= 20 || n % Math.max(1, Math.floor(s.trials / 50)) === 0 || n === s.trials) convergence.push({ trials: n, meanDiff: runningDiff / n });
    }
  }
  const n = s.trials;
  const summaries: SimSummary[] = s.options.map((o, i) => {
    const c = [...per[i].c].sort((a, b) => a - b);
    const df = [...diffs[i]].sort((a, b) => a - b);
    const mean = c.reduce((a, b) => a + b, 0) / n;
    const meanDiff = df.reduce((a, b) => a + b, 0) / n;
    const varDiff = df.reduce((a, b) => a + (b - meanDiff) ** 2, 0) / Math.max(1, n - 1);
    return {
      optionId: o.id,
      label: o.label,
      mean,
      median: quantile(c, 0.5),
      p10: quantile(c, 0.1),
      p90: quantile(c, 0.9),
      meanAdvisoryAccepted: per[i].acc / n,
      meanAdvisoryDeclined: per[i].dec / n,
      meanComplianceBacklogEnd: per[i].back / n,
      probComplianceBacklog: per[i].backPos / n,
      meanUtilization: per[i].util / n,
      meanDiffVsFirst: meanDiff,
      diffP10: quantile(df, 0.1),
      diffP90: quantile(df, 0.9),
      probBeatsFirst: i === 0 ? 0 : diffs[i].filter((x) => x > 0).length / n,
      standardError: Math.sqrt(varDiff / n),
    };
  });
  return { summaries, trials: n, seed: s.seed, convergence };
}

/** Deterministic, zero-variance single run for validation against hand calculation. */
export function runDeterministic(s: SimInput, optIndex = 0) {
  const d: TrialDraws = {
    absent: Array.from({ length: s.weeks }, () => s.staff.map(() => false)),
    inquiries: [],
    engagements: [],
  };
  for (let w = 0; w < s.weeks; w++) {
    const n = s.advisoryInquiries.values[0];
    d.inquiries.push(n);
    d.engagements.push(Array.from({ length: n }, () => ({ hours: s.advisoryHours.mode, value: s.advisoryValue.mode })));
  }
  return runPolicy(s, d, s.options[optIndex]);
}
