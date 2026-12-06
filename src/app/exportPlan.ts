/**
 * "Export for Excel" for the plan: every input and result a teammate needs to rebuild the numbers.
 * One sheet, three blocks: prospects, hours per person per month, assumptions with sources.
 */
import type { BuiltSelection } from "../domain/planInputs";
import { engagementOf } from "../domain/planInputs";
import { assumptionRows } from "../domain/assumptions";
import type { PlanRun } from "../domain/types";
import { downloadCsv } from "./exportCsv";

const r2 = (x: number) => Math.round(x * 100) / 100;

export function planCsvRows(run: PlanRun, built: BuiltSelection): (string | number | null)[][] {
  const rows: (string | number | null)[][] = [];
  rows.push(["Plan", `${built.months[0]?.label ?? ""} to ${built.months[built.months.length - 1]?.label ?? ""}`, "Solver status", run.status, "Total value", r2(run.objective), "First-come value", run.baseline ? r2(run.baseline.objective) : null]);
  rows.push([]);
  rows.push(["Client", "Engagement", "Type", "Fee", "Value in plan", "Hours", "Share in plan period", "Start", "Recommended", "Reason", ...built.months.map((m) => `${m.short} ${m.key.slice(0, 4)} hours`)]);
  for (const c of built.candidates) {
    const o = run.outcomes.find((x) => engagementOf(x.id) === c.engagement.id);
    rows.push([
      c.clientName,
      c.engagement.name,
      c.engagement.serviceType,
      c.engagement.fee,
      c.value === null ? null : r2(c.value * c.inHorizon),
      r2(c.monthHours.reduce((a, b) => a + b, 0)),
      r2(c.inHorizon),
      o?.start ?? c.timing?.label ?? null,
      o ? (o.selected ? "Yes" : "No") : "Not checked",
      o?.reason ?? null,
      ...c.monthHours.map(r2),
    ]);
  }
  rows.push([]);
  rows.push(["Person and month", "Name", "Hours available", "Hours used", "Already committed", "Hours left", "Fully booked"]);
  for (const u of run.usage) rows.push([u.id, u.name, r2(u.capacity), r2(u.used), r2(u.committedUse), r2(u.slack), u.binding ? "Yes" : "No"]);
  rows.push([]);
  rows.push(["Assumption", "Value", "Unit", "Source", "Note"]);
  for (const a of assumptionRows()) rows.push([a.label, a.value, a.unit, a.source, a.note]);
  return rows;
}

export function exportPlan(run: PlanRun, built: BuiltSelection) {
  return downloadCsv(`plan-${built.months[0]?.key ?? "export"}.csv`, planCsvRows(run, built));
}
