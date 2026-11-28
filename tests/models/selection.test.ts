import { describe, it, expect, beforeAll } from "vitest";
import { solveSelection, baselineSelection, type SelectionInput, type SelectionCandidate } from "../../src/models/selection";
import type { Solver } from "../../src/models/lp";
import { nodeSolver } from "../helpers/solver";
import { oracleSelection } from "../oracles/selectionOracle";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

/** Spec section 8 fixture: owner-only pool and other-staff pool, mandatory work already deducted. */
function specFixture(owner = 12, staff = 20): SelectionInput {
  const c = (id: string, fee: number, cost: number, o: number, s: number): SelectionCandidate => ({
    id,
    name: id,
    value: fee - cost,
    hours: { owner: o, staff: s },
  });
  return {
    resources: [
      { id: "OWNER", name: "Owner", capacity: owner, skills: ["owner"] },
      { id: "STAFF", name: "Staff", capacity: staff, skills: ["staff"] },
    ],
    candidates: [c("A", 6000, 2400, 8, 12), c("B", 4500, 1500, 6, 8), c("C", 4000, 1200, 6, 12), c("D", 1800, 1000, 2, 6)],
  };
}

const sorted = (a: string[]) => [...a].sort();

describe("engagement selection: spec known answers", () => {
  it("B+C is optimal with contribution 5800 and uses (12, 20)", async () => {
    const r = await solveSelection(solver, specFixture());
    expect(r.status).toBe("optimal");
    expect(sorted(r.selectedIds)).toEqual(["B", "C"]);
    expect(r.objective).toBe(5800);
    expect(r.usage.find((u) => u.id === "OWNER")!.used).toBe(12);
    expect(r.usage.find((u) => u.id === "STAFF")!.used).toBe(20);
    expect(r.usage.every((u) => u.binding)).toBe(true);
  });

  it("exhaustive check of all 16 subsets agrees with the solver", async () => {
    const o = oracleSelection(specFixture());
    expect(o.best).toBe(5800);
    expect(o.sets).toEqual([["B", "C"]]);
    // Hand enumeration: feasible subsets are {}, A, B, C, D, A+D, B+C, B+D, C+D (B+C+D needs 14 owner hours).
    expect(o.feasibleCount).toBe(9);
  });

  it("with zero capacity nothing is selected", async () => {
    const r = await solveSelection(solver, specFixture(0, 0));
    expect(r.status).toBe("optimal");
    expect(r.selectedIds).toEqual([]);
    expect(r.objective).toBe(0);
  });

  it("forcing A in gives A+D at 4400 using (10, 18)", async () => {
    const f = specFixture();
    f.candidates[0].force = "in";
    const r = await solveSelection(solver, f);
    expect(sorted(r.selectedIds)).toEqual(["A", "D"]);
    expect(r.objective).toBe(4400);
    expect(r.usage.map((u) => u.used)).toEqual([10, 18]);
    expect(oracleSelection(f).best).toBe(4400);
  });

  it("with owner 14 and staff 20, A+B at 6600 using (14, 20)", async () => {
    const r = await solveSelection(solver, specFixture(14, 20));
    expect(sorted(r.selectedIds)).toEqual(["A", "B"]);
    expect(r.objective).toBe(6600);
    expect(r.usage.map((u) => u.used)).toEqual([14, 20]);
  });

  it("explains non-selection with a forced-in re-solve and capacity counterfactual", async () => {
    const r = await solveSelection(solver, specFixture());
    const a = r.outcomes.find((o) => o.id === "A")!;
    expect(a.selected).toBe(false);
    expect(a.flippedObjective).toBe(4400); // forced-in best is A+D
    expect(a.flipDelta).toBe(-1400);
    // To add A on top of B+C: owner needs 8 more, staff 12 more
    expect(a.extraHoursToAdd).toEqual([
      { resourceId: "OWNER", hours: 8 },
      { resourceId: "STAFF", hours: 12 },
    ]);
    const b = r.outcomes.find((o) => o.id === "B")!;
    expect(b.selected).toBe(true);
    // Dropping B: best plan without B is A+D = 4400 (10, 18)
    expect(b.flippedObjective).toBe(4400);
    expect(b.flipDelta).toBe(-1400);
  });

  it("recomputes when an input is edited", async () => {
    const f = specFixture();
    f.candidates[3].value = 4000; // D becomes very valuable
    const r = await solveSelection(solver, f);
    expect(r.objective).toBe(oracleSelection(f).best);
    expect(r.selectedIds).toContain("D");
  });
});

describe("engagement selection: greedy failure and edge cases", () => {
  it("optimal B+C beats the greedy choice A", async () => {
    const f: SelectionInput = {
      resources: [{ id: "R", name: "R", capacity: 10, skills: ["w"] }],
      candidates: [
        { id: "A", name: "A", value: 9, hours: { w: 6 }, order: 0 },
        { id: "B", name: "B", value: 7, hours: { w: 5 }, order: 1 },
        { id: "C", name: "C", value: 7, hours: { w: 5 }, order: 2 },
      ],
    };
    const r = await solveSelection(solver, f);
    expect(sorted(r.selectedIds)).toEqual(["B", "C"]);
    expect(r.objective).toBe(14);
    const g = await baselineSelection(solver, f, "highest-value-per-hour");
    expect(g.selectedIds).toEqual(["A"]);
    expect(g.objective).toBe(9);
    const fc = await baselineSelection(solver, f, "first-come");
    expect(fc.objective).toBe(9);
  });

  it("capacity exactly equal to need is feasible", async () => {
    const r = await solveSelection(solver, {
      resources: [{ id: "R", name: "R", capacity: 5, skills: ["w"] }],
      candidates: [{ id: "A", name: "A", value: 10, hours: { w: 5 } }],
    });
    expect(r.selectedIds).toEqual(["A"]);
    expect(r.usage[0].binding).toBe(true);
  });

  it("zero-hour engagements are valid and selected when positive", async () => {
    const r = await solveSelection(solver, {
      resources: [{ id: "R", name: "R", capacity: 0, skills: ["w"] }],
      candidates: [{ id: "A", name: "A", value: 10, hours: { w: 0 } }],
    });
    expect(r.selectedIds).toEqual(["A"]);
  });

  it("negative-value candidates are not selected", async () => {
    const r = await solveSelection(solver, {
      resources: [{ id: "R", name: "R", capacity: 50, skills: ["w"] }],
      candidates: [{ id: "A", name: "A", value: -10, hours: { w: 1 } }],
    });
    expect(r.selectedIds).toEqual([]);
  });

  it("rejects negative hours and NaN values before solving", async () => {
    const r = await solveSelection(solver, {
      resources: [{ id: "R", name: "R", capacity: 10, skills: ["w"] }],
      candidates: [
        { id: "A", name: "A", value: NaN, hours: { w: 1 } },
        { id: "B", name: "B", value: 5, hours: { w: -2 } },
      ],
    });
    expect(r.status).toBe("invalid");
    expect(r.errors.length).toBe(2);
  });

  it("ties: reports an alternative optimum and breaks ties by fewer hours", async () => {
    const r = await solveSelection(solver, {
      resources: [{ id: "R", name: "R", capacity: 10, skills: ["w"] }],
      candidates: [
        { id: "A", name: "A", value: 10, hours: { w: 8 } },
        { id: "B", name: "B", value: 10, hours: { w: 4 } },
      ],
    });
    expect(r.selectedIds).toEqual(["B"]); // same value, fewer hours
    expect(r.alternativeOptimum).toEqual(["A"]);
  });

  it("no candidates returns an empty, explained result", async () => {
    const r = await solveSelection(solver, { resources: [{ id: "R", name: "R", capacity: 10, skills: ["w"] }], candidates: [] });
    expect(r.status).toBe("empty");
  });

  it("forbidden and ineligible candidates are never selected", async () => {
    const f = specFixture(100, 100);
    f.candidates[0].force = "out";
    f.candidates[1].eligible = false;
    const r = await solveSelection(solver, f);
    expect(sorted(r.selectedIds)).toEqual(["C", "D"]);
    expect(r.outcomes.find((o) => o.id === "A")!.kind).toBe("forced-out");
    expect(r.outcomes.find((o) => o.id === "B")!.kind).toBe("ineligible");
  });

  it("commitments larger than capacity are infeasible with exact shortfall, not clamped", async () => {
    const r = await solveSelection(solver, {
      resources: [
        { id: "O", name: "Owner", capacity: 10, skills: ["owner"] },
        { id: "S", name: "Staff", capacity: 5, skills: ["prep"] },
      ],
      candidates: [
        { id: "K", name: "Committed", value: 1000, hours: { owner: 4, prep: 9 }, committed: true },
        { id: "A", name: "A", value: 500, hours: { prep: 1 } },
      ],
    });
    expect(r.status).toBe("infeasible");
    expect(r.shortfall).toEqual([{ resourceId: "S", hours: 4 }]);
  });

  it("commitments are placed first and protected", async () => {
    const r = await solveSelection(solver, {
      resources: [{ id: "R", name: "R", capacity: 10, skills: ["w"] }],
      candidates: [
        { id: "K", name: "K", value: 1, hours: { w: 6 }, committed: true },
        { id: "A", name: "A", value: 100, hours: { w: 6 } },
        { id: "B", name: "B", value: 50, hours: { w: 4 } },
      ],
    });
    expect(r.selectedIds).toEqual(["B"]);
    expect(r.usage[0].committedUse).toBe(6);
    expect(r.outcomes.find((o) => o.id === "K")!.kind).toBe("committed");
  });

  it("mutually exclusive offer variants: at most one", async () => {
    const r = await solveSelection(solver, {
      resources: [{ id: "R", name: "R", capacity: 100, skills: ["w"] }],
      candidates: [
        { id: "A1", name: "Basic", value: 100, hours: { w: 2 }, group: "A" },
        { id: "A2", name: "Premium", value: 300, hours: { w: 8 }, group: "A" },
        { id: "B", name: "B", value: 50, hours: { w: 2 } },
      ],
    });
    expect(sorted(r.selectedIds)).toEqual(["A2", "B"]);
  });

  it("owner-only work cannot go to staff; no qualified staff is explained", async () => {
    const r = await solveSelection(solver, {
      resources: [
        { id: "O", name: "Owner", capacity: 2, skills: ["owner", "prep"] },
        { id: "S", name: "Staff", capacity: 40, skills: ["prep"] },
      ],
      candidates: [
        { id: "A", name: "A", value: 900, hours: { owner: 3, prep: 1 } },
        { id: "B", name: "B", value: 800, hours: { owner: 2, prep: 10 } },
        { id: "C", name: "C", value: 999, hours: { audit: 1 } },
      ],
    });
    expect(r.selectedIds).toEqual(["B"]);
    const c = r.outcomes.find((o) => o.id === "C")!;
    expect(c.kind).toBe("no-qualified-staff");
    expect(c.missingSkills).toEqual(["audit"]);
  });

  it("overlapping qualifications do not double count anyone", async () => {
    // Owner can do prep too; one person is one resource.
    const r = await solveSelection(solver, {
      resources: [
        { id: "O", name: "Owner", capacity: 10, skills: ["advisory", "prep"] },
        { id: "S", name: "Staff", capacity: 10, skills: ["prep"] },
      ],
      candidates: [
        { id: "A", name: "A", value: 100, hours: { advisory: 8, prep: 4 } },
        { id: "B", name: "B", value: 100, hours: { prep: 9 } },
      ],
    });
    // A+B needs advisory 8 (owner) + prep 13; owner has 2 left + staff 10 = 12 < 13: infeasible together
    expect(r.selectedIds.length).toBe(1);
    expect(r.objective).toBe(100);
  });

  it("labor charging subtracts the cheapest feasible labor", async () => {
    const r = await solveSelection(solver, {
      chargeLabor: true,
      resources: [
        { id: "O", name: "Owner", capacity: 10, skills: ["prep"], costPerHour: 100 },
        { id: "S", name: "Staff", capacity: 10, skills: ["prep"], costPerHour: 40 },
      ],
      candidates: [{ id: "A", name: "A", value: 1000, hours: { prep: 12 } }],
    });
    // 10 h staff at 40 + 2 h owner at 100 = 600
    expect(r.objective).toBe(400);
  });
});

describe("engagement selection: randomized agreement with the independent oracle", () => {
  function rng(seed: number) {
    return () => {
      seed |= 0;
      seed = (seed + 0x6d2b79f5) | 0;
      let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
      t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
  }
  it("matches exhaustive enumeration on 60 random qualification-aware instances", async () => {
    const skills = ["prep", "review", "advisory"];
    for (let k = 0; k < 60; k++) {
      const rand = rng(1000 + k);
      const resources = Array.from({ length: 2 + Math.floor(rand() * 3) }, (_, i) => ({
        id: `R${i}`,
        name: `R${i}`,
        capacity: Math.floor(rand() * 30),
        skills: skills.filter(() => rand() < 0.6),
      }));
      const n = 3 + Math.floor(rand() * 8);
      const candidates: SelectionCandidate[] = Array.from({ length: n }, (_, i) => {
        const hours: Record<string, number> = {};
        for (const s of skills) if (rand() < 0.6) hours[s] = Math.floor(rand() * 12);
        return {
          id: `C${i}`,
          name: `C${i}`,
          value: Math.floor(rand() * 5000) - 500,
          hours,
          committed: i === 0 && rand() < 0.3,
          group: rand() < 0.2 ? "g" : undefined,
          eligible: rand() < 0.9,
        };
      });
      candidates.forEach((c) => {
        if (c.committed) c.eligible = true;
      });
      const input: SelectionInput = { resources, candidates };
      const r = await solveSelection(solver, input, { explain: false });
      const o = oracleSelection(input);
      if (o.feasibleCount === 0) {
        expect(r.status).toBe("infeasible");
      } else {
        expect(r.status).toBe("optimal");
        expect(r.objective).toBeCloseTo(o.best, 6);
        expect(o.sets.map((s) => s.join(","))).toContain(sorted(r.selectedIds).join(","));
      }
    }
  });
});
