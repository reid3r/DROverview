/**
 * Independent oracle for engagement selection. Does NOT use the LP model or the solver.
 * Enumerates every subset of optional candidates and checks feasibility with a max-flow
 * (skills demand -> qualified resources supply). Only for small fixtures (<= 16 optional).
 */
import type { SelectionInput } from "../../src/models/selection";

function maxFlowFeasible(demand: Map<string, number>, input: SelectionInput): boolean {
  // Nodes: source, skills, resources, sink. Capacities are real numbers; use Edmonds-Karp.
  const skills = [...demand.keys()].filter((s) => (demand.get(s) ?? 0) > 1e-9);
  const res = input.resources;
  const n = 2 + skills.length + res.length;
  const S = 0, T = n - 1;
  const cap: number[][] = Array.from({ length: n }, () => new Array(n).fill(0));
  let need = 0;
  skills.forEach((s, i) => {
    cap[S][1 + i] = demand.get(s)!;
    need += demand.get(s)!;
    res.forEach((r, j) => { if (r.skills.includes(s)) cap[1 + i][1 + skills.length + j] = Infinity; });
  });
  res.forEach((r, j) => { cap[1 + skills.length + j][T] = Math.max(0, r.capacity); });
  if (res.some((r) => r.capacity < -1e-9)) return false;
  let flow = 0;
  for (;;) {
    const prev = new Array(n).fill(-1); prev[S] = S;
    const q = [S];
    while (q.length && prev[T] === -1) {
      const u = q.shift()!;
      for (let v = 0; v < n; v++) if (prev[v] === -1 && cap[u][v] > 1e-12) { prev[v] = u; q.push(v); }
    }
    if (prev[T] === -1) break;
    let f = Infinity;
    for (let v = T; v !== S; v = prev[v]) f = Math.min(f, cap[prev[v]][v]);
    for (let v = T; v !== S; v = prev[v]) { cap[prev[v]][v] -= f; cap[v][prev[v]] += f; }
    flow += f;
  }
  return flow >= need - 1e-7;
}

export function oracleSelection(input: SelectionInput): { best: number; sets: string[][]; feasibleCount: number } {
  const committed = input.candidates.filter((c) => c.committed);
  const opt = input.candidates.filter((c) => !c.committed);
  if (opt.length > 16) throw new Error("oracle too large");
  let best = -Infinity; let sets: string[][] = []; let feasibleCount = 0;
  for (let mask = 0; mask < 1 << opt.length; mask++) {
    const chosen = opt.filter((_, i) => mask & (1 << i));
    if (chosen.some((c) => c.eligible === false || c.force === "out")) continue;
    if (opt.some((c) => c.force === "in" && !chosen.includes(c))) continue;
    const groups = new Map<string, number>();
    let bad = false;
    for (const c of chosen) if (c.group) { groups.set(c.group, (groups.get(c.group) ?? 0) + 1); if (groups.get(c.group)! > 1) bad = true; }
    if (bad) continue;
    const demand = new Map<string, number>();
    for (const c of [...committed, ...chosen]) for (const [s, h] of Object.entries(c.hours)) demand.set(s, (demand.get(s) ?? 0) + h);
    // Skills without any qualified resource make the set infeasible
    if ([...demand].some(([s, h]) => h > 1e-9 && !input.resources.some((r) => r.skills.includes(s)))) continue;
    if (!maxFlowFeasible(demand, input)) continue;
    feasibleCount++;
    const v = chosen.reduce((s, c) => s + c.value, 0); // oracle supports chargeLabor=false only
    if (v > best + 1e-9) { best = v; sets = [chosen.map((c) => c.id).sort()]; }
    else if (Math.abs(v - best) <= 1e-9) sets.push(chosen.map((c) => c.id).sort());
  }
  return { best, sets, feasibleCount };
}
