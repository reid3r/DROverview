/// <reference lib="webworker" />
/**
 * Runs every optimization off the main thread so the interface stays responsive.
 * Messages are plain data; results are plain data. No business logic lives here.
 */
import highsLoader from "highs";
import wasmUrl from "highs/runtime?url";
import { solverFromHighs, createLogSink, type Solver } from "../models/lp";
import { solveSelection, baselineSelection, type SelectionInput, type BaselinePolicy } from "../models/selection";
import { solveSchedule, type ScheduleInput } from "../models/schedule";
import { runWhatIfs, type Adjustment } from "../models/whatIf";
import { enumerateSelection, searchStats } from "../models/enumerate";

let solverPromise: Promise<Solver> | null = null;
function getSolver(): Promise<Solver> {
  if (!solverPromise) {
    const sink = createLogSink();
    solverPromise = highsLoader({ locateFile: () => wasmUrl, print: sink.print, printErr: sink.print } as never).then((h) => solverFromHighs(h as never, sink));
  }
  return solverPromise;
}

export type WorkerRequest =
  | { id: number; kind: "selection"; input: SelectionInput; baseline: BaselinePolicy }
  | { id: number; kind: "schedule"; input: ScheduleInput }
  | { id: number; kind: "whatIf"; input: SelectionInput; adjustments: Adjustment[] }
  | { id: number; kind: "explore"; input: SelectionInput }
  | { id: number; kind: "ping" };

self.onmessage = async (ev: MessageEvent<WorkerRequest>) => {
  const msg = ev.data;
  try {
    const solver = await getSolver();
    if (msg.kind === "ping") {
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true, result: "ready" });
    } else if (msg.kind === "selection") {
      const result = await solveSelection(solver, msg.input);
      const baseline = result.status === "optimal" ? await baselineSelection(solver, msg.input, msg.baseline) : null;
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true, result: { result, baseline } });
    } else if (msg.kind === "explore") {
      const stats = await searchStats(solver, msg.input);
      const all = enumerateSelection(msg.input);
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true, result: { stats, all } });
    } else if (msg.kind === "whatIf") {
      const result = await runWhatIfs(solver, msg.input, msg.adjustments);
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true, result });
    } else if (msg.kind === "schedule") {
      const result = await solveSchedule(solver, msg.input);
      (self as unknown as Worker).postMessage({ id: msg.id, ok: true, result });
    }
  } catch (e) {
    solverPromise = null; // reload the solver next time
    (self as unknown as Worker).postMessage({ id: msg.id, ok: false, error: e instanceof Error ? e.message : String(e) });
  }
};
