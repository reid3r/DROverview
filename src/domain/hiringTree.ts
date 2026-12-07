/**
 * "Hire now, wait, or contract help" as a decision tree (Week 4), with payoffs from the hiring
 * simulation so the tree and the simulation can never disagree.
 *
 *   Payoff of an option in a trial = its profit minus the current team's profit in the same trial
 *   (same draws), so "Current team" is $0 and every number is "better or worse than doing nothing".
 *   Demand state = the trial's demand (strategy clients who would sign plus new return clients),
 *   split into thirds: lower, typical, higher. Chance = share of trials in that third.
 *   Payoff in a state = average payoff over the trials in that state.
 *   Hire now and contract help are decided before demand is known.
 *   Waiting sees the demand state first (by January), then chooses: stay as is ($0) or bring in
 *   seasonal help late (it misses the first month, so it is worth less than contracting early).
 *
 * Folding back an undecided branch gives exactly the simulation's average for that option.
 */
import type { SimResult } from "../models/simulation";
import type { TreeNode } from "../models/decisionTree";

export interface TreeOptionIds {
  base: string; // current team
  hire: string; // hire now (full-time)
  contract: string; // seasonal help, booked now
  late: string; // seasonal help, booked after demand is known
}

export const STATE_LABELS = ["Lower demand", "Typical demand", "Higher demand"];

/** Thirds by rank: a trial's state is 3 x (share of trials with strictly lower demand), rounded down. Ties share a state. */
export function demandStates(demand: number[]): number[] {
  const sorted = [...demand].sort((x, y) => x - y);
  const below = (d: number) => {
    let lo = 0;
    let hi = sorted.length;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (sorted[m] < d) lo = m + 1;
      else hi = m;
    }
    return lo;
  };
  return demand.map((d) => Math.min(2, Math.floor((3 * below(d)) / Math.max(1, sorted.length))));
}

export function hiringTree(r: SimResult, ids: TreeOptionIds): TreeNode {
  const idx = (id: string) => {
    const i = r.summaries.findIndex((s) => s.optionId === id);
    if (i < 0) throw new RangeError(`Option ${id} was not simulated.`);
    return i;
  };
  const b = idx(ids.base);
  const state = demandStates(r.demand);
  const n = r.demand.length;
  const count = [0, 1, 2].map((k) => state.filter((s) => s === k).length);
  const avg = (opt: number, k: number) => {
    let s = 0;
    for (let t = 0; t < n; t++) if (state[t] === k) s += r.profits[opt][t] - r.profits[b][t];
    return count[k] ? s / count[k] : 0;
  };
  const states = [0, 1, 2].filter((k) => count[k] > 0);
  const chance = (id: string, label: string, opt: number): TreeNode => ({
    kind: "chance",
    id,
    label,
    children: states.map((k) => ({ label: STATE_LABELS[k], probability: count[k] / n, node: { kind: "terminal", id: `${id}-${k}`, label: "vs current team", value: avg(opt, k) } })),
  });
  const late = idx(ids.late);
  return {
    kind: "decision",
    id: "root",
    label: "Before tax season",
    children: [
      { label: "Hire now", node: chance("hire", "Demand", idx(ids.hire)) },
      { label: "Contract seasonal help now", node: chance("contract", "Demand", idx(ids.contract)) },
      {
        label: "Wait and see",
        node: {
          kind: "chance",
          id: "wait",
          label: "Demand",
          children: states.map((k) => ({
            label: STATE_LABELS[k],
            probability: count[k] / n,
            node: {
              kind: "decision",
              id: `wait-${k}`,
              label: "Then",
              children: [
                { label: "Stay as is", node: { kind: "terminal", id: `wait-${k}-stay`, label: "vs current team", value: 0 } },
                { label: "Bring in seasonal help late", node: { kind: "terminal", id: `wait-${k}-late`, label: "vs current team", value: avg(late, k) } },
              ],
            },
          })),
        },
      },
    ],
  };
}
