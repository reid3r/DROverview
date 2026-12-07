import { useEffect, useMemo, useRef, useState } from "react";
import { useStore } from "../app/store";
import { simulate, validateSim, type SimResult, type SimSummary } from "../models/simulation";
import { buildSim, defaultHiringSettings, type HiringSettings, type HireSpec } from "../domain/hiringInputs";
import { ASSUMPTIONS as A, SOURCE_LABEL } from "../domain/assumptions";
import { EditableNumber, money, pct, Callout } from "../ui/components";
import { downloadCsv } from "../app/exportCsv";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

export function HiringView() {
  const ws = useStore((s) => s.ws);
  const [st, setSt] = useState<HiringSettings>(() => defaultHiringSettings());
  const [compareId, setCompareId] = useState("season");
  const [result, setResult] = useState<SimResult | null>(null);
  const [ranKey, setRanKey] = useState("");
  const [shown, setShown] = useState(0);
  const input = useMemo(() => buildSim(ws, st), [ws, st]);
  const key = JSON.stringify(st);
  const errs = validateSim(input);
  const stale = !!result && ranKey !== key;

  const run = () => {
    const r = simulate(input);
    setResult(r);
    setRanKey(key);
    setShown(0);
  };

  // Fill the histogram in over about a second, as if the runs were arriving (instant with reduced motion).
  const raf = useRef(0);
  useEffect(() => {
    if (!result) return;
    const reduce = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches;
    if (reduce) {
      setShown(result.trials);
      return;
    }
    const t0 = performance.now();
    const tick = (t: number) => {
      const k = Math.min(1, (t - t0) / 1100);
      setShown(Math.round(result.trials * (1 - Math.pow(1 - k, 2))));
      if (k < 1) raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf.current);
  }, [result]);

  const base = result?.summaries[0];
  const cmpIdx = result ? Math.max(1, result.summaries.findIndex((s) => s.optionId === compareId)) : 1;
  const cmp = result?.summaries[cmpIdx];
  const setHire = (i: number, k: keyof HireSpec) => (v: number | null) => v !== null && setSt({ ...st, hires: st.hires.map((h, j) => (j === i ? { ...h, [k]: v } : h)) });
  const startLabel = (m: number) => {
    const d = new Date(`${ws.today}T00:00:00Z`);
    return MONTHS[(d.getUTCMonth() + m) % 12];
  };

  return (
    <div className="stack-lg">
      <div className="card card-pad stack">
        <div className="row wrap" style={{ alignItems: "flex-start" }}>
          <div style={{ flex: 1, minWidth: 260 }} className="stack">
            {result && !stale && base ? <p className="answer">{verdict(result.summaries)}</p> : <h2>Would one more hire pay for itself?</h2>}
            <p className="small muted">
              Plays out the next 12 months {st.trials.toLocaleString()} times with different demand, client retention and sick weeks, using the same hours, buffer and tax season as the plan.
            </p>
            <p className="small">
              <span className="tag warning">Illustrative</span> Hire costs, demand and sign-up rates are placeholders until David confirms them.
            </p>
          </div>
          <button className="btn primary" disabled={errs.length > 0} onClick={run}>
            {result && !stale ? "Run again" : `Run the year ${st.trials.toLocaleString()} times`}
          </button>
        </div>
        {errs.length > 0 && <Callout kind="danger">{errs.join(" ")}</Callout>}
        {stale && <Callout kind="warning">An assumption changed. Run again to update.</Callout>}

        {result && !stale && base && cmp && (
          <>
            <div className="odds">
              {result.summaries.map((s) => (
                <button key={s.optionId} className="odd" aria-pressed={s.optionId === base.optionId || s.optionId === cmp.optionId} onClick={() => s.optionId !== base.optionId && setCompareId(s.optionId)}>
                  <span className="odd-label">{s.label}</span>
                  <span className="odd-v">{pct(s.probGrowth)}</span>
                  <span className="odd-sub">chance of {pct(st.growthTarget)} growth</span>
                  <span className="odd-sub">{s.optionId === base.optionId ? `Typical year ${money(s.medianRevenue)}` : `${money(s.meanDiffVsFirst, { sign: true })} a year after its cost`}</span>
                </button>
              ))}
            </div>
            <Histogram result={result} a={0} b={cmpIdx} shown={shown} />
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Option</th>
                    <th className="num">Typical fees</th>
                    <th className="num">Bad year (1 in 10)</th>
                    <th className="num">Good year (1 in 10)</th>
                    <th className="num">Gain after hire cost</th>
                    <th className="num">Better than current team</th>
                    <th className="num">New return clients taken</th>
                    <th className="num">Turned away</th>
                  </tr>
                </thead>
                <tbody>
                  {result.summaries.map((s, i) => (
                    <tr key={s.optionId}>
                      <td>{s.label}</td>
                      <td className="num">{money(s.medianRevenue)}</td>
                      <td className="num">{money(s.p10Revenue)}</td>
                      <td className="num">{money(s.p90Revenue)}</td>
                      <td className="num" title={`Plus or minus ${money(1.96 * s.diffSE)} from simulation noise`}>
                        {i === 0 ? "–" : money(s.meanDiffVsFirst, { sign: true })}
                      </td>
                      <td className="num">{i === 0 ? "–" : pct(s.probBeatsFirst)}</td>
                      <td className="num">{s.meanNewReturns.toFixed(1)}</td>
                      <td className="num">{(s.meanReturnsTurnedAway + s.meanTurnedAway).toFixed(1)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="row">
              <span className="small muted">Same random seed every run, so the numbers repeat exactly.</span>
              <span className="spacer" />
              <button className="btn sm" onClick={() => exportSim(result)}>
                Export for Excel
              </button>
            </div>
          </>
        )}
      </div>

      <div className="grid-2">
        <div className="card card-pad stack">
          <h2>Options</h2>
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Option</th>
                  <th className="num">Hours a week</th>
                  <th className="num">Starts</th>
                  <th className="num">Months to full speed</th>
                  <th className="num">Cost a month</th>
                </tr>
              </thead>
              <tbody>
                {st.hires.map((h, i) => (
                  <tr key={h.id}>
                    <td>
                      {h.label}
                      <div className="sub">{h.weeklyHours === 0 ? "No change" : h.seasonal ? "Preparation, January to April only" : "Preparation and review, all year"}</div>
                    </td>
                    <td className="num">{i === 0 ? "–" : <EditableNumber label={`${h.label} hours a week`} value={h.weeklyHours} format={(v) => `${v}`} max={60} onCommit={setHire(i, "weeklyHours")} />}</td>
                    <td className="num">{i === 0 ? "–" : <EditableNumber label={`${h.label} start month`} value={h.startMonth} format={(v) => startLabel(v ?? 0)} max={11} onCommit={setHire(i, "startMonth")} />}</td>
                    <td className="num">{i === 0 ? "–" : <EditableNumber label={`${h.label} ramp`} value={h.rampMonths} format={(v) => `${v}`} max={12} onCommit={setHire(i, "rampMonths")} />}</td>
                    <td className="num">{i === 0 ? "–" : <EditableNumber label={`${h.label} monthly cost`} value={h.monthlyCost} format={(v) => money(v)} onCommit={setHire(i, "monthlyCost")} />}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <p className="small muted">"Starts" is months from now (0 = this month). Costs are placeholders to confirm with David.</p>
        </div>
        <div className="card card-pad stack">
          <h2>Assumptions</h2>
          <dl className="kv" style={{ gridTemplateColumns: "1fr auto" }}>
            <dt>Last year's fees</dt>
            <dd><EditableNumber label="Last year's fees" value={st.lastYearRevenue} format={(v) => money(v)} onCommit={(v) => v !== null && setSt({ ...st, lastYearRevenue: v })} /></dd>
            <dt>Growth goal</dt>
            <dd><EditableNumber label="Growth goal" value={st.growthTarget} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setSt({ ...st, growthTarget: v })} /></dd>
            <dt>Good-fit prospects who sign</dt>
            <dd><EditableNumber label="Sign rate" value={st.signRate} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setSt({ ...st, signRate: v })} /></dd>
            <dt>Times played out</dt>
            <dd><EditableNumber label="Trials" value={st.trials} min={100} max={20000} format={(v) => (v ?? 0).toLocaleString()} onCommit={(v) => v !== null && setSt({ ...st, trials: Math.round(v) })} /></dd>
          </dl>
          <details className="small">
            <summary>Where every other number comes from</summary>
            <ul className="sources">
              {[A.retention, A.goodFitRate, A.inquiriesPerMonth, A.newReturnInquiries, A.willWait, A.strategyHours, A.strategyFee, A.absenceRate, A.reserveShare, A.seasonReturnShare, A.seasonHoursFactor].map((a) => (
                <li key={a.label}>
                  <strong>{a.label}.</strong> {a.note} <span className="muted">({SOURCE_LABEL[a.source]})</span>
                </li>
              ))}
            </ul>
          </details>
        </div>
      </div>
    </div>
  );
}

function verdict(ss: SimSummary[]): string {
  const base = ss[0];
  const best = ss.slice(1).reduce((b, s) => (s.probGrowth - s.growthSE > b.probGrowth - b.growthSE && s.meanDiffVsFirst > -0.02 * Math.abs(base.meanProfit) ? s : b), ss[1] ?? base);
  const worst = ss.slice(1).reduce((w, s) => (s.meanDiffVsFirst < w.meanDiffVsFirst ? s : w), ss[1] ?? base);
  const pays = best.meanDiffVsFirst - 1.96 * best.diffSE > 0 ? "and pays for itself" : best.meanDiffVsFirst > -0.02 * Math.abs(base.meanProfit) ? "and about pays for itself" : `but costs ${money(-best.meanDiffVsFirst)} more than it brings in`;
  const first = `${best.label} raises the chance of hitting the growth goal from ${pct(base.probGrowth)} to ${pct(best.probGrowth)} ${pays}.`;
  const second = worst.optionId !== best.optionId && worst.meanDiffVsFirst < 0 ? ` ${worst.label.split(" (")[0]} costs ${money(-worst.meanDiffVsFirst)} a year more than it brings in.` : "";
  return first + second;
}

function Histogram({ result, a, b, shown }: { result: SimResult; a: number; b: number; shown: number }) {
  const ra = result.revenues[a].slice(0, shown);
  const rb = result.revenues[b].slice(0, shown);
  const all = [...result.revenues[a], ...result.revenues[b]];
  const lo = Math.min(...all, result.target);
  const hi = Math.max(...all, result.target);
  const bins = 36;
  const w = (hi - lo) / bins || 1;
  const count = (xs: number[]) => {
    const c = Array(bins).fill(0);
    for (const x of xs) c[Math.min(bins - 1, Math.floor((x - lo) / w))]++;
    return c;
  };
  const ca = count(ra);
  const cb = count(rb);
  // Scale to the final counts so bars grow in place rather than rescaling.
  const finalMax = Math.max(1, ...count(result.revenues[a]), ...count(result.revenues[b]));
  const tx = ((result.target - lo) / (hi - lo)) * 100;
  const labelA = result.summaries[a].label;
  const labelB = result.summaries[b].label;
  return (
    <figure className="hist" aria-label={`Fees over the next year: ${labelA} versus ${labelB}, with the growth goal at ${money(result.target)}`}>
      <div className="row wrap small muted" style={{ gap: 14 }}>
        <span className="row" style={{ gap: 6 }}><i className="sw committed" /> {labelA}</span>
        <span className="row" style={{ gap: 6 }}><i className="sw planned" /> {labelB}</span>
        <span className="spacer" />
        <span className="num">{shown.toLocaleString()} of {result.trials.toLocaleString()} years</span>
      </div>
      <div className="hist-plot">
        {ca.map((n, i) => (
          <div key={i} className="hcol">
            <span className="ha" style={{ height: `${(n / finalMax) * 100}%` }} />
            <span className="hb" style={{ height: `${(cb[i] / finalMax) * 100}%` }} />
          </div>
        ))}
        <div className="target" style={{ left: `${tx}%` }}>
          <span>Goal {money(result.target)}</span>
        </div>
      </div>
      <div className="row small muted">
        <span>{money(lo)}</span>
        <span className="spacer" />
        <span>Fees over the next 12 months</span>
        <span className="spacer" />
        <span>{money(hi)}</span>
      </div>
    </figure>
  );
}

function exportSim(r: SimResult) {
  const rows: (string | number)[][] = [["Trial", ...r.summaries.map((s) => `${s.label} fees`)]];
  for (let t = 0; t < r.trials; t++) rows.push([t + 1, ...r.revenues.map((x) => Math.round(x[t]))]);
  rows.push([]);
  rows.push(["Option", "Mean fees", "P10", "Median", "P90", "Mean gain after cost vs current team", "Std error of gain", "Chance of growth goal", "Seed"]);
  for (const s of r.summaries) rows.push([s.label, Math.round(s.meanRevenue), Math.round(s.p10Revenue), Math.round(s.medianRevenue), Math.round(s.p90Revenue), Math.round(s.meanDiffVsFirst), Math.round(s.diffSE), s.probGrowth.toFixed(4), r.seed]);
  downloadCsv("hiring-simulation.csv", rows);
}
