/**
 * Engagement selection: a multi-resource, qualification-aware 0-1 knapsack (MILP).
 *
 * GAP (goal, alternatives, parameters):
 *   Objective: maximize total incremental contribution of the optional engagements accepted.
 *   Decision variables: x_i in {0,1} accept optional engagement i;
 *                       z_isr >= 0 hours of skill s for engagement i covered by resource r.
 *   Parameters: v_i contribution excluding labor, a_is required hours of skill s,
 *               H_r net capacity of resource r, Q(s) resources qualified for skill s,
 *               c_r incremental labor cost per hour (only when labor is charged).
 *   Constraints:
 *     sum_{r in Q(s)} z_isr = a_is x_i      every engagement i and skill s it needs
 *     sum_{i,s} z_isr <= H_r                every resource r
 *     x_i = 1 for existing commitments and forced-in engagements
 *     x_i = 0 for ineligible and forced-out engagements
 *     sum_{i in g} x_i <= 1                 mutually exclusive offer variants g
 *
 * Existing commitments are fixed at x_i = 1 inside the same model (not subtracted from
 * capacity first), so their hours are placed on qualified people exactly once.
 *
 * Hours are aggregate over the planning horizon. An engagement's skill hours may be split
 * across qualified people; task-level, day-level feasibility is checked by the schedule model.
 */
import type { Model, Solver, SolveStatus, Term, Constraint, Variable } from "./lp";

export interface SelectionResource {
  id: string;
  name: string;
  /** Net hours available in the horizon (after time off, nonbillable share, reserve). May be negative only by data error. */
  capacity: number;
  skills: string[];
  /** Incremental cost per hour, used only when chargeLabor is true. */
  costPerHour?: number;
}

export interface SelectionCandidate {
  id: string;
  name: string;
  /** Contribution excluding labor: expected collectible fee minus direct costs (dollars). */
  value: number;
  /** Required hours by skill id. */
  hours: Record<string, number>;
  /** Existing commitment: always included, not optional. */
  committed?: boolean;
  eligible?: boolean; // default true
  force?: "in" | "out";
  /** Mutually exclusive offer group: at most one member selected. */
  group?: string;
  /** Used only for deterministic ordering and baselines. */
  order?: number;
  /**
   * Variants of one engagement (for example different start months) share a family id and a group,
   * so at most one runs. Explanations flip the whole family, not one variant.
   */
  family?: string;
}

export interface SelectionInput {
  resources: SelectionResource[];
  candidates: SelectionCandidate[];
  chargeLabor?: boolean;
}

export interface ResourceUsage {
  id: string;
  name: string;
  capacity: number;
  used: number;
  committedUse: number;
  slack: number;
  binding: boolean;
}

export type ExplanationKind =
  | "selected"
  | "committed"
  | "forced-in"
  | "forced-out"
  | "ineligible"
  | "no-qualified-staff"
  | "invalid"
  | "not-selected";

export interface CandidateOutcome {
  id: string;
  selected: boolean;
  kind: ExplanationKind;
  /** Objective value of the plan if this candidate's decision were flipped (re-solved), when computed. */
  flippedObjective?: number | null;
  /** Change in total contribution from flipping (negative means the plan gets worse). */
  flipDelta?: number | null;
  /** For a not-selected candidate: the smallest extra hours (by resource) to add it on top of the chosen plan without dropping anything. */
  extraHoursToAdd?: { resourceId: string; hours: number }[] | null;
  /** Skills nobody in the plan is qualified for. */
  missingSkills?: string[];
  reason: string;
  /** Labor-inclusive contribution of this engagement in the chosen plan (equals value when labor is not charged). */
  contributionInPlan?: number;
}

export type SelectionStatus = SolveStatus | "invalid" | "empty";

export interface SelectionResult {
  status: SelectionStatus;
  message: string;
  objective: number; // total optional contribution (labor-inclusive if charged)
  committedObjective: number; // contribution of fixed commitments (reported separately)
  selectedIds: string[];
  outcomes: CandidateOutcome[];
  usage: ResourceUsage[];
  /** Another selection with the same objective, if one exists. */
  alternativeOptimum: string[] | null;
  /** When commitments alone do not fit: minimum hours short by resource. */
  shortfall: { resourceId: string; hours: number }[] | null;
  solves: number;
  millis: number;
  /** Errors in input that were rejected before solving. */
  errors: string[];
}

const TOL = 1e-6;

export function validateSelection(input: SelectionInput): string[] {
  const errs: string[] = [];
  const ids = new Set<string>();
  for (const r of input.resources) {
    if (ids.has(r.id)) errs.push(`Duplicate resource id ${r.id}`);
    ids.add(r.id);
    if (!Number.isFinite(r.capacity)) errs.push(`${r.name}: capacity must be a number`);
    if (r.costPerHour !== undefined && (!Number.isFinite(r.costPerHour) || r.costPerHour < 0))
      errs.push(`${r.name}: cost per hour must be zero or more`);
  }
  const cids = new Set<string>();
  for (const c of input.candidates) {
    if (cids.has(c.id)) errs.push(`Duplicate engagement id ${c.id}`);
    cids.add(c.id);
    if (!Number.isFinite(c.value)) errs.push(`${c.name}: contribution must be a number`);
    for (const [s, h] of Object.entries(c.hours)) {
      if (!Number.isFinite(h) || h < 0) errs.push(`${c.name}: hours for ${s} must be zero or more`);
    }
    if (c.committed && (c.force === "out" || c.eligible === false))
      errs.push(`${c.name}: an existing commitment cannot be excluded`);
  }
  return errs;
}

interface Built {
  model: Model;
  xVar: Map<string, string>; // candidate id -> var name (only for variable candidates)
  zVars: { cand: string; skill: string; res: string; name: string }[];
  capRow: Map<string, string>;
  optional: SelectionCandidate[];
  fixedIn: Set<string>;
  fixedOut: Set<string>;
  missingSkills: Map<string, string[]>;
}

interface BuildOpts {
  fixIn?: Set<string>;
  fixOut?: Set<string>;
  /** Add nonnegative slack s_r on capacity rows and minimize total slack (diagnostic). */
  slackMode?: boolean;
  /** Lower bound on objective (for lexicographic phase 2 and alternative optima). */
  minObjective?: number;
  /** Phase 2 objective: minimize total hours used by optional work. */
  minimizeHours?: boolean;
  /** Exclude this exact optional selection (no-good cut). */
  excludeSelection?: Set<string>;
  /** With the selection fixed: place hours on the least costly qualified people (all work, including commitments). */
  placeByCost?: boolean;
}

function build(input: SelectionInput, opts: BuildOpts = {}): Built {
  const variables: Variable[] = [];
  const constraints: Constraint[] = [];
  const objTerms: Term[] = [];
  const xVar = new Map<string, string>();
  const zVars: Built["zVars"] = [];
  const capRow = new Map<string, string>();
  const fixedIn = new Set<string>();
  const fixedOut = new Set<string>();
  const missingSkills = new Map<string, string[]>();
  const qualified = (skill: string) => input.resources.filter((r) => r.skills.includes(skill));
  const labor = !!input.chargeLabor;

  const capTerms = new Map<string, Term[]>();
  for (const r of input.resources) capTerms.set(r.id, []);
  const valueTerms: Term[] = []; // objective expression for optional work (used in minObjective)

  input.candidates.forEach((c, ci) => {
    const xn = `x${ci}`;
    const missing = Object.entries(c.hours)
      .filter(([s, h]) => h > TOL && qualified(s).length === 0)
      .map(([s]) => s);
    if (missing.length) missingSkills.set(c.id, missing);
    let lb = 0;
    let ub = 1;
    const mustIn = c.committed || c.force === "in" || opts.fixIn?.has(c.id);
    const mustOut = !c.committed && (c.eligible === false || c.force === "out" || opts.fixOut?.has(c.id) || missing.length > 0);
    if (mustIn) lb = 1;
    if (mustOut && !mustIn) ub = 0;
    if (mustIn && (c.eligible === false || c.force === "out" || opts.fixOut?.has(c.id))) {
      // contradictory: forced in and out. Treat as in for commitments (validated earlier), out otherwise.
      if (!c.committed) {
        lb = 0;
        ub = 0;
      }
    }
    if (lb === 1) fixedIn.add(c.id);
    if (ub === 0) fixedOut.add(c.id);
    variables.push({ name: xn, type: "binary", lb, ub });
    xVar.set(c.id, xn);
    const isOptional = !c.committed;
    if (isOptional && !opts.slackMode) {
      valueTerms.push({ v: xn, c: c.value });
    }
    Object.entries(c.hours).forEach(([s, h], si) => {
      if (h <= TOL) return;
      const q = qualified(s);
      const row: Term[] = [{ v: xn, c: -h }];
      for (const r of q) {
        const ri = input.resources.indexOf(r);
        const zn = `z${ci}_${si}_${ri}`;
        variables.push({ name: zn, type: "continuous", lb: 0 });
        zVars.push({ cand: c.id, skill: s, res: r.id, name: zn });
        row.push({ v: zn, c: 1 });
        capTerms.get(r.id)!.push({ v: zn, c: 1 });
        if (labor && isOptional && !opts.slackMode) valueTerms.push({ v: zn, c: -(r.costPerHour ?? 0) });
      }
      if (q.length) constraints.push({ name: `req${ci}_${si}`, terms: row, sense: "=", rhs: 0 });
    });
  });

  input.resources.forEach((r, ri) => {
    const name = `cap${ri}`;
    capRow.set(r.id, name);
    const t = [...capTerms.get(r.id)!];
    if (opts.slackMode) {
      const sn = `s${ri}`;
      variables.push({ name: sn, type: "continuous", lb: 0 });
      t.push({ v: sn, c: -1 });
      objTerms.push({ v: sn, c: 1 });
    }
    constraints.push({ name, terms: t, sense: "<=", rhs: r.capacity });
  });

  // Mutually exclusive groups
  const groups = new Map<string, string[]>();
  input.candidates.forEach((c) => {
    if (c.group && !c.committed) groups.set(c.group, [...(groups.get(c.group) ?? []), xVar.get(c.id)!]);
  });
  let gi = 0;
  for (const [, vs] of groups) {
    if (vs.length > 1) constraints.push({ name: `grp${gi++}`, terms: vs.map((v) => ({ v, c: 1 })), sense: "<=", rhs: 1 });
  }

  const optional = input.candidates.filter((c) => !c.committed);

  if (opts.minObjective !== undefined) {
    constraints.push({ name: "objfloor", terms: valueTerms, sense: ">=", rhs: opts.minObjective });
  }
  if (opts.excludeSelection) {
    // sum_{i in S} (1 - x_i) + sum_{i not in S} x_i >= 1, over free optional candidates
    const t: Term[] = [];
    let rhs = 1;
    for (const c of optional) {
      const xn = xVar.get(c.id)!;
      if (opts.excludeSelection.has(c.id)) {
        t.push({ v: xn, c: -1 });
        rhs -= 1;
      } else t.push({ v: xn, c: 1 });
    }
    constraints.push({ name: "nogood", terms: t, sense: ">=", rhs });
  }

  let model: Model;
  if (opts.placeByCost) {
    const t: Term[] = zVars.map((z) => ({ v: z.name, c: input.resources.find((r) => r.id === z.res)?.costPerHour ?? 0 }));
    model = { sense: "min", objective: t, variables, constraints };
  } else if (opts.slackMode) {
    model = { sense: "min", objective: objTerms, variables, constraints };
  } else if (opts.minimizeHours) {
    const t: Term[] = [];
    for (const z of zVars) {
      const c = input.candidates.find((k) => k.id === z.cand)!;
      if (!c.committed) t.push({ v: z.name, c: 1 });
    }
    model = { sense: "min", objective: t, variables, constraints };
  } else {
    model = { sense: "max", objective: valueTerms, variables, constraints };
  }
  return { model, xVar, zVars, capRow, optional, fixedIn, fixedOut, missingSkills };
}

function selectedFrom(b: Built, values: Record<string, number>, input: SelectionInput): string[] {
  return input.candidates.filter((c) => !c.committed && (values[b.xVar.get(c.id)!] ?? 0) > 0.5).map((c) => c.id);
}

function optionalObjective(input: SelectionInput, b: Built, values: Record<string, number>): number {
  let s = 0;
  for (const c of input.candidates) {
    if (c.committed) continue;
    if ((values[b.xVar.get(c.id)!] ?? 0) > 0.5) s += c.value;
  }
  if (input.chargeLabor) {
    for (const z of b.zVars) {
      const c = input.candidates.find((k) => k.id === z.cand)!;
      if (c.committed) continue;
      const r = input.resources.find((k) => k.id === z.res)!;
      s -= (values[z.name] ?? 0) * (r.costPerHour ?? 0);
    }
  }
  return s;
}

function laborFor(input: SelectionInput, b: Built, values: Record<string, number>, candId: string): number {
  let s = 0;
  for (const z of b.zVars) {
    if (z.cand !== candId) continue;
    const r = input.resources.find((k) => k.id === z.res)!;
    s += (values[z.name] ?? 0) * (r.costPerHour ?? 0);
  }
  return s;
}

/** Minimum extra hours by resource so that `inSet` (plus commitments) fits. Returns null if no slack is needed. */
async function shortfallFor(
  solver: Solver,
  input: SelectionInput,
  inSet: Set<string>,
  outSet: Set<string>,
): Promise<{ resourceId: string; hours: number }[] | null> {
  const b = build(input, { slackMode: true, fixIn: inSet, fixOut: outSet });
  const r = await solver.solve(b.model);
  if (r.status !== "optimal") return null;
  const out: { resourceId: string; hours: number }[] = [];
  input.resources.forEach((res, ri) => {
    const h = r.values[`s${ri}`] ?? 0;
    if (h > 1e-6) out.push({ resourceId: res.id, hours: Math.round(h * 100) / 100 });
  });
  return out;
}

function fmtMoney(n: number): string {
  const sign = n < 0 ? "-" : "";
  return `${sign}$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
}

export interface SelectionOptions {
  /** Compute per-candidate flip re-solves and capacity counterfactuals (default true). */
  explain?: boolean;
  /** Look for a different selection with the same objective (default true). */
  findAlternative?: boolean;
  timeLimitSeconds?: number;
}

export async function solveSelection(
  solver: Solver,
  input: SelectionInput,
  options: SelectionOptions = {},
): Promise<SelectionResult> {
  const t0 = performance.now();
  let solves = 0;
  const errors = validateSelection(input);
  const empty: SelectionResult = {
    status: "invalid",
    message: "",
    objective: 0,
    committedObjective: 0,
    selectedIds: [],
    outcomes: [],
    usage: [],
    alternativeOptimum: null,
    shortfall: null,
    solves: 0,
    millis: 0,
    errors,
  };
  if (errors.length) return { ...empty, message: `Fix ${errors.length} input problem${errors.length > 1 ? "s" : ""} before running.` };
  if (input.candidates.length === 0) {
    return {
      ...empty,
      status: "empty",
      message: "No engagements to evaluate yet.",
      usage: input.resources.map((r) => ({ id: r.id, name: r.name, capacity: r.capacity, used: 0, committedUse: 0, slack: r.capacity, binding: false })),
    };
  }
  const so = { timeLimitSeconds: options.timeLimitSeconds ?? 10 };

  // Required work (commitments, forced-in) needing a skill nobody has can never fit.
  const qualifiedFor = (s: string) => input.resources.some((r) => r.skills.includes(s));
  const unstaffable = input.candidates.filter(
    (c) => (c.committed || c.force === "in") && Object.entries(c.hours).some(([s, h]) => h > TOL && !qualifiedFor(s)),
  );
  if (unstaffable.length) {
    const what = unstaffable
      .map((c) => `${c.name} needs ${Object.entries(c.hours).filter(([s, h]) => h > TOL && !qualifiedFor(s)).map(([s]) => s).join(", ")}`)
      .join("; ");
    return { ...empty, status: "infeasible", message: `Required work has no qualified person: ${what}.`, solves, millis: performance.now() - t0, errors: [] };
  }

  // Phase 1: maximize contribution.
  const b1 = build(input);
  const r1 = await solver.solve(b1.model, so);
  solves++;
  const committedObjective = input.candidates.filter((c) => c.committed).reduce((s, c) => s + c.value, 0);

  if (r1.status === "infeasible") {
    // Diagnose: do commitments and forced-in work fit at all?
    const forcedIn = new Set(input.candidates.filter((c) => c.committed || c.force === "in").map((c) => c.id));
    const others = new Set(input.candidates.filter((c) => !forcedIn.has(c.id)).map((c) => c.id));
    const sf = await shortfallFor(solver, input, forcedIn, others);
    solves++;
    const names = (sf ?? []).map((s) => `${input.resources.find((r) => r.id === s.resourceId)?.name}: ${s.hours.toFixed(1)} h short`);
    const msg = names.length
      ? `Existing commitments and forced-in work do not fit. ${names.join("; ")}.`
      : "The model is infeasible. Check forced-in engagements and offer groups.";
    return { ...empty, status: "infeasible", message: msg, shortfall: sf, committedObjective, solves, millis: performance.now() - t0, errors: [] };
  }
  if (r1.status !== "optimal") {
    return { ...empty, status: r1.status, message: `Solver stopped: ${r1.rawStatus}.`, solves, millis: performance.now() - t0, errors: [] };
  }

  const zStar = optionalObjective(input, b1, r1.values);
  const tol = 1e-6 * Math.max(1, Math.abs(zStar)) + 0.005;

  // Phase 2 (tie-break): among optimal plans, use the fewest total hours.
  const b2 = build(input, { minObjective: zStar - tol, minimizeHours: true });
  const r2 = await solver.solve(b2.model, so);
  solves++;
  let final = { b: b1, r: r1 };
  if (r2.status === "optimal") {
    // Phase 3: with the tie-broken selection fixed, place hours at the best (cheapest) allocation.
    const chosen = new Set(selectedFrom(b2, r2.values, input));
    const fixOut = new Set(input.candidates.filter((c) => !c.committed && !chosen.has(c.id)).map((c) => c.id));
    const b3 = build(input, { fixIn: chosen, fixOut, placeByCost: true });
    const r3 = await solver.solve(b3.model, so);
    solves++;
    if (r3.status === "optimal") final = { b: b3, r: r3 };
  }
  const selectedIds = selectedFrom(final.b, final.r.values, input);
  const selectedSet = new Set(selectedIds);
  const objective = optionalObjective(input, final.b, final.r.values);

  // Usage
  const usage: ResourceUsage[] = input.resources.map((res) => {
    let used = 0;
    let committedUse = 0;
    for (const z of final.b.zVars) {
      if (z.res !== res.id) continue;
      const h = final.r.values[z.name] ?? 0;
      used += h;
      if (input.candidates.find((c) => c.id === z.cand)?.committed) committedUse += h;
    }
    const slack = res.capacity - used;
    return {
      id: res.id,
      name: res.name,
      capacity: res.capacity,
      used: round2(used),
      committedUse: round2(committedUse),
      slack: round2(slack),
      binding: slack < 0.05,
    };
  });

  // Alternative optimum with a different selection
  let alternativeOptimum: string[] | null = null;
  if (options.findAlternative !== false && final.b.optional.length > 0) {
    const b3 = build(input, { minObjective: zStar - tol, excludeSelection: selectedSet });
    const r3 = await solver.solve(b3.model, so);
    solves++;
    if (r3.status === "optimal") alternativeOptimum = selectedFrom(b3, r3.values, input);
  }

  // Explanations
  const outcomes: CandidateOutcome[] = [];
  const familyCache = new Map<string, Pick<CandidateOutcome, "flippedObjective" | "flipDelta" | "extraHoursToAdd" | "reason">>();
  for (const c of input.candidates) {
    const sel = c.committed || selectedSet.has(c.id);
    const labor = input.chargeLabor ? laborFor(input, final.b, final.r.values, c.id) : 0;
    const o: CandidateOutcome = {
      id: c.id,
      selected: sel,
      kind: "not-selected",
      reason: "",
      contributionInPlan: sel ? c.value - labor : undefined,
    };
    const missing = final.b.missingSkills.get(c.id);
    if (c.committed) {
      o.kind = "committed";
      o.reason = "Existing commitment. Always protected.";
    } else if (missing?.length) {
      o.kind = "no-qualified-staff";
      o.missingSkills = missing;
      o.reason = `Nobody available is qualified for: ${missing.join(", ")}.`;
    } else if (c.eligible === false) {
      o.kind = "ineligible";
      o.reason = "Marked not eligible by your screening rules.";
    } else if (c.force === "out") {
      o.kind = "forced-out";
      o.reason = "You excluded this engagement.";
    } else if (c.force === "in") {
      o.kind = "forced-in";
      o.reason = "You required this engagement.";
    } else if (sel) {
      o.kind = "selected";
      o.reason = "Part of the highest-contribution plan that fits capacity.";
    } else {
      o.kind = "not-selected";
      o.reason = "Another combination uses the same hours for more contribution.";
    }

    if (options.explain !== false && !c.committed && (o.kind === "selected" || o.kind === "not-selected" || o.kind === "forced-in")) {
      const fam = c.family ?? c.id;
      const members = input.candidates.filter((k) => !k.committed && (k.family ?? k.id) === fam);
      const famSel = members.some((k) => selectedSet.has(k.id));
      const cached = familyCache.get(fam);
      if (cached) {
        Object.assign(o, cached, { kind: o.kind, contributionInPlan: o.contributionInPlan, selected: o.selected });
        if (!sel && famSel) {
          o.reason = "Another start month for this engagement is in the plan.";
          o.flipDelta = null;
          o.extraHoursToAdd = null;
        }
      } else {
        let flipped: number | null = null;
        if (famSel) {
          const bf = build(input, { fixOut: new Set(members.map((k) => k.id)) });
          const rf = await solver.solve(bf.model, so);
          solves++;
          flipped = rf.status === "optimal" ? optionalObjective(input, bf, rf.values) : null;
        } else {
          for (const k of members) {
            const bf = build(input, { fixIn: new Set([k.id]) });
            const rf = await solver.solve(bf.model, so);
            solves++;
            if (rf.status === "optimal") {
              const v = optionalObjective(input, bf, rf.values);
              if (flipped === null || v > flipped + 1e-9) flipped = v;
            }
          }
        }
        o.flippedObjective = flipped;
        o.flipDelta = flipped === null ? null : flipped - objective;
        if (!famSel) {
          // Hours needed to add the first variant on top of the chosen plan, keeping everything else selected.
          const first = members[0];
          const inSet = new Set([...selectedIds, first.id]);
          const outSet = new Set(input.candidates.filter((k) => !k.committed && !inSet.has(k.id)).map((k) => k.id));
          o.extraHoursToAdd = await shortfallFor(solver, input, inSet, outSet);
          solves++;
          if (o.flippedObjective === null) {
            o.reason = "Does not fit even if other optional work is dropped.";
          } else if (o.flipDelta !== null && o.flipDelta !== undefined) {
            o.reason = `Including it would change total contribution by ${fmtMoney(o.flipDelta)}.`;
          }
        } else if (o.flipDelta !== null && o.flipDelta !== undefined) {
          o.reason = `Dropping it would change total contribution by ${fmtMoney(o.flipDelta)}.`;
        }
        familyCache.set(fam, { flippedObjective: o.flippedObjective, flipDelta: o.flipDelta, extraHoursToAdd: o.extraHoursToAdd, reason: o.reason });
        if (!sel && famSel) {
          o.reason = "Another start month for this engagement is in the plan.";
          o.flipDelta = null;
        }
      }
    }
    outcomes.push(o);
  }

  const nSel = selectedIds.length;
  return {
    status: "optimal",
    message: `Optimal plan found: ${nSel} of ${final.b.optional.length} optional engagements selected.`,
    objective: round2(objective),
    committedObjective,
    selectedIds,
    outcomes,
    usage,
    alternativeOptimum,
    shortfall: null,
    solves,
    millis: performance.now() - t0,
    errors: [],
  };
}

/** Check if a fixed optional selection fits (LP feasibility with x fixed). */
export async function isFeasibleSelection(solver: Solver, input: SelectionInput, selected: Set<string>): Promise<boolean> {
  const fixIn = new Set(selected);
  const fixOut = new Set(input.candidates.filter((c) => !c.committed && !selected.has(c.id)).map((c) => c.id));
  // Forced-in candidates must still be in.
  for (const c of input.candidates) if (c.force === "in") fixIn.add(c.id);
  const b = build(input, { fixIn, fixOut });
  const r = await solver.solve(b.model);
  return r.status === "optimal";
}

/** Contribution of a fixed selection (labor-inclusive if charged; labor placed at minimum cost). */
export async function evaluateSelection(
  solver: Solver,
  input: SelectionInput,
  selected: Set<string>,
): Promise<{ feasible: boolean; objective: number }> {
  const fixIn = new Set(selected);
  const fixOut = new Set(input.candidates.filter((c) => !c.committed && !selected.has(c.id)).map((c) => c.id));
  const b = build(input, { fixIn, fixOut });
  const r = await solver.solve(b.model);
  if (r.status !== "optimal") return { feasible: false, objective: NaN };
  return { feasible: true, objective: optionalObjective(input, b, r.values) };
}

export type BaselinePolicy = "first-come" | "highest-value-per-hour" | "none";

/**
 * A simple current-practice rule, evaluated with the same capacity, costs and constraints:
 *  - first-come: accept eligible engagements in inquiry order if they still fit.
 *  - highest-value-per-hour: greedy by contribution per required hour.
 *  - none: accept no optional work.
 */
export async function baselineSelection(
  solver: Solver,
  input: SelectionInput,
  policy: BaselinePolicy,
): Promise<{ selectedIds: string[]; objective: number; feasible: boolean; note: string }> {
  const forced = input.candidates.filter((c) => !c.committed && c.force === "in").map((c) => c.id);
  const base = new Set<string>(forced);
  const ok = await isFeasibleSelection(solver, input, base);
  if (!ok) return { selectedIds: [], objective: NaN, feasible: false, note: "Commitments and required work do not fit, so the baseline is infeasible." };
  if (policy !== "none") {
    const pool = input.candidates.filter((c) => !c.committed && c.force !== "in" && c.force !== "out" && c.eligible !== false);
    const totalHours = (c: SelectionCandidate) => Object.values(c.hours).reduce((s, h) => s + h, 0);
    const order =
      policy === "first-come"
        ? [...pool].sort((a, b) => (a.order ?? 0) - (b.order ?? 0))
        : [...pool].sort((a, b) => {
            const ra = a.value / Math.max(totalHours(a), 1e-9);
            const rb = b.value / Math.max(totalHours(b), 1e-9);
            return rb - ra || (a.order ?? 0) - (b.order ?? 0);
          });
    const usedGroups = new Set<string>();
    for (const c of input.candidates) if (base.has(c.id) && c.group) usedGroups.add(c.group);
    for (const c of order) {
      if (c.group && usedGroups.has(c.group)) continue;
      if (c.value <= 0 && policy === "highest-value-per-hour") continue;
      const trial = new Set([...base, c.id]);
      if (await isFeasibleSelection(solver, input, trial)) {
        base.add(c.id);
        if (c.group) usedGroups.add(c.group);
      }
    }
  }
  const ev = await evaluateSelection(solver, input, base);
  return {
    selectedIds: [...base],
    objective: round2(ev.objective),
    feasible: ev.feasible,
    note:
      policy === "first-come"
        ? "Accept eligible engagements in the order they arrived while they still fit."
        : policy === "highest-value-per-hour"
          ? "Accept engagements with the highest contribution per hour first while they still fit."
          : "Accept no new optional work.",
  };
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}
