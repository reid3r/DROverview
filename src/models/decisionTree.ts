/**
 * Decision trees and decision criteria (Week 4).
 * Nodes: decision (choose the best child), chance (probability-weighted), terminal (payoff).
 * Payoffs accumulate along the path: each edge may carry a cost or gain (e.g. intake time cost).
 */
export type TreeNode =
  | { kind: "decision"; id: string; label: string; children: { label: string; payoff?: number; node: TreeNode }[] }
  | { kind: "chance"; id: string; label: string; children: { label: string; probability: number; payoff?: number; node: TreeNode }[] }
  | { kind: "terminal"; id: string; label: string; value: number };

export interface Rolled {
  id: string;
  value: number;
  bestChild?: number; // for decision nodes
}

export function validateTree(n: TreeNode, errs: string[] = []): string[] {
  if (n.kind === "chance") {
    const sum = n.children.reduce((s, c) => s + c.probability, 0);
    if (n.children.some((c) => !Number.isFinite(c.probability) || c.probability < 0 || c.probability > 1))
      errs.push(`${n.label}: probabilities must be between 0 and 1.`);
    if (Math.abs(sum - 1) > 1e-9) errs.push(`${n.label}: probabilities add to ${sum.toFixed(3)}, not 1.`);
  }
  if (n.kind === "terminal" && !Number.isFinite(n.value)) errs.push(`${n.label}: payoff must be a number.`);
  if (n.kind !== "terminal") {
    if (n.children.length === 0) errs.push(`${n.label}: needs at least one branch.`);
    for (const c of n.children) {
      if (c.payoff !== undefined && !Number.isFinite(c.payoff)) errs.push(`${n.label} / ${c.label}: amount must be a number.`);
      validateTree(c.node, errs);
    }
  }
  return errs;
}

/** Roll back from terminal values. Ties at decision nodes pick the first listed branch. */
export function rollback(n: TreeNode, out = new Map<string, Rolled>()): Map<string, Rolled> {
  if (n.kind === "terminal") {
    out.set(n.id, { id: n.id, value: n.value });
    return out;
  }
  const vals = n.children.map((c) => {
    rollback(c.node, out);
    return (c.payoff ?? 0) + out.get(c.node.id)!.value;
  });
  if (n.kind === "decision") {
    let best = 0;
    vals.forEach((v, i) => {
      if (v > vals[best] + 1e-12) best = i;
    });
    out.set(n.id, { id: n.id, value: vals[best], bestChild: best });
  } else {
    const v = n.children.reduce((s, c, i) => s + c.probability * vals[i], 0);
    out.set(n.id, { id: n.id, value: v });
  }
  return out;
}

/** Payoff table criteria for when probabilities are unknown or disputed. rows: alternatives, cols: states. */
export function criteria(payoffs: number[][], probabilities?: number[]) {
  const nStates = payoffs[0]?.length ?? 0;
  const bestInState = Array.from({ length: nStates }, (_, j) => Math.max(...payoffs.map((r) => r[j])));
  const rows = payoffs.map((r) => ({
    maximax: Math.max(...r),
    maximin: Math.min(...r),
    maxRegret: Math.max(...r.map((v, j) => bestInState[j] - v)),
    expected: probabilities ? r.reduce((s, v, j) => s + v * probabilities[j], 0) : null,
  }));
  const argBest = (f: (x: (typeof rows)[number]) => number, dir: 1 | -1) => {
    let b = 0;
    rows.forEach((x, i) => {
      if (dir * f(x) > dir * f(rows[b]) + 1e-12) b = i;
    });
    return b;
  };
  return {
    rows,
    maximax: argBest((x) => x.maximax, 1),
    maximin: argBest((x) => x.maximin, 1),
    minimaxRegret: argBest((x) => x.maxRegret, -1),
    expected: probabilities ? argBest((x) => x.expected!, 1) : null,
  };
}

/**
 * Intake routing tree for one prospect profile. All probabilities and values are user assumptions.
 *   Full consultation now: cost c_full, then fits with probability p_fit (net contribution V), else 0.
 *   Short screen first: cost c_screen; passes with probability p_pass; if passes, the consultation
 *   is held and the prospect fits with probability p_fit_given_pass. Prospects that fail the screen
 *   are not consulted (a false negative is the lost value if they would have fit: captured by
 *   p_fit_given_pass and p_pass being consistent with p_fit).
 */
export interface RoutingAssumptions {
  consultCost: number;
  screenCost: number;
  value: number; // net contribution if the client fits and signs (before consultation cost)
  pFit: number; // P(fit) for an unscreened prospect
  pPass: number; // P(passes short screen)
  pFitGivenPass: number; // P(fit | passed screen)
}

export function routingTree(a: RoutingAssumptions): TreeNode {
  return {
    kind: "decision",
    id: "root",
    label: "How to handle this inquiry",
    children: [
      {
        label: "Full consultation now",
        payoff: -a.consultCost,
        node: {
          kind: "chance",
          id: "full",
          label: "Is the client a fit?",
          children: [
            { label: "Fit", probability: a.pFit, node: { kind: "terminal", id: "full-fit", label: "Signs", value: a.value } },
            { label: "Not a fit", probability: 1 - a.pFit, node: { kind: "terminal", id: "full-no", label: "No engagement", value: 0 } },
          ],
        },
      },
      {
        label: "Short screen first",
        payoff: -a.screenCost,
        node: {
          kind: "chance",
          id: "screen",
          label: "Screen result",
          children: [
            {
              label: "Passes",
              probability: a.pPass,
              payoff: -a.consultCost,
              node: {
                kind: "chance",
                id: "screen-fit",
                label: "Is the client a fit?",
                children: [
                  { label: "Fit", probability: a.pFitGivenPass, node: { kind: "terminal", id: "s-fit", label: "Signs", value: a.value } },
                  { label: "Not a fit", probability: 1 - a.pFitGivenPass, node: { kind: "terminal", id: "s-no", label: "No engagement", value: 0 } },
                ],
              },
            },
            { label: "Does not pass", probability: 1 - a.pPass, node: { kind: "terminal", id: "s-out", label: "Refer or decline", value: 0 } },
          ],
        },
      },
      { label: "Refer out", payoff: 0, node: { kind: "terminal", id: "refer", label: "No engagement", value: 0 } },
    ],
  };
}
