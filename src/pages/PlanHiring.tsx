import { useMemo, useState } from "react";
import { useStore } from "../app/store";
import { simulate, validateSim, type SimInput, type HireOption } from "../models/simulation";
import { EditableNumber, money, pct, hours, Callout } from "../ui/components";

export function HiringView() {
  const ws = useStore((s) => s.ws);
  const staff = ws.employees.filter((e) => e.active).map((e) => ({ id: e.id, weeklyHours: Math.round(e.weeklyHours * e.productiveShare * 10) / 10, absenceProbability: 0.04 }));
  const [weeks, setWeeks] = useState(26);
  const [trials, setTrials] = useState(2000);
  const [seed, setSeed] = useState(20261);
  const [advisoryShare, setAdvisoryShare] = useState(0.25);
  const [peak, setPeak] = useState(95);
  const [offPeak, setOffPeak] = useState(55);
  const [inq, setInq] = useState({ p0: 0.35, p1: 0.45, p2: 0.2 });
  const [advH, setAdvH] = useState({ min: 6, mode: 12, max: 24 });
  const [advV, setAdvV] = useState({ min: 2000, mode: 4500, max: 9000 });
  const [compValue, setCompValue] = useState(70);
  const [limit, setLimit] = useState(3);
  const [opts, setOpts] = useState<HireOption[]>([
    { id: "none", label: "No hire", weeklyHours: 0, startWeek: 0, rampWeeks: 0, weeklyCost: 0, canDoAdvisory: false },
    { id: "pt", label: "Part-time preparer", weeklyHours: 18, startWeek: 3, rampWeeks: 6, weeklyCost: 700, canDoAdvisory: false },
    { id: "ft", label: "Full-time senior associate", weeklyHours: 34, startWeek: 6, rampWeeks: 10, weeklyCost: 1900, canDoAdvisory: true },
  ]);
  const [ran, setRan] = useState<SimInput | null>(null);

  const input: SimInput = {
    weeks,
    trials,
    seed,
    staff,
    advisoryShare,
    complianceHoursPerWeek: Array.from({ length: 52 }, (_, w) => (w >= 4 && w < 20 ? peak : offPeak)),
    advisoryInquiries: { values: [0, 1, 2], probabilities: [inq.p0, inq.p1, inq.p2] },
    advisoryHours: advH,
    advisoryValue: advV,
    complianceValuePerHour: compValue,
    acceptLimitWeeks: limit,
    options: opts,
  };
  const errs = validateSim(input);
  const result = useMemo(() => (ran ? simulate(ran) : null), [ran]);
  const stale = ran && JSON.stringify(ran) !== JSON.stringify(input);

  const setOpt = (i: number, k: keyof HireOption) => (v: number | null) => v !== null && setOpts(opts.map((o, j) => (j === i ? { ...o, [k]: v } : o)));

  return (
    <div className="stack-lg">
      <div className="card card-pad stack">
        <div className="row wrap">
          <div style={{ flex: 1, minWidth: 280 }}>
            <h2>Would a hire pay for itself?</h2>
            <p className="small muted">
              Monte Carlo simulation of {weeks} weeks: uncertain advisory inquiries, compliance season, absences and the new person's ramp-up. Every option is run on the same random draws, so differences come from the decision, not luck.
            </p>
          </div>
          <button className="btn primary" disabled={errs.length > 0} onClick={() => setRan(structuredClone(input))}>
            {result && !stale ? "Run again" : "Run simulation"}
          </button>
        </div>
        {errs.length > 0 && <Callout kind="danger">{errs.join(" ")}</Callout>}
        {stale && <Callout kind="warning">Assumptions changed. Run the simulation again to update the results.</Callout>}
        {result && !stale && (
          <>
            <div className="table-wrap">
              <table className="table">
                <thead>
                  <tr>
                    <th>Option</th>
                    <th className="num">Average contribution</th>
                    <th className="num">Bad case (P10)</th>
                    <th className="num">Good case (P90)</th>
                    <th className="num">vs no hire</th>
                    <th className="num">Chance it beats no hire</th>
                    <th className="num">Advisory turned away</th>
                    <th className="num">Utilization</th>
                  </tr>
                </thead>
                <tbody>
                  {result.summaries.map((s, i) => (
                    <tr key={s.optionId}>
                      <td>{s.label}</td>
                      <td className="num">{money(s.mean)}</td>
                      <td className="num">{money(s.p10)}</td>
                      <td className="num">{money(s.p90)}</td>
                      <td className="num">{i === 0 ? "–" : `${money(s.meanDiffVsFirst, { sign: true })} ± ${money(1.96 * s.standardError)}`}</td>
                      <td className="num">{i === 0 ? "–" : pct(s.probBeatsFirst)}</td>
                      <td className="num">{s.meanAdvisoryDeclined.toFixed(1)}</td>
                      <td className="num">{pct(s.meanUtilization)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Verdict summaries={result.summaries} />
            <p className="hint">
              {result.trials.toLocaleString()} trials, seed {result.seed}. "±" is a 95% interval for the average difference (Monte Carlo error only; it does not cover wrong assumptions). Contribution here is after the hire's cost. Probabilities come from your assumptions, not from calibrated history.
            </p>
          </>
        )}
      </div>
      <div className="grid-2">
        <div className="card card-pad stack">
          <h2>Demand assumptions</h2>
          <dl className="kv" style={{ gridTemplateColumns: "1fr auto" }}>
            <dt>Compliance hours per week in season (weeks 5 to 20)</dt>
            <dd><EditableNumber label="Peak compliance hours" value={peak} format={(v) => hours(v, 0)} onCommit={(v) => v !== null && setPeak(v)} /></dd>
            <dt>Compliance hours per week otherwise</dt>
            <dd><EditableNumber label="Off-peak compliance hours" value={offPeak} format={(v) => hours(v, 0)} onCommit={(v) => v !== null && setOffPeak(v)} /></dd>
            <dt>Compliance contribution per hour</dt>
            <dd><EditableNumber label="Compliance value per hour" value={compValue} format={(v) => money(v)} onCommit={(v) => v !== null && setCompValue(v)} /></dd>
            <dt>Advisory inquiries per week: none / one / two</dt>
            <dd className="row" style={{ gap: 4 }}>
              <EditableNumber label="Chance of no inquiries" value={inq.p0} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setInq({ ...inq, p0: v })} />
              <EditableNumber label="Chance of one inquiry" value={inq.p1} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setInq({ ...inq, p1: v })} />
              <EditableNumber label="Chance of two inquiries" value={inq.p2} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setInq({ ...inq, p2: v })} />
            </dd>
            <dt>Advisory hours each: low / likely / high</dt>
            <dd className="row" style={{ gap: 4 }}>
              <EditableNumber label="Advisory hours low" value={advH.min} format={(v) => `${v}`} onCommit={(v) => v !== null && setAdvH({ ...advH, min: v })} />
              <EditableNumber label="Advisory hours likely" value={advH.mode} format={(v) => `${v}`} onCommit={(v) => v !== null && setAdvH({ ...advH, mode: v })} />
              <EditableNumber label="Advisory hours high" value={advH.max} format={(v) => `${v} h`} onCommit={(v) => v !== null && setAdvH({ ...advH, max: v })} />
            </dd>
            <dt>Advisory contribution each: low / likely / high</dt>
            <dd className="row" style={{ gap: 4 }}>
              <EditableNumber label="Advisory value low" value={advV.min} format={(v) => money(v)} onCommit={(v) => v !== null && setAdvV({ ...advV, min: v })} />
              <EditableNumber label="Advisory value likely" value={advV.mode} format={(v) => money(v)} onCommit={(v) => v !== null && setAdvV({ ...advV, mode: v })} />
              <EditableNumber label="Advisory value high" value={advV.max} format={(v) => money(v)} onCommit={(v) => v !== null && setAdvV({ ...advV, max: v })} />
            </dd>
            <dt>Share of current hours that can do advisory</dt>
            <dd><EditableNumber label="Advisory-capable share" value={advisoryShare} scale={100} max={100} format={(v) => pct(v)} onCommit={(v) => v !== null && setAdvisoryShare(v)} /></dd>
            <dt>Accept advisory only if backlog is under</dt>
            <dd><EditableNumber label="Acceptance limit in weeks" value={limit} format={(v) => `${v} weeks`} onCommit={(v) => v !== null && setLimit(v)} /></dd>
          </dl>
          <p className="hint">Current team hours come from Settings (client-work hours only). Fictional starting values; replace with your own.</p>
        </div>
        <div className="card card-pad stack">
          <h2>Options</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Option</th>
                <th className="num">Hours/week</th>
                <th className="num">Starts week</th>
                <th className="num">Ramp weeks</th>
                <th className="num">Cost/week</th>
              </tr>
            </thead>
            <tbody>
              {opts.map((o, i) => (
                <tr key={o.id}>
                  <td>
                    {o.label}
                    <div className="sub">{o.weeklyHours === 0 ? "Current team only" : o.canDoAdvisory ? "Can take advisory work" : "Compliance work only"}</div>
                  </td>
                  <td className="num">{i === 0 ? "–" : <EditableNumber label={`${o.label} hours`} value={o.weeklyHours} format={(v) => `${v}`} onCommit={setOpt(i, "weeklyHours")} />}</td>
                  <td className="num">{i === 0 ? "–" : <EditableNumber label={`${o.label} start week`} value={o.startWeek} format={(v) => `${v}`} onCommit={setOpt(i, "startWeek")} />}</td>
                  <td className="num">{i === 0 ? "–" : <EditableNumber label={`${o.label} ramp`} value={o.rampWeeks} format={(v) => `${v}`} onCommit={setOpt(i, "rampWeeks")} />}</td>
                  <td className="num">{i === 0 ? "–" : <EditableNumber label={`${o.label} weekly cost`} value={o.weeklyCost} format={(v) => money(v)} onCommit={setOpt(i, "weeklyCost")} />}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <dl className="kv" style={{ gridTemplateColumns: "1fr auto", marginTop: 8 }}>
            <dt>Weeks simulated</dt>
            <dd><EditableNumber label="Weeks" value={weeks} min={1} max={104} format={(v) => `${v}`} onCommit={(v) => v !== null && setWeeks(Math.round(v))} /></dd>
            <dt>Trials</dt>
            <dd><EditableNumber label="Trials" value={trials} min={100} max={20000} format={(v) => (v ?? 0).toLocaleString()} onCommit={(v) => v !== null && setTrials(Math.round(v))} /></dd>
            <dt>Random seed</dt>
            <dd><EditableNumber label="Seed" value={seed} format={(v) => `${v}`} onCommit={(v) => v !== null && setSeed(Math.round(v))} /></dd>
          </dl>
          <p className="hint">Weekly cost should include salary, benefits and onboarding spread over the period. A hire only adds value if there is real demand for the hours it frees.</p>
        </div>
      </div>
    </div>
  );
}

function Verdict({ summaries }: { summaries: ReturnType<typeof simulate>["summaries"] }) {
  const best = summaries.reduce((b, s) => (s.mean > b.mean ? s : b), summaries[0]);
  const base = summaries[0];
  if (best.optionId === base.optionId)
    return <Callout kind="accent">Under these assumptions, no option beats keeping the current team on average. The hire's cost is larger than the extra work it lets you take on.</Callout>;
  const sig = best.meanDiffVsFirst - 1.96 * best.standardError > 0;
  return (
    <Callout kind="accent">
      <strong>{best.label}</strong> earns {money(best.meanDiffVsFirst)} more than no hire on average and beats it in {pct(best.probBeatsFirst)} of simulated futures.
      {sig ? "" : " The difference is within simulation noise; run more trials before deciding."} Check the bad case before committing.
    </Callout>
  );
}
