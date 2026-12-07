import { useEffect, useState } from "react";
import type { PlanRun } from "../domain/types";
import type { BuiltSelection } from "../domain/planInputs";
import type { WhatIfReport, WhatIfRow } from "../models/whatIf";
import { bottleneckPeople, standardAdjustments } from "../models/whatIf";
import { runWhatIf } from "../app/solverClient";
import { money, Spinner } from "../ui/components";

/**
 * Both simple rules and a set of one-change tests, each solved again from scratch.
 * Results live only on this screen: nothing here changes data.
 */
export function WhatIfPanel({ run, built, hash, employees }: { run: PlanRun; built: BuiltSelection; hash: string; employees: { id: string; name: string }[] }) {
  const [state, setState] = useState<{ hash: string; report: WhatIfReport | null; error: string | null }>({ hash: "", report: null, error: null });
  const busy = state.hash !== hash;

  useEffect(() => {
    let live = true;
    const people = bottleneckPeople(run.usage).map((id) => ({ id, name: (employees.find((e) => e.id === id)?.name ?? id).split(" ")[0] }));
    runWhatIf(built.input, standardAdjustments(people))
      .then((report) => live && setState({ hash, report, error: null }))
      .catch((e: Error) => live && setState({ hash, report: null, error: e.message }));
    return () => {
      live = false;
    };
    // The hash covers every input that matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hash]);

  const names = new Map([...built.candidates, ...built.commitments].map((c) => [c.engagement.id, c.clientName]));
  const nameList = (ids: string[]) => ids.map((id) => names.get(id) ?? id).join(", ");
  const report = busy ? null : state.report;

  return (
    <div className="whatif">
      <div className="card">
        <div className="card-pad" style={{ paddingBottom: 8 }}>
          <h2 style={{ fontSize: 15.5 }}>Compared with simple rules</h2>
          <p className="small muted">Same hours, skills and rules for all three.</p>
        </div>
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
              <tr>
                <td>
                  <strong>Recommended</strong>
                </td>
                <td className="num">{run.selectedIds.length}</td>
                <td className="num">{money(run.objective)}</td>
                <td className="num muted">–</td>
              </tr>
              {(["first-come", "highest-value-per-hour"] as const).map((p) => {
                const b = report?.baselines.find((x) => x.policy === p);
                return (
                  <tr key={p}>
                    <td>{p === "first-come" ? "First come, first served" : "Highest value per hour first"}</td>
                    <td className="num">{b ? (b.feasible ? b.selectedIds.length : "–") : <Spinner size={14} />}</td>
                    <td className="num">{b ? (b.objective === null ? "Does not fit" : money(b.objective)) : ""}</td>
                    <td className="num">{b && b.objective !== null ? <span className={b.objective < run.objective - 0.5 ? "delta-down" : ""}>{money(b.objective - run.objective, { sign: true })}</span> : ""}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="card-pad" style={{ paddingBottom: 8 }}>
          <h2 style={{ fontSize: 15.5 }}>If things change</h2>
          <p className="small muted">Each line is solved again. Extra hours go to the months that person is full.</p>
        </div>
        {state.error && !busy && <p className="small card-pad" style={{ color: "var(--danger)" }}>Could not run: {state.error}</p>}
        <div className="table-wrap">
          <table className="table dense" aria-busy={busy}>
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
              {busy && (
                <tr>
                  <td colSpan={5}>
                    <span className="row small muted" style={{ gap: 8 }}>
                      <Spinner size={14} /> Testing changes
                    </span>
                  </td>
                </tr>
              )}
              {report?.rows.map((r) => (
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
                            {money(r.costOfHours)}
                            <div className="sub">net {money(r.delta! - r.costOfHours, { sign: true })}</div>
                          </>
                        ) : (
                          <span className="muted">–</span>
                        )}
                      </td>
                    </>
                  )}
                  <td className="small">{moves(r, nameList)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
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
