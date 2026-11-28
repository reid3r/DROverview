import { useMemo, useState } from "react";
import { useStore } from "../app/store";
import { solveReserve, validateDemand, expectedMismatch, type DemandPoint } from "../models/newsvendor";
import { capacityLines, planView } from "../domain/planInputs";
import { EditableNumber, money, hours, pct, Callout } from "../ui/components";

export function ReserveView() {
  const ws = useStore((s) => s.ws);
  const view = planView(ws);
  const owner = view.employees.find((e) => e.isOwner);
  const ownerLine = capacityLines(view).find((c) => c.employeeId === owner?.id);
  const available = Math.floor(ownerLine?.productiveHours ?? 0);
  const [demand, setDemand] = useState<DemandPoint[]>([
    { hours: 4, probability: 0.25 },
    { hours: 10, probability: 0.45 },
    { hours: 18, probability: 0.3 },
  ]);
  const [cu, setCu] = useState(250);
  const [co, setCo] = useState(60);
  const errs = validateDemand(demand);
  const res = useMemo(() => (errs.length ? null : solveReserve(demand, cu, co, available)), [demand, cu, co, available, errs.length]);
  const current = Math.round((ownerLine?.productiveHours ?? 0) * view.plan.reserveShare);
  const mean = res ? Math.round(res.meanDemand) : 0;
  const cmp = res
    ? [
        { label: "Recommended", q: res.best },
        { label: "Reserve = average demand", q: Math.min(mean, available) },
        { label: `Current setting (${pct(view.plan.reserveShare)} of ${owner?.name.split(" ")[0]}'s time)`, q: current },
        { label: "No reserve", q: 0 },
      ].map((x) => ({ ...x, ...expectedMismatch(x.q, demand, cu, co) }))
    : [];
  const maxCost = Math.max(1, ...(res?.table.map((r) => r.expectedCost) ?? [1]));

  return (
    <div className="grid-main-side">
      <div className="card card-pad stack-lg">
        <div>
          <h2>How many owner hours to hold for late advisory requests?</h2>
          <p className="small muted">
            A newsvendor model over the {view.plan.horizonWeeks}-week horizon. Holding too few hours means turning away valuable advisory work; holding too many leaves time that is only partly put to other use.
          </p>
        </div>
        {errs.length > 0 && <Callout kind="danger">{errs.join(" ")}</Callout>}
        {res && (
          <>
            <Callout kind="accent">
              Hold <strong>{hours(res.best, 0)}</strong> of {owner?.name}'s time in reserve. Expected cost of being wrong: {money(res.bestCost)}. {res.note}
            </Callout>
            <table className="table">
              <thead>
                <tr>
                  <th>Reserve rule</th>
                  <th className="num">Hours</th>
                  <th className="num">Expected unmet</th>
                  <th className="num">Expected unused</th>
                  <th className="num">Expected cost</th>
                </tr>
              </thead>
              <tbody>
                {cmp.map((r) => (
                  <tr key={r.label} aria-selected={r.label === "Recommended"}>
                    <td>{r.label}</td>
                    <td className="num">{hours(r.q, 0)}</td>
                    <td className="num">{hours(r.expectedUnmet)}</td>
                    <td className="num">{hours(r.expectedUnused)}</td>
                    <td className="num">{money(r.expectedCost)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div>
              <div className="label" style={{ marginBottom: 6 }}>
                Expected cost for every reserve level from 0 to {available} hours
              </div>
              <svg viewBox={`0 0 ${res.table.length * 10} 80`} width="100%" height="90" role="img" aria-label={`Expected cost by reserve level; lowest at ${res.best} hours`} preserveAspectRatio="none">
                {res.table.map((r, i) => {
                  const h = (r.expectedCost / maxCost) * 74;
                  const best = res.ties.includes(r.q);
                  return <rect key={r.q} x={i * 10 + 1} y={78 - h} width={8} height={h} rx={1.5} fill={best ? "var(--accent)" : "var(--border-strong)"} />;
                })}
              </svg>
              <div className="row small muted">
                <span>0 h</span>
                <span className="spacer" />
                <span>{available} h</span>
              </div>
            </div>
            <p className="hint">
              Exact: every whole-hour reserve from 0 to {available} was evaluated. Cross-check: critical ratio Cu ÷ (Cu + Co) = {res.criticalRatio !== null ? res.criticalRatio.toFixed(2) : "n/a"}, which points to {res.criticalRatioQ !== null ? hours(res.criticalRatioQ, 0) : "n/a"}. Reserved hours are not assignments; the plan's reserve setting is separate and you can match it on the Engagements view.
            </p>
          </>
        )}
      </div>
      <div className="card card-pad stack">
        <h2>Assumptions</h2>
        <p className="hint">Late advisory demand on the owner in this horizon. Fictional starting values.</p>
        <table className="table">
          <thead>
            <tr>
              <th className="num">Hours needed</th>
              <th className="num">Chance</th>
            </tr>
          </thead>
          <tbody>
            {demand.map((d, i) => (
              <tr key={i}>
                <td className="num">
                  <EditableNumber label={`Demand level ${i + 1} hours`} value={d.hours} format={(v) => hours(v, 0)} onCommit={(v) => v !== null && setDemand(demand.map((x, k) => (k === i ? { ...x, hours: Math.round(v) } : x)))} />
                </td>
                <td className="num">
                  <EditableNumber label={`Demand level ${i + 1} chance`} value={d.probability} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setDemand(demand.map((x, k) => (k === i ? { ...x, probability: v } : x)))} />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="hint">Chances must add to 100%. Now: {pct(demand.reduce((s, d) => s + d.probability, 0))}.</p>
        <dl className="kv" style={{ gridTemplateColumns: "1fr auto" }}>
          <dt>Lost per hour of unmet demand (Cu)</dt>
          <dd>
            <EditableNumber label="Underage cost per hour" value={cu} format={(v) => money(v)} onCommit={(v) => v !== null && setCu(v)} />
          </dd>
          <dt>Lost per unused reserved hour (Co)</dt>
          <dd>
            <EditableNumber label="Overage cost per hour" value={co} format={(v) => money(v)} onCommit={(v) => v !== null && setCo(v)} />
          </dd>
          <dt>Owner hours available</dt>
          <dd className="num">{hours(available, 0)}</dd>
        </dl>
        <p className="hint">Co should be net of redeployment: if an unused hour still goes to other client work, it costs little. Hours are treated as interchangeable within the owner's time; the reserve cannot exceed what is available.</p>
      </div>
    </div>
  );
}
