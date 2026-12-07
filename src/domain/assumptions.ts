/**
 * Every shared modeling assumption, defined once. Plan, schedule, pricing, hiring, the decision
 * tree and the capacity buffer all read from here, so two screens can never disagree.
 *
 * Each value carries a source. "placeholder" means: a reasonable starting value, to confirm with
 * David before real use. "deadline" values come from published IRS due dates. Nothing here is an
 * exact figure from the owner interview (those stay in private notes).
 */

export type AssumptionSource = "placeholder" | "irs-deadline" | "owner-goal" | "interview-approx" | "course" | "derived";

export interface Sourced<T> {
  value: T;
  label: string;
  unit: string;
  source: AssumptionSource;
  note: string;
}

export const SOURCE_LABEL: Record<AssumptionSource, string> = {
  placeholder: "Placeholder, to confirm with David",
  "irs-deadline": "IRS filing deadlines",
  "owner-goal": "Owner's stated goal",
  "interview-approx": "Owner interview (approximate)",
  course: "Course method",
  derived: "Derived from other assumptions",
};

const MONTH = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export const ASSUMPTIONS = {
  /* ---------- Capacity (shared by plan, schedule and hiring simulation) ---------- */
  reserveShare: {
    value: 0.15,
    label: "Time held back for urgent work",
    unit: "share of client-work hours",
    source: "placeholder",
    note: "Same buffer in the plan, the day schedule and the hiring simulation. The capacity buffer view suggests a level from demand uncertainty.",
  } as Sourced<number>,
  ownerPreparesReturns: {
    value: false,
    label: "Owner prepares returns",
    unit: "yes/no",
    source: "interview-approx",
    note: "The owner approves every deliverable and leads strategy meetings, but does not prepare or technically review returns.",
  } as Sourced<boolean>,
  /** Share of a year's return work for returning clients done in each calendar month (Jan..Dec). Sums to 1. */
  seasonReturnShare: {
    value: [0.06, 0.18, 0.27, 0.24, 0.03, 0.02, 0.02, 0.03, 0.07, 0.06, 0.01, 0.01],
    label: "When return work happens",
    unit: "share of the year's return hours by month",
    source: "irs-deadline",
    note: "Shape follows IRS due dates: Mar 15 (partnerships, S corporations), Apr 15 (individuals, C corporations), Sep 15 and Oct 15 (extended returns). Exact shares are a placeholder to confirm with David.",
  } as Sourced<number[]>,
  /** Paid hours multiplier by calendar month (busy-season overtime). */
  seasonHoursFactor: {
    value: [1, 1.15, 1.2, 1.15, 1, 1, 1, 1, 1, 1, 1, 1],
    label: "Extra hours in tax season",
    unit: "multiplier on weekly hours by month",
    source: "placeholder",
    note: "About 46 to 48 hour weeks from February to April. Confirm with David.",
  } as Sourced<number[]>,

  /* ---------- Returning clients (the existing book) ---------- */
  returningIndividualReturns: {
    value: 160,
    label: "Returning individual return clients",
    unit: "clients a year",
    source: "placeholder",
    note: "Illustrative size of the book for the demo. Replace with David's client list count.",
  } as Sourced<number>,
  returningBusinessReturns: {
    value: 32,
    label: "Returning business return clients",
    unit: "clients a year",
    source: "placeholder",
    note: "Illustrative. Replace with David's client list count.",
  } as Sourced<number>,
  retention: {
    value: 0.95,
    label: "Clients who come back each year",
    unit: "share",
    source: "interview-approx",
    note: "About 95% of clients return each year.",
  } as Sourced<number>,

  /* ---------- Engagement timing ---------- */
  advisoryStartsInMonths: {
    value: 1,
    label: "Strategy work starts",
    unit: "months after the decision",
    source: "placeholder",
    note: "Time to send a proposal and get it signed.",
  } as Sourced<number>,
  waitCostPerMonth: {
    value: 0.01,
    label: "Value lost per month a strategy client waits to start",
    unit: "share of the fee",
    source: "placeholder",
    note: "Small cost of making a prospect wait (some walk away). It makes the plan start work early when there is room.",
  } as Sourced<number>,
  laterStartCalendarMonth: {
    value: 4,
    label: "Strategy work can wait until",
    unit: "calendar month (0 = January)",
    source: "irs-deadline",
    note: "May, after the April 15 deadline. The plan chooses between starting next month and starting in May.",
  } as Sourced<number>,
  advisoryDurationMonths: {
    value: 3,
    label: "Strategy work is spread over",
    unit: "months",
    source: "placeholder",
    note: "Discovery, drafting, memo and implementation support run over about a quarter, not three weeks.",
  } as Sourced<number>,

  /* ---------- Money ---------- */
  extraHourCost: {
    value: 75,
    label: "Cost of one extra hour of capacity",
    unit: "$ per hour",
    source: "placeholder",
    note: "What it costs to add an hour through overtime, a contractor or a hire. Separate from each person's loaded hourly cost in Settings. Used only by the extra hours what-if; David enters the real figure on the Plan screen.",
  } as Sourced<number>,
  overheadPerHour: {
    value: 40,
    label: "Overhead per working hour",
    unit: "$ per hour",
    source: "placeholder",
    note: "Rent, software, insurance and other fixed costs divided by the team's productive hours a year. One value used everywhere. Confirm with David's books.",
  } as Sourced<number>,
  targetMargin: {
    value: 0.3,
    label: "Minimum margin on a fee",
    unit: "share",
    source: "placeholder",
    note: "Lowest fee = full cost / (1 - margin).",
  } as Sourced<number>,
  savingsShare: {
    value: 0.25,
    label: "Fee as a share of first-year tax savings",
    unit: "share",
    source: "placeholder",
    note: "A fixed fee agreed up front, never contingent on results (AICPA and Circular 230 limit contingent fees).",
  } as Sourced<number>,
  growthTarget: {
    value: 0.2,
    label: "Revenue growth goal",
    unit: "a year",
    source: "owner-goal",
    note: "About 20% revenue growth a year.",
  } as Sourced<number>,
  lastYearRevenue: {
    value: 740000,
    label: "Last year's fees",
    unit: "$",
    source: "placeholder",
    note: "Illustrative baseline for the growth target. Replace with David's actual revenue.",
  } as Sourced<number>,

  /* ---------- Uncertainty (hiring simulation) ---------- */
  absenceRate: {
    value: 0.04,
    label: "Chance a person misses a given week",
    unit: "per person per week",
    source: "placeholder",
    note: "About two weeks a year of sick days and leave outside planned time off.",
  } as Sourced<number>,
  inquiriesPerMonth: {
    value: { values: [2, 3, 4, 5, 6, 7], probabilities: [0.1, 0.2, 0.25, 0.2, 0.15, 0.1] },
    label: "New strategy inquiries a month",
    unit: "count",
    source: "placeholder",
    note: "Confirm from David's inquiry log.",
  } as Sourced<{ values: number[]; probabilities: number[] }>,
  newReturnInquiries: {
    value: { values: [2, 4, 6, 8, 10], probabilities: [0.15, 0.25, 0.3, 0.2, 0.1] },
    label: "New return clients asking a month, December to March",
    unit: "count",
    source: "placeholder",
    note: "Referrals and website inquiries in the run-up to the deadline. Taken on only if their return fits before the deadline.",
  } as Sourced<{ values: number[]; probabilities: number[] }>,
  willWait: {
    value: 0.7,
    label: "Strategy clients willing to start after tax season",
    unit: "share",
    source: "placeholder",
    note: "When there is no room before April, this share agree to start in May; the rest go elsewhere.",
  } as Sourced<number>,
  goodFitRate: {
    value: 2 / 3,
    label: "First meetings that are a good fit",
    unit: "share",
    source: "interview-approx",
    note: "About a third of free first meetings turn out to be a bad fit.",
  } as Sourced<number>,
  signRate: {
    value: 0.6,
    label: "Good-fit prospects who sign",
    unit: "share",
    source: "placeholder",
    note: "Will be replaced by the real rate counted on Performance.",
  } as Sourced<number>,
  firstMeetingHours: {
    value: 1.5,
    label: "Owner hours per free first meeting",
    unit: "hours",
    source: "placeholder",
    note: "Includes preparation.",
  } as Sourced<number>,
  strategyHours: {
    value: { min: 12, mode: 19, max: 32 },
    label: "Hours per strategy client",
    unit: "hours (low / typical / high)",
    source: "derived",
    note: "Typical value matches the Tax strategy plan template (19 h). Range is a placeholder.",
  } as Sourced<{ min: number; mode: number; max: number }>,
  strategyFee: {
    value: { min: 9000, mode: 18000, max: 32000 },
    label: "Fee per strategy client",
    unit: "$ (low / typical / high)",
    source: "derived",
    note: "Typical value matches the template default fee; range spans the demo prospects.",
  } as Sourced<{ min: number; mode: number; max: number }>,
  ownerShareOfStrategy: {
    value: 0.21,
    label: "Owner share of strategy hours",
    unit: "share",
    source: "derived",
    note: "From the Tax strategy plan template: 4 of 19 hours are the owner's meetings and approval.",
  } as Sourced<number>,
  ownerShareOfReturns: {
    value: 0.08,
    label: "Owner share of return hours",
    unit: "share",
    source: "derived",
    note: "From the return templates: owner approval is about 8% of return hours.",
  } as Sourced<number>,
  simulationSeed: {
    value: 20261209,
    label: "Random seed",
    unit: "number",
    source: "course",
    note: "Fixed so demo numbers repeat exactly.",
  } as Sourced<number>,
} as const;

export type AssumptionKey = keyof typeof ASSUMPTIONS;

export function monthName(i: number): string {
  return MONTH[((i % 12) + 12) % 12];
}

/** Flat rows for display and CSV export. */
export function assumptionRows(): { key: string; label: string; value: string; unit: string; source: string; note: string }[] {
  return Object.entries(ASSUMPTIONS).map(([key, a]) => {
    const v = a.value as unknown;
    let value: string;
    if (Array.isArray(v)) value = v.map((x, i) => `${monthName(i)} ${x}`).join("; ");
    else if (typeof v === "object" && v !== null) value = JSON.stringify(v);
    else value = String(v);
    return { key, label: a.label, value, unit: a.unit, source: SOURCE_LABEL[a.source], note: a.note };
  });
}
