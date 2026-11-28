import highsLoader from "highs";
import { solverFromHighs, type Solver } from "../../src/models/lp";

let cached: Solver | null = null;
export async function nodeSolver(): Promise<Solver> {
  if (!cached) cached = solverFromHighs((await highsLoader()) as never);
  return cached;
}
