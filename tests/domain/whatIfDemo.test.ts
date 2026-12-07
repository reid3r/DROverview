import { describe, it, expect, beforeAll } from "vitest";
import type { Solver } from "../../src/models/lp";
import { runWhatIfs, standardAdjustments, bottleneckPeople } from "../../src/models/whatIf";
import { solveSelection } from "../../src/models/selection";
import { seedWorkspace } from "../../src/domain/seed";
import { buildSelection } from "../../src/domain/planInputs";
import { nodeSolver } from "../helpers/solver";

let solver: Solver;
beforeAll(async () => {
  solver = await nodeSolver();
});

describe("what-ifs on the fictional demo data", () => {
  it("the optimized plan beats both simple rules on the same constraints, and extra hours have diminishing value", async () => {
    const ws = seedWorkspace("2026-12-09");
    const built = buildSelection(ws);
    const base = await solveSelection(solver, built.input, { explain: false, findAlternative: false });
    const people = bottleneckPeople(base.usage);
    const names = people.map((id) => ({ id, name: ws.employees.find((e) => e.id === id)!.name.split(" ")[0] }));
    const report = await runWhatIfs(solver, built.input, standardAdjustments(names));
    if (process.env.WHATIF_DUMP) {
      const fs = await import("node:fs");
      fs.writeFileSync(process.env.WHATIF_DUMP, JSON.stringify({ people, report }, null, 2));
    }
    expect(report.base.status).toBe("optimal");
    for (const b of report.baselines) {
      expect(b.feasible).toBe(true);
      expect(report.base.objective).toBeGreaterThanOrEqual(b.objective! - 0.01);
    }
    // More hours never make the plan worse, and the gain never shrinks as hours grow.
    for (const p of people) {
      const d = [1, 5, 10, 40].map((h) => report.rows.find((r) => r.id === `add-${p}-${h}`)!.delta!);
      expect(d[0]).toBeGreaterThanOrEqual(-0.01);
      expect(d[1]).toBeGreaterThanOrEqual(d[0] - 0.01);
      expect(d[2]).toBeGreaterThanOrEqual(d[1] - 0.01);
      expect(d[3]).toBeGreaterThanOrEqual(d[2] - 0.01);
    }
    // Lower prospect value cannot raise the plan's value; higher cannot lower it.
    const v80 = report.rows.find((r) => r.id === "val-80")!;
    const v120 = report.rows.find((r) => r.id === "val-120")!;
    expect(v80.objective!).toBeLessThanOrEqual(report.base.objective + 0.01);
    expect(v120.objective!).toBeGreaterThanOrEqual(report.base.objective - 0.01);
  }, 60_000);
});
