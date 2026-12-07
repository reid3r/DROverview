import { useEffect, useState } from "react";
import type { PlanRun } from "../domain/types";
import type { BuiltSelection } from "../domain/planInputs";
import type { WhatIfReport, WhatIfRow } from "../models/whatIf";
import type { Enumeration } from "../models/enumerate";
import { bottleneckPeople, standardAdjustments, extraHoursEconomics } from "../models/whatIf";
import { ASSUMPTIONS } from "../domain/assumptions";
import { runWhatIf, runExplore } from "../app/solverClient";
import { money, Spinner, EditableNumber } from "../ui/components";

/** Extra hours tested for the chart, over the whole plan period. Values between them are not solved. */
export const CHART_HOURS = [5, 10, 20, 40, 60, 80];

type Explore = { stats: { nodes: number | null; millis: number; objective: number; status: string }; all: Enumeration };

/** Runs a worker call keyed on `key`; returns null while it runs. */
function useKeyed<T>(key: string, run: () => Promise<T>): { data: T | null; busy: boolean; error: string | null } {
  const [state, setState] = useState<{ key: string; data: T | null; error: string | null }>({ key: "", data: null, error: null });
  useEffect(() => {
    let live = true;
    run()
      .then((data) => live && setState({ key, data, error: null }))
      .catch((e: Error) => live && setState({ key, data: null, error: e.message }));
    return () => {
      live = false;
    };
    // The key covers every input that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const busy = state.key !== key;
  return { data: busy ? null : state.data, busy, error: busy ? null : state.error };
}

/**
 * Comparisons and what-ifs for the recommendation, each solved again from scratch.
 * Results live only on this screen: nothing here changes data.
 */
export function WhatIfPanel({
  run,
  built,
  hash,
  employees,
  extraHourCost,
  onExtraHourCost,
}: {
  run: PlanRun;
  built: BuiltSelection;
  hash: string;
  employees: { id: string; name: string }[];
  extraHourCost: number | undefined;
  onExtraHourCost: (v: number) => void;
}) {
  const people = bottleneckPeople(run.usage);
  const first = (id: string) => (employees.find((e) => e.id === id)?.name ?? id).split(" ")[0];
  const whatIf = useKeyed<WhatIfReport>(hash, () => runWhatIf(built.input, standardAdjustments(people.map((id) => ({ id, name: first(id) })))));
  const explore = useKeyed<Explore>(hash, () => runExplore(built.input));
  const [emp, setEmp] = useState<string>(people[0] ?? employees[0]?.id ?? "");
  const sens = useKeyed<WhatIfReport>(`${hash}|${emp}`, () =>
    runWhatIf(built.input, CHART_HOURS.map((h) => ({ id: `h${h}`, label: `+${h} h`, people: [emp], addHours: h }))),
  );

  const rate = extraHourCost ?? ASSUMPTIONS.extraHourCost.value;
  const firmRate = extraHourCost !== undefined;
  const names = new Map([...built.candidates, ...built.commitments].map((c) => [c.engagement.id, c.clientName]));
  const nameList = (ids: string[]) => ids.map((id) => names.get(id) ?? id).join(", ");
  const baselines = whatIf.data?.baselines ?? [];
  const rules = [
    { key: "rec", label: "Recommended", value: run.objective, count: run.selectedIds.length, rec: true },
    ...(["first-come", "highest-value-per-hour"] as const).map((p) => {
      const b = baselines.find((x) => x.policy === p);
      return { key: p, label: p === "first-come" ? "First come, first served" : "Highest value per hour first", value: b?.objective ?? null, count: b?.feasible ? b.selectedIds.length : null, rec: false };
    }),
  ];

  return (
    <div className="whatif">
      {/* 1. Recommended vs the two simple rules */}
      <section className="card" aria-labelledby="cmp-h">
        <div className="card-pad">
          <h2 id="cmp-h" className="wi-h">
            Compared with simple rules
          </h2>
          <p className="small muted">Same hours, skills and rules for all three.</p>
          <div className="hbars" role="img" aria-label={rules.map((r) => `${r.label} ${r.value === null ? "not ready" : money(r.value)}`).join(", ")}>
            {rules.map((r) => (
              <div className="hbar" key={r.key}>
                <span className="hbar-label">{r.label}</span>
                <span className="hbar-track">
                  {r.value === null ? (
                    whatIf.busy ? <Spinner size={14} /> : null
                  ) : (
                    <span className={`hbar-fill ${r.rec ? "rec" : ""}`} style={{ width: `${Math.max(2, (r.value / Math.max(...rules.map((x) => x.value ?? 0), 1)) * 100)}%` }} />
                  )}
                </span>
                <span className="hbar-value tnum">
                  {r.value === null ? "" : money(r.value)}
                  {!r.rec && r.value !== null && <span className="hbar-diff"> {money(r.value - run.objective, { sign: true })}</span>}
                </span>
              </div>
            ))}
          </div>
          <details className="wi-details">
            <summary>Table</summary>
            <div className="table-wrap">
              <table className="table dense">
                <thead>
                  <tr>
                    <th>How prospects are picked</th>
                    <th className="num">Prospects</th>
                    <th className="num">Fees after direct costs</th>
                    <th className="num">vs recommended</th>
                  </tr>
                </thead>
                <tbody>
                  {rules.map((r) => (
                    <tr key={r.key}>
                      <td>{r.rec ? <strong>{r.label}</strong> : r.label}</td>
                      <td className="num">{r.count ?? "–"}</td>
                      <td className="num">{r.value === null ? "–" : money(r.value)}</td>
                      <td className="num">{r.rec || r.value === null ? "–" : money(r.value - run.objective, { sign: true })}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </details>
        </div>
      </section>

      {/* 2. How the plan was found among all combinations */}
      <section className="card" aria-labelledby="comb-h">
        <div className="card-pad">
          <h2 id="comb-h" className="wi-h">
            How the plan was found
          </h2>
          {explore.busy || !explore.data ? (
            <p className="small muted row" style={{ gap: 8 }}>
              {explore.error ? `Could not count: ${explore.error}` : <><Spinner size={14} /> Counting combinations</>}
            </p>
          ) : (
            <Combinations data={explore.data} run={run} rules={rules} />
          )}
        </div>
      </section>

      {/* 3. Extra hours for one person */}
      <section className="card" aria-labelledby="hrs-h">
        <div className="card-pad">
          <h2 id="hrs-h" className="wi-h">
            Extra hours
          </h2>
          <div className="row wrap wi-controls">
            <label className="row" style={{ gap: 8 }}>
              <span className="small muted">Person</span>
              <select className="input compact" style={{ width: "auto" }} value={emp} onChange={(e) => setEmp(e.target.value)} aria-label="Person who gets the extra hours">
                {employees.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                    {people.includes(e.id) ? " (busiest)" : ""}
                  </option>
                ))}
              </select>
            </label>
            <span className="row" style={{ gap: 8 }}>
              <span className="small muted">Cost of an extra hour</span>
              <EditableNumber label="Cost of an extra hour" value={rate} format={(v) => `${money(v)}/h`} min={0} max={2000} onCommit={(v) => v !== null && onExtraHourCost(v)} />
              <span className={`tag ${firmRate ? "success" : "warning"}`} title={firmRate ? "Entered by the firm" : ASSUMPTIONS.extraHourCost.note}>
                {firmRate ? "Firm input" : "Illustrative"}
              </span>
            </span>
          </div>
          {sens.busy || !sens.data ? (
            <p className="small muted row" style={{ gap: 8 }}>
              {sens.error ? `Could not run: ${sens.error}` : <><Spinner size={14} /> Solving each amount</>}
            </p>
          ) : (
            <HoursChart report={sens.data} rate={rate} who={first(emp)} nameList={nameList} />
          )}
        </div>
      </section>

      {/* 4. One change at a time */}
      <section className="card" aria-labelledby="chg-h">
        <div className="card-pad" style={{ paddingBottom: 8 }}>
          <h2 id="chg-h" className="wi-h">
            If things change
          </h2>
          <p className="small muted">Each line is solved again. Extra hours go to the months that person is full, at {money(rate)}/h.</p>
        </div>
        {whatIf.error && <p className="small card-pad" style={{ color: "var(--danger)" }}>Could not run: {whatIf.error}</p>}
        <div className="table-wrap">
          <table className="table dense" aria-busy={whatIf.busy}>
            <thead>
              <tr>
                <th>Change</th>
                <th className="num">Fees after direct costs</th>
                <th className="num">Change</th>
                <th className="num">Cost of hours</th>
                <th>What moves</th>
              </tr>
            </thead>
            <tbody>
              {whatIf.busy && (
                <tr>
                  <td colSpan={5}>
                    <span className="row small muted" style={{ gap: 8 }}>
                      <Spinner size={14} /> Testing changes
                    </span>
                  </td>
                </tr>
              )}
              {whatIf.data?.rows.map((r) => {
                const ec = extraHoursEconomics(r.delta ?? 0, r.hoursAdded, rate);
                return (
                  <tr key={r.id}>
                    <td>{r.label}</td>
                    {r.objective === null ? (
                      <td colSpan={3} className="num" style={{ color: "var(--danger)" }}>
                        {r.message || "No plan"}
                      </td>
                    ) : (
                      <>
                        <td className="num">{money(r.objective)}</td>
                        <td className="num">
                          <span className={r.delta! > 0.5 ? "delta-up" : r.delta! < -0.5 ? "delta-down" : "muted"}>{Math.abs(r.delta!) < 0.5 ? "$0" : money(r.delta, { sign: true })}</span>
                        </td>
                        <td className="num">
                          {r.hoursAdded ? (
                            <>
                              {money(ec.cost)}
                              <div className="sub">net {money(ec.net, { sign: true })}</div>
                            </>
                          ) : (
                            <span className="muted">–</span>
                          )}
                        </td>
                      </>
                    )}
                    <td className="small">{moves(r, nameList)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

function moves(r: WhatIfRow, nameList: (ids: string[]) => string): string {
  if (r.objective === null) return "";
  const parts: string[] = [];
  if (r.added.length) parts.push(`Adds ${nameList(r.added)}`);
  if (r.dropped.length) parts.push(`Drops ${nameList(r.dropped)}`);
  if (r.moved.length) parts.push(`New start month: ${nameList(r.moved)}`);
  return parts.length ? parts.join(". ") : "Same prospects";
}

const n0 = (n: number) => n.toLocaleString("en-US");

/** Counts, then where the plan sits among every plan that fits. */
function Combinations({ data, run, rules }: { data: Explore; run: PlanRun; rules: { key: string; label: string; value: number | null; rec: boolean }[] }) {
  const { all, stats } = data;
  const W = 1000, H = 132, top = 30, base = 104;
  const lo = all.bins[0]?.from ?? 0;
  const hi = all.bins[all.bins.length - 1]?.to ?? 1;
  const x = (v: number) => ((v - lo) / (hi - lo || 1)) * W;
  const maxCount = Math.max(1, ...all.bins.map((b) => b.count));
  const bw = W / Math.max(1, all.bins.length);
  const recBin = all.bins.length - 1;
  const others = rules.filter((r) => !r.rec && r.value !== null && r.value >= lo);
  const solverAgrees = all.checked && Math.abs(all.best - run.objective) < 0.5;
  return (
    <>
      <div className="comb-stats">
        <div>
          <strong className="tnum">{n0(all.possible)}</strong>
          <span>possible combinations</span>
        </div>
        <div>
          <strong className="tnum">{all.checked ? n0(all.feasible) : "–"}</strong>
          <span>fit the team's hours</span>
        </div>
        <div>
          <strong className="tnum">{stats.nodes === null ? "–" : n0(stats.nodes)}</strong>
          <span>
            {stats.nodes === 1 ? "solver step" : "solver steps"} to prove the best · {stats.millis < 1000 ? `${Math.max(1, Math.round(stats.millis))} ms` : `${(stats.millis / 1000).toFixed(1)} s`}
          </span>
        </div>
      </div>
      {all.checked && all.feasible > 0 && (
        <>
          <svg className="comb-hist" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`${n0(all.feasible)} plans fit. The recommended plan, ${money(run.objective)}, is the best of them.`}>
            {all.bins.map((b, i) => {
              const h = (b.count / maxCount) * (base - top);
              return (
                <rect key={i} x={i * bw + 1} y={base - h} width={bw - 2} height={Math.max(h, b.count ? 1 : 0)} rx={2} className={i === recBin ? "rec" : ""}>
                  <title>{`${n0(b.count)} plans worth ${money(b.from)} to ${money(b.to)}`}</title>
                </rect>
              );
            })}
            <line x1={0} x2={W} y1={base + 0.5} y2={base + 0.5} className="axis" />
            {others.map((r, i) => (
              <g key={r.key}>
                <line x1={x(r.value!)} x2={x(r.value!)} y1={top + 6 + i * 16} y2={base} className="mark" />
                <text x={x(r.value!) - 6} y={top + 14 + i * 16} textAnchor="end" className="mark-label">
                  {r.key === "first-come" ? "First come" : "Value per hour"}
                </text>
              </g>
            ))}
            <line x1={x(run.objective)} x2={x(run.objective)} y1={top - 12} y2={base} className="rec-mark" />
            <circle cx={x(run.objective)} cy={base} r={5} className="rec-dot" />
            <text x={x(run.objective) - 8} y={top - 16} textAnchor="end" className="rec-label">
              Recommended {money(run.objective)}
            </text>
            <text x={0} y={H - 6} className="tick">
              {money(lo)}
            </text>
            <text x={W} y={H - 6} textAnchor="end" className="tick">
              {money(hi)}
            </text>
          </svg>
          <p className="small muted">
            Each bar counts plans that fit, by value. The solver's plan is the best{all.bestCount === 1 ? " and the only one at that value" : ""}.
            {solverAgrees ? ` Checking all ${n0(all.possible)} one by one gives the same answer.` : ""}
          </p>
        </>
      )}
      {!all.checked && <p className="small muted">Too many to check one by one here; the solver result stands on its own.</p>}
    </>
  );
}

/** Added contribution at each tested amount of extra hours, against what the hours cost. */
function HoursChart({ report, rate, who, nameList }: { report: WhatIfReport; rate: number; who: string; nameList: (ids: string[]) => string }) {
  const pts = report.rows.map((r) => ({ h: r.hoursAdded, gain: r.delta ?? 0, ok: r.objective !== null, row: r, ...extraHoursEconomics(r.delta ?? 0, r.hoursAdded, rate) }));
  const W = 1000, H = 280, L = 64, R = 16, T = 12, B = 30;
  const maxH = Math.max(...CHART_HOURS);
  const maxY = Math.max(1, ...pts.map((p) => Math.max(p.gain, p.cost)));
  const yTop = niceCeil(maxY);
  const x = (h: number) => L + (h / maxH) * (W - L - R);
  const y = (v: number) => T + (1 - v / yTop) * (H - T - B);
  const line = [{ h: 0, gain: 0 }, ...pts].map((p, i) => `${i ? "L" : "M"}${x(p.h).toFixed(1)},${y(p.gain).toFixed(1)}`).join(" ");
  const ticks = [0, yTop / 2, yTop];
  const best = pts.reduce((a, p) => (p.net > a.net ? p : a), pts[0]);
  return (
    <>
      <div className="chart-legend small">
        <span>
          <i className="lg-dot" /> Added fees after direct costs, solved
        </span>
        <span>
          <i className="lg-dash" /> Between tested amounts, not solved
        </span>
        <span>
          <i className="lg-cost" /> Cost at {money(rate)}/h
        </span>
      </div>
      <svg className="hours-chart" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Extra hours for ${who}: ${pts.map((p) => `+${p.h} h adds ${money(p.gain)}`).join(", ")}`}>
        {ticks.map((t) => (
          <g key={t}>
            <line x1={L} x2={W - R} y1={y(t)} y2={y(t)} className="grid" />
            <text x={L - 8} y={y(t) + 4} textAnchor="end" className="tick">
              {money(t)}
            </text>
          </g>
        ))}
        {[0, ...CHART_HOURS].map((h) => (
          <text key={h} x={x(h)} y={H - 10} textAnchor="middle" className="tick">
            {h ? `+${h} h` : "0"}
          </text>
        ))}
        <line x1={x(0)} y1={y(0)} x2={x(maxH)} y2={y(maxH * rate)} className="cost" />
        <path d={line} className="gain" />
        {pts.map((p) => (
          <circle key={p.h} cx={x(p.h)} cy={y(p.gain)} r={5} className="pt">
            <title>{`+${p.h} h for ${who}: adds ${money(p.gain)}, costs ${money(p.cost)}, net ${money(p.net, { sign: true })}`}</title>
          </circle>
        ))}
      </svg>
      <div className="table-wrap">
        <table className="table dense">
          <thead>
            <tr>
              <th>Extra hours for {who}</th>
              <th className="num">Added</th>
              <th className="num">Extra labor cost</th>
              <th className="num">Net</th>
              <th className="num">Break-even per hour</th>
              <th>What moves</th>
            </tr>
          </thead>
          <tbody>
            {pts.map((p) => (
              <tr key={p.h} className={p === best && p.net > 0 ? "best-row" : ""}>
                <td>+{p.h} h</td>
                <td className="num">{p.ok ? money(p.gain) : "–"}</td>
                <td className="num">{money(p.cost)}</td>
                <td className="num">
                  <span className={p.net > 0.5 ? "delta-up" : p.net < -0.5 ? "delta-down" : "muted"}>{money(p.net, { sign: true })}</span>
                </td>
                <td className="num">{p.breakEven === null ? "–" : `${money(p.breakEven)}/h`}</td>
                <td className="small">{moves(p.row, nameList)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </>
  );
}

function niceCeil(v: number): number {
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  for (const m of [1, 1.5, 2, 2.5, 3, 4, 5, 6, 8, 10]) if (m * p >= v) return m * p;
  return 10 * p;
}
