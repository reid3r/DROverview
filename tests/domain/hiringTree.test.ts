import { describe, it, expect } from "vitest";
import { hiringTree, demandStates } from "../../src/domain/hiringTree";
import { buildSim, defaultHiringSettings, LATE_HIRE } from "../../src/domain/hiringInputs";
import { seedWorkspace } from "../../src/domain/seed";
import { simulate, type SimResult } from "../../src/models/simulation";
import { rollback, validateTree } from "../../src/models/decisionTree";

const ids = { base: "none", hire: "ft", contract: "season", late: "late" };
const summary = (id: string) => ({ optionId: id, label: id }) as SimResult["summaries"][number];

describe("hire now vs wait vs contract help", () => {
  it("hand-solved: three equally likely demand states", () => {
    // Payoffs vs current team. Hire: -10, 0, 40 (EV 10). Contract: 0 everywhere.
    // Wait: see demand, then stay ($0) or late help (-5, 5, 20): max(0,-5)=0, 5, 20, EV 25/3.
    const r: SimResult = {
      summaries: ["none", "ft", "season", "late"].map(summary),
      revenues: [],
      profits: [
        [100, 100, 100],
        [90, 100, 140],
        [100, 100, 100],
        [95, 105, 120],
      ],
      demand: [1, 2, 3],
      trials: 3,
      seed: 1,
      target: 0,
    };
    expect(demandStates(r.demand)).toEqual([0, 1, 2]);
    const tree = hiringTree(r, ids);
    expect(validateTree(tree)).toEqual([]);
    const v = rollback(tree);
    expect(v.get("hire")!.value).toBeCloseTo(10, 12);
    expect(v.get("contract")!.value).toBeCloseTo(0, 12);
    expect(v.get("wait")!.value).toBeCloseTo(25 / 3, 12);
    expect(v.get("wait-0")!.bestChild).toBe(0); // stay
    expect(v.get("wait-2")!.bestChild).toBe(1); // bring in help
    expect(v.get("root")!.bestChild).toBe(0);
    expect(v.get("root")!.value).toBeCloseTo(10, 12);
  });
  it("on the demo data, each committed branch folds back to the simulation's average", () => {
    const ws = seedWorkspace("2026-12-04");
    const st = defaultHiringSettings();
    st.trials = 300;
    st.hires = [...st.hires, { ...LATE_HIRE }];
    const r = simulate(buildSim(ws, st));
    const v = rollback(hiringTree(r, ids));
    const diff = (id: string) => r.summaries.find((s) => s.optionId === id)!.meanDiffVsFirst;
    expect(v.get("hire")!.value).toBeCloseTo(diff("ft"), 6);
    expect(v.get("contract")!.value).toBeCloseTo(diff("season"), 6);
    // Knowing demand first is worth at least as much as committing to either late choice blind.
    expect(v.get("wait")!.value).toBeGreaterThanOrEqual(Math.max(0, diff("late")) - 1e-9);
  });
});
