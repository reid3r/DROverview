import { useMemo, useState, useCallback, useEffect, Fragment } from "react";
import { act, useStore } from "../app/store";
import { accountable, startTask, completeTask, flagBlocked, unblock, assignTask, reviewAccept, reviewReturn, sendReminder, reminderStatus } from "../domain/workflow";
import { runScheduleAction, applySchedule, scheduleHash } from "../app/planActions";
import { TASK_STATE_LABEL, stateClass } from "../domain/labels";
import { fmtDate, relDay, workdaysBetween } from "../domain/dates";
import { dailyCapacity } from "../domain/planInputs";
import { Drawer, Icon, hours, go, Callout, Empty, Spinner, plural } from "../ui/components";
import type { Task, Workspace, Role } from "../domain/types";

type Filter = "all" | "mine" | "due" | "waiting" | "unassigned";

const GROUPS: { id: string; label: string; states: Task["state"][]; hint: string }[] = [
  { id: "review", label: "Needs review", states: ["in-review"], hint: "Client submitted. Accept to unlock the next step." },
  { id: "blocked", label: "Blocked", states: ["blocked"], hint: "Flagged by staff. Clear the blocker to continue." },
  { id: "progress", label: "In progress", states: ["in-progress"], hint: "" },
  { id: "ready", label: "Ready", states: ["ready"], hint: "All earlier steps done." },
  { id: "client", label: "Waiting on client", states: ["waiting-client"], hint: "Waiting time, not staff effort." },
];

export function WorkPage({ route }: { route: string[] }) {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const tab: "tasks" | "schedule" = route[1] === "schedule" ? "schedule" : "tasks";
  const scope = useStore((s) => s.scope);
  const [filter, setFilter] = useState<Filter>(scope === "mine" ? "mine" : "all");
  useEffect(() => setFilter(scope === "mine" ? "mine" : "all"), [scope]);
  const openId = route[1] && route[1] !== "schedule" ? route[1] : null;
  const close = useCallback(() => go("work"), []);
  const open = openId ? ws.tasks.find((t) => t.id === openId) : null;

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Work</h1>
          <p>Every open step, who has to act next, and a schedule that respects skills, availability and order.</p>
        </div>
      </div>
      <nav className="subnav" aria-label="Work views">
        <a href="#/work" aria-current={tab === "tasks" ? "page" : undefined}>Tasks</a>
        <a href="#/work/schedule" aria-current={tab === "schedule" ? "page" : undefined}>Schedule</a>
      </nav>
      {tab === "tasks" ? <TaskList ws={ws} role={role} filter={filter} setFilter={setFilter} /> : <ScheduleView ws={ws} role={role} onlyMe={scope === "mine"} />}
      {open && <TaskDrawer ws={ws} role={role} t={open} onClose={close} />}
    </div>
  );
}

function clientOf(ws: Workspace, t: Task) {
  const e = ws.engagements.find((x) => x.id === t.engagementId);
  return { e, c: ws.clients.find((x) => x.id === e?.clientId) };
}

function TaskList({ ws, role, filter, setFilter }: { ws: Workspace; role: Role; filter: Filter; setFilter: (f: Filter) => void }) {
  const me = role.kind !== "client" ? role.employeeId : null;
  const active = new Set(ws.engagements.filter((e) => e.stage === "active").map((e) => e.id));
  const tasks = ws.tasks.filter((t) => active.has(t.engagementId) && !["done", "canceled", "not-ready"].includes(t.state));
  const filtered = tasks.filter((t) => {
    const who = accountable(ws, t);
    switch (filter) {
      case "mine":
        return who.id === me;
      case "due":
        return !!t.dueDate && workdaysBetween(ws.today, t.dueDate) <= 3;
      case "waiting":
        return t.state === "waiting-client";
      case "unassigned":
        return t.actor === "staff" && !t.assigneeId && t.state !== "in-review";
      default:
        return true;
    }
  });
  const notReady = ws.tasks.filter((t) => active.has(t.engagementId) && t.state === "not-ready").length;
  const counts: Record<Filter, number> = {
    all: tasks.length,
    mine: tasks.filter((t) => accountable(ws, t).id === me).length,
    due: tasks.filter((t) => t.dueDate && workdaysBetween(ws.today, t.dueDate) <= 3).length,
    waiting: tasks.filter((t) => t.state === "waiting-client").length,
    unassigned: tasks.filter((t) => t.actor === "staff" && !t.assigneeId && t.state !== "in-review").length,
  };
  const labels: Record<Filter, string> = { all: "All open", mine: "Mine", due: "Due in 3 days", waiting: "Waiting on client", unassigned: "Unassigned" };

  return (
    <div className="card">
      <div className="toolbar">
        <div className="seg" role="group" aria-label="Quick filters">
          {(Object.keys(labels) as Filter[]).map((f) => (
            <button key={f} aria-pressed={filter === f} onClick={() => setFilter(f)}>
              {labels[f]} <span className="muted">{counts[f]}</span>
            </button>
          ))}
        </div>
      </div>
      <div className="table-wrap">
        <table className="table">
          <thead>
            <tr>
              <th>Step</th>
              <th>Next actor</th>
              <th className="num">Estimate</th>
              <th>Due</th>
            </tr>
          </thead>
          <tbody>
            {filtered.length === 0 && (
              <tr>
                <td colSpan={4}>
                  <Empty title="Nothing in this view">{filter === "mine" ? "You have no open steps. Check Ready work or ask your manager." : "Try another filter."}</Empty>
                </td>
              </tr>
            )}
            {GROUPS.map((g) => {
              const items = filtered.filter((t) => g.states.includes(t.state)).sort((a, b) => (a.dueDate ?? "9") < (b.dueDate ?? "9") ? -1 : 1);
              if (!items.length) return null;
              return (
                <Fragment key={g.id}>
                  <tr className="group-row">
                    <td colSpan={4}>
                      {g.label} · {items.length}
                      {g.hint && <span className="muted" style={{ fontWeight: 500 }}> · {g.hint}</span>}
                    </td>
                  </tr>
                  {items.map((t) => {
                    const who = accountable(ws, t);
                    const { c } = clientOf(ws, t);
                    const overdue = t.dueDate && t.dueDate < ws.today;
                    return (
                      <tr key={t.id} className="clickable" tabIndex={0} onClick={() => go(`work/${t.id}`)} onKeyDown={(ev) => ev.key === "Enter" && go(`work/${t.id}`)}>
                        <td>
                          <div className="primary-cell">{t.name}</div>
                          <div className="sub">{c?.name}</div>
                        </td>
                        <td>
                          <span className={`status ${stateClass(t.state, who.kind === "owner")}`}>{who.label || "Unassigned"}</span>
                          {who.kind === "unassigned" && <span className="tag warning" style={{ marginLeft: 6 }}>No owner</span>}
                        </td>
                        <td className="num">{t.actor === "staff" ? hours(t.estimateMinutes / 60) : <span className="muted">–</span>}</td>
                        <td className="small">
                          {t.dueDate ? (
                            <span className={overdue ? "delta-down" : undefined}>
                              {fmtDate(t.dueDate)} <span className="muted">({relDay(ws.today, t.dueDate)})</span>
                            </span>
                          ) : (
                            <span className="muted">Not set</span>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </Fragment>
              );
            })}
          </tbody>
        </table>
      </div>
      <div className="drawer-foot">
        <span className="small muted">{plural(notReady, "step")} not ready yet (waiting on earlier steps) are hidden.</span>
      </div>
    </div>
  );
}

function ScheduleView({ ws, role, onlyMe }: { ws: Workspace; role: Role; onlyMe: boolean }) {
  const busy = useStore((s) => !!s.busy.schedule);
  const run = ws.lastSchedule;
  const hash = useMemo(() => scheduleHash(ws), [ws]);
  const stale = !!run && run.inputHash !== hash;
  const [skip, setSkip] = useState<Set<string>>(new Set());
  const taskName = (id: string) => {
    const t = ws.tasks.find((x) => x.id === id);
    const { c } = t ? clientOf(ws, t) : { c: undefined };
    return t ? `${c?.name}: ${t.name}` : id;
  };
  const empName = (id: string | null) => ws.employees.find((e) => e.id === id)?.name ?? "Unassigned";
  const changes = run ? run.plans.filter((p) => ws.tasks.find((t) => t.id === p.id)?.assigneeId !== p.assignee) : [];
  const approveIds = run ? run.plans.filter((p) => !skip.has(p.id)).map((p) => p.id) : [];
  const days = run?.days ?? [];
  const employees = ws.employees.filter((e) => e.active && (!onlyMe || (role.kind !== "client" && e.id === role.employeeId)));

  return (
    <div className="stack-lg">
      <div className="card card-pad">
        <div className="row wrap">
          <div style={{ flex: 1, minWidth: 260 }}>
            <h2>Next {days.length || 10} working days</h2>
            <p className="small muted">
              The scheduler assigns each ready step to one qualified person, keeps in-progress work with its owner, finishes earlier steps before later ones (the next working day at the earliest) and meets deadlines where possible. Blocked and client steps are left out until they are ready.
            </p>
          </div>
          {role.kind === "manager" && (
            <button className="btn primary" onClick={() => runScheduleAction()} disabled={busy}>
              {busy ? <Spinner /> : <Icon name="play" size={16} />} {run && !stale ? "Propose again" : "Propose schedule"}
            </button>
          )}
        </div>
      </div>
      {!run && <Callout>No proposal yet. Propose a schedule to see who should do what each day.</Callout>}
      {run && stale && <Callout kind="warning">Work changed since this proposal was made at {run.at.slice(11, 16)}. Propose again before approving.</Callout>}
      {run && !stale && (
        <>
          <Callout kind={run.status === "optimal" ? "accent" : "danger"}>
            {run.message} {run.millis} ms.{run.appliedAt ? ` Approved at ${run.appliedAt.slice(11, 16)}.` : ""}
          </Callout>
          {run.issues.filter((i) => i.kind === "deadline").length > 0 && (
            <div className="card card-pad stack">
              <h2>Deadlines at risk</h2>
              <ul className="small" style={{ margin: 0, paddingLeft: 18 }}>
                {run.issues.filter((i) => i.kind === "deadline").map((i, k) => (
                  <li key={k}>{i.message}</li>
                ))}
              </ul>
              <p className="hint">Options for you to decide: add hours for the people shown as full, move a deadline with the client, or pause less urgent work. The tool does not change deadlines on its own.</p>
            </div>
          )}
          <div className="card" style={{ overflowX: "auto" }}>
            <div className="sched" style={{ gridTemplateColumns: `180px repeat(${days.length}, minmax(110px, 1fr))`, minWidth: 180 + days.length * 110 }}>
              <div className="cell head">Person</div>
              {days.map((d) => (
                <div key={d} className="cell head">{fmtDate(d, true)}</div>
              ))}
              {employees.map((e) => {
                const load = run.load.find((l) => l.id === e.id);
                return (
                  <Fragment key={e.id}>
                    <div className="cell">
                      <strong>{e.name}</strong>
                      <div className="loadline">{hours(load?.total ?? 0)} of {hours(load?.capacity ?? 0)}</div>
                    </div>
                    {days.map((d, i) => {
                      const items = run.plans.filter((p) => p.assignee === e.id && p.hoursByDay[i] > 0);
                      const cap = dailyCapacity(e, d);
                      const used = load?.byDay[i] ?? 0;
                      return (
                        <div key={d} className="cell">
                          {items.map((p) => (
                            <a key={p.id} href={`#/work/${p.id}`} className={`chip ${p.lateDays > 0 ? "late" : ""}`} title={`${taskName(p.id)}: ${hours(p.hoursByDay[i])}`} style={{ textDecoration: "none" }}>
                              {hours(p.hoursByDay[i])} {taskName(p.id).split(": ")[0]}
                            </a>
                          ))}
                          <div className="loadline">{cap > 0 ? `${hours(used)} / ${hours(cap)}` : "Off"}</div>
                        </div>
                      );
                    })}
                  </Fragment>
                );
              })}
            </div>
          </div>
          {onlyMe && <p className="hint">Showing your row only. Switch to Team in the header to see everyone.</p>}
          {role.kind === "manager" && (
            <div className="card">
              <div className="card-pad" style={{ paddingBottom: 8 }}>
                <h2>Assignment changes to approve</h2>
                <p className="hint">Untick any change you want to keep as it is. Approving updates assignments and notifies the people involved.</p>
              </div>
              <table className="table">
                <thead>
                  <tr>
                    <th style={{ width: 36 }}><span className="sr-only">Approve</span></th>
                    <th>Step</th>
                    <th>Now</th>
                    <th>Proposed</th>
                    <th>Finishes</th>
                  </tr>
                </thead>
                <tbody>
                  {changes.length === 0 && (
                    <tr>
                      <td colSpan={5} className="muted small">No changes to current assignments. Approving still records the day plan.</td>
                    </tr>
                  )}
                  {changes.map((p) => {
                    const t = ws.tasks.find((x) => x.id === p.id)!;
                    return (
                      <tr key={p.id}>
                        <td>
                          <input type="checkbox" aria-label={`Approve ${taskName(p.id)}`} checked={!skip.has(p.id)} onChange={(ev) => { const n = new Set(skip); if (ev.target.checked) n.delete(p.id); else n.add(p.id); setSkip(n); }} />
                        </td>
                        <td>{taskName(p.id)}</td>
                        <td>{empName(t.assigneeId)}</td>
                        <td><strong>{empName(p.assignee)}</strong></td>
                        <td className="small">{p.finishDay !== null ? fmtDate(days[p.finishDay], true) : `Continues after ${fmtDate(days[days.length - 1])}`}{p.lateDays > 0 ? <span className="delta-down"> · late</span> : ""}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              <div className="drawer-foot" style={{ justifyContent: "flex-end" }}>
                <button className="btn primary" disabled={!!run.appliedAt && changes.length === 0} onClick={() => applySchedule(approveIds)}>
                  <Icon name="check" size={16} /> Approve schedule
                </button>
              </div>
            </div>
          )}
          {run.blocked.length > 0 && (
            <details className="card card-pad">
              <summary style={{ cursor: "pointer" }}>{plural(run.blocked.length, "step")} not scheduled because they are not ready</summary>
              <ul className="small" style={{ marginTop: 8, paddingLeft: 18 }}>
                {run.blocked.map((b) => (
                  <li key={b.id}>
                    {taskName(b.id)}: <span className="muted">{b.reason}</span>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </>
      )}
    </div>
  );
}

function TaskDrawer({ ws, role, t, onClose }: { ws: Workspace; role: Role; t: Task; onClose: () => void }) {
  const { e, c } = clientOf(ws, t);
  const who = accountable(ws, t);
  const [actual, setActual] = useState(String(Math.round(((t.actualMinutes || t.estimateMinutes) / 60) * 100) / 100));
  const [reason, setReason] = useState("");
  const [mode, setMode] = useState<"none" | "block" | "return">("none");
  const qualified = ws.employees.filter((x) => x.active && (!t.skill || x.skills.includes(t.skill)));
  const deps = t.dependsOn.map((d) => ws.tasks.find((x) => x.id === d)!).filter(Boolean);
  const next = ws.tasks.filter((x) => x.dependsOn.includes(t.id));
  const rs = reminderStatus(ws, t);
  const isStaff = role.kind !== "client";
  const mineOrMgr = role.kind === "manager" || (role.kind === "staff" && (t.assigneeId === role.employeeId || !t.assigneeId));
  const submittedFile = t.request?.submission?.fileName;

  return (
    <Drawer title={t.name} subtitle={`${c?.name} · ${e?.name}`} onClose={onClose}>
      <div className="stack-lg">
        <div className="row wrap" style={{ gap: 12 }}>
          <span className={`status ${stateClass(t.state, who.kind === "owner")}`}>{TASK_STATE_LABEL[t.state]}</span>
          {who.label && <span className="small">Next: <strong>{who.label}</strong></span>}
          {t.dueDate && <span className="small muted">Due {fmtDate(t.dueDate, true)} ({relDay(ws.today, t.dueDate)})</span>}
        </div>

        {t.state === "in-review" && t.request && (
          <div className="card card-pad stack" style={{ background: "var(--surface-2)" }}>
            <h3>Client submission</h3>
            {submittedFile && (
              <div className="row small"><Icon name="file" size={16} /> {submittedFile}</div>
            )}
            {t.request.submission?.choice && <p className="small">Chose: <strong>{t.request.submission.choice}</strong></p>}
            {t.request.submission?.answer && <p className="small">“{t.request.submission.answer}”</p>}
            <p className="hint">Submitted {fmtDate(t.request.submission?.at.slice(0, 10) ?? null)}. Accepting completes this step and unlocks: {next.map((x) => x.name).join(", ") || "nothing else"}.</p>
            {isStaff && mode !== "return" && (
              <div className="row">
                <button className="btn primary" onClick={() => act((w, r) => reviewAccept(w, r, t.id), { success: "Accepted. The next step is now ready.", undoLabel: "accept" })}>
                  <Icon name="check" size={16} /> Accept
                </button>
                <button className="btn" onClick={() => setMode("return")}>Return to client</button>
              </div>
            )}
            {mode === "return" && (
              <form className="stack" onSubmit={(ev) => { ev.preventDefault(); if (act((w, r) => reviewReturn(w, r, t.id, reason), { success: "Returned to the client with your note (simulated message)." })) setMode("none"); }}>
                <label className="label" htmlFor="ret">What is missing?</label>
                <input id="ret" className="input" autoFocus value={reason} onChange={(ev) => setReason(ev.target.value)} placeholder="e.g. Page 2 of the 1099-B is missing" />
                <div className="row">
                  <button className="btn primary" type="submit" disabled={!reason.trim()}>Send back</button>
                  <button className="btn ghost" type="button" onClick={() => setMode("none")}>Cancel</button>
                </div>
              </form>
            )}
          </div>
        )}

        {t.state === "waiting-client" && t.request && (
          <div className="stack">
            <p className="small">Waiting for {c?.name}: {t.request.instructions}</p>
            {t.request.returnReason && <Callout kind="warning">Returned with note: {t.request.returnReason}</Callout>}
            {isStaff && (
              <div className="row wrap">
                <button className="btn" onClick={() => act((w, r) => sendReminder(w, r, t.id, true), { success: "Reminder logged (simulated; nothing was sent)." })} disabled={rs.sent >= ws.reminders.maxReminders}>
                  <Icon name="bell" size={16} /> Send reminder
                </button>
                <span className="hint">{rs.sent} sent. {rs.reason}</span>
              </div>
            )}
          </div>
        )}

        {t.state === "blocked" && (
          <Callout kind="danger">
            Blocked: {t.blockedReason}
            {mineOrMgr && <div style={{ marginTop: 8 }}><button className="btn sm" onClick={() => act((w, r) => unblock(w, r, t.id), { success: "Blocker cleared." })}>Clear blocker</button></div>}
          </Callout>
        )}

        {t.actor === "staff" && (t.state === "ready" || t.state === "in-progress") && mineOrMgr && (
          <div className="stack">
            <div className="row wrap" style={{ alignItems: "flex-end" }}>
              {t.state === "ready" && (
                <button className="btn primary" onClick={() => act((w, r) => startTask(w, r, t.id), { success: "Started." })}>
                  <Icon name="play" size={16} /> Start
                </button>
              )}
              <div className="field" style={{ width: 130 }}>
                <label htmlFor="act">Time spent</label>
                <input id="act" className="input" inputMode="decimal" value={actual} onChange={(ev) => setActual(ev.target.value)} aria-describedby="act-h" />
              </div>
              <button
                className={t.state === "in-progress" ? "btn primary" : "btn"}
                onClick={() => {
                  const h = Number(actual);
                  act((w, r) => completeTask(w, r, t.id, Number.isFinite(h) ? Math.round(h * 60) : NaN), { success: "Done. Later steps update automatically.", undoLabel: "complete" });
                }}
              >
                <Icon name="check" size={16} /> Mark done
              </button>
              <button className="btn ghost" onClick={() => setMode(mode === "block" ? "none" : "block")}>
                <Icon name="flag" size={16} /> Flag a blocker
              </button>
            </div>
            <span id="act-h" className="hint">Hours of active work, estimate {hours(t.estimateMinutes / 60, 2)}. Used to improve future estimates.</span>
            {mode === "block" && (
              <form className="row" onSubmit={(ev) => { ev.preventDefault(); if (act((w, r) => flagBlocked(w, r, t.id, reason), { success: "Flagged. Your manager will see it on Today." })) setMode("none"); }}>
                <input className="input" autoFocus aria-label="What is blocking this step" placeholder="What is blocking this?" value={reason} onChange={(ev) => setReason(ev.target.value)} />
                <button className="btn" type="submit" disabled={!reason.trim()}>Flag</button>
              </form>
            )}
          </div>
        )}

        {t.actor === "staff" && role.kind === "manager" && !["done", "canceled"].includes(t.state) && (
          <div className="field" style={{ maxWidth: 320 }}>
            <label htmlFor="assignee">Assigned to</label>
            <select id="assignee" className="input" value={t.assigneeId ?? ""} onChange={(ev) => act((w, r) => assignTask(w, r, t.id, ev.target.value || null), { success: "Assignment saved." })} disabled={t.state === "in-progress"}>
              <option value="">Unassigned</option>
              {qualified.map((x) => (
                <option key={x.id} value={x.id}>{x.name}</option>
              ))}
            </select>
            <span className="hint">Only people with {ws.skills.find((s) => s.id === t.skill)?.name.toLowerCase() ?? "this"} skills are listed.{t.state === "in-progress" ? " In-progress work keeps its owner." : ""}</span>
          </div>
        )}

        <dl className="kv">
          <dt>Skill</dt>
          <dd>{t.actor === "client" ? "Client step" : ws.skills.find((s) => s.id === t.skill)?.name}</dd>
          <dt>Estimate</dt>
          <dd>{t.actor === "staff" ? hours(t.estimateMinutes / 60, 2) : "No staff time"}</dd>
          {t.actualMinutes > 0 && (<><dt>Logged</dt><dd>{hours(t.actualMinutes / 60, 2)}</dd></>)}
          <dt>Comes after</dt>
          <dd>{deps.length ? deps.map((d) => `${d.name} (${TASK_STATE_LABEL[d.state].toLowerCase()})`).join(", ") : "Nothing"}</dd>
          <dt>Unlocks</dt>
          <dd>{next.map((x) => x.name).join(", ") || "Nothing"}</dd>
          {Object.keys(t.scheduled).length > 0 && (<><dt>Scheduled</dt><dd>{Object.entries(t.scheduled).map(([d, h]) => `${fmtDate(d, true)} ${hours(h)}`).join(", ")}</dd></>)}
        </dl>
        <div>
          <h3 style={{ marginBottom: 6 }}>History</h3>
          <ul className="timeline">
            {[...t.history].reverse().map((h, i) => (
              <li key={i}>
                <span className="dot"><Icon name="dot" size={12} /></span>
                <div>
                  <div className="small">{TASK_STATE_LABEL[h.state]}{h.note ? `: ${h.note}` : ""}</div>
                  <div className="hint">{h.at.slice(0, 10)} {h.at.slice(11, 16)} · {h.by}</div>
                </div>
              </li>
            ))}
          </ul>
        </div>
        <a className="small" href={`#/clients/${e?.id}`}>Open engagement</a>
      </div>
    </Drawer>
  );
}
