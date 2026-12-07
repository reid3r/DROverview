/**
 * What-ifs for the selection model: change one input, solve again, compare.
 *
 * Every row is a full re-solve of the same MILP (no shadow prices, no assumption that an
 * extra hour is worth the same as the last one). Baselines use the same hours, rules and
 * contribution numbers as the recommendation, so the comparison is like for like.
 */
import type { Solver } from "./lp";
import { solveSelection, baselineSelection, type SelectionInput, type SelectionStatus } from "./selection";

export interface Adjustment {
  id: string;
  label: string;
  /** Person ids whose resources change (resource ids are person@month). Empty or missing means everyone. */
  people?: string[];
  /**
   * Extra net hours per person over the whole plan period. They go to the months where that person is
   * fully booked (or within 2% of full) in the base plan, split evenly; if none are, evenly over all months.
   */
  addHours?: number;
  /** Multiply net hours (for example 0.95 is 5% fewer hours). */
  capacityFactor?: number;
  /** Multiply required hours. */
  hoursFactor?: number;
  hoursScope?: "all" | "prospects";
  /** Multiply prospect contribution (fees less direct costs). Commitments are unchanged. */
  valueFactor?: number;
}

export interface WhatIfRow {
  id: string;
  label: string;
  status: SelectionStatus;
  /** Prospect contribution of the re-solved plan; null when the plan does not fit. */
  objective: number | null;
  delta: number | null;
  selectedIds: string[];
  added: string[];
  dropped: string[];
  /** Kept, but with a different start month. */
  moved: string[];
  /** Hours actually added (0 when the row does not add hours). */
  hoursAdded: number;
  /** Cost of the added hours at each person's loaded hourly cost. */
  costOfHours: number;
  message: string;
}

export interface WhatIfReport {
  base: { status: SelectionStatus; objective: number; selectedIds: string[] };
  baselines: { policy: "first-come" | "highest-value-per-hour"; objective: number | null; selectedIds: string[]; feasible: boolean }[];
  rows: WhatIfRow[];
}

const personOf = (resourceId: string) => resourceId.split("@")[0];
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Apply one adjustment to a copy of the input. `bindingIds` are the resources fully booked in the base plan. */
export function adjustInput(input: SelectionInput, adj: Adjustment, bindingIds: Set<string> = new Set()): { input: SelectionInput; hoursAdded: number; costOfHours: number } {
  const hits = (rid: string) => !adj.people || adj.people.length === 0 || adj.people.includes(personOf(rid));
  let hoursAdded = 0;
  let costOfHours = 0;
  const resources = input.resources.map((r) => ({ ...r, capacity: hits(r.id) && adj.capacityFactor !== undefined ? r2(r.capacity * adj.capacityFactor) : r.capacity }));
  if (adj.addHours) {
    const people = adj.people && adj.people.length ? adj.people : [...new Set(resources.map((r) => personOf(r.id)))];
    for (const p of people) {
      const mine = resources.filter((r) => personOf(r.id) === p);
      if (mine.length === 0) continue;
      const tight = mine.filter((r) => bindingIds.has(r.id));
      const targets = tight.length ? tight : mine;
      const each = adj.addHours / targets.length;
      for (const r of targets) {
        r.capacity = r2(r.capacity + each);
        costOfHours += each * (r.costPerHour ?? 0);
      }
      hoursAdded += adj.addHours;
    }
  }
  const candidates = input.candidates.map((c) => {
    const scaleHours = adj.hoursFactor !== undefined && (adj.hoursScope !== "prospects" || !c.committed);
    return {
      ...c,
      value: !c.committed && adj.valueFactor !== undefined ? r2(c.value * adj.valueFactor) : c.value,
      hours: scaleHours ? Object.fromEntries(Object.entries(c.hours).map(([k, h]) => [k, r2(h * adj.hoursFactor!)])) : c.hours,
    };
  });
  return { input: { ...input, resources, candidates }, hoursAdded, costOfHours: r2(costOfHours) };
}

/** Family id of a candidate (start-month variants of one engagement share it). */
function familyMap(input: SelectionInput): (id: string) => string {
  const m = new Map(input.candidates.map((c) => [c.id, c.family ?? c.id]));
  return (id) => m.get(id) ?? id;
}

export async function runWhatIfs(solver: Solver, input: SelectionInput, adjustments: Adjustment[]): Promise<WhatIfReport> {
  const fam = familyMap(input);
  const fams = (ids: string[]) => [...new Set(ids.map(fam))];
  const base = await solveSelection(solver, input, { explain: false, findAlternative: false });
  const baseSel = fams(base.selectedIds);
  const binding = new Set(base.usage.filter(isTight).map((u) => u.id));

  const baselines: WhatIfReport["baselines"] = [];
  for (const policy of ["first-come", "highest-value-per-hour"] as const) {
    if (base.status !== "optimal") {
      baselines.push({ policy, objective: null, selectedIds: [], feasible: false });
      continue;
    }
    const b = await baselineSelection(solver, input, policy);
    baselines.push({ policy, objective: b.feasible ? b.objective : null, selectedIds: fams(b.selectedIds), feasible: b.feasible });
  }

  const rows: WhatIfRow[] = [];
  for (const adj of adjustments) {
    const a = adjustInput(input, adj, binding);
    const r = await solveSelection(solver, a.input, { explain: false, findAlternative: false });
    const ok = r.status === "optimal";
    const sel = ok ? fams(r.selectedIds) : [];
    rows.push({
      id: adj.id,
      label: adj.label,
      status: r.status,
      objective: ok ? r2(r.objective) : null,
      delta: ok && base.status === "optimal" ? r2(r.objective - base.objective) : null,
      selectedIds: sel,
      added: ok ? sel.filter((id) => !baseSel.includes(id)) : [],
      dropped: ok ? baseSel.filter((id) => !sel.includes(id)) : [],
      moved: ok ? r.selectedIds.filter((v) => !base.selectedIds.includes(v) && baseSel.includes(fam(v))).map(fam) : [],
      hoursAdded: a.hoursAdded,
      costOfHours: a.costOfHours,
      message: ok ? "" : r.status === "infeasible" ? "Committed work no longer fits." : r.message,
    });
  }
  return { base: { status: base.status, objective: r2(base.objective), selectedIds: baseSel }, baselines, rows };
}

/** Extra hours tested for each bottleneck person, over the whole plan period. 40 h is about one working week. */
export const EXTRA_HOURS = [1, 5, 10, 40];

/**
 * The standard set of what-ifs shown on the Plan screen. Bottleneck people are those with the most
 * fully booked months in the base plan (at most two).
 */
export function standardAdjustments(bottleneck: { id: string; name: string }[]): Adjustment[] {
  const out: Adjustment[] = [];
  for (const p of bottleneck) {
    for (const h of EXTRA_HOURS) out.push({ id: `add-${p.id}-${h}`, label: `${p.name} +${h} h`, people: [p.id], addHours: h });
  }
  out.push(
    { id: "cap-95", label: "Everyone 5% fewer hours", capacityFactor: 0.95 },
    { id: "cap-98", label: "Everyone 2% fewer hours", capacityFactor: 0.98 },
    { id: "eff-110-p", label: "Prospect work takes 10% longer", hoursFactor: 1.1, hoursScope: "prospects" },
    { id: "eff-110", label: "All work takes 10% longer", hoursFactor: 1.1, hoursScope: "all" },
    { id: "val-80", label: "Fees after costs 20% lower", valueFactor: 0.8 },
    { id: "val-120", label: "Fees after costs 20% higher", valueFactor: 1.2 },
  );
  return out;
}

/**
 * People with fully booked months in the base plan (or within 2% of full), most such months first.
 */
type UsageLike = { id: string; binding: boolean; used?: number; capacity?: number };
const isTight = (u: UsageLike) => u.binding || (u.capacity !== undefined && u.used !== undefined && u.capacity > 0 && u.used >= 0.98 * u.capacity);

export function bottleneckPeople(usage: UsageLike[], max = 2): string[] {
  const count = new Map<string, number>();
  for (const u of usage) if (isTight(u)) count.set(personOf(u.id), (count.get(personOf(u.id)) ?? 0) + 1);
  return [...count].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, max).map(([p]) => p);
}

/**
 * Money side of extra hours, at an incremental hourly cost the owner enters (overtime, a contractor
 * or a hire), not the person's loaded cost. Break-even is the most an extra hour can cost before it
 * stops paying for itself at that amount of hours.
 */
export function extraHoursEconomics(gain: number, hours: number, hourlyCost: number): { cost: number; net: number; breakEven: number | null } {
  const cost = Math.round(hours * hourlyCost * 100) / 100;
  return { cost, net: Math.round((gain - cost) * 100) / 100, breakEven: hours > 0 ? Math.round((gain / hours) * 100) / 100 : null };
}
