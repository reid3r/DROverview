/**
 * Every combination of prospects, checked one by one, without the solver.
 *
 * Used to show how big the choice is and where the solver's plan sits among all plans that fit.
 * It is also an independent check: the best plan found here must equal the solver's optimum.
 *
 * A combination picks, for each offer group (start-month variants of one engagement share a group),
 * nothing or exactly one member. Hours fit when every set of skills is covered by the people
 * qualified for at least one of them (Hall's condition for a transportation problem with
 * unlimited routes). That is exact, and much faster than a flow per combination.
 */
import { solveSelection, type SelectionInput, type SelectionCandidate } from "./selection";
import type { Solver } from "./lp";

export interface Enumeration {
  /** Possible combinations of the prospects still in play (each group: none or one option). */
  possible: number;
  /** False when `possible` is above the limit and only the count is reported. */
  checked: boolean;
  /** Combinations whose hours fit (with all commitments). */
  feasible: number;
  /** Best value over feasible combinations, and how many reach it. */
  best: number;
  bestCount: number;
  /** Histogram of plan values over feasible combinations. */
  bins: { from: number; to: number; count: number }[];
  millis: number;
}

type Comp = SelectionCandidate[];

/** Offer groups (or single prospects) still in play, and whether "none" is allowed. */
function components(input: SelectionInput): { comps: { options: Comp; allowNone: boolean }[] } {
  const opt = input.candidates.filter((c) => !c.committed);
  const byKey = new Map<string, Comp>();
  for (const c of opt) {
    const k = c.group ?? `solo:${c.id}`;
    if (!byKey.has(k)) byKey.set(k, []);
    byKey.get(k)!.push(c);
  }
  const comps: { options: Comp; allowNone: boolean }[] = [];
  for (const members of byKey.values()) {
    const forced = members.filter((c) => c.force === "in");
    const options = (forced.length ? forced : members).filter((c) => c.eligible !== false && c.force !== "out");
    const allowNone = forced.length === 0;
    if (options.length === 0 && allowNone) continue; // nothing to decide
    comps.push({ options, allowNone });
  }
  return { comps };
}

export function possibleCombinations(input: SelectionInput): number {
  return components(input).comps.reduce((n, c) => n * (c.options.length + (c.allowNone ? 1 : 0)), 1);
}

/**
 * Groups of skills linked by shared people. Feasibility splits into independent blocks.
 * For each block: its skills, and for every subset of them the hours of the people who can do at least one.
 */
function blocks(input: SelectionInput, skills: string[]) {
  const parent = new Map<string, string>();
  const find = (x: string): string => (parent.get(x) === x ? x : (parent.set(x, find(parent.get(x)!)), parent.get(x)!));
  for (const s of skills) parent.set(s, s);
  for (const r of input.resources) {
    const mine = r.skills.filter((s) => parent.has(s));
    for (let i = 1; i < mine.length; i++) parent.set(find(mine[i]), find(mine[0]));
  }
  const groups = new Map<string, string[]>();
  for (const s of skills) {
    const k = find(s);
    if (!groups.has(k)) groups.set(k, []);
    groups.get(k)!.push(s);
  }
  return [...groups.values()].map((sk) => {
    if (sk.length > 16) throw new Error("too many linked skills to check this way");
    const cover = new Float64Array(1 << sk.length);
    for (let m = 1; m < cover.length; m++) {
      let cap = 0;
      for (const r of input.resources) if (sk.some((s, i) => m & (1 << i) && r.skills.includes(s))) cap += Math.max(0, r.capacity);
      cover[m] = cap;
    }
    return { skills: sk, cover };
  });
}

export function enumerateSelection(input: SelectionInput, opts: { limit?: number; bins?: number } = {}): Enumeration {
  const t0 = typeof performance !== "undefined" ? performance.now() : Date.now();
  const limit = opts.limit ?? 2_000_000;
  const { comps } = components(input);
  const possible = comps.reduce((n, c) => n * (c.options.length + (c.allowNone ? 1 : 0)), 1);
  const empty = { possible, checked: false, feasible: 0, best: 0, bestCount: 0, bins: [], millis: 0 };
  if (possible > limit) return empty;

  const committed = input.candidates.filter((c) => c.committed);
  const allSkills = [...new Set(input.candidates.flatMap((c) => Object.keys(c.hours)))];
  const idx = new Map(allSkills.map((s, i) => [s, i]));
  const vec = (c: SelectionCandidate) => {
    const v = new Float64Array(allSkills.length);
    for (const [s, h] of Object.entries(c.hours)) v[idx.get(s)!] += h;
    return v;
  };
  const base = new Float64Array(allSkills.length);
  for (const c of committed) vec(c).forEach((h, i) => (base[i] += h));
  // A skill nobody can do: any positive demand fails.
  const nobody = allSkills.map((s) => !input.resources.some((r) => r.skills.includes(s)));
  const bl = blocks(input, allSkills).map((b) => ({ ...b, at: b.skills.map((s) => idx.get(s)!) }));

  const choices = comps.map((c) => [...(c.allowNone ? [null] : []), ...c.options.map((o) => ({ v: vec(o), value: o.value }))]);
  const demand = new Float64Array(allSkills.length);
  const values: number[] = [];
  const pick = new Array(choices.length).fill(0);
  const sub = new Float64Array(1 << 16);

  const fits = () => {
    for (let i = 0; i < demand.length; i++) if (nobody[i] && demand[i] > 1e-9) return false;
    for (const b of bl) {
      const n = b.at.length;
      sub[0] = 0;
      for (let m = 1; m < 1 << n; m++) {
        const low = m & -m;
        const bit = 31 - Math.clz32(low);
        sub[m] = sub[m ^ low] + demand[b.at[bit]];
        if (sub[m] > b.cover[m] + 1e-7) return false;
      }
    }
    return true;
  };

  for (let k = 0; k < possible; k++) {
    demand.set(base);
    let value = 0;
    for (let g = 0; g < choices.length; g++) {
      const ch = choices[g][pick[g]];
      if (ch) {
        value += ch.value;
        for (let i = 0; i < demand.length; i++) demand[i] += ch.v[i];
      }
    }
    if (fits()) values.push(value);
    // next combination (mixed radix)
    for (let g = 0; g < pick.length; g++) {
      if (++pick[g] < choices[g].length) break;
      pick[g] = 0;
    }
  }

  const feasible = values.length;
  const best = feasible ? Math.max(...values) : 0;
  const bestCount = values.filter((v) => Math.abs(v - best) < 0.01).length;
  const nb = opts.bins ?? 24;
  const lo = feasible ? Math.min(...values) : 0;
  const width = (best - lo) / nb || 1;
  const bins = Array.from({ length: nb }, (_, i) => ({ from: lo + i * width, to: lo + (i + 1) * width, count: 0 }));
  for (const v of values) bins[Math.min(nb - 1, Math.floor((v - lo) / width))].count++;
  const t1 = typeof performance !== "undefined" ? performance.now() : Date.now();
  return { possible, checked: true, feasible, best: Math.round(best * 100) / 100, bestCount, bins, millis: Math.round(t1 - t0) };
}

/**
 * How the solver found the plan: one optimization of the whole model, with the number of
 * branch-and-bound nodes it explored (read from HiGHS's own log; null if the log was not available).
 * The solver does not list combinations: it rules out whole families of them with bounds.
 */
export async function searchStats(solver: Solver, input: SelectionInput): Promise<{ nodes: number | null; millis: number; objective: number; status: string }> {
  let first: { nodes?: number; millis: number } | null = null;
  const probe: Solver = {
    async solve(model, o) {
      const r = await solver.solve(model, first ? o : { ...o, countNodes: true });
      if (!first) first = { nodes: r.nodes, millis: r.millis };
      return r;
    },
  };
  const r = await solveSelection(probe, input, { explain: false, findAlternative: false });
  const f = first as { nodes?: number; millis: number } | null;
  return { nodes: f?.nodes ?? null, millis: Math.round((f?.millis ?? 0) * 10) / 10, objective: r.objective, status: r.status };
}
