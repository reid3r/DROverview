import { describe, it, expect, beforeAll } from "vitest";
import type { Solver } from "../../src/models/lp";
import type { SelectionInput } from "../../src/models/selection";
import { adjustInput, runWhatIfs, standardAdjustments, bottleneckPeople, type Adjustment } from "../../src/models/whatIf";
import { nodeSolver } from "../helpers/solver";
import { oracleSelection } from "../oracles/selectionOracle";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

/**
 * Hand-solved fixture. One preparer, two months, $50 an hour.
 * January has 8 h: X needs 8 h ($800), Y needs 5 h ($600), so only one fits and X wins.
 * February has 20 h and holds a committed job of 6 h.
 */
function fixture(): SelectionInput {
  return {
    resources: [
      { id: "ana@2027-01", name: "Ana · Jan", capacity: 8, skills: ["prep@2027-01"], costPerHour: 50 },
      { id: "ana@2027-02", name: "Ana · Feb", capacity: 20, skills: ["prep@2027-02"], costPerHour: 50 },
    ],
    candidates: [
      { id: "C", name: "Committed", value: 1000, hours: { "prep@2027-02": 6 }, committed: true, order: -1 },
      { id: "X", name: "X", value: 800, hours: { "prep@2027-01": 8 }, order: 1 },
      { id: "Y", name: "Y", value: 600, hours: { "prep@2027-01": 5 }, order: 2 },
    ],
  };
}

const ADJ: Adjustment[] = [
  { id: "p1", label: "+1", people: ["ana"], addHours: 1 },
  { id: "p5", label: "+5", people: ["ana"], addHours: 5 },
  { id: "p10", label: "+10", people: ["ana"], addHours: 10 },
  { id: "half", label: "half hours", capacityFactor: 0.5 },
  { id: "quarter", label: "quarter hours", capacityFactor: 0.25 },
  { id: "longer", label: "prospects 10% longer", hoursFactor: 1.1, hoursScope: "prospects" },
  { id: "cheap", label: "half value", valueFactor: 0.5 },
];

describe("what-ifs by re-solving (hand solved)", () => {
  it("base plan and both baselines on the same constraints", async () => {
    const r = await runWhatIfs(solver, fixture(), []);
    expect(r.base.objective).toBe(800);
    expect(r.base.selectedIds).toEqual(["X"]);
    const fc = r.baselines.find((b) => b.policy === "first-come")!;
    const vph = r.baselines.find((b) => b.policy === "highest-value-per-hour")!;
    // First come takes X (arrived first). Value per hour takes Y ($120/h beats $100/h), then X no longer fits.
    expect(fc.objective).toBe(800);
    expect(fc.selectedIds).toEqual(["X"]);
    expect(vph.objective).toBe(600);
    expect(vph.selectedIds).toEqual(["Y"]);
  });

  it("extra hours are not worth a constant amount each", async () => {
    const r = await runWhatIfs(solver, fixture(), ADJ);
    const row = (id: string) => r.rows.find((x) => x.id === id)!;
    // +1 h: 9 h in January, still only one job fits.
    expect(row("p1").objective).toBe(800);
    expect(row("p1").delta).toBe(0);
    // +5 h: 13 h, both fit. All 5 h go to January, the fully booked month.
    expect(row("p5").objective).toBe(1400);
    expect(row("p5").delta).toBe(600);
    expect(row("p5").added).toEqual(["Y"]);
    expect(row("p5").hoursAdded).toBe(5);
    expect(row("p5").costOfHours).toBe(250);
    // +10 h: nothing more to gain.
    expect(row("p10").delta).toBe(600);
  });

  it("less capacity, more effort and lower value", async () => {
    const r = await runWhatIfs(solver, fixture(), ADJ);
    const row = (id: string) => r.rows.find((x) => x.id === id)!;
    // Half hours: 4 h in January, neither prospect fits; the commitment (6 h of 10 h) still does.
    expect(row("half").status).toBe("optimal");
    expect(row("half").objective).toBe(0);
    expect(row("half").dropped).toEqual(["X"]);
    // A quarter: February has 5 h, the 6 h commitment does not fit.
    expect(row("quarter").status).toBe("infeasible");
    expect(row("quarter").objective).toBeNull();
    expect(row("quarter").message).toMatch(/Committed work no longer fits/);
    // X now needs 8.8 h, so Y (5.5 h) is the only one that fits.
    expect(row("longer").objective).toBe(600);
    expect(row("longer").added).toEqual(["Y"]);
    expect(row("longer").dropped).toEqual(["X"]);
    // Half value: same choice, half the money.
    expect(row("cheap").objective).toBe(400);
    expect(row("cheap").selectedIds).toEqual(["X"]);
  });

  it("every feasible row matches the brute-force oracle", async () => {
    const input = fixture();
    const binding = new Set(["ana@2027-01"]);
    const r = await runWhatIfs(solver, input, ADJ);
    for (const adj of ADJ) {
      const row = r.rows.find((x) => x.id === adj.id)!;
      const o = oracleSelection(adjustInput(input, adj, binding).input);
      if (row.status === "optimal") expect(row.objective).toBeCloseTo(o.best, 2);
      else expect(o.feasibleCount).toBe(0);
    }
  });

  it("adjustments never change the original input", () => {
    const input = fixture();
    const before = JSON.stringify(input);
    for (const a of ADJ) adjustInput(input, a, new Set(["ana@2027-01"]));
    expect(JSON.stringify(input)).toBe(before);
  });

  it("extra hours spread evenly when no month is full", () => {
    const a = adjustInput(fixture(), { id: "x", label: "x", people: ["ana"], addHours: 10 });
    expect(a.input.resources.map((r) => r.capacity)).toEqual([13, 25]);
    expect(a.hoursAdded).toBe(10);
  });

  it("bottleneck people and the standard list", () => {
    const people = bottleneckPeople([
      { id: "marcus@2027-02", binding: true },
      { id: "marcus@2027-03", binding: true },
      { id: "priya@2027-03", binding: true },
      { id: "jo@2027-03", binding: false, used: 50, capacity: 100 },
    ]);
    expect(people).toEqual(["marcus", "priya"]);
    // Within 2% of full counts as tight.
    expect(bottleneckPeople([{ id: "avery@2027-03", binding: false, used: 99, capacity: 100 }])).toEqual(["avery"]);
    const list = standardAdjustments([{ id: "marcus", name: "Marcus" }]);
    expect(list.filter((a) => a.addHours).map((a) => a.addHours)).toEqual([1, 5, 10, 40]);
  });
});
