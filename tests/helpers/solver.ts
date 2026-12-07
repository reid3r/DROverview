import highsLoader from "highs";
import { solverFromHighs, createLogSink, type Solver } from "../../src/models/lp";

let cached: Solver | null = null;
export async function nodeSolver(): Promise<Solver> {
  if (!cached) {
    const sink = createLogSink();
    cached = solverFromHighs((await highsLoader({ print: sink.print, printErr: sink.print } as never)) as never, sink);
  }
  return cached;
}
