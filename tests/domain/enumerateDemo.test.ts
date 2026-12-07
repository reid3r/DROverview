import { describe, it, expect, beforeAll } from "vitest";
import type { Solver } from "../../src/models/lp";
import { solveSelection } from "../../src/models/selection";
import { enumerateSelection, searchStats } from "../../src/models/enumerate";
import { seedWorkspace } from "../../src/domain/seed";
import { buildSelection } from "../../src/domain/planInputs";
import { nodeSolver } from "../helpers/solver";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

describe("demo data: checking every combination agrees with the solver", () => {
  it("the best of all combinations that fit equals the solver's plan", async () => {
    const built = buildSelection(seedWorkspace("2026-12-09"));
    const r = await solveSelection(solver, built.input, { explain: false, findAlternative: false });
    const e = enumerateSelection(built.input);
    if (process.env.ENUM_DUMP) console.log("ENUM", JSON.stringify({ possible: e.possible, feasible: e.feasible, best: e.best, bestCount: e.bestCount, ms: e.millis, obj: r.objective }));
    expect(e.checked).toBe(true);
    expect(e.feasible).toBeGreaterThan(1);
    expect(e.feasible).toBeLessThan(e.possible);
    expect(e.best).toBeCloseTo(r.objective, 2);
    const st = await searchStats(solver, built.input);
    if (process.env.ENUM_DUMP) console.log("ENUM", JSON.stringify(st));
    expect(st.objective).toBeCloseTo(r.objective, 2);
    expect(st.nodes).not.toBeNull();
    // The solver needs far fewer steps than there are combinations.
    expect(st.nodes!).toBeLessThan(e.possible);
  }, 60_000);
});
