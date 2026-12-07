/**
 * Task assignment and day-level schedule (MILP).
 *
 * Resolution: working days. Each task gets exactly one accountable employee; its hours may be
 * spread across days. No intraday claims: a successor may only start the working day after its
 * predecessor finishes (conservative, avoids pretending to know hour-level sequencing).
 *
 * Variables
 *   w_je in {0,1}   task j assigned to eligible employee e
 *   h_jet >= 0      hours of task j worked by e on day t
 *   c_jt in {0,1}   task j is complete by end of day t (monotone in t)
 * Constraints
 *   sum_e w_je = 1                               every task has one owner
 *   h_jet <= min(cap_et, d_j) * w_je             only the owner works on it, within availability
 *   sum_j h_jet <= cap_et                        no double booking beyond a day's availability
 *   sum_{e,t} h_jet <= d_j                       no more than the task needs
 *   sum_{e,t'<=t} h_jet' >= d_j c_jt             complete means all hours done
 *   c_jt >= c_j,t-1
 *   sum_e h_jet <= d_j c_p,t-1                   precedence p -> j (next-day rule)
 *   h_jet = 0 for t < release_j                  release dates
 *   c_j,due_j = 1                                hard deadlines inside the horizon
 *   w_je = 1 for locked or in-progress tasks
 * Objective (explicit weights, documented units)
 *   minimize  W_carry * hours left unfinished at horizon end
 *           + W_day   * sum_j sum_t (1 - c_jt)          (finish earlier; task-days open)
 *           + W_move  * reassignments from current owner
 *           + W_cost  * labor dollars                     (prefer the least costly qualified person)
 * If hard deadlines cannot be met, a repair run relaxes deadlines with a lateness penalty and
 * reports which tasks would be late, so a manager can decide. Deadlines are never moved silently.
 */
import type { Model, Solver, Term, Constraint, Variable, SolveStatus } from "./lp";

export interface ScheduleEmployee {
  id: string;
  name: string;
  skills: string[];
  /** Available hours on each day of the horizon (after existing appointments and time off). */
  capacityByDay: number[];
  costPerHour: number;
}

export interface ScheduleTask {
  id: string;
  name: string;
  engagementId?: string;
  skill: string;
  hours: number;
  /** First day index work may start (0 = today). */
  release?: number;
  /** Last day index by which it must be complete; null = no deadline inside the horizon. */
  due?: number | null;
  predecessors?: string[];
  lockedAssignee?: string;
  currentAssignee?: string;
  /** The task's own due date is already in the past; it is scheduled as early as possible and reported late. */
  pastDue?: boolean;
}

export interface ScheduleInput {
  days: string[]; // ISO dates, labels only
  employees: ScheduleEmployee[];
  tasks: ScheduleTask[];
  weights?: Partial<ScheduleWeights>;
}

export interface ScheduleWeights {
  carryPerHour: number;
  openTaskDay: number;
  reassignment: number;
  costPerDollar: number;
  latePerDay: number;
  /** Tiny tie-break: per hour, per day index. Prefers doing work earlier, which avoids slivers of a few minutes. */
  earlyPerHourDay: number;
}

export const DEFAULT_WEIGHTS: ScheduleWeights = {
  carryPerHour: 1000,
  openTaskDay: 10,
  reassignment: 25,
  costPerDollar: 0.05,
  latePerDay: 5000,
  earlyPerHourDay: 0.01,
};

export interface TaskPlan {
  id: string;
  assignee: string | null;
  hoursByDay: number[];
  finishDay: number | null; // null = not finished in horizon
  carriedHours: number;
  lateDays: number; // only in repair mode
  reassigned: boolean;
  /** Was already past its due date before this schedule. */
  pastDue: boolean;
}

export interface ScheduleIssue {
  kind: "no-eligible" | "cycle" | "deadline" | "invalid" | "locked-ineligible" | "unknown-predecessor";
  taskIds: string[];
  message: string;
}

export interface ScheduleResult {
  status: SolveStatus | "invalid" | "empty" | "repaired";
  message: string;
  plans: TaskPlan[];
  loadByEmployee: { id: string; byDay: number[]; total: number; capacity: number; capacityByDay: number[] }[];
  issues: ScheduleIssue[];
  objective: number;
  millis: number;
}

const EPS = 1e-6;
/**
 * One tolerance for reported hours: anything under this (0.36 seconds) is solver noise and becomes 0.
 * Reported hours keep 4 decimals so genuine small allocations (a few minutes) are never shown as 0.
 */
export const HOUR_TOLERANCE = 1e-4;
export const cleanHours = (x: number) => (Math.abs(x) < HOUR_TOLERANCE ? 0 : Math.round(x * 1e4) / 1e4);

/** Returns task ids in a cycle, or null. */
export function findCycle(tasks: ScheduleTask[]): string[] | null {
  const ids = new Set(tasks.map((t) => t.id));
  const adj = new Map(tasks.map((t) => [t.id, (t.predecessors ?? []).filter((p) => ids.has(p))]));
  const state = new Map<string, 0 | 1 | 2>();
  const stack: string[] = [];
  const visit = (u: string): string[] | null => {
    state.set(u, 1);
    stack.push(u);
    for (const v of adj.get(u) ?? []) {
      if (state.get(v) === 1) return stack.slice(stack.indexOf(v));
      if (!state.get(v)) {
        const c = visit(v);
        if (c) return c;
      }
    }
    stack.pop();
    state.set(u, 2);
    return null;
  };
  for (const t of tasks) if (!state.get(t.id)) {
    const c = visit(t.id);
    if (c) return c;
  }
  return null;
}

export function validateSchedule(input: ScheduleInput): ScheduleIssue[] {
  const issues: ScheduleIssue[] = [];
  const T = input.days.length;
  const ids = new Set(input.tasks.map((t) => t.id));
  for (const t of input.tasks) {
    if (!Number.isFinite(t.hours) || t.hours < 0) issues.push({ kind: "invalid", taskIds: [t.id], message: `${t.name}: hours must be zero or more.` });
    for (const p of t.predecessors ?? [])
      if (!ids.has(p)) issues.push({ kind: "unknown-predecessor", taskIds: [t.id], message: `${t.name} depends on a task that is not in this schedule.` });
    const eligible = input.employees.filter((e) => e.skills.includes(t.skill));
    if (eligible.length === 0) issues.push({ kind: "no-eligible", taskIds: [t.id], message: `Nobody is qualified for ${t.name} (${t.skill}).` });
    if (t.lockedAssignee) {
      const e = input.employees.find((k) => k.id === t.lockedAssignee);
      if (!e || !e.skills.includes(t.skill))
        issues.push({ kind: "locked-ineligible", taskIds: [t.id], message: `${t.name} is locked to someone not qualified for it.` });
    }
    if (t.due !== null && t.due !== undefined && (t.due < 0 || t.due >= T) ) {
      // Deadlines outside the horizon are simply not enforced here; negative ones are already late.
      if (t.due < 0) issues.push({ kind: "deadline", taskIds: [t.id], message: `${t.name} is already past due.` });
    }
    if (t.pastDue) issues.push({ kind: "deadline", taskIds: [t.id], message: `${t.name} is already past due. It is scheduled as early as possible.` });
  }
  for (const e of input.employees) {
    if (e.capacityByDay.length !== T) issues.push({ kind: "invalid", taskIds: [], message: `${e.name}: availability must cover every day.` });
    if (e.capacityByDay.some((h) => !Number.isFinite(h) || h < 0)) issues.push({ kind: "invalid", taskIds: [], message: `${e.name}: daily hours must be zero or more.` });
  }
  const cyc = findCycle(input.tasks);
  if (cyc) issues.push({ kind: "cycle", taskIds: cyc, message: `These tasks depend on each other in a loop: ${cyc.map((id) => input.tasks.find((t) => t.id === id)?.name).join(" → ")}.` });
  return issues;
}

interface Built {
  model: Model;
  w: Map<string, string>; // `${j}|${e}` -> var
  h: Map<string, string>; // `${j}|${e}|${t}` -> var
  c: Map<string, string>; // `${j}|${t}` -> var
  late: Map<string, string>; // j -> var (repair mode)
}

function build(input: ScheduleInput, repair: boolean): Built {
  const W = { ...DEFAULT_WEIGHTS, ...(input.weights ?? {}) };
  const T = input.days.length;
  const vars: Variable[] = [];
  const cons: Constraint[] = [];
  const obj: Term[] = [];
  let constant = 0;
  const w = new Map<string, string>();
  const h = new Map<string, string>();
  const c = new Map<string, string>();
  const late = new Map<string, string>();
  const tIndex = new Map(input.tasks.map((t, j) => [t.id, j]));
  const capTerms = new Map<string, Term[]>(); // `${e}|${t}`
  const workByTaskDay = new Map<string, Term[]>(); // `${j}|${t}`

  input.tasks.forEach((task, j) => {
    const d = task.hours;
    const release = Math.max(0, task.release ?? 0);
    const eligible = input.employees
      .map((e, ei) => ({ e, ei }))
      .filter(({ e }) => e.skills.includes(task.skill) && (!task.lockedAssignee || task.lockedAssignee === e.id));
    const assign: Term[] = [];
    const total: Term[] = [];
    for (const { e, ei } of eligible) {
      const wn = `w${j}_${ei}`;
      vars.push({ name: wn, type: "binary" });
      w.set(`${task.id}|${e.id}`, wn);
      assign.push({ v: wn, c: 1 });
      if (task.currentAssignee && task.currentAssignee !== e.id) obj.push({ v: wn, c: W.reassignment });
      for (let t = 0; t < T; t++) {
        const cap = e.capacityByDay[t] ?? 0;
        if (t < release || cap <= EPS || d <= EPS) continue;
        const hn = `h${j}_${ei}_${t}`;
        vars.push({ name: hn, type: "continuous", lb: 0, ub: Math.min(cap, d) });
        h.set(`${task.id}|${e.id}|${t}`, hn);
        cons.push({ name: `hw${j}_${ei}_${t}`, terms: [{ v: hn, c: 1 }, { v: wn, c: -Math.min(cap, d) }], sense: "<=", rhs: 0 });
        total.push({ v: hn, c: 1 });
        workByTaskDay.set(`${j}|${t}`, [...(workByTaskDay.get(`${j}|${t}`) ?? []), { v: hn, c: 1 }]);
        const key = `${e.id}|${t}`;
        capTerms.set(key, [...(capTerms.get(key) ?? []), { v: hn, c: 1 }]);
        obj.push({ v: hn, c: W.costPerDollar * e.costPerHour + W.earlyPerHourDay * t });
      }
    }
    cons.push({ name: `one${j}`, terms: assign, sense: "=", rhs: 1 });
    if (total.length) cons.push({ name: `tot${j}`, terms: total, sense: "<=", rhs: d });
    // carry-over: W_carry * (d - sum h)
    constant += W.carryPerHour * d;
    for (const t of total) obj.push({ v: t.v, c: -W.carryPerHour });

    for (let t = 0; t < T; t++) {
      const cn = `c${j}_${t}`;
      vars.push({ name: cn, type: "binary" });
      c.set(`${task.id}|${t}`, cn);
      // open task-day cost: W_day * (1 - c_jt)
      constant += W.openTaskDay;
      obj.push({ v: cn, c: -W.openTaskDay });
      const done = total.filter((x) => Number(x.v.split("_")[2]) <= t);
      cons.push({ name: `cmp${j}_${t}`, terms: [...done, { v: cn, c: -d }], sense: ">=", rhs: 0 });
      if (t > 0) cons.push({ name: `mono${j}_${t}`, terms: [{ v: cn, c: 1 }, { v: `c${j}_${t - 1}`, c: -1 }], sense: ">=", rhs: 0 });
    }
    // Zero-hour tasks complete as soon as they are released and predecessors allow; nothing else needed.

    if (task.due !== null && task.due !== undefined && task.due >= 0 && task.due < T) {
      if (!repair) {
        cons.push({ name: `due${j}`, terms: [{ v: `c${j}_${task.due}`, c: 1 }], sense: "=", rhs: 1 });
      } else {
        // lateness in days = number of days after due that the task is still open (+ horizon end penalty)
        const ln = `l${j}`;
        vars.push({ name: ln, type: "continuous", lb: 0 });
        late.set(task.id, ln);
        const t2: Term[] = [{ v: ln, c: 1 }];
        let rhs = 0;
        for (let t = task.due; t < T; t++) {
          t2.push({ v: `c${j}_${t}`, c: 1 });
          rhs += 1;
        }
        // l >= sum_{t>=due} (1 - c_jt)  (one extra day counted if never finished)
        rhs += 0;
        cons.push({ name: `late${j}`, terms: t2, sense: ">=", rhs });
        obj.push({ v: ln, c: W.latePerDay });
      }
    }
  });

  // precedence
  input.tasks.forEach((task, j) => {
    for (const p of task.predecessors ?? []) {
      const pj = tIndex.get(p);
      if (pj === undefined) continue;
      for (let t = 0; t < T; t++) {
        const work = workByTaskDay.get(`${j}|${t}`) ?? [];
        const dj = Math.max(task.hours, 0);
        if (t === 0) {
          for (const x of work) cons.push({ name: `pre${j}_${pj}_0_${x.v}`, terms: [x], sense: "<=", rhs: 0 });
        } else if (work.length) {
          cons.push({ name: `pre${j}_${pj}_${t}`, terms: [...work, { v: `c${pj}_${t - 1}`, c: -dj }], sense: "<=", rhs: 0 });
        }
        // completion of successor implies predecessor completed the day before (covers zero-hour successors)
        if (t === 0) cons.push({ name: `prc${j}_${pj}_0`, terms: [{ v: `c${j}_0`, c: 1 }], sense: "<=", rhs: 0 });
        else cons.push({ name: `prc${j}_${pj}_${t}`, terms: [{ v: `c${j}_${t}`, c: 1 }, { v: `c${pj}_${t - 1}`, c: -1 }], sense: "<=", rhs: 0 });
      }
    }
    // zero-hour task cannot be complete before release
    const release = Math.max(0, task.release ?? 0);
    for (let t = 0; t < Math.min(release, T); t++) cons.push({ name: `rel${j}_${t}`, terms: [{ v: `c${j}_${t}`, c: 1 }], sense: "<=", rhs: task.hours <= EPS ? 0 : 1 });
  });

  // daily capacity per employee
  input.employees.forEach((e, ei) => {
    for (let t = 0; t < T; t++) {
      const ts = capTerms.get(`${e.id}|${t}`);
      if (ts?.length) cons.push({ name: `cap${ei}_${t}`, terms: ts, sense: "<=", rhs: e.capacityByDay[t] });
    }
  });

  return { model: { sense: "min", objective: obj, objectiveConstant: constant, variables: vars, constraints: cons }, w, h, c, late };
}

function extract(input: ScheduleInput, b: Built, values: Record<string, number>): { plans: TaskPlan[]; load: ScheduleResult["loadByEmployee"] } {
  const T = input.days.length;
  const plans: TaskPlan[] = input.tasks.map((task) => {
    let assignee: string | null = null;
    for (const e of input.employees) if ((values[b.w.get(`${task.id}|${e.id}`) ?? ""] ?? 0) > 0.5) assignee = e.id;
    const hoursByDay = new Array(T).fill(0);
    for (let t = 0; t < T; t++)
      for (const e of input.employees) hoursByDay[t] += values[b.h.get(`${task.id}|${e.id}|${t}`) ?? ""] ?? 0;
    const rounded = hoursByDay.map(cleanHours);
    let finishDay: number | null = null;
    for (let t = 0; t < T; t++) if ((values[b.c.get(`${task.id}|${t}`) ?? ""] ?? 0) > 0.5) { finishDay = t; break; }
    const worked = rounded.reduce((s, x) => s + x, 0);
    const carried = Math.max(0, cleanHours(task.hours - worked));
    let lateDays = 0;
    if (task.due !== null && task.due !== undefined && task.due >= 0 && task.due < T) {
      lateDays = finishDay === null ? T - task.due : Math.max(0, finishDay - task.due);
    }
    return {
      id: task.id,
      assignee,
      hoursByDay: rounded,
      finishDay,
      carriedHours: carried,
      lateDays,
      reassigned: !!task.currentAssignee && assignee !== null && assignee !== task.currentAssignee,
      pastDue: !!task.pastDue,
    };
  });
  const load = input.employees.map((e) => {
    const byDay = new Array(T).fill(0);
    for (const p of plans) {
      const task = input.tasks.find((t) => t.id === p.id)!;
      for (let t = 0; t < T; t++) byDay[t] += values[b.h.get(`${task.id}|${e.id}|${t}`) ?? ""] ?? 0;
    }
    const r = byDay.map(cleanHours);
    return { id: e.id, byDay: r, total: cleanHours(r.reduce((s, x) => s + x, 0)), capacity: cleanHours(e.capacityByDay.reduce((s, x) => s + x, 0)), capacityByDay: e.capacityByDay.slice() };
  });
  return { plans, load };
}

const T = (input: ScheduleInput) => input.days.length;

export async function solveSchedule(solver: Solver, input: ScheduleInput, opts: { timeLimitSeconds?: number } = {}): Promise<ScheduleResult> {
  const t0 = performance.now();
  const issues = validateSchedule(input);
  const blocking = issues.filter((i) => i.kind !== "deadline");
  const base: ScheduleResult = { status: "invalid", message: "", plans: [], loadByEmployee: [], issues, objective: NaN, millis: 0 };
  if (blocking.length) return { ...base, message: blocking[0].message, millis: performance.now() - t0 };
  if (input.tasks.length === 0) return { ...base, status: "empty", message: "No ready tasks to schedule.", millis: performance.now() - t0 };

  const so = { timeLimitSeconds: opts.timeLimitSeconds ?? 15, mipRelGap: 1e-6 };
  const b = build(input, false);
  const r = await solver.solve(b.model, so);
  if (r.status === "optimal") {
    const { plans, load } = extract(input, b, r.values);
    const carried = plans.filter((p) => p.carriedHours > 0).length;
    const pastDue = plans.filter((p) => p.pastDue).length;
    const dated = input.tasks.filter((t) => t.due !== null && t.due !== undefined && !t.pastDue).length;
    const parts = [
      pastDue
        ? `${pastDue} step${pastDue > 1 ? "s were" : " was"} already past due and ${pastDue > 1 ? "are" : "is"} scheduled first.`
        : dated
          ? `All ${dated} step${dated > 1 ? "s" : ""} with a deadline in these days meet${dated > 1 ? "" : "s"} it.`
          : "No step has a deadline in these days.",
      carried ? `${carried} step${carried > 1 ? "s" : ""} continue${carried > 1 ? "" : "s"} past these ${T(input)} working days.` : `All scheduled work fits in these ${T(input)} working days.`,
    ];
    return {
      status: "optimal",
      message: parts.join(" "),
      plans,
      loadByEmployee: load,
      issues,
      objective: r.objective,
      millis: performance.now() - t0,
    };
  }
  if (r.status !== "infeasible") {
    return { ...base, status: r.status, message: `Solver stopped: ${r.rawStatus}.`, millis: performance.now() - t0 };
  }
  // Repair diagnostic: relax deadlines with a lateness penalty.
  const b2 = build(input, true);
  const r2 = await solver.solve(b2.model, so);
  if (r2.status !== "optimal") {
    return { ...base, status: "infeasible", message: "No schedule exists, even with late deadlines. Check locked tasks and availability.", millis: performance.now() - t0 };
  }
  const { plans, load } = extract(input, b2, r2.values);
  const lateTasks = plans.filter((p) => p.lateDays > 0);
  const lateIssues: ScheduleIssue[] = lateTasks.map((p) => {
    const t = input.tasks.find((k) => k.id === p.id)!;
    return {
      kind: "deadline",
      taskIds: [p.id],
      message:
        p.finishDay === null
          ? `${t.name} cannot be finished by its deadline with current availability.`
          : `${t.name} would finish ${p.lateDays} working day${p.lateDays > 1 ? "s" : ""} after its deadline.`,
    };
  });
  return {
    status: "infeasible",
    message: `Deadlines cannot all be met. ${lateTasks.length} task${lateTasks.length === 1 ? "" : "s"} at risk. The plan shown is a repair proposal for your review.`,
    plans,
    loadByEmployee: load,
    issues: [...issues, ...lateIssues],
    objective: r2.objective,
    millis: performance.now() - t0,
  };
}
