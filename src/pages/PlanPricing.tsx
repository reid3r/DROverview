import { useMemo, useState } from "react";
import { ASSUMPTIONS as A, SOURCE_LABEL } from "../domain/assumptions";
import { act, useStore } from "../app/store";
import { fullCost, priceFloor, suggestFee } from "../models/pricing";
import { remainingHoursBySkill } from "../domain/planInputs";
import { updateEngagement } from "../domain/workflow";
import { EditableNumber, money, hours, pct } from "../ui/components";
import type { Workspace } from "../domain/types";

function rateForSkill(ws: Workspace, skill: string): number {
  const q = ws.employees.filter((e) => e.active && e.skills.includes(skill)).sort((a, b) => a.loadedHourlyCost - b.loadedHourlyCost);
  return q[0]?.loadedHourlyCost ?? 0;
}

export function PricingView() {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const options = ws.engagements.filter((e) => ["prospect", "screening", "proposal"].includes(e.stage));
  const [id, setId] = useState(options[0]?.id ?? "");
  const [savings, setSavings] = useState<Record<string, number>>({});
  const [share, setShare] = useState(A.savingsShare.value);
  const [overhead, setOverhead] = useState(A.overheadPerHour.value);
  const [margin, setMargin] = useState(A.targetMargin.value);
  const e = ws.engagements.find((x) => x.id === id);
  const bySkill = useMemo(() => (e ? remainingHoursBySkill(ws, e) : {}), [ws, e]);
  if (!e) return <div className="card card-pad muted">No prospects to price.</div>;

  const client = ws.clients.find((c) => c.id === e.clientId);
  const labor = Object.entries(bySkill).map(([s, h]) => ({ role: s, hours: h, loadedRate: rateForSkill(ws, s) }));
  const cost = fullCost({ labor, directExpense: e.directCost, overheadPerHour: overhead });
  const floor = priceFloor(cost.fullCost, margin);
  const est = savings[e.id] ?? null;
  const s = suggestFee(est ?? 0, share, floor);
  const isAdvisory = e.serviceType !== "compliance";

  return (
    <div className="grid-2">
      <div className="card card-pad stack-lg">
        <div className="field" style={{ maxWidth: 420 }}>
          <label htmlFor="price-eng">Prospect</label>
          <select id="price-eng" className="input" value={id} onChange={(x) => setId(x.target.value)}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {ws.clients.find((c) => c.id === o.clientId)?.name}: {o.name}
              </option>
            ))}
          </select>
        </div>

        <div className="price-result">
          <div className="metric">
            <div className="v">{est === null && isAdvisory ? money(floor) : money(s.fee)}</div>
            <div className="l">{est === null && isAdvisory ? "Lowest fee that covers cost" : "Suggested fee"}</div>
          </div>
          <div className="metric">
            <div className="v muted">{money(e.fee)}</div>
            <div className="l">Fee now</div>
          </div>
          {role.kind === "manager" && (est !== null || !isAdvisory) && e.fee !== Math.round(s.fee) && (
            <button className="btn" onClick={() => act((w, r) => updateEngagement(w, r, e.id, { fee: Math.round(s.fee) }), { success: "Fee updated.", undoLabel: "fee change" })}>
              Use suggested fee
            </button>
          )}
        </div>

        <dl className="kv" style={{ gridTemplateColumns: "1fr auto" }}>
          {isAdvisory && (
            <>
              <dt>Client's estimated yearly tax savings</dt>
              <dd>
                <EditableNumber label="Estimated yearly tax savings" value={est} allowEmpty format={(v) => (v === null ? "Enter amount" : money(v))} onCommit={(v) => setSavings({ ...savings, [e.id]: v ?? undefined } as Record<string, number>)} />
              </dd>
              <dt>Your share of first-year savings</dt>
              <dd>
                <EditableNumber label="Share of savings" value={share} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setShare(v)} />
              </dd>
              <dt>Value-based fee</dt>
              <dd className="num">{est === null ? "–" : money(s.valueFee)}</dd>
            </>
          )}
          <dt>Lowest fee that covers cost</dt>
          <dd className="num">{money(floor)}</dd>
        </dl>
        {isAdvisory ? (
          <p className="small muted">
            {est === null ? "Enter the savings you expect to find to get a value-based fee." : s.basis === "value" ? `The client keeps about ${money(s.clientKeeps)} of first-year savings.` : "The value-based fee is below your cost, so the suggestion uses the cost floor."} A fixed fee agreed up front, not a percentage paid on results.
          </p>
        ) : (
          <p className="small muted">Compliance work is priced from cost.</p>
        )}
      </div>

      <div className="card card-pad stack">
        <h2>Cost of {client?.name}</h2>
        <table className="table">
          <thead>
            <tr>
              <th>Work</th>
              <th className="num">Hours</th>
              <th className="num">Cost</th>
            </tr>
          </thead>
          <tbody>
            {labor.map((l) => (
              <tr key={l.role}>
                <td>{ws.skills.find((k) => k.id === l.role)?.name ?? l.role}</td>
                <td className="num">{hours(l.hours)}</td>
                <td className="num">{money(l.hours * l.loadedRate)}</td>
              </tr>
            ))}
            <tr>
              <td>
                Overhead <span className="small muted">· {SOURCE_LABEL[A.overheadPerHour.source]}</span>
              </td>
              <td className="num">
                <EditableNumber label="Overhead per hour" value={overhead} format={(v) => `${money(v)}/h`} onCommit={(v) => v !== null && setOverhead(v)} />
              </td>
              <td className="num">{money(cost.overhead)}</td>
            </tr>
            <tr>
              <td>Direct costs</td>
              <td />
              <td className="num">{money(cost.directExpense)}</td>
            </tr>
            <tr>
              <td><strong>Total cost</strong></td>
              <td className="num">{hours(cost.hours)}</td>
              <td className="num"><strong>{money(cost.fullCost)}</strong></td>
            </tr>
          </tbody>
        </table>
        <div className="row" style={{ justifyContent: "space-between" }}>
          <span className="small">Minimum margin</span>
          <EditableNumber label="Minimum margin" value={margin} scale={100} max={95} format={(v) => pct(v)} onCommit={(v) => v !== null && setMargin(v)} />
        </div>
      </div>
    </div>
  );
}
