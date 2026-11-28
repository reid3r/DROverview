import { useMemo, useState } from "react";
import { useStore } from "../app/store";
import { fullCost, priceFloor, feeView, compareFees, type FeeAlternative } from "../models/pricing";
import { remainingHoursBySkill } from "../domain/planInputs";
import { EditableNumber, money, hours, pct, Callout } from "../ui/components";
import type { Workspace } from "../domain/types";

/** Cheapest qualified person's loaded rate for a skill (how the firm would staff it at minimum cost). */
function rateForSkill(ws: Workspace, skill: string): { rate: number; who: string } {
  const q = ws.employees.filter((e) => e.active && e.skills.includes(skill)).sort((a, b) => a.loadedHourlyCost - b.loadedHourlyCost);
  return q[0] ? { rate: q[0].loadedHourlyCost, who: q[0].name } : { rate: 0, who: "Nobody qualified" };
}

export function PricingView() {
  const ws = useStore((s) => s.ws);
  const options = ws.engagements.filter((e) => ["prospect", "screening", "proposal", "active"].includes(e.stage));
  const [id, setId] = useState(options[0]?.id ?? "");
  const [overhead, setOverhead] = useState(25);
  const [margin, setMargin] = useState(0.25);
  const [alts, setAlts] = useState<FeeAlternative[]>([
    { id: "a", label: "Lower fee", fee: 0, acceptProbability: 0.85 },
    { id: "b", label: "Current fee", fee: 0, acceptProbability: 0.7 },
    { id: "c", label: "Higher fee", fee: 0, acceptProbability: 0.5 },
  ]);
  const e = ws.engagements.find((x) => x.id === id);
  const client = ws.clients.find((c) => c.id === e?.clientId);
  const bySkill = useMemo(() => (e ? remainingHoursBySkill(ws, e) : {}), [ws, e]);
  const labor = Object.entries(bySkill).map(([s, h]) => {
    const r = rateForSkill(ws, s);
    return { role: ws.skills.find((k) => k.id === s)?.name ?? s, hours: h, loadedRate: r.rate, who: r.who };
  });
  const cost = { labor, directExpense: e?.directCost ?? 0, overheadPerHour: overhead };
  const b = fullCost(cost);
  let floor: number | null = null;
  let floorErr: string | null = null;
  try {
    floor = priceFloor(b.fullCost, margin);
  } catch (err) {
    floorErr = (err as Error).message;
  }
  const fee = e?.fee ?? null;
  const fv = fee !== null ? feeView(fee, cost) : null;
  const filled = alts.map((a, i) => ({ ...a, fee: a.fee || Math.round(((fee ?? floor ?? 0) * [0.85, 1, 1.25][i]) / 50) * 50 }));
  const cmp = compareFees(filled, cost.directExpense, b.hours);
  const bestAlt = cmp.reduce((best, x) => (x.expectedContribution > best.expectedContribution ? x : best), cmp[0]);

  if (!e) return <Callout>Add an engagement to price it.</Callout>;

  return (
    <div className="grid-2">
      <div className="card card-pad stack-lg">
        <div className="row wrap">
          <label className="label" htmlFor="price-eng">
            Engagement
          </label>
          <select id="price-eng" className="input compact" style={{ width: "auto", maxWidth: 360 }} value={id} onChange={(x) => setId(x.target.value)}>
            {options.map((o) => (
              <option key={o.id} value={o.id}>
                {ws.clients.find((c) => c.id === o.clientId)?.name}: {o.name}
              </option>
            ))}
          </select>
        </div>
        <div>
          <h2>Long-run cost of {client?.name}</h2>
          <p className="small muted">Fully loaded: staff time at loaded rates (salary plus benefits), direct expenses and allocated overhead. Use it to set fee floors, not to decide whether to take on work this month.</p>
        </div>
        <table className="table">
          <thead>
            <tr>
              <th>Work</th>
              <th className="num">Hours</th>
              <th className="num">Rate</th>
              <th className="num">Cost</th>
            </tr>
          </thead>
          <tbody>
            {labor.map((l) => (
              <tr key={l.role}>
                <td>
                  {l.role}
                  <div className="sub">At {l.who}'s rate</div>
                </td>
                <td className="num">{hours(l.hours)}</td>
                <td className="num">{money(l.loadedRate)}</td>
                <td className="num">{money(l.hours * l.loadedRate)}</td>
              </tr>
            ))}
            <tr>
              <td>Direct expenses</td>
              <td />
              <td />
              <td className="num">{money(cost.directExpense)}</td>
            </tr>
            <tr>
              <td>
                Overhead allocation
                <div className="sub">
                  <EditableNumber label="Overhead per labor hour" value={overhead} format={(v) => `${money(v)} per labor hour`} onCommit={(v) => v !== null && setOverhead(v)} />
                </div>
              </td>
              <td className="num">{hours(b.hours)}</td>
              <td />
              <td className="num">{money(b.overhead)}</td>
            </tr>
            <tr>
              <td>
                <strong>Full cost</strong>
              </td>
              <td />
              <td />
              <td className="num">
                <strong>{money(b.fullCost)}</strong>
              </td>
            </tr>
          </tbody>
        </table>
        <div className="row wrap" style={{ gap: 16 }}>
          <div className="metric">
            <div className="v">{floor !== null ? money(floor) : "–"}</div>
            <div className="l">
              Fee floor at{" "}
              <EditableNumber label="Target margin" value={margin} scale={100} max={99} format={(v) => `${pct(v)} target margin`} onCommit={(v) => v !== null && setMargin(v)} />
            </div>
          </div>
          {fv && (
            <div className="metric">
              <div className="v">{money(fv.fee)}</div>
              <div className="l">Current fee · {fv.margin !== null ? `${pct(fv.margin)} fully loaded margin` : ""}</div>
            </div>
          )}
        </div>
        {floorErr && <p className="error-text">{floorErr}</p>}
        <p className="hint">Floor = full cost ÷ (1 − target margin). Overhead per hour = your overhead pool ÷ productive hours; the demo value is fictional.</p>
      </div>

      <div className="stack-lg">
        {fv && (
          <div className="card card-pad stack">
            <h2>Two views of the same fee</h2>
            <dl className="kv">
              <dt>Contribution</dt>
              <dd className="num" style={{ textAlign: "left" }}>
                {money(fv.contribution)} <span className="muted small">fee − direct expenses</span>
              </dd>
              <dt>Fully loaded profit</dt>
              <dd className="num" style={{ textAlign: "left" }}>
                {money(fv.fullyLoadedProfit)} <span className="muted small">fee − full cost</span>
              </dd>
            </dl>
            <p className="small muted">
              The plan uses contribution, because salaried time is already paid for this month and its real limit is hours, which the optimizer handles directly. Fully loaded profit is for setting prices over the long run. The difference ({money(fv.contribution - fv.fullyLoadedProfit)}) is labor plus overhead.
            </p>
          </div>
        )}
        <div className="card card-pad stack">
          <h2>Compare fee options</h2>
          <p className="small muted">Your assumptions about how likely the client is to accept each fee. This is a sensitivity check, not a price the data proves is optimal.</p>
          <table className="table">
            <thead>
              <tr>
                <th>Option</th>
                <th className="num">Fee</th>
                <th className="num">Chance accepted</th>
                <th className="num">Expected contribution</th>
              </tr>
            </thead>
            <tbody>
              {cmp.map((a, i) => (
                <tr key={a.id} aria-selected={a.id === bestAlt.id}>
                  <td>{a.label}</td>
                  <td className="num">
                    <EditableNumber label={`${a.label} fee`} value={a.fee} format={(v) => money(v)} onCommit={(v) => v !== null && setAlts(alts.map((x, k) => (k === i ? { ...x, fee: Math.round(v) } : x)))} />
                  </td>
                  <td className="num">
                    <EditableNumber label={`${a.label} chance accepted`} value={a.acceptProbability} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setAlts(alts.map((x, k) => (k === i ? { ...x, acceptProbability: v } : x)))} />
                  </td>
                  <td className="num">{money(a.expectedContribution)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="small">
            With these assumptions, <strong>{bestAlt.label.toLowerCase()}</strong> has the highest expected contribution. Options below the {floor !== null ? money(floor) : ""} floor lose money over the long run.
          </p>
          <p className="hint">Fee structures must still follow your professional and regulatory requirements. The tool does not propose contingent fees or promise tax savings.</p>
        </div>
      </div>
    </div>
  );
}
