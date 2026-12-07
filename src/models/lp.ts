/**
 * Minimal, explicit linear / mixed-integer model builder.
 *
 * Models are written as plain data (variables, linear constraints, objective) and
 * serialized to CPLEX LP format for the HiGHS solver. Keeping the model as data makes
 * it easy to test, to inspect, and to swap the solver later.
 */

export type VarType = "binary" | "continuous" | "integer";

export interface Variable {
  name: string;
  type: VarType;
  lb?: number; // default 0
  ub?: number; // default +inf (binary: 1)
}

export interface Term {
  v: string;
  c: number;
}

export interface Constraint {
  name: string;
  terms: Term[];
  sense: "<=" | ">=" | "=";
  rhs: number;
}

export interface Model {
  sense: "max" | "min";
  objective: Term[];
  objectiveConstant?: number;
  variables: Variable[];
  constraints: Constraint[];
}

export type SolveStatus = "optimal" | "infeasible" | "unbounded" | "time-limit" | "error";

export interface SolveResult {
  status: SolveStatus;
  rawStatus: string;
  objective: number;
  values: Record<string, number>;
  /** Activity (left-hand side value) of each constraint. */
  rowActivity: Record<string, number>;
  millis: number;
  /** Branch-and-bound nodes HiGHS explored, read from its own log (only when asked with countNodes). */
  nodes?: number;
}

export interface SolveOptions {
  timeLimitSeconds?: number;
  mipRelGap?: number;
  /** Turn on the solver log for this solve and read the node count from it. */
  countNodes?: boolean;
}

/** Collects HiGHS log lines. Pass its `print` to the HiGHS loader and the sink to solverFromHighs. */
export function createLogSink() {
  const lines: string[] = [];
  return { lines, print: (t: string) => void lines.push(t) };
}

/** Anything that can solve a Model. Implemented with HiGHS (Node for tests, Web Worker in the browser). */
export interface Solver {
  solve(model: Model, options?: SolveOptions): Promise<SolveResult>;
}

const NAME_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

function fmt(n: number): string {
  if (!Number.isFinite(n)) throw new Error(`Non-finite coefficient ${n}`);
  // Avoid exponent notation surprises and keep enough precision.
  const r = Math.round(n * 1e9) / 1e9;
  return Object.is(r, -0) ? "0" : String(r);
}

function terms(ts: Term[]): string {
  const merged = new Map<string, number>();
  for (const t of ts) merged.set(t.v, (merged.get(t.v) ?? 0) + t.c);
  const parts: string[] = [];
  for (const [v, c] of merged) {
    if (c === 0) continue;
    parts.push(`${c < 0 ? "-" : "+"} ${fmt(Math.abs(c))} ${v}`);
  }
  if (parts.length === 0) return "";
  return parts.join(" ");
}

/** Serialize to CPLEX LP format. Throws on invalid names or coefficients. */
export function toLP(model: Model): string {
  if (model.variables.length === 0) throw new Error("Model has no variables");
  const declared = new Set<string>();
  for (const v of model.variables) {
    if (!NAME_RE.test(v.name)) throw new Error(`Invalid variable name ${v.name}`);
    if (declared.has(v.name)) throw new Error(`Duplicate variable ${v.name}`);
    declared.add(v.name);
  }
  const check = (ts: Term[]) => {
    for (const t of ts) if (!declared.has(t.v)) throw new Error(`Undeclared variable ${t.v}`);
  };
  check(model.objective);
  const lines: string[] = [];
  lines.push(model.sense === "max" ? "Maximize" : "Minimize");
  // An objective needs at least one term; use a zero-coefficient dummy when empty.
  let obj = terms(model.objective);
  if (!obj && model.variables.length) obj = `0 ${model.variables[0].name}`;
  lines.push(` obj: ${obj || "0 dummy__"}`);
  lines.push("Subject To");
  const rowNames = new Set<string>();
  for (const c of model.constraints) {
    if (!NAME_RE.test(c.name)) throw new Error(`Invalid constraint name ${c.name}`);
    if (rowNames.has(c.name)) throw new Error(`Duplicate constraint ${c.name}`);
    rowNames.add(c.name);
    check(c.terms);
    let lhs = terms(c.terms);
    if (!lhs) lhs = `0 ${model.variables[0]?.name ?? "dummy__"}`;
    lines.push(` ${c.name}: ${lhs} ${c.sense} ${fmt(c.rhs)}`);
  }
  if (model.constraints.length === 0) {
    // HiGHS requires at least one row for some inputs; add a trivial one.
    lines.push(` trivial__: 0 ${model.variables[0]?.name ?? "dummy__"} >= 0`);
  }
  lines.push("Bounds");
  for (const v of model.variables) {
    const lb = v.lb ?? 0;
    const ub = v.type === "binary" ? Math.min(v.ub ?? 1, 1) : v.ub;
    if (ub === undefined || ub === Infinity) {
      lines.push(lb === 0 ? ` ${v.name} >= 0` : ` ${v.name} >= ${fmt(lb)}`);
    } else {
      lines.push(` ${fmt(lb)} <= ${v.name} <= ${fmt(ub)}`);
    }
  }
  const gens = model.variables.filter((v) => v.type === "integer" || v.type === "binary");
  if (gens.length) {
    lines.push("General");
    // Binaries are written as bounded generals so explicit bounds (e.g. fixed to 1) are respected.
    for (let i = 0; i < gens.length; i += 20) lines.push(" " + gens.slice(i, i + 20).map((v) => v.name).join(" "));
  }
  lines.push("End");
  return lines.join("\n");
}

/** Evaluate a linear expression for given values. */
export function evalTerms(ts: Term[], values: Record<string, number>): number {
  let s = 0;
  for (const t of ts) s += t.c * (values[t.v] ?? 0);
  return s;
}

/** Map HiGHS model status strings to our status vocabulary. */
export function mapStatus(raw: string): SolveStatus {
  const s = raw.toLowerCase();
  if (s === "optimal") return "optimal";
  if (s.includes("infeasible")) return "infeasible";
  if (s.includes("unbounded")) return "unbounded";
  if (s.includes("time limit") || s.includes("iteration limit")) return "time-limit";
  return "error";
}

/** Shape of the subset of the HiGHS result we read. */
export interface HighsLikeResult {
  Status: string;
  ObjectiveValue: number;
  Columns: Record<string, { Primal?: number }>;
  Rows: { Name: string; Primal?: number }[];
}

export function parseHighs(model: Model, r: HighsLikeResult, millis: number): SolveResult {
  const status = mapStatus(r.Status);
  const values: Record<string, number> = {};
  for (const v of model.variables) {
    let x = r.Columns?.[v.name]?.Primal ?? 0;
    if (v.type !== "continuous") x = Math.round(x);
    if (Object.is(x, -0)) x = 0;
    values[v.name] = x;
  }
  const rowActivity: Record<string, number> = {};
  for (const row of r.Rows ?? []) rowActivity[row.Name] = row.Primal ?? 0;
  return {
    status,
    rawStatus: r.Status,
    objective: (r.ObjectiveValue ?? 0) + (model.objectiveConstant ?? 0),
    values,
    rowActivity,
    millis,
  };
}

/** Build a Solver from a loaded HiGHS instance (works in Node and in a Worker). */
export function solverFromHighs(highs: { solve(lp: string, opts?: Record<string, unknown>): HighsLikeResult }, log?: { lines: string[] }): Solver {
  return {
    async solve(model, options) {
      const lp = toLP(model);
      const t0 = performance.now();
      const counting = !!(options?.countNodes && log);
      if (counting) log!.lines.length = 0;
      const opts: Record<string, unknown> = { output_flag: counting };
      if (options?.timeLimitSeconds) opts.time_limit = options.timeLimitSeconds;
      // Exact by default: these models are small, and a reported "optimal" should mean optimal.
      opts.mip_rel_gap = options?.mipRelGap ?? 0;
      try {
        const r = highs.solve(lp, opts);
        const out = parseHighs(model, r, performance.now() - t0);
        if (counting) {
          const m = log!.lines.map((l) => /^\s*Nodes\s+(\d+)\s*$/.exec(l)).filter(Boolean).pop();
          if (m) out.nodes = Number(m[1]);
          log!.lines.length = 0;
        }
        return out;
      } catch (e) {
        return { status: "error", rawStatus: String(e), objective: NaN, values: {}, rowActivity: {}, millis: performance.now() - t0 };
      }
    },
  };
}
