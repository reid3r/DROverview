/**
 * Costs and pricing (P1).
 *
 * Two separate views, never mixed:
 *   - Contribution (short-run decision economics): fee - direct expenses. Salaried staff are
 *     already paid in the short run, so their time is a capacity constraint, not a cash cost.
 *   - Fully loaded profit (long-run pricing): fee - (labor hours x loaded rate) - direct expenses
 *     - allocated overhead. The overhead allocation method is stated with the number.
 * Price floor for a target margin g in [0, 1): floor = full cost / (1 - g).
 */
export interface LaborLine {
  role: string;
  hours: number;
  loadedRate: number; // dollars per hour, salary + benefits + payroll tax / productive hours
}

export interface CostInput {
  labor: LaborLine[];
  directExpense: number;
  /** Overhead allocated per labor hour (method: overhead pool / productive hours). */
  overheadPerHour: number;
}

export interface CostBreakdown {
  laborCost: number;
  directExpense: number;
  overhead: number;
  fullCost: number;
  hours: number;
}

export function validateCost(c: CostInput): string[] {
  const e: string[] = [];
  for (const l of c.labor) {
    if (!Number.isFinite(l.hours) || l.hours < 0) e.push(`${l.role}: hours must be zero or more.`);
    if (!Number.isFinite(l.loadedRate) || l.loadedRate < 0) e.push(`${l.role}: rate must be zero or more.`);
  }
  if (!Number.isFinite(c.directExpense) || c.directExpense < 0) e.push("Direct expense must be zero or more.");
  if (!Number.isFinite(c.overheadPerHour) || c.overheadPerHour < 0) e.push("Overhead per hour must be zero or more.");
  return e;
}

export function fullCost(c: CostInput): CostBreakdown {
  const hours = c.labor.reduce((s, l) => s + l.hours, 0);
  const laborCost = c.labor.reduce((s, l) => s + l.hours * l.loadedRate, 0);
  const overhead = hours * c.overheadPerHour;
  return { laborCost, directExpense: c.directExpense, overhead, fullCost: laborCost + c.directExpense + overhead, hours };
}

export function priceFloor(fullCostAmount: number, targetMargin: number): number {
  if (!Number.isFinite(targetMargin) || targetMargin < 0 || targetMargin >= 1)
    throw new RangeError("Target margin must be at least 0% and below 100%.");
  if (!Number.isFinite(fullCostAmount) || fullCostAmount < 0) throw new RangeError("Full cost must be zero or more.");
  return fullCostAmount / (1 - targetMargin);
}

export interface FeeView {
  fee: number;
  contribution: number; // fee - direct expense
  fullyLoadedProfit: number; // fee - full cost
  margin: number | null; // fully loaded profit / fee
}

export function feeView(fee: number, c: CostInput): FeeView {
  const b = fullCost(c);
  const contribution = fee - c.directExpense;
  const p = fee - b.fullCost;
  return { fee, contribution, fullyLoadedProfit: p, margin: fee > 0 ? p / fee : null };
}

/** Loaded hourly rate from annual compensation. Productive hours exclude leave and nonbillable time. */
export function loadedRate(annualSalary: number, benefitsRate: number, productiveHoursPerYear: number): number {
  if (productiveHoursPerYear <= 0) throw new RangeError("Productive hours must be above zero.");
  return (annualSalary * (1 + benefitsRate)) / productiveHoursPerYear;
}

export interface FeeAlternative {
  id: string;
  label: string;
  fee: number;
  /** Probability the client accepts at this fee: a user assumption, not an estimate from data. */
  acceptProbability: number;
}

/** Compare a finite set of fee options by expected contribution. A sensitivity view, not "optimal pricing". */
export function compareFees(alts: FeeAlternative[], directExpense: number, hours: number) {
  return alts.map((a) => {
    const p = Math.min(1, Math.max(0, a.acceptProbability));
    const expected = p * (a.fee - directExpense);
    return { ...a, expectedContribution: expected, expectedHours: p * hours, perHour: hours > 0 ? (a.fee - directExpense) / hours : null };
  });
}

/**
 * Value-based fixed fee: a share of the client's estimated first-year tax savings, agreed up front
 * (not contingent on results). The suggestion never goes below the cost floor.
 */
export function suggestFee(estimatedSavings: number, sharePct: number, floor: number) {
  if (!Number.isFinite(estimatedSavings) || estimatedSavings < 0) throw new RangeError("Savings must be zero or more.");
  if (!Number.isFinite(sharePct) || sharePct < 0 || sharePct > 1) throw new RangeError("Share must be between 0% and 100%.");
  if (!Number.isFinite(floor) || floor < 0) throw new RangeError("Floor must be zero or more.");
  const valueFee = estimatedSavings * sharePct;
  const fee = Math.max(valueFee, floor);
  return { valueFee, floor, fee, basis: valueFee >= floor ? ("value" as const) : ("floor" as const), clientKeeps: estimatedSavings - fee };
}
