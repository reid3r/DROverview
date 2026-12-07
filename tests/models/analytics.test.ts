import { describe, it, expect } from "vitest";
import { priceFloor, fullCost, feeView, compareFees, suggestFee } from "../../src/models/pricing";
import { rollback, validateTree, routingTree, criteria, type TreeNode } from "../../src/models/decisionTree";
import { solveReserve, expectedMismatch } from "../../src/models/newsvendor";
import { simulate, runDeterministic, mulberry32, sampleTriangular, type SimInput } from "../../src/models/simulation";

describe("pricing", () => {
  it("full cost 600 at 25% target margin gives a floor of 800", () => {
    expect(priceFloor(600, 0.25)).toBe(800);
  });
  it("rejects margins at or above 100% and negative margins", () => {
    expect(() => priceFloor(600, 1)).toThrow();
    expect(() => priceFloor(600, 1.2)).toThrow();
    expect(() => priceFloor(600, -0.1)).toThrow();
  });
  it("contribution and fully loaded profit reconcile: difference equals labor plus overhead", () => {
    const c = { labor: [{ role: "Preparer", hours: 4, loadedRate: 50 }, { role: "Owner", hours: 1, loadedRate: 150 }], directExpense: 40, overheadPerHour: 20 };
    const b = fullCost(c);
    expect(b.laborCost).toBe(350);
    expect(b.overhead).toBe(100);
    expect(b.fullCost).toBe(490);
    const v = feeView(900, c);
    expect(v.contribution).toBe(860);
    expect(v.fullyLoadedProfit).toBe(410);
    expect(v.contribution - v.fullyLoadedProfit).toBe(b.laborCost + b.overhead);
  });
  it("value-based fee: 25% of $50,000 savings is $12,500, never below the cost floor", () => {
    const a = suggestFee(50000, 0.25, 3000);
    expect(a.fee).toBe(12500);
    expect(a.basis).toBe("value");
    expect(a.clientKeeps).toBe(37500);
    const b = suggestFee(8000, 0.25, 3000);
    expect(b.fee).toBe(3000);
    expect(b.basis).toBe("floor");
    expect(() => suggestFee(1000, 1.5, 0)).toThrow();
    expect(() => suggestFee(-1, 0.2, 0)).toThrow();
  });
  it("compares finite fee options by expected contribution", () => {
    const r = compareFees([{ id: "a", label: "a", fee: 1000, acceptProbability: 0.8 }, { id: "b", label: "b", fee: 1400, acceptProbability: 0.5 }], 100, 10);
    expect(r[0].expectedContribution).toBeCloseTo(720);
    expect(r[1].expectedContribution).toBeCloseTo(650);
  });
});

describe("decision tree", () => {
  it("spec routing fixture: consultation EV 300, short screen EV 120", () => {
    const t = routingTree({ consultCost: 100, screenCost: 30, value: 1000, pFit: 0.4, pPass: 0.5, pFitGivenPass: 0.4 });
    expect(validateTree(t)).toEqual([]);
    const r = rollback(t);
    expect(r.get("full")!.value - 100).toBeCloseTo(300); // edge payoff -100 then chance EV 400
    const root = r.get("root")!;
    expect(root.value).toBeCloseTo(300);
    expect(root.bestChild).toBe(0);
    // screen branch: -30 + 0.5 * (-100 + 0.4*1000) = 120
    expect(-30 + r.get("screen")!.value).toBeCloseTo(120);
  });
  it("flags probabilities that do not sum to 1", () => {
    const bad: TreeNode = { kind: "chance", id: "c", label: "Bad", children: [
      { label: "a", probability: 0.5, node: { kind: "terminal", id: "a", label: "a", value: 1 } },
      { label: "b", probability: 0.4, node: { kind: "terminal", id: "b", label: "b", value: 1 } },
    ] };
    expect(validateTree(bad).length).toBe(1);
  });
  it("course umbrella example: take umbrella EV -10 vs -25", () => {
    const t: TreeNode = { kind: "decision", id: "d", label: "Umbrella?", children: [
      { label: "Yes", node: { kind: "terminal", id: "y", label: "y", value: -10 } },
      { label: "No", node: { kind: "chance", id: "n", label: "w", children: [
        { label: "rain", probability: 0.5, node: { kind: "terminal", id: "r", label: "r", value: -50 } },
        { label: "sun", probability: 0.5, node: { kind: "terminal", id: "s", label: "s", value: 0 } },
      ] } },
    ] };
    const r = rollback(t);
    expect(r.get("n")!.value).toBe(-25);
    expect(r.get("d")!.bestChild).toBe(0);
  });
  it("course Lucky Strike criteria: maximax 3rd, maximin 1st, EV 2nd (53), regret 2nd", () => {
    const p = [[100, 60, -10], [200, 50, -40], [300, 40, -100]];
    const c = criteria(p, [0.2, 0.5, 0.3]);
    expect(c.maximax).toBe(2);
    expect(c.maximin).toBe(0);
    expect(c.expected).toBe(1);
    expect(c.rows[1].expected).toBeCloseTo(53);
    expect(c.rows.map((r) => r.maxRegret)).toEqual([200, 100, 90]);
    expect(c.minimaxRegret).toBe(2);
  });
});

describe("capacity reserve (newsvendor)", () => {
  const demand = [{ hours: 10, probability: 0.25 }, { hours: 20, probability: 0.5 }, { hours: 30, probability: 0.25 }];
  it("spec fixture: critical ratio .75; Q=20 and Q=30 tie at 10; choose 20", () => {
    const r = solveReserve(demand, 3, 1, 40);
    expect(r.criticalRatio).toBe(0.75);
    expect(expectedMismatch(20, demand, 3, 1).expectedCost).toBeCloseTo(10);
    expect(expectedMismatch(30, demand, 3, 1).expectedCost).toBeCloseTo(10);
    expect(r.best).toBe(20);
    expect(r.ties).toContain(20);
    expect(r.ties).toContain(30);
    expect(r.criticalRatioQ).toBe(20);
    // brute force over every integer Q agrees
    const brute = Array.from({ length: 41 }, (_, q) => expectedMismatch(q, demand, 3, 1).expectedCost);
    expect(Math.min(...brute)).toBeCloseTo(r.bestCost);
  });
  it("never reserves more than available capacity", () => {
    const r = solveReserve(demand, 3, 1, 15);
    expect(r.best).toBe(15);
    expect(r.table.length).toBe(16);
  });
  it("both costs zero: all equal, choose smallest", () => {
    const r = solveReserve(demand, 0, 0, 30);
    expect(r.best).toBe(0);
    expect(r.ties.length).toBe(31);
  });
  it("Co = 0 reserves up to max demand; Cu = 0 reserves nothing", () => {
    expect(solveReserve(demand, 5, 0, 40).best).toBe(30);
    expect(solveReserve(demand, 0, 5, 40).best).toBe(0);
  });
  it("course Brilliant Color (Week 5): order 300 cases; expected profits $7.5K, $11.7K, $12.5K", () => {
    // Cost $25 a case, price $100, demand 100/200/300 with equal chances. Cu = 100 - 25 = 75, Co = 25.
    const demand = [100, 200, 300].map((hours) => ({ hours, probability: 1 / 3 }));
    const r = solveReserve(demand, 75, 25, 300);
    expect(r.criticalRatio).toBeCloseTo(0.75, 12);
    expect(r.criticalRatioQ).toBe(300);
    expect(r.best).toBe(300);
    // Expected profit = (price - cost) x mean demand - expected mismatch cost.
    const profit = (q: number) => 75 * r.meanDemand - expectedMismatch(q, demand, 75, 25).expectedCost;
    expect(profit(100)).toBeCloseTo(7500, 6);
    expect(profit(200)).toBeCloseTo(35000 / 3, 6); // $11,667, the slide's $11.7K
    expect(profit(300)).toBeCloseTo(12500, 6);
    // Same answer from the decision tree the slide asks for, folded back.
    const order = (q: number): TreeNode => ({
      kind: "chance",
      id: `q${q}`,
      label: "Demand",
      children: [100, 200, 300].map((d) => ({ label: `${d}`, probability: 1 / 3, node: { kind: "terminal" as const, id: `q${q}d${d}`, label: "Profit", value: 100 * Math.min(d, q) - 25 * q } })),
    });
    const tree: TreeNode = { kind: "decision", id: "root", label: "Cases to stock", children: [100, 200, 300].map((q) => ({ label: `${q}`, node: order(q) })) };
    const rolled = rollback(tree);
    expect(rolled.get("root")!.bestChild).toBe(2);
    expect(rolled.get("root")!.value).toBeCloseTo(12500, 6);
    expect(rolled.get("q200")!.value).toBeCloseTo(35000 / 3, 6);
  });
});

describe("Monte Carlo simulation (monthly)", () => {
  const none = { id: "none", label: "Current team", hoursByMonth: [0, 0, 0], pool: "prep" as const, startMonth: 0, rampMonths: 0, monthlyCost: 0 };
  const base = (): SimInput => ({
    months: 3,
    trials: 50,
    seed: 42,
    weeksByMonth: [4, 4, 4],
    absenceRate: 0,
    people: [
      { id: "owner", pool: "owner", hoursByMonth: [50, 50, 50] },
      { id: "prep", pool: "prep", hoursByMonth: [100, 100, 100] },
    ],
    returning: { clients: 10, retention: 1, hoursPerClient: 5, feePerClient: 500, split: { owner: 0, prep: 1, admin: 0 }, shareByMonth: [0.5, 0.5, 0] },
    newReturns: { perMonth: { values: [0], probabilities: [1] }, openMonths: [false, false, false], lastSeasonMonth: [-1, -1, -1] },
    strategy: {
      inquiries: { values: [1], probabilities: [1] },
      goodFit: 1,
      sign: 1,
      firstMeetingHours: 1.5,
      hours: { min: 10, mode: 10, max: 10 },
      fee: { min: 1000, mode: 1000, max: 1000 },
      split: { owner: 1, prep: 0, admin: 0 },
      lookaheadMonths: 3,
      willWait: 0,
      laterStart: [-1, -1, -1],
    },
    lastYearRevenue: 6000,
    growthTarget: 0.2,
    options: [none],
  });
  const noisy = (): SimInput => {
    const s = base();
    s.absenceRate = 0.05;
    s.returning.retention = 0.9;
    s.strategy.inquiries = { values: [0, 1, 2], probabilities: [0.3, 0.5, 0.2] };
    s.strategy.goodFit = 2 / 3;
    s.strategy.sign = 0.6;
    s.strategy.hours = { min: 8, mode: 10, max: 30 };
    s.strategy.fee = { min: 500, mode: 1000, max: 4000 };
    return s;
  };
  it("fixed seed is reproducible", () => {
    const a = simulate(noisy());
    const b = simulate(noisy());
    expect(a.revenues).toEqual(b.revenues);
    expect(a.summaries[0].meanRevenue).toBe(b.summaries[0].meanRevenue);
  });
  it("no randomness: equals the hand calculation", () => {
    // Returns: 10 clients x $500 = $5,000, 50 prep hours, all within capacity.
    // Strategy: one signed client a month, 10 owner hours plus a 1.5 hour first meeting, owner has 50: all 3 done = $3,000.
    const r = simulate(base());
    expect(r.summaries[0].meanRevenue).toBeCloseTo(8000, 6);
    expect(r.summaries[0].p10Revenue).toBeCloseTo(8000, 6);
    expect(runDeterministic(base()).revenue).toBeCloseTo(8000, 6);
    expect(r.summaries[0].meanTurnedAway).toBe(0);
    expect(r.summaries[0].probGrowth).toBe(1); // 8,000 >= 6,000 x 1.2
  });
  it("too little owner time turns strategy clients away", () => {
    const s = base();
    s.strategy.inquiries = { values: [6], probabilities: [1] };
    const r = runDeterministic(s);
    // Owner: 50 h - 6 meetings x 1.5 h = 41 h a month. Month 0 can accept work that fits over the next 3 months.
    expect(r.turnedAway).toBeGreaterThan(0);
    expect(r.signed).toBe(18);
  });
  it("common random numbers: identical options differ by exactly zero", () => {
    const s = noisy();
    s.options = [none, { ...none, id: "same", label: "Same" }];
    const r = simulate(s);
    expect(r.summaries[1].meanDiffVsFirst).toBe(0);
    expect(r.summaries[1].diffSE).toBe(0);
  });
  it("a seasonal hire costs only in the months it works", () => {
    const s = base();
    s.options = [
      none,
      { id: "season", label: "Seasonal", hoursByMonth: [40, 0, 0], pool: "prep", startMonth: 0, rampMonths: 0, monthlyCost: 1000 },
      { id: "year", label: "All year", hoursByMonth: [40, 40, 40], pool: "prep", startMonth: 0, rampMonths: 0, monthlyCost: 1000 },
    ];
    const r = simulate(s);
    // No unmet work, so hiring only adds cost.
    expect(r.summaries[1].meanDiffVsFirst).toBeCloseTo(-1000, 6);
    expect(r.summaries[2].meanDiffVsFirst).toBeCloseTo(-3000, 6);
  });
  it("Monte Carlo mean matches the analytic mean: clients x retention x fee", () => {
    const s = base();
    s.trials = 4000;
    s.seed = 7;
    s.absenceRate = 0.05;
    s.returning = { ...s.returning, clients: 200, retention: 0.9 };
    s.people[1].hoursByMonth = [10000, 10000, 10000];
    s.strategy.inquiries = { values: [0], probabilities: [1] };
    const r = simulate(s);
    const analytic = 200 * 0.9 * 500; // $90,000
    const se = (500 * Math.sqrt(200 * 0.9 * 0.1)) / Math.sqrt(4000); // about $34
    expect(Math.abs(r.summaries[0].meanRevenue - analytic)).toBeLessThan(4 * se);
  });
  it("rejects bad inputs", () => {
    const s = base();
    s.strategy.inquiries = { values: [0, 1], probabilities: [0.5, 0.4] };
    expect(() => simulate(s)).toThrow();
  });
  it("triangular sampler stays in range and rng is uniform-ish", () => {
    const r = mulberry32(7);
    let sum = 0;
    for (let i = 0; i < 10000; i++) {
      const x = sampleTriangular(r(), { min: 2, mode: 3, max: 10 });
      expect(x).toBeGreaterThanOrEqual(2);
      expect(x).toBeLessThanOrEqual(10);
      sum += x;
    }
    expect(sum / 10000).toBeCloseTo(5, 0); // mean (2+3+10)/3
  });
});
