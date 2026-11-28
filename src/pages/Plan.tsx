import { useMemo, useState, Fragment } from "react";
import { useStore } from "../app/store";
import { buildSelection, planView, activeScenario, totalHours } from "../domain/planInputs";
import { currentRun, runPlan, applyPlan, selectionHash, createScenario, switchScenario, deleteScenario, editPlanEngagement, editPlanEmployee, editPlanSettings } from "../app/planActions";
import { updateEngagement } from "../domain/workflow";
import { EditableNumber, Icon, money, hours, pct, plural, Spinner, Callout, Seg, UsageBar, go } from "../ui/components";
import { STAGE_LABEL, SERVICE_LABEL } from "../domain/labels";
import type { PlanRun, Workspace } from "../domain/types";
import { PricingView } from "./PlanPricing";
import { ScreeningView } from "./PlanScreening";
import { ReserveView } from "./PlanReserve";
import { HiringView } from "./PlanHiring";

const SUB = [
  { id: "", label: "Engagements" },
  { id: "pricing", label: "Pricing" },
  { id: "screening", label: "Screening" },
  { id: "reserve", label: "Capacity reserve" },
  { id: "hiring", label: "Hiring" },
];

export function PlanPage({ route }: { route: string[] }) {
  const sub = route[1] ?? "";
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Plan</h1>
          <p>Decide which work to take on with the qualified time you have. Recommendations need your approval.</p>
        </div>
      </div>
      <nav className="subnav" aria-label="Plan views">
        {SUB.map((s) => (
          <a key={s.id} href={`#/plan${s.id ? `/${s.id}` : ""}`} aria-current={sub === s.id ? "page" : undefined}>
            {s.label}
          </a>
        ))}
      </nav>
      {sub === "" && <EngagementPlan />}
      {sub === "pricing" && <PricingView />}
      {sub === "screening" && <ScreeningView />}
      {sub === "reserve" && <ReserveView />}
      {sub === "hiring" && <HiringView />}
    </div>
  );
}

const KIND_LABEL: Record<string, string> = {
  selected: "Take on",
  committed: "Committed",
  "forced-in": "Required by you",
  "forced-out": "Excluded by you",
  ineligible: "Not eligible",
  "no-qualified-staff": "No qualified staff",
  "not-selected": "Not now",
  invalid: "Invalid",
};

function EngagementPlan() {
  const ws = useStore((s) => s.ws);
  const busy = useStore((s) => !!s.busy.plan);
  const role = useStore((s) => s.role);
  const view = useMemo(() => planView(ws), [ws]);
  const built = useMemo(() => buildSelection(view), [view]);
  const run = currentRun(ws);
  const hash = useMemo(() => selectionHash(ws), [ws]);
  const stale = !!run && run.inputHash !== hash;
  const scenario = activeScenario(ws);
  const isLive = ws.activeScenarioId === "live";
  const [expanded, setExpanded] = useState<string | null>(null);
  const [unapproved, setUnapproved] = useState<Set<string>>(new Set());
  const [showModel, setShowModel] = useState(false);
  const [newName, setNewName] = useState("");
  const [naming, setNaming] = useState(false);

  const outcomeOf = (id: string) => (run && !stale ? run.outcomes.find((o) => o.id === id) : undefined);
  const selected = run && !stale ? run.selectedIds : [];
  const approved = selected.filter((id) => !unapproved.has(id));
  const ov = scenario?.overrides.engagements ?? {};
  const eov = scenario?.overrides.employees ?? {};

  const rows = [...built.candidates].sort((a, b) => {
    const oa = outcomeOf(a.engagement.id);
    const ob = outcomeOf(b.engagement.id);
    const ra = oa ? (oa.selected ? 0 : oa.kind === "not-selected" ? 1 : 2) : 0;
    const rb = ob ? (ob.selected ? 0 : ob.kind === "not-selected" ? 1 : 2) : 0;
    return ra - rb || (b.value ?? 0) - (a.value ?? 0);
  });

  // A person limits the plan if their time is used up, or if adding any prospect left out would need more of it.
  const limitingIds = new Set<string>();
  if (run && !stale) {
    for (const u of run.usage) if (u.binding) limitingIds.add(u.id);
    for (const o of run.outcomes) if (!o.selected && o.kind === "not-selected") for (const x of o.extraHours ?? []) limitingIds.add(x.resourceId);
  }
  const binding = run && !stale ? run.usage.filter((u) => limitingIds.has(u.id)) : [];
  const leftOut = run && !stale ? run.outcomes.filter((o) => o.kind === "not-selected" && o.extraHours?.length) : [];
  const delta = run?.baseline && run.baseline.feasible ? run.objective - run.baseline.objective : null;
  const baselineName = { "first-come": "first come, first served", "highest-value-per-hour": "highest value per hour first", none: "taking no new work" }[view.plan.baseline];

  const edit = (id: string, patch: Parameters<typeof editPlanEngagement>[1]) =>
    editPlanEngagement(id, patch, (w: Workspace) => updateEngagement(w, role, id, patch));

  return (
    <div className="stack-lg">
      {/* Toolbar: scenario and model settings */}
      <div className="card">
        <div className="toolbar">
          <label className="label" htmlFor="scenario">
            Scenario
          </label>
          <select id="scenario" className="input compact" style={{ width: "auto" }} value={ws.activeScenarioId} onChange={(e) => switchScenario(e.target.value)}>
            <option value="live">Live data</option>
            {ws.scenarios.map((s) => (
              <option key={s.id} value={s.id}>
                {s.name}
              </option>
            ))}
          </select>
          {naming ? (
            <form
              className="row"
              onSubmit={(e) => {
                e.preventDefault();
                createScenario(newName);
                setNaming(false);
                setNewName("");
              }}
            >
              <input className="input compact" autoFocus aria-label="Scenario name" placeholder="e.g. Owner takes a week off" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ width: 220 }} />
              <button className="btn sm primary" type="submit">
                Save copy
              </button>
              <button className="btn sm ghost" type="button" onClick={() => setNaming(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button className="btn sm" onClick={() => setNaming(true)}>
              <Icon name="copy" size={16} /> Copy as scenario
            </button>
          )}
          {scenario && (
            <button className="btn sm ghost danger" onClick={() => deleteScenario(scenario.id)}>
              Delete scenario
            </button>
          )}
          <div className="spacer" />
          <span className="label" style={{ marginLeft: 12 }}>Horizon</span>
          <EditableNumber label="Planning horizon in weeks" value={view.plan.horizonWeeks} format={(v) => `${v} weeks`} min={1} max={26} onCommit={(v) => v !== null && editPlanSettings({ horizonWeeks: Math.round(v) })} />
          <span className="label" style={{ marginLeft: 12 }}>Reserve</span>
          <EditableNumber label="Share of productive hours held in reserve" value={view.plan.reserveShare} scale={100} format={(v) => pct(v)} min={0} max={90} onCommit={(v) => v !== null && editPlanSettings({ reserveShare: v })} />
        </div>
        <div className="toolbar" style={{ borderBottom: 0 }}>
          <Seg
            label="Capacity model"
            value={view.plan.capacityMode}
            options={[
              { value: "qualified", label: "By qualification" },
              { value: "pooled", label: "Pooled hours" },
            ]}
            onChange={(v) => editPlanSettings({ capacityMode: v })}
          />
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={view.plan.chargeLabor} onChange={(e) => editPlanSettings({ chargeLabor: e.target.checked })} />
            Subtract loaded labor cost
          </label>
          <label className="row small" style={{ gap: 6 }}>
            Compare with
            <select className="input compact" style={{ width: "auto" }} value={view.plan.baseline} onChange={(e) => editPlanSettings({ baseline: e.target.value as typeof view.plan.baseline })}>
              <option value="first-come">First come, first served</option>
              <option value="highest-value-per-hour">Highest value per hour first</option>
              <option value="none">No new work</option>
            </select>
          </label>
          <div className="spacer" />
          <button className="btn primary" onClick={() => runPlan()} disabled={busy || built.candidates.length === 0} aria-busy={busy}>
            {busy ? <Spinner /> : <Icon name="play" size={16} />}
            {busy ? "Solving" : run && !stale ? "Run again" : "Run plan"}
          </button>
        </div>
        {!isLive && (
          <div style={{ padding: "0 12px 12px" }}>
            <Callout kind="accent">You are editing a scenario copy. Changes here never touch live client data. Underlined values differ from live data.</Callout>
          </div>
        )}
        {view.plan.capacityMode === "pooled" && (
          <div style={{ padding: "0 12px 12px" }}>
            <Callout kind="warning">Pooled hours treat everyone as interchangeable, so owner-only work can look like it fits when it does not. Use it only as a rough check.</Callout>
          </div>
        )}
      </div>

      {/* Result summary */}
      <RunStatus run={run} stale={stale} busy={busy} />
      {run && !stale && run.status === "optimal" && (
        <div className="card card-pad">
          <div className="summary-row">
            <div className="metric">
              <div className="v">{money(run.objective)}</div>
              <div className="l">Expected contribution from {plural(run.selectedIds.length, "selected prospect")}</div>
            </div>
            {delta !== null && (
              <div className="metric">
                <div className={`v ${delta > 0 ? "delta-up" : delta < 0 ? "delta-down" : ""}`}>{money(delta, { sign: true })}</div>
                <div className="l">vs {baselineName} ({money(run.baseline!.objective)})</div>
              </div>
            )}
            <div style={{ flex: 1, minWidth: 260 }}>
              <div className="label" style={{ marginBottom: 4 }}>
                What limits the plan
              </div>
              <p className="small">
                {binding.length
                  ? `${binding.map((b) => `${b.name}'s time (${hours(b.used)} of ${hours(b.capacity)} used)`).join(" and ")}. ${leftOut.length ? `Adding ${nameOf(ws, leftOut[0].id)} would need ${leftOut[0].extraHours!.map((x) => `${hours(x.hours)} more from ${run!.usage.find((u) => u.id === x.resourceId)?.name.split(" ")[0]}`).join(" and ")}.` : ""} Others have spare hours, so more of their kind of time would not change this plan.`
                  : "Nothing. Every eligible prospect that adds contribution fits in the time available."}
              </p>
            </div>
          </div>
          {run.alternative && (
            <p className="small muted" style={{ marginTop: 12 }}>
              Another combination earns the same contribution. This plan uses fewer hours; the alternative is: {run.alternative.map((id) => nameOf(ws, id)).join(", ") || "no new work"}.
            </p>
          )}
        </div>
      )}
      {run && !stale && run.status === "infeasible" && <Callout kind="danger">{run.message} Free up time, move a deadline, or remove a required engagement, then run again.</Callout>}

      <div className="grid-main-side">
        {/* Candidate table */}
        <div className="card">
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <span className="sr-only">Approve</span>
                  </th>
                  <th>Prospect</th>
                  <th>Recommendation</th>
                  <th className="num">Fee</th>
                  <th className="num">Chance</th>
                  <th className="num">Expected contribution</th>
                  <th className="num">Hours</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={7}>
                      <div className="empty">
                        <h3>No prospects to evaluate</h3>
                        <p>Add a prospect on the Clients page to see whether it fits.</p>
                      </div>
                    </td>
                  </tr>
                )}
                {rows.map((c) => {
                  const e = c.engagement;
                  const o = outcomeOf(e.id);
                  const isSel = !!o?.selected;
                  const open = expanded === e.id;
                  const total = totalHours(c.hours);
                  return (
                    <Fragment key={e.id}>
                      <tr className="clickable" aria-expanded={open} onClick={() => setExpanded(open ? null : e.id)} style={{ opacity: run && stale ? 0.95 : 1 }}>
                        <td onClick={(ev) => ev.stopPropagation()}>
                          {isSel && isLive && (
                            <input
                              type="checkbox"
                              aria-label={`Approve ${c.clientName}`}
                              checked={!unapproved.has(e.id)}
                              onChange={(ev) => {
                                const n = new Set(unapproved);
                                if (ev.target.checked) n.delete(e.id);
                                else n.add(e.id);
                                setUnapproved(n);
                              }}
                            />
                          )}
                        </td>
                        <td>
                          <div className="primary-cell">{c.clientName}</div>
                          <div className="sub">
                            {e.name} · {SERVICE_LABEL[e.serviceType]}
                            {e.offerGroup ? " · offer option" : ""}
                          </div>
                        </td>
                        <td>
                          {o ? (
                            <span className={`status ${isSel ? "s-ready" : o.kind === "not-selected" ? "s-muted" : "s-risk"}`}>{KIND_LABEL[o.kind] ?? o.kind}</span>
                          ) : (
                            <span className="muted small">{run ? "Run again to update" : "–"}</span>
                          )}
                        </td>
                        <td className="num">
                          <EditableNumber label={`Fee for ${c.clientName}`} value={e.fee} format={(v) => money(v)} onCommit={(v) => edit(e.id, { fee: v === null ? null : Math.round(v) })} overridden={!!ov[e.id]?.fee} />
                        </td>
                        <td className="num">
                          <EditableNumber label={`Chance ${c.clientName} signs`} value={e.probability} scale={100} max={100} allowEmpty format={(v) => (v === null ? "Assume 100%" : pct(v))} onCommit={(v) => edit(e.id, { probability: v })} overridden={ov[e.id]?.probability !== undefined} />
                        </td>
                        <td className="num">{money(c.value)}</td>
                        <td className="num">
                          <EditableNumber label={`Estimated hours for ${c.clientName}`} value={total} format={(v) => hours(v)} min={0.25} onCommit={(v) => v !== null && edit(e.id, { effortOverrideMinutes: Math.round(v * 60) })} overridden={ov[e.id]?.effortOverrideMinutes !== undefined} />
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td />
                          <td colSpan={6} style={{ background: "var(--surface-2)" }}>
                            <CandidateDetail ws={view} id={e.id} hoursBySkill={c.hours} run={run && !stale ? run : null} onForce={(d) => edit(e.id, { decision: d })} decision={e.decision} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {built.excluded.length > 0 && (
                  <tr className="group-row">
                    <td colSpan={7}>Needs information before it can be evaluated</td>
                  </tr>
                )}
                {built.excluded.map((c) => (
                  <tr key={c.engagement.id}>
                    <td />
                    <td>
                      <div className="primary-cell">{c.clientName}</div>
                      <div className="sub">{c.engagement.name}</div>
                    </td>
                    <td>
                      <span className="status s-muted">Missing {c.missing.join(" and ")}</span>
                    </td>
                    <td className="num">
                      <EditableNumber label={`Fee for ${c.clientName}`} value={c.engagement.fee} format={(v) => (v === null ? "Add fee" : money(v))} onCommit={(v) => edit(c.engagement.id, { fee: v === null ? null : Math.round(v) })} />
                    </td>
                    <td className="num muted">–</td>
                    <td className="num muted">Unknown</td>
                    <td className="num">{hours(totalHours(c.hours))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="drawer-foot" style={{ justifyContent: "space-between", flexWrap: "wrap" }}>
            <span className="small muted">
              {plural(built.commitments.length, "active engagement")} are protected and planned first. Expected contribution = chance × (fee − direct costs){view.plan.chargeLabor ? " − loaded labor" : ""}. Hours are reserved in full.
            </span>
            {isLive && run && !stale && run.status === "optimal" && role.kind === "manager" && (
              <button className="btn primary" disabled={approved.length === 0} onClick={() => applyPlan(approved)}>
                <Icon name="check" size={16} /> Move {plural(approved.length, "approved prospect")} to proposal
              </button>
            )}
            {!isLive && run && !stale && <span className="small muted">Scenarios are for comparison. Switch to live data to apply a plan.</span>}
          </div>
        </div>

        {/* Capacity side panel */}
        <div className="stack-lg">
          <div className="card card-pad">
            <div className="section-title">
              <h2>Capacity in this horizon</h2>
            </div>
            <div className="stack" style={{ gap: 14 }}>
              {built.capacity.map((cl) => {
                const emp = view.employees.find((e) => e.id === cl.employeeId)!;
                const u = run && !stale ? run.usage.find((x) => x.id === cl.employeeId) : undefined;
                return (
                  <div key={cl.employeeId} className="stack" style={{ gap: 4 }}>
                    <div className="row">
                      <strong style={{ fontSize: 14 }}>{cl.name}</strong>
                      <span className="spacer" />
                      <span className="small num">{u ? `${hours(u.used)} of ${hours(cl.netHours)}` : `${hours(cl.netHours)} available`}</span>
                    </div>
                    {u && view.plan.capacityMode === "qualified" && <UsageBar committed={u.committedUse} planned={u.used - u.committedUse} capacity={u.capacity} label={`${cl.name}: ${hours(u.committedUse)} committed, ${hours(u.used - u.committedUse)} new, of ${hours(u.capacity)}`} />}
                    <div className="row small muted" style={{ gap: 4, flexWrap: "wrap" }}>
                      <EditableNumber label={`${cl.name} weekly hours`} value={emp.weeklyHours} format={(v) => `${v} h/week`} max={80} onCommit={(v) => v !== null && editPlanEmployee(emp.id, { weeklyHours: v })} overridden={eov[emp.id]?.weeklyHours !== undefined} />
                      <span>·</span>
                      <EditableNumber label={`${cl.name} share of time on client work`} value={emp.productiveShare} scale={100} max={100} format={(v) => `${pct(v)} client work`} onCommit={(v) => v !== null && editPlanEmployee(emp.id, { productiveShare: v })} overridden={eov[emp.id]?.productiveShare !== undefined} />
                      {limitingIds.has(cl.employeeId) && <span className="tag warning">Limits the plan</span>}
                    </div>
                  </div>
                );
              })}
            </div>
            {view.plan.capacityMode === "qualified" && run && !stale && (
              <div className="row small muted" style={{ marginTop: 14, gap: 12 }}>
                <span className="row" style={{ gap: 4 }}>
                  <span style={{ width: 10, height: 8, background: "var(--text-3)", opacity: 0.55, borderRadius: 2 }} /> Committed
                </span>
                <span className="row" style={{ gap: 4 }}>
                  <span style={{ width: 10, height: 8, background: "var(--accent)", borderRadius: 2 }} /> New in plan
                </span>
              </div>
            )}
            <details style={{ marginTop: 14 }}>
              <summary className="small" style={{ cursor: "pointer" }}>
                How capacity is calculated
              </summary>
              <p className="small muted" style={{ marginTop: 8 }}>
                Weekly hours × {view.plan.horizonWeeks} weeks, minus time off, times the share spent on client work, minus the {pct(view.plan.reserveShare)} reserve. Existing commitments are then placed on qualified people inside the model, so nothing is subtracted twice.
              </p>
              <table className="table" style={{ marginTop: 8 }}>
                <thead>
                  <tr>
                    <th>Person</th>
                    <th className="num">Paid</th>
                    <th className="num">Client work</th>
                    <th className="num">Net</th>
                  </tr>
                </thead>
                <tbody>
                  {built.capacity.map((c) => (
                    <tr key={c.employeeId}>
                      <td>{c.name.split(" ")[0]}</td>
                      <td className="num">{hours(c.paidHours, 0)}</td>
                      <td className="num">{hours(c.productiveHours, 0)}</td>
                      <td className="num">{hours(c.netHours, 0)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </details>
          </div>
          <ScenarioCompare />
          <div className="card card-pad">
            <button className="btn ghost" style={{ padding: 0 }} onClick={() => setShowModel((s) => !s)} aria-expanded={showModel}>
              <Icon name={showModel ? "down" : "chevron"} size={16} /> How the model works
            </button>
            {showModel && <ModelExplainer />}
          </div>
        </div>
      </div>
    </div>
  );
}

function nameOf(ws: Workspace, id: string) {
  const e = ws.engagements.find((x) => x.id === id);
  const c = ws.clients.find((x) => x.id === e?.clientId);
  return c ? `${c.name}${e && e.offerGroup ? ` (${e.name})` : ""}` : id;
}

function RunStatus({ run, stale, busy }: { run: PlanRun | null; stale: boolean; busy: boolean }) {
  if (busy) return <Callout kind="accent">Solving. The interface stays usable while the optimizer runs.</Callout>;
  if (!run) return <Callout>No plan yet for these inputs. Run the plan to get a recommendation.</Callout>;
  if (stale)
    return (
      <Callout kind="warning">
        Inputs changed since the last run at {run.at.slice(11, 16)}. The recommendation below is hidden until you run the plan again.
      </Callout>
    );
  return (
    <p className="small muted" role="status">
      Current. {run.status === "optimal" ? "Proven optimal" : run.status} at {run.at.slice(11, 16)} · {run.solves} solver runs · {run.millis} ms · {run.mode === "qualified" ? "qualification-aware" : "pooled hours"} model.
    </p>
  );
}

function CandidateDetail({ ws, id, hoursBySkill, run, onForce, decision }: { ws: Workspace; id: string; hoursBySkill: Record<string, number>; run: PlanRun | null; onForce: (d: "auto" | "force-in" | "force-out") => void; decision: string }) {
  const o = run?.outcomes.find((x) => x.id === id);
  const skillName = (s: string) => ws.skills.find((k) => k.id === s)?.name ?? (s === "any" ? "Any staff" : s);
  const e = ws.engagements.find((x) => x.id === id)!;
  const c = ws.clients.find((x) => x.id === e.clientId);
  return (
    <div className="stack" style={{ padding: "4px 0", gap: 10 }}>
      {o && <p>{o.reason}</p>}
      {o && !o.selected && o.extraHours && o.extraHours.length > 0 && (
        <p className="small">
          To add it without dropping anything selected, you would need about{" "}
          {o.extraHours.map((x) => `${hours(x.hours)} more from ${ws.employees.find((k) => k.id === x.resourceId)?.name ?? "the team"}`).join(" and ")}. One way to get there; other mixes may work.
        </p>
      )}
      {e.eligibility === "ineligible" && <p className="small">Screening note: {e.eligibilityNote || "Marked not eligible."}</p>}
      <div className="row wrap small" style={{ gap: 6 }}>
        <span className="muted">Hours by skill:</span>
        {Object.entries(hoursBySkill).map(([s, h]) => (
          <span key={s} className="tag">
            {skillName(s)} {hours(h)}
          </span>
        ))}
      </div>
      <div className="row wrap" style={{ gap: 8 }}>
        <Seg
          label="Your decision"
          value={decision as "auto" | "force-in" | "force-out"}
          options={[
            { value: "auto", label: "Let the plan decide" },
            { value: "force-in", label: "Require" },
            { value: "force-out", label: "Exclude" },
          ]}
          onChange={onForce}
        />
        <button className="btn sm ghost" onClick={() => go(`clients/${id}`)}>
          Open {c?.name} <Icon name="arrow" size={14} />
        </button>
      </div>
      <p className="hint">Stage: {STAGE_LABEL[e.stage]}. Requiring or excluding changes the plan only after you run it again.</p>
    </div>
  );
}

function ScenarioCompare() {
  const ws = useStore((s) => s.ws);
  const rows = [{ id: "live", name: "Live data", run: ws.liveRun }, ...ws.scenarios.map((s) => ({ id: s.id, name: s.name, run: s.lastRun }))];
  if (ws.scenarios.length === 0)
    return (
      <div className="card card-pad">
        <div className="section-title">
          <h2>Compare scenarios</h2>
        </div>
        <p className="small muted">Copy the live data as a scenario to test a change, such as fewer owner hours or a higher fee, without touching real work.</p>
      </div>
    );
  return (
    <div className="card">
      <div className="card-pad" style={{ paddingBottom: 8 }}>
        <h2 style={{ fontSize: 15.5 }}>Compare scenarios</h2>
        <p className="hint">Same model, same constraints. Each figure comes from that scenario's last run.</p>
      </div>
      <table className="table">
        <thead>
          <tr>
            <th>Scenario</th>
            <th className="num">Contribution</th>
            <th className="num">Selected</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.id} aria-selected={ws.activeScenarioId === r.id} className="clickable" onClick={() => switchScenario(r.id)}>
              <td>{r.name}</td>
              <td className="num">{r.run && r.run.status === "optimal" ? money(r.run.objective) : <span className="muted">Not run</span>}</td>
              <td className="num">{r.run && r.run.status === "optimal" ? r.run.selectedIds.length : "–"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ModelExplainer() {
  return (
    <div className="stack small" style={{ marginTop: 10, gap: 10 }}>
      <p>
        <strong>Goal.</strong> Maximize the expected contribution of the new work you take on.
      </p>
      <p>
        <strong>Decisions.</strong> For each prospect, take it on or not (yes or no, no partial engagements). For each skill an engagement needs, how many hours each qualified person covers.
      </p>
      <p>
        <strong>Limits.</strong> Nobody works more than their net hours. Work that needs a skill goes only to people who have it. Active engagements are always included. At most one option per offer group. Your Require and Exclude choices are respected.
      </p>
      <p>
        <strong>Method.</strong> A mixed-integer program solved exactly with the HiGHS solver. Ties go to the plan that uses fewer hours. Each recommendation is explained by re-solving with that prospect flipped.
      </p>
      <p className="muted">
        Limits of the model: hours are totals for the horizon, so day-by-day timing is checked separately on the Work page. Chance of signing scales expected value, but hours are reserved in full to protect commitments.
      </p>
      <a href="#/settings/model">Full formulation and validation</a>
    </div>
  );
}
