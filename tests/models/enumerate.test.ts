import { describe, it, expect } from "vitest";
import type { SelectionCandidate, SelectionInput } from "../../src/models/selection";
import { enumerateSelection, possibleCombinations } from "../../src/models/enumerate";
import { extraHoursEconomics } from "../../src/models/whatIf";
import { oracleSelection } from "../oracles/selectionOracle";

function rng(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

describe("every combination, checked one by one", () => {
  it("hand solved: two prospects, one month, only one fits", () => {
    const input: SelectionInput = {
      resources: [{ id: "ana@m1", name: "Ana", capacity: 8, skills: ["prep@m1"] }],
      candidates: [
        { id: "X", name: "X", value: 800, hours: { "prep@m1": 8 } },
        { id: "Y", name: "Y", value: 600, hours: { "prep@m1": 5 } },
      ],
    };
    const e = enumerateSelection(input);
    // none, X, Y, X+Y. X+Y needs 13 h of 8.
    expect(e.possible).toBe(4);
    expect(e.feasible).toBe(3);
    expect(e.best).toBe(800);
    expect(e.bestCount).toBe(1);
    expect(e.bins.reduce((s, b) => s + b.count, 0)).toBe(3);
  });

  it("start-month variants count as one choice of none or one", () => {
    const input: SelectionInput = {
      resources: [{ id: "ana@m1", name: "Ana", capacity: 100, skills: ["prep@m1"] }],
      candidates: [
        { id: "A-now", name: "A", value: 10, hours: { "prep@m1": 1 }, group: "A", family: "A" },
        { id: "A-may", name: "A", value: 9, hours: { "prep@m1": 1 }, group: "A", family: "A" },
        { id: "A-jun", name: "A", value: 8, hours: { "prep@m1": 1 }, group: "A", family: "A" },
        { id: "B", name: "B", value: 5, hours: { "prep@m1": 1 } },
        { id: "C", name: "C", value: 5, hours: { "prep@m1": 1 }, eligible: false },
        { id: "D", name: "D", value: 5, hours: { "prep@m1": 1 }, force: "in" },
      ],
    };
    // A: 4 ways, B: 2, C: ruled out, D: must be in.
    expect(possibleCombinations(input)).toBe(8);
    expect(enumerateSelection(input).best).toBe(20);
  });

  it("people who can do several skills: Hall's condition, not skill by skill", () => {
    // Ana does prep or review (6 h), Ben review only (2 h). 4 h prep + 4 h review = 8 h fits;
    // 5 h prep + 3 h review needs Ana for 5 h prep and 1 h review: fits. 7 h prep does not.
    const res = [
      { id: "ana", name: "Ana", capacity: 6, skills: ["prep", "review"] },
      { id: "ben", name: "Ben", capacity: 2, skills: ["review"] },
    ];
    const one = (h: Record<string, number>): SelectionInput => ({ resources: res, candidates: [{ id: "X", name: "X", value: 1, hours: h, force: "in" }] });
    expect(enumerateSelection(one({ prep: 4, review: 4 })).feasible).toBe(1);
    expect(enumerateSelection(one({ prep: 5, review: 3 })).feasible).toBe(1);
    expect(enumerateSelection(one({ prep: 7 })).feasible).toBe(0);
    expect(enumerateSelection(one({ prep: 5, review: 4 })).feasible).toBe(0);
  });

  it("agrees with the max-flow oracle on 80 random instances", () => {
    const skills = ["prep", "review", "advisory"];
    for (let k = 0; k < 80; k++) {
      const rand = rng(2000 + k);
      const resources = Array.from({ length: 2 + Math.floor(rand() * 3) }, (_, i) => ({ id: `R${i}`, name: `R${i}`, capacity: Math.floor(rand() * 30), skills: skills.filter(() => rand() < 0.6) }));
      const n = 3 + Math.floor(rand() * 8);
      const candidates: SelectionCandidate[] = Array.from({ length: n }, (_, i) => {
        const hours: Record<string, number> = {};
        for (const s of skills) if (rand() < 0.6) hours[s] = Math.floor(rand() * 12);
        return { id: `C${i}`, name: `C${i}`, value: Math.floor(rand() * 5000) - 500, hours, committed: i === 0 && rand() < 0.3, group: rand() < 0.2 ? "g" : undefined, eligible: rand() < 0.9 };
      });
      candidates.forEach((c) => c.committed && (c.eligible = true));
      const input: SelectionInput = { resources, candidates };
      const o = oracleSelection(input);
      const e = enumerateSelection(input);
      expect(e.feasible).toBe(o.feasibleCount);
      if (o.feasibleCount) expect(e.best).toBeCloseTo(o.best, 6);
    }
  });

  it("above the limit it only counts", () => {
    const input: SelectionInput = {
      resources: [{ id: "a", name: "a", capacity: 1, skills: ["p"] }],
      candidates: Array.from({ length: 12 }, (_, i) => ({ id: `C${i}`, name: "c", value: 1, hours: { p: 1 } })),
    };
    const e = enumerateSelection(input, { limit: 1000 });
    expect(e.possible).toBe(4096);
    expect(e.checked).toBe(false);
  });
});

describe("extra hours at an incremental hourly cost", () => {
  it("cost, net and break-even", () => {
    // 5 h add $1,274. At $75 an hour: cost $375, net $899, break-even $254.80 an hour.
    expect(extraHoursEconomics(1274, 5, 75)).toEqual({ cost: 375, net: 899, breakEven: 254.8 });
    // 10 h that add nothing lose their whole cost; break-even is $0.
    expect(extraHoursEconomics(0, 10, 60)).toEqual({ cost: 600, net: -600, breakEven: 0 });
    expect(extraHoursEconomics(0, 0, 60).breakEven).toBeNull();
  });
});
