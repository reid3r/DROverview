import type { SelectionInput, SelectionResult, BaselinePolicy } from "../models/selection";
import type { ScheduleInput, ScheduleResult } from "../models/schedule";
import type { Adjustment, WhatIfReport } from "../models/whatIf";
import type { Enumeration } from "../models/enumerate";

type Pending = { resolve: (v: unknown) => void; reject: (e: Error) => void };
let worker: Worker | null = null;
let seq = 0;
const pending = new Map<number, Pending>();

function getWorker(): Worker {
  if (!worker) {
    worker = new Worker(new URL("./solver.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = (ev) => {
      const { id, ok, result, error } = ev.data;
      const p = pending.get(id);
      if (!p) return;
      pending.delete(id);
      if (ok) p.resolve(result);
      else p.reject(new Error(error));
    };
    worker.onerror = (ev) => {
      for (const p of pending.values()) p.reject(new Error(ev.message || "The solver stopped unexpectedly."));
      pending.clear();
      worker?.terminate();
      worker = null;
    };
  }
  return worker;
}

function call<T>(msg: Record<string, unknown>): Promise<T> {
  const id = ++seq;
  return new Promise<T>((resolve, reject) => {
    pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
    getWorker().postMessage({ ...msg, id });
  });
}

/** Load the solver early so the first run is fast. */
export function warmSolver(): void {
  call({ kind: "ping" }).catch(() => undefined);
}

export function runSelection(input: SelectionInput, baseline: BaselinePolicy) {
  return call<{ result: SelectionResult; baseline: Awaited<ReturnType<typeof import("../models/selection").baselineSelection>> | null }>({ kind: "selection", input, baseline });
}

export function runSchedule(input: ScheduleInput) {
  return call<ScheduleResult>({ kind: "schedule", input });
}

/** Re-solve the plan under each change. Never changes any data. */
export function runWhatIf(input: SelectionInput, adjustments: Adjustment[]) {
  return call<WhatIfReport>({ kind: "whatIf", input, adjustments });
}

/** Count and check every combination, and how many solver steps the real search needed. */
export function runExplore(input: SelectionInput) {
  return call<{ stats: { nodes: number | null; millis: number; objective: number; status: string }; all: Enumeration }>({ kind: "explore", input });
}
