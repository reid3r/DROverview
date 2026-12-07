import { useMemo, useState, Fragment } from "react";
import { useStore } from "../app/store";
import { buildSelection, planView, activeScenario, totalHours, resourcePerson, resourceMonth, engagementTiming, hoursByMonth, HORIZON_CHOICES, type BuiltSelection } from "../domain/planInputs";
import { currentRun, runPlan, applyPlan, selectionHash, createScenario, switchScenario, deleteScenario, editPlanEngagement, editPlanEmployee, editPlanSettings } from "../app/planActions";
import { updateEngagement } from "../domain/workflow";
import { EditableNumber, Icon, money, hours, pct, plural, Spinner, Callout, Seg, UsageBar, go } from "../ui/components";
import type { PlanRun, Workspace } from "../domain/types";
import { PricingView } from "./PlanPricing";
import { HiringView } from "./PlanHiring";
import { RiskView } from "./PlanRisk";
import { WhatIfPanel } from "./PlanWhatIf";
import { exportPlan } from "../app/exportPlan";

const SUB = [
  { id: "", label: "Which prospects" },
  { id: "pricing", label: "Pricing" },
  { id: "hiring", label: "Hiring" },
  { id: "risk", label: "Risk" },
];

export function PlanPage({ route }: { route: string[] }) {
  const sub = route[1] ?? "";
  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Plan</h1>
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
      {sub === "hiring" && <HiringView />}
      {sub === "risk" && <RiskView />}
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
  // Group the person-month resources that limit the plan by person: "Marcus in Feb, Mar, Apr".
  const monthShort = (key: string) => built.months.find((m) => m.key === key)?.short ?? key;
  const limitsByPerson = new Map<string, string[]>();
  for (const u of binding) {
    const p = resourcePerson(u.id);
    limitsByPerson.set(p, [...(limitsByPerson.get(p) ?? []), monthShort(resourceMonth(u.id))]);
  }
  const personName = (id: string) => (id === "pool" ? "The team" : (view.employees.find((e) => e.id === id)?.name ?? id));
  const limitText = [...limitsByPerson].map(([p, ms]) => `${personName(p).split(" ")[0]} in ${ms.join(", ")}`).join("; ");
  const [hovered, setHovered] = useState<string | null>(null);
  const hoverInfo = hovered ? built.candidates.find((c) => c.engagement.id === hovered) : undefined;
  const hoverStart = hovered ? outcomeOf(hovered)?.start : null;
  const hoverMonths = hoverInfo ? monthHoursFor(built, hoverInfo.engagement.id, hoverStart ?? null) : null;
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
            Data
          </label>
          <select id="scenario" className="input compact" style={{ width: "auto" }} value={ws.activeScenarioId} onChange={(e) => switchScenario(e.target.value)}>
            <option value="live">Current data</option>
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
              <input className="input compact" autoFocus aria-label="Scenario name" placeholder="Name, e.g. Priya on leave" value={newName} onChange={(e) => setNewName(e.target.value)} style={{ width: 220 }} />
              <button className="btn sm primary" type="submit">
                Save copy
              </button>
              <button className="btn sm ghost" type="button" onClick={() => setNaming(false)}>
                Cancel
              </button>
            </form>
          ) : (
            <button className="btn sm" onClick={() => setNaming(true)}>
              <Icon name="copy" size={16} /> New what-if
            </button>
          )}
          {scenario && (
            <button className="btn sm ghost danger" onClick={() => deleteScenario(scenario.id)}>
              Delete what-if
            </button>
          )}
          <div className="spacer" />
          <span className="label" style={{ marginLeft: 12 }}>Planning period</span>
          <Seg
            label="Planning period"
            value={String(view.plan.horizonMonths) as "6" | "12"}
            options={HORIZON_CHOICES.map((n) => ({ value: String(n) as "6" | "12", label: `${n} months` }))}
            onChange={(v) => editPlanSettings({ horizonMonths: Number(v) })}
          />
          <span className="label" style={{ marginLeft: 12 }}>Time held back</span>
          <EditableNumber label="Share of productive hours held in reserve" value={view.plan.reserveShare} scale={100} format={(v) => pct(v)} min={0} max={90} onCommit={(v) => v !== null && editPlanSettings({ reserveShare: v })} />
        </div>
        <div className="toolbar" style={{ borderBottom: 0 }}>
          <Seg
            label="Capacity model"
            value={view.plan.capacityMode}
            options={[
              { value: "qualified", label: "By each person's skills" },
              { value: "pooled", label: "All hours together" },
            ]}
            onChange={(v) => editPlanSettings({ capacityMode: v })}
          />
          <label className="row small" style={{ gap: 6 }}>
            <input type="checkbox" checked={view.plan.chargeLabor} onChange={(e) => editPlanSettings({ chargeLabor: e.target.checked })} />
            Subtract salary cost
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
            {busy ? "Working" : run && !stale ? "Update recommendation" : "Get recommendation"}
          </button>
        </div>
        {!isLive && (
          <div style={{ padding: "0 12px 12px" }}>
            <Callout kind="accent">What-if: changes here do not affect current data.</Callout>
          </div>
        )}
        {view.plan.capacityMode === "pooled" && (
          <div style={{ padding: "0 12px 12px" }}>
            <Callout kind="warning">"All hours together" ignores who can do what. Use only as a rough check.</Callout>
          </div>
        )}
      </div>

      {/* Result summary */}
      <RunStatus run={run} stale={stale} busy={busy} />
      {run && !stale && run.status === "optimal" && (
        <div className="card card-pad stack">
          <div className="row wrap" style={{ alignItems: "flex-start" }}>
            <p className="answer" style={{ flex: 1, minWidth: 260 }}>{answerSentence(run, built, limitText)}</p>
            <button className="btn" onClick={() => exportPlan(run, built)}>
              Export for Excel
            </button>
          </div>
          <div className="summary-row">
            <div className="metric">
              <div className="v">{money(run.objective)}</div>
              <div className="l">Fees after direct costs, {plural(run.selectedIds.length, "recommended prospect")}</div>
            </div>
            {delta !== null && (
              <div className="metric">
                <div className={`v ${delta > 0 ? "delta-up" : delta < 0 ? "delta-down" : ""}`}>{money(delta, { sign: true })}</div>
                <div className="l">vs {baselineName} ({money(run.baseline!.objective)})</div>
              </div>
            )}
            <div className="metric">
              <div className="v">{limitsByPerson.size ? [...limitsByPerson.keys()].map((p) => personName(p).split(" ")[0]).join(" + ") : "None"}</div>
              <div className="l">{limitsByPerson.size ? `Fully booked: ${limitText}` : "Nothing limits it"}</div>
            </div>
          </div>
        </div>
      )}
      {run && !stale && run.status === "optimal" &&
        built.candidates
          .filter((c) => c.engagement.intakeReview?.status === "submitted" && c.engagement.intakeReview.recommendation === "decline" && outcomeOf(c.engagement.id)?.selected)
          .map((c) => {
            const d = outcomeOf(c.engagement.id)?.flipDelta;
            return (
              <Callout key={c.engagement.id} kind="warning">
                <span className="row wrap" style={{ gap: 10 }}>
                  <span style={{ flex: 1, minWidth: 240 }}>
                    Staff recommend declining <strong>{c.clientName}</strong>. It is in the plan because it fits{d !== null && d !== undefined ? ` and adds ${money(-d)}. Without it: ${money(run.objective + d)}.` : "."} Your call.
                  </span>
                  {isLive && role.kind === "manager" && (
                    <button className="btn sm" onClick={() => edit(c.engagement.id, { decision: "force-out" })}>
                      Leave out
                    </button>
                  )}
                </span>
              </Callout>
            );
          })}
      {run && !stale && run.status === "infeasible" && <Callout kind="danger">{run.message}</Callout>}

      <MonthlyHours built={built} run={run && !stale && run.status === "optimal" ? run : null} highlight={hoverMonths} highlightName={hoverInfo?.clientName ?? null} reserve={view.plan.reserveShare} />

      <div className="grid-main-side">
        {/* Candidate table */}
        <div className="card">
          <div className="table-wrap">
            <table className="table dense">
              <thead>
                <tr>
                  <th style={{ width: 36 }}>
                    <span className="sr-only">Approve</span>
                  </th>
                  <th>Prospect</th>
                  <th>Recommendation</th>
                  <th className="num">Fee</th>
                  <th className="num">Hours</th>
                </tr>
              </thead>
              <tbody>
                {rows.length === 0 && (
                  <tr>
                    <td colSpan={5}>
                      <div className="empty">
                        <h3>No prospects to evaluate</h3>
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
                      <tr className="clickable" aria-expanded={open} onClick={() => setExpanded(open ? null : e.id)} onMouseEnter={() => setHovered(e.id)} onMouseLeave={() => setHovered(null)} onFocus={() => setHovered(e.id)} onBlur={() => setHovered(null)} tabIndex={0} onKeyDown={(ev) => { if (ev.key === "Enter") setExpanded(open ? null : e.id); }}>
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
                          <div className="sub">{e.name}</div>
                        </td>
                        <td>
                          {o ? (
                            <span className={`status ${isSel ? "s-ready" : o.kind === "not-selected" ? "s-muted" : "s-risk"}`}>{KIND_LABEL[o.kind] ?? o.kind}</span>
                          ) : (
                            <span className="muted small">–</span>
                          )}
                          {o && isSel && <div className="sub">{o.start ? `Starts ${o.start.split(" ")[0]}` : (c.timing?.label ?? "")}</div>}
                          {e.intakeReview?.status === "submitted" && e.intakeReview.recommendation !== "take-on" && (
                            <div className="sub" style={{ color: "var(--danger)" }}>Staff say {e.intakeReview.recommendation === "decline" ? "decline" : "get more info"}</div>
                          )}
                        </td>
                        <td className="num">
                          <EditableNumber label={`Fee for ${c.clientName}`} value={e.fee} format={(v) => money(v)} onCommit={(v) => edit(e.id, { fee: v === null ? null : Math.round(v) })} overridden={!!ov[e.id]?.fee} />
                        </td>
                        <td className="num">
                          <EditableNumber label={`Estimated hours for ${c.clientName}`} value={total} format={(v) => hours(v)} min={0.25} onCommit={(v) => v !== null && edit(e.id, { effortOverrideMinutes: Math.round(v * 60) })} overridden={ov[e.id]?.effortOverrideMinutes !== undefined} />
                        </td>
                      </tr>
                      {open && (
                        <tr>
                          <td />
                          <td colSpan={4} style={{ background: "var(--surface-2)" }}>
                            <CandidateDetail ws={view} id={e.id} hoursBySkill={c.hours} run={run && !stale ? run : null} onForce={(d) => edit(e.id, { decision: d })} decision={e.decision} timing={c.timing?.label ?? ""} />
                          </td>
                        </tr>
                      )}
                    </Fragment>
                  );
                })}
                {built.excluded.length > 0 && (
                  <tr className="group-row">
                    <td colSpan={5}>Needs information before it can be evaluated</td>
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
                    <td className="num">{hours(totalHours(c.hours))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <div className="drawer-foot" style={{ justifyContent: "flex-end", flexWrap: "wrap" }}>
            {isLive && run && !stale && run.status === "optimal" && role.kind === "manager" && (
              <button className="btn primary" disabled={approved.length === 0} onClick={() => applyPlan(approved)}>
                <Icon name="check" size={16} /> Send proposals to {plural(approved.length, "prospect")}
              </button>
            )}
          </div>
        </div>

        {/* Capacity side panel */}
        <div className="stack-lg">
          <div className="card card-pad">
            <div className="section-title">
              <h2>Team hours available</h2>
            </div>
            <div className="stack" style={{ gap: 14 }}>
              {built.capacity.map((cl) => {
                const emp = view.employees.find((e) => e.id === cl.employeeId)!;
                const u = run && !stale ? sumUsage(run.usage.filter((x) => resourcePerson(x.id) === cl.employeeId)) : undefined;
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
                      {limitsByPerson.has(cl.employeeId) && <span className="tag warning">Full in {limitsByPerson.get(cl.employeeId)!.join(", ")}</span>}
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
          </div>
          <ScenarioCompare />
          <div className="card card-pad">
            <button className="btn ghost" style={{ padding: 0 }} onClick={() => setShowModel((s) => !s)} aria-expanded={showModel}>
              <Icon name={showModel ? "down" : "chevron"} size={16} /> How the recommendation works
            </button>
            {showModel && <ModelExplainer />}
          </div>
        </div>
      </div>
      {run && !stale && run.status === "optimal" && view.plan.capacityMode === "qualified" && !view.plan.chargeLabor && (
        <WhatIfPanel run={run} built={built} hash={hash} employees={view.employees} extraHourCost={view.plan.extraHourCost} onExtraHourCost={(v) => editPlanSettings({ extraHourCost: v })} />
      )}
    </div>
  );
}


function RunStatus({ run, stale, busy }: { run: PlanRun | null; stale: boolean; busy: boolean }) {
  if (busy) return <Callout kind="accent">Working out the best combination.</Callout>;
  if (!run) return <Callout>Click Get recommendation to see which prospects fit your team's time.</Callout>;
  if (stale)
    return (
      <Callout kind="warning">Something changed. Click Update recommendation.</Callout>
    );
  return (
    <p className="small muted" role="status">
      {run.status === "optimal" ? "Best combination found" : run.status} · {run.at.slice(11, 16)}
    </p>
  );
}

function CandidateDetail({ ws, id, hoursBySkill, run, onForce, decision, timing }: { ws: Workspace; id: string; hoursBySkill: Record<string, number>; run: PlanRun | null; onForce: (d: "auto" | "force-in" | "force-out") => void; decision: string; timing: string }) {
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
          {o.extraHours.map((x) => `${hours(x.hours)} more from ${ws.employees.find((k) => k.id === resourcePerson(x.resourceId))?.name ?? "the team"} in ${run?.usage.find((u) => u.id === x.resourceId)?.name.split(" · ")[1] ?? resourceMonth(x.resourceId)}`).join(" and ")}. One way to get there; other mixes may work.
        </p>
      )}
      <p className="small muted">When the work happens: {o?.start ? `starts ${o.start}, then runs about three months` : timing.toLowerCase()}.</p>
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
          <h2>What-ifs</h2>
        </div>
        <p className="small muted">Use "New what-if" to test changes, like someone on leave, without changing current data.</p>
      </div>
    );
  return (
    <div className="card">
      <div className="card-pad" style={{ paddingBottom: 8 }}>
        <h2 style={{ fontSize: 15.5 }}>What-ifs</h2>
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
      <p>It checks every combination of prospects and picks the one worth the most that your team can actually do.</p>
      <ul style={{ margin: 0, paddingLeft: 18 }}>
        <li>Current clients, and returning clients in tax season, always come first.</li>
        <li>It plans month by month for the next year, so tax season counts as busy and summer as free.</li>
        <li>Nobody is booked past their available hours in any month, after holding back time for urgent work.</li>
        <li>Strategy work can start next month or wait until May, after the April deadline.</li>
        <li>Work only goes to people with the right skills, and every deliverable keeps time for your approval.</li>
        <li>Each prospect counts as its fee minus direct costs.</li>
      </ul>
      <a href="#/settings/model">Technical details</a>
    </div>
  );
}

type Usage = PlanRun["usage"][number];

function sumUsage(us: Usage[]): Usage | undefined {
  if (!us.length) return undefined;
  const t = us.reduce((a, u) => ({ ...a, capacity: a.capacity + u.capacity, used: a.used + u.used, committedUse: a.committedUse + u.committedUse, slack: a.slack + u.slack, binding: a.binding || u.binding }), { ...us[0], capacity: 0, used: 0, committedUse: 0, slack: 0, binding: false });
  return t;
}

/** One prospect's hours per horizon month, at its chosen (or default) start. */
function monthHoursFor(built: BuiltSelection, id: string, startLabel: string | null): number[] {
  const c = built.candidates.find((x) => x.engagement.id === id);
  if (!c) return [];
  if (!startLabel) return c.monthHours;
  const idx = built.months.findIndex((m) => m.label === startLabel);
  // Timing helpers need a workspace only for "today"; the candidate's own timing already matches the default start.
  if (idx < 0) return c.monthHours;
  const t = engagementTiming({ today: built.months[0].start } as Workspace, c.engagement, built.months, idx);
  return hoursByMonth(c.hours, t).map((h) => totalHours(h));
}

function answerSentence(run: PlanRun, built: BuiltSelection, limitText: string): string {
  const n = run.selectedIds.length;
  // Offer variants for one client (same offer group) count as one prospect.
  const total = new Set(built.candidates.map((c) => c.engagement.offerGroup ?? c.engagement.id)).size;
  const later = run.outcomes.filter((o) => o.selected && o.start && built.months.findIndex((m) => m.label === o.start) > 1).length;
  const parts = [`${n === total ? `Take on all ${n} prospects` : `Take on ${n} of ${total} prospects`} for ${money(run.objective)} in fees after direct costs`];
  if (later) parts.push(`Start ${later === 1 ? "one strategy client" : `${later} strategy clients`} after tax season`);
  if (limitText) parts.push(`${limitText.replace(/;/g, " and")} ${limitText.includes(";") ? "are" : "is"} fully booked`);
  return parts.map((p) => p.charAt(0).toUpperCase() + p.slice(1)).join(". ") + ".";
}

/** Team hours by month: committed work, new work in the plan, and what is left, against capacity. */
function MonthlyHours({ built, run, highlight, highlightName, reserve }: { built: BuiltSelection; run: PlanRun | null; highlight: number[] | null; highlightName: string | null; reserve: number }) {
  const rows = built.months.map((m, i) => {
    const cap = built.capacity.reduce((s, c) => s + c.months[i].net, 0);
    let committed = built.book.monthHours[i] + built.commitments.reduce((s, c) => s + (c.monthHours[i] ?? 0), 0);
    let planned = 0;
    if (run) {
      const us = run.usage.filter((u) => resourceMonth(u.id) === m.key);
      committed = us.reduce((s, u) => s + u.committedUse, 0);
      planned = us.reduce((s, u) => s + u.used - u.committedUse, 0);
    }
    const full = run ? run.usage.some((u) => resourceMonth(u.id) === m.key && u.binding) : false;
    return { m, cap, committed, planned, full, hl: highlight?.[i] ?? 0 };
  });
  const max = Math.max(1, ...rows.map((r) => Math.max(r.cap, r.committed + r.planned)));
  return (
    <div className="card card-pad stack">
      <div className="row wrap">
        <h2>Team hours by month</h2>
        <span className="spacer" />
        <div className="legend small muted">
          <span><i className="sw committed" /> Already committed</span>
          <span><i className="sw planned" /> New in plan</span>
          <span><i className="sw cap" /> Hours available</span>
          {highlightName && <span><i className="sw hl" /> {highlightName}</span>}
        </div>
      </div>
      <div className="months" role="img" aria-label="Team hours by month: committed, new, and available">
        {rows.map((r) => (
          <div key={r.m.key} className={`mcol ${r.m.seasonFactor > 1 ? "season" : ""}`} title={`${r.m.label}: ${Math.round(r.committed)} h committed, ${Math.round(r.planned)} h new, ${Math.round(r.cap)} h available`}>
            <div className="mbar">
              <span className="cap" style={{ bottom: `${(r.cap / max) * 100}%` }} />
              <span className="committed" style={{ height: `${(r.committed / max) * 100}%` }} />
              <span className="planned" style={{ bottom: `${(r.committed / max) * 100}%`, height: `${(r.planned / max) * 100}%` }} />
              {r.hl > 0.05 && <span className="hl" style={{ height: `${Math.max(2, (r.hl / max) * 100)}%` }} />}
            </div>
            <div className="mlabel">
              {r.m.short}
              {r.full && <b aria-label="fully booked"> ·</b>}
            </div>
            <div className="mval">{Math.round((100 * (r.committed + r.planned)) / Math.max(1, r.cap))}%</div>
          </div>
        ))}
      </div>
      <p className="small muted">Tax season months are shaded. Percent is hours booked out of hours available after holding back {pct(reserve)} for urgent work.</p>
    </div>
  );
}
