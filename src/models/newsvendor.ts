/**
 * Capacity reserve (Week 5 newsvendor), adapted to qualified advisory hours.
 * Reserve Q hours before uncertain advisory demand D arrives.
 *   Underage Cu: net contribution lost per hour of demand above the reserve.
 *   Overage Co: net value lost per reserved hour that goes unused (after redeployment).
 * Minimize E[Cu max(D-Q,0) + Co max(Q-D,0)] over integer Q in [0, available].
 * Discrete demand: enumerate every feasible Q (exact). Ties pick the smaller Q.
 * The critical-ratio rule (smallest Q with F(Q) >= Cu/(Cu+Co)) is reported as a cross-check.
 */
export interface DemandPoint {
  hours: number;
  probability: number;
}

export interface ReserveResult {
  best: number;
  bestCost: number;
  criticalRatio: number | null;
  criticalRatioQ: number | null;
  meanDemand: number;
  table: { q: number; expectedCost: number; expectedUnmet: number; expectedUnused: number }[];
  ties: number[];
  note: string;
}

export function validateDemand(d: DemandPoint[]): string[] {
  const e: string[] = [];
  if (d.length === 0) e.push("Add at least one demand level.");
  if (d.some((x) => !Number.isFinite(x.hours) || x.hours < 0)) e.push("Demand hours must be zero or more.");
  if (d.some((x) => !Number.isFinite(x.probability) || x.probability < 0)) e.push("Probabilities must be zero or more.");
  const s = d.reduce((a, x) => a + x.probability, 0);
  if (Math.abs(s - 1) > 1e-9) e.push(`Probabilities add to ${s.toFixed(3)}, not 1.`);
  return e;
}

export function expectedMismatch(q: number, d: DemandPoint[], cu: number, co: number) {
  let unmet = 0;
  let unused = 0;
  for (const x of d) {
    unmet += x.probability * Math.max(x.hours - q, 0);
    unused += x.probability * Math.max(q - x.hours, 0);
  }
  return { expectedCost: cu * unmet + co * unused, expectedUnmet: unmet, expectedUnused: unused };
}

export function solveReserve(d: DemandPoint[], cu: number, co: number, available: number): ReserveResult {
  const errs = validateDemand(d);
  if (errs.length) throw new RangeError(errs.join(" "));
  if (cu < 0 || co < 0) throw new RangeError("Costs must be zero or more.");
  const maxQ = Math.max(0, Math.floor(available));
  const table = [];
  for (let q = 0; q <= maxQ; q++) table.push({ q, ...expectedMismatch(q, d, cu, co) });
  let bestCost = Infinity;
  for (const r of table) bestCost = Math.min(bestCost, r.expectedCost);
  const ties = table.filter((r) => Math.abs(r.expectedCost - bestCost) < 1e-9).map((r) => r.q);
  const best = ties[0];
  const mean = d.reduce((s, x) => s + x.hours * x.probability, 0);
  let cr: number | null = null;
  let crQ: number | null = null;
  if (cu + co > 0) {
    cr = cu / (cu + co);
    const sorted = [...d].sort((a, b) => a.hours - b.hours);
    let F = 0;
    for (const x of sorted) {
      F += x.probability;
      if (F >= cr - 1e-12) {
        crQ = Math.min(x.hours, maxQ);
        break;
      }
    }
  }
  let note = "Exact: every feasible reserve level was evaluated.";
  if (cu === 0 && co === 0) note = "Both costs are zero, so every reserve level is equally good. Showing the smallest.";
  else if (ties.length > 1) note = `Reserve levels ${ties[0]} to ${ties[ties.length - 1]} hours tie. Showing the smallest.`;
  if (crQ !== null && crQ > maxQ) note += " The ideal reserve is above available capacity.";
  return { best, bestCost, criticalRatio: cr, criticalRatioQ: crQ, meanDemand: mean, table, ties, note };
}
