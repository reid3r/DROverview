import { useMemo, useState, useCallback } from "react";
import { act, useStore } from "../app/store";
import { addProspect, setStage, updateEngagement, updateTaskEstimate, accountable, type QuickAdd } from "../domain/workflow";
import { candidateInfo, remainingHoursBySkill, totalHours } from "../domain/planInputs";
import { currentRun, selectionHash } from "../app/planActions";
import { templateTotalMinutes, scaledMinutes } from "../domain/workflow";
import { STAGE_LABEL, SERVICE_LABEL, TASK_STATE_LABEL, stateClass, SOURCE_LABEL } from "../domain/labels";
import { fmtDate, relDay } from "../domain/dates";
import { Drawer, EditableNumber, Icon, money, hours, pct, go, SortHeader, Callout, Empty, CAN_DOWNLOAD } from "../ui/components";
import type { Engagement, Workspace, EngagementStage } from "../domain/types";
import { parseCsv, mapImportRows, type ImportRow } from "../domain/csvImport";

type View = "prospects" | "active" | "archived";
const VIEW_STAGES: Record<View, EngagementStage[]> = {
  prospects: ["prospect", "screening", "proposal", "deferred"],
  active: ["active"],
  archived: ["completed", "referred", "declined", "canceled"],
};
type SortKey = "client" | "stage" | "fee" | "hours" | "due" | "next";

export function ClientsPage({ route }: { route: string[] }) {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const [view, setView] = useState<View>("prospects");
  const [q, setQ] = useState("");
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: "stage", dir: 1 });
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [adding, setAdding] = useState(false);
  const [importing, setImporting] = useState(false);
  const openId = route[1];
  const run = currentRun({ ...ws, activeScenarioId: "live" });
  const fresh = run && run.inputHash === selectionHash({ ...ws, activeScenarioId: "live" });

  const rows = useMemo(() => {
    const stages = VIEW_STAGES[view];
    const ql = q.trim().toLowerCase();
    const list = ws.engagements
      .filter((e) => stages.includes(e.stage))
      .map((e) => {
        const c = ws.clients.find((x) => x.id === e.clientId)!;
        const h = totalHours(remainingHoursBySkill(ws, e));
        const open = ws.tasks.filter((t) => t.engagementId === e.id && !["done", "canceled", "not-ready"].includes(t.state));
        const next = open[0];
        const who = next ? accountable(ws, next) : null;
        const done = ws.tasks.filter((t) => t.engagementId === e.id && t.state === "done").length;
        const total = ws.tasks.filter((t) => t.engagementId === e.id).length;
        const rec = fresh ? run!.outcomes.find((o) => o.id === e.id) : undefined;
        return { e, c, h, next, who, done, total, rec };
      })
      .filter((r) => !ql || `${r.c.name} ${r.e.name} ${STAGE_LABEL[r.e.stage]}`.toLowerCase().includes(ql));
    const order: EngagementStage[] = ["proposal", "screening", "prospect", "deferred", "active", "completed", "referred", "declined", "canceled"];
    const key = (r: (typeof list)[number]): string | number => {
      switch (sort.key) {
        case "client":
          return r.c.name.toLowerCase();
        case "stage":
          return order.indexOf(r.e.stage) * 1e6 - Date.parse(r.c.inquiryDate) / 1e6;
        case "fee":
          return r.e.fee ?? -1;
        case "hours":
          return r.h;
        case "due":
          return r.e.dueDate ?? "9999";
        case "next":
          return r.who?.label ?? "";
      }
    };
    return [...list].sort((a, b) => {
      const ka = key(a);
      const kb = key(b);
      return (ka < kb ? -1 : ka > kb ? 1 : 0) * sort.dir;
    });
  }, [ws, view, q, sort, fresh, run]);

  const counts = Object.fromEntries((Object.keys(VIEW_STAGES) as View[]).map((v) => [v, ws.engagements.filter((e) => VIEW_STAGES[v].includes(e.stage)).length]));
  const close = useCallback(() => go("clients"), []);
  const openEng = ws.engagements.find((e) => e.id === openId);
  const allChecked = rows.length > 0 && rows.every((r) => selected.has(r.e.id));

  const bulk = (stage: EngagementStage) => {
    const ids = [...selected];
    act(
      (w, r) => ids.reduce((acc, id) => {
        const e = acc.engagements.find((x) => x.id === id)!;
        if (e.stage === stage) return acc;
        return setStage(acc, r, id, stage);
      }, w),
      { success: `${ids.length} engagement${ids.length > 1 ? "s" : ""} updated.`, undoLabel: "bulk update" },
    );
    setSelected(new Set());
  };

  const exportCsv = () => {
    const head = ["client", "engagement", "stage", "fee", "chance", "hours", "due"];
    const lines = rows.map((r) => [r.c.name, r.e.name, STAGE_LABEL[r.e.stage], r.e.fee ?? "", r.e.probability ?? "", r.h, r.e.dueDate ?? ""].map((x) => `"${String(x).replace(/"/g, '""')}"`).join(","));
    const blob = new Blob([[head.join(","), ...lines].join("\n")], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `engagements-${view}.csv`;
    a.click();
    URL.revokeObjectURL(a.href);
  };

  return (
    <div className="page">
      <div className="page-head">
        <div>
          <h1>Clients</h1>
          <p>Prospects, active engagements and history. Click a row to edit economics or see workflow.</p>
        </div>
        <div className="spacer" />
        {role.kind === "manager" && (
          <>
            <button className="btn" onClick={() => setImporting(true)}>
              <Icon name="upload" size={16} /> Import CSV
            </button>
            <button className="btn primary" onClick={() => setAdding(true)}>
              <Icon name="plus" size={16} /> Add prospect
            </button>
          </>
        )}
      </div>
      {adding && <QuickAddForm onDone={(id) => { setAdding(false); if (id) go(`clients/${id}`); }} />}
      {importing && <ImportPanel onDone={() => setImporting(false)} />}
      <div className="card">
        <div className="toolbar">
          <div className="seg" role="tablist" aria-label="Engagement views">
            {(["prospects", "active", "archived"] as View[]).map((v) => (
              <button key={v} role="tab" aria-selected={view === v} aria-pressed={view === v} onClick={() => { setView(v); setSelected(new Set()); }}>
                {v === "prospects" ? "Prospects" : v === "active" ? "Active" : "Archived"} <span className="muted">{counts[v]}</span>
              </button>
            ))}
          </div>
          <div className="search" style={{ width: 260 }}>
            <Icon name="search" size={16} />
            <input className="input compact" placeholder="Search clients" aria-label="Search clients" value={q} onChange={(e) => setQ(e.target.value)} />
          </div>
          <div className="spacer" />
          {selected.size > 0 && role.kind === "manager" && view === "prospects" && (
            <>
              <span className="small">{selected.size} selected</span>
              <button className="btn sm" onClick={() => bulk("screening")}>Mark screening</button>
              <button className="btn sm" onClick={() => bulk("deferred")}>Defer</button>
            </>
          )}
          {CAN_DOWNLOAD && (<button className="btn sm ghost" onClick={exportCsv}><Icon name="download" size={16} /> Export</button>)}
        </div>
        <div className="table-wrap">
          <table className="table">
            <thead>
              <tr>
                <th style={{ width: 36 }}>
                  <input type="checkbox" aria-label="Select all rows" checked={allChecked} onChange={(e) => setSelected(e.target.checked ? new Set(rows.map((r) => r.e.id)) : new Set())} />
                </th>
                <SortHeader k="client" label="Client" sort={sort} setSort={setSort} />
                <SortHeader k="stage" label="Stage" sort={sort} setSort={setSort} />
                <SortHeader k="fee" label="Fee" sort={sort} setSort={setSort} num />
                <SortHeader k="hours" label={view === "archived" ? "Hours" : "Hours left"} sort={sort} setSort={setSort} num />
                <SortHeader k="due" label="Due" sort={sort} setSort={setSort} />
                <SortHeader k="next" label={view === "prospects" ? "Plan" : "Next step"} sort={sort} setSort={setSort} />
              </tr>
            </thead>
            <tbody>
              {rows.length === 0 && (
                <tr>
                  <td colSpan={7}>
                    <Empty title={q ? "No matches" : "Nothing here yet"}>{q ? "Try a different name, or clear the search." : view === "prospects" ? "Add a prospect to evaluate it against your capacity." : "Engagements appear here as they move through the workflow."}</Empty>
                  </td>
                </tr>
              )}
              {rows.map((r) => (
                <tr key={r.e.id} className="clickable" aria-selected={openId === r.e.id} onClick={() => go(`clients/${r.e.id}`)} tabIndex={0} onKeyDown={(ev) => ev.key === "Enter" && go(`clients/${r.e.id}`)}>
                  <td onClick={(ev) => ev.stopPropagation()}>
                    <input type="checkbox" aria-label={`Select ${r.c.name}`} checked={selected.has(r.e.id)} onChange={(ev) => { const n = new Set(selected); if (ev.target.checked) n.add(r.e.id); else n.delete(r.e.id); setSelected(n); }} />
                  </td>
                  <td>
                    <div className="primary-cell">{r.c.name}</div>
                    <div className="sub">{r.e.name} · {SERVICE_LABEL[r.e.serviceType]}</div>
                  </td>
                  <td>
                    <span className="small">{STAGE_LABEL[r.e.stage]}</span>
                    {r.e.stage === "active" && <div className="sub">{r.done} of {r.total} steps done</div>}
                  </td>
                  <td className="num">{r.e.fee === null ? <span className="muted">Unknown</span> : money(r.e.fee)}</td>
                  <td className="num">{hours(r.h)}</td>
                  <td className="small">{r.e.dueDate ? `${fmtDate(r.e.dueDate)}` : <span className="muted">Not set</span>}</td>
                  <td className="small">
                    {view === "prospects" ? (
                      r.e.stage === "proposal" ? (
                        <span className="status s-owner">Awaiting client answer</span>
                      ) : r.e.fee === null ? (
                        <span className="status s-muted">Needs a fee</span>
                      ) : r.rec ? (
                        <span className={`status ${r.rec.selected ? "s-ready" : "s-muted"}`}>{r.rec.selected ? "Plan: take on" : r.rec.kind === "ineligible" ? "Not eligible" : "Plan: not now"}</span>
                      ) : (
                        <span className="muted">Run the plan</span>
                      )
                    ) : r.next && r.who ? (
                      <span className={`status ${stateClass(r.next.state, r.who.kind === "owner")}`}>
                        {r.who.label}: {r.next.name}
                      </span>
                    ) : (
                      <span className="muted">{r.e.stage === "completed" ? "Completed" : "–"}</span>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {openEng && <EngagementDrawer ws={ws} e={openEng} onClose={close} />}
    </div>
  );
}

function QuickAddForm({ onDone }: { onDone: (id?: string) => void }) {
  const ws = useStore((s) => s.ws);
  const [f, setF] = useState<QuickAdd>({ clientName: "", kind: "individual", templateId: ws.templates[0].id, fee: null, effortHours: null, dueDate: null, probability: null, referral: null });
  const [feeText, setFeeText] = useState("");
  const [hoursText, setHoursText] = useState("");
  const tpl = ws.templates.find((t) => t.id === f.templateId)!;
  const tplHours = templateTotalMinutes(tpl) / 60;
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const fee = feeText.trim() === "" ? null : Number(feeText.replace(/[$,]/g, ""));
    const h = hoursText.trim() === "" ? null : Number(hoursText);
    let newId: string | undefined;
    const ok = act(
      (w, r) => {
        const out = addProspect(w, r, { ...f, fee: fee !== null && Number.isFinite(fee) ? fee : fee === null ? null : NaN, effortHours: h });
        newId = out.engagementId;
        return out.ws;
      },
      { success: "Prospect added. Run the plan to see if it fits.", undoLabel: "add prospect" },
    );
    if (ok) onDone(newId);
  };
  return (
    <form className="card card-pad" style={{ marginBottom: 16 }} onSubmit={submit}>
      <div className="row" style={{ marginBottom: 12 }}>
        <h2>Add a prospect</h2>
        <span className="spacer" />
        <button type="button" className="btn ghost sm" onClick={() => onDone()}>Cancel</button>
      </div>
      <div className="row wrap" style={{ alignItems: "flex-end", gap: 12 }}>
        <div className="field" style={{ width: 220 }}>
          <label htmlFor="qa-name">Name or pseudonym</label>
          <input id="qa-name" className="input" autoFocus required maxLength={60} value={f.clientName} onChange={(e) => setF({ ...f, clientName: e.target.value })} placeholder="e.g. Rivera household" />
        </div>
        <div className="field" style={{ width: 200 }}>
          <label htmlFor="qa-tpl">Service</label>
          <select id="qa-tpl" className="input" value={f.templateId} onChange={(e) => setF({ ...f, templateId: e.target.value, kind: ws.templates.find((t) => t.id === e.target.value)?.id === "tpl-business" ? "business" : f.kind })}>
            {ws.templates.map((t) => (
              <option key={t.id} value={t.id}>{t.name}</option>
            ))}
          </select>
        </div>
        <div className="field" style={{ width: 130 }}>
          <label htmlFor="qa-fee">Expected fee</label>
          <input id="qa-fee" className="input" inputMode="decimal" value={feeText} onChange={(e) => setFeeText(e.target.value)} placeholder={tpl.defaultFee ? `${tpl.defaultFee}` : "Unknown"} />
        </div>
        <div className="field" style={{ width: 130 }}>
          <label htmlFor="qa-h">Total hours</label>
          <input id="qa-h" className="input" inputMode="decimal" value={hoursText} onChange={(e) => setHoursText(e.target.value)} placeholder={`${Math.round(tplHours * 10) / 10} (template)`} />
        </div>
        <div className="field" style={{ width: 160 }}>
          <label htmlFor="qa-due">Due date (optional)</label>
          <input id="qa-due" type="date" className="input" value={f.dueDate ?? ""} onChange={(e) => setF({ ...f, dueDate: e.target.value || null })} />
        </div>
        <button className="btn primary" type="submit">Add prospect</button>
      </div>
      <p className="hint" style={{ marginTop: 8 }}>
        Leave a field blank if you do not know it. A blank fee stays unknown (not $0), and the plan will ask for it. Hours default to the template, {hours(tplHours)}, split across its {tpl.tasks.length} steps.
        {!feeText && tpl.defaultFee ? ` Template fee ${money(tpl.defaultFee)} is a suggestion only; type it to use it.` : ""}
      </p>
    </form>
  );
}

function ImportPanel({ onDone }: { onDone: () => void }) {
  const ws = useStore((s) => s.ws);
  const [text, setText] = useState("name,service,fee,hours,due,chance\nRivera household,Individual return,950,,2027-01-20,90%\nSummit Dental PLLC,Business return,3000,12,,\n");
  const parsed = useMemo(() => mapImportRows(ws, parseCsv(text)), [ws, text]);
  const good = parsed.filter((r) => r.errors.length === 0);
  const commit = () => {
    act(
      (w, r) => good.reduce((acc, row) => addProspect(acc, r, row.value!).ws, w),
      { success: `Imported ${good.length} prospect${good.length === 1 ? "" : "s"}.`, undoLabel: "import" },
    );
    onDone();
  };
  return (
    <div className="card card-pad stack" style={{ marginBottom: 16 }}>
      <div className="row">
        <h2>Import prospects from CSV</h2>
        <span className="spacer" />
        <button className="btn ghost sm" onClick={onDone}>Cancel</button>
      </div>
      <p className="small muted">Paste rows with a header. Columns: name, service (a template name), fee, hours, due (yyyy-mm-dd), chance. Blank values stay unknown. Nothing is added until you confirm.</p>
      <textarea className="input" rows={5} aria-label="CSV text" value={text} onChange={(e) => setText(e.target.value)} style={{ fontFamily: "ui-monospace, monospace", fontSize: 13 }} />
      <ImportPreview rows={parsed} />
      <div className="row">
        <span className="small muted">{good.length} ready · {parsed.length - good.length} with problems (skipped)</span>
        <span className="spacer" />
        <button className="btn primary" disabled={good.length === 0} onClick={commit}>Import {good.length} prospect{good.length === 1 ? "" : "s"}</button>
      </div>
    </div>
  );
}

function ImportPreview({ rows }: { rows: ImportRow[] }) {
  if (!rows.length) return null;
  return (
    <div className="table-wrap">
      <table className="table">
        <thead>
          <tr>
            <th>Row</th>
            <th>Name</th>
            <th>Service</th>
            <th className="num">Fee</th>
            <th className="num">Hours</th>
            <th>Due</th>
            <th>Check</th>
          </tr>
        </thead>
        <tbody>
          {rows.map((r) => (
            <tr key={r.line}>
              <td className="num">{r.line}</td>
              <td>{r.raw.name}</td>
              <td>{r.templateName ?? r.raw.service}</td>
              <td className="num">{r.value?.fee === null ? <span className="muted">Unknown</span> : r.value ? money(r.value.fee) : r.raw.fee}</td>
              <td className="num">{r.value?.effortHours ? hours(r.value.effortHours) : <span className="muted">Template</span>}</td>
              <td>{r.value?.dueDate ?? <span className="muted">Not set</span>}</td>
              <td>{r.errors.length ? <span className="error-text">{r.errors.join(" ")}</span> : <span className="status s-ready">Ready</span>}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function EngagementDrawer({ ws, e, onClose }: { ws: Workspace; e: Engagement; onClose: () => void }) {
  const role = useStore((s) => s.role);
  const [tab, setTab] = useState<"overview" | "workflow" | "history">(e.stage === "active" ? "workflow" : "overview");
  const c = ws.clients.find((x) => x.id === e.clientId)!;
  const info = candidateInfo(ws, e);
  const tasks = ws.tasks.filter((t) => t.engagementId === e.id);
  const tpl = ws.templates.find((t) => t.id === e.templateId);
  const upd = (patch: Parameters<typeof updateEngagement>[3]) => act((w, r) => updateEngagement(w, r, e.id, patch), { success: "Saved." });
  const stage = (s: EngagementStage, msg: string) => act((w, r) => setStage(w, r, e.id, s), { success: msg, undoLabel: `stage change` });
  const run = currentRun({ ...ws, activeScenarioId: "live" });
  const rec = run && run.inputHash === selectionHash({ ...ws, activeScenarioId: "live" }) ? run.outcomes.find((o) => o.id === e.id) : undefined;
  const history = [
    ...ws.audit.filter((a) => a.detail.includes(e.name) && a.detail.includes(c.name.split(" ")[0])).map((a) => ({ at: a.at, text: `${a.action}: ${a.detail}`, by: a.actor })),
    ...tasks.flatMap((t) => t.history.map((h) => ({ at: h.at, text: `${t.name}: ${TASK_STATE_LABEL[h.state]}${h.note ? ` (${h.note})` : ""}`, by: h.by }))),
  ].sort((a, b) => (a.at < b.at ? 1 : -1));
  const tplMins = tpl ? scaledMinutes(tpl, null) : null;
  const manager = role.kind === "manager";

  const footer = manager ? (
    <>
      {(e.stage === "prospect" || e.stage === "screening" || e.stage === "deferred") && (
        <>
          <button className="btn primary" onClick={() => stage("proposal", "Moved to proposal.")}>Send proposal</button>
          <button className="btn" onClick={() => stage("deferred", "Deferred. It stays in your prospect list.")} disabled={e.stage === "deferred"}>Defer</button>
          <button className="btn ghost" onClick={() => stage("referred", "Marked as referred out.")} disabled={e.stage === "deferred"}>Refer out</button>
        </>
      )}
      {e.stage === "proposal" && (
        <>
          <button className="btn primary" onClick={() => stage("active", "Signed. Work and client requests are now open.")}>Client signed: start work</button>
          <button className="btn" onClick={() => stage("declined", "Recorded that the client declined.")}>Client declined</button>
        </>
      )}
      {e.stage === "active" && (
        <button className="btn" onClick={() => go(`portal/${c.id}`)}>
          <Icon name="phone" size={16} /> Preview client portal
        </button>
      )}
    </>
  ) : undefined;

  return (
    <Drawer
      title={c.name}
      subtitle={`${e.name} · ${SERVICE_LABEL[e.serviceType]} · ${STAGE_LABEL[e.stage]}`}
      onClose={onClose}
      footer={footer}
      tabs={
        <div className="tabs" role="tablist">
          {(["overview", "workflow", "history"] as const).map((t) => (
            <button key={t} role="tab" aria-selected={tab === t} onClick={() => setTab(t)}>
              {t === "overview" ? "Overview" : t === "workflow" ? `Workflow (${tasks.filter((x) => x.state === "done").length}/${tasks.length})` : "History"}
            </button>
          ))}
        </div>
      }
    >
      {tab === "overview" && (
        <div className="stack-lg">
          {rec && (e.stage === "prospect" || e.stage === "screening") && (
            <Callout kind={rec.selected ? "accent" : "info"}>
              <strong>Plan: {rec.selected ? "take on" : rec.kind === "ineligible" ? "not eligible" : "not now"}.</strong> {rec.reason}
            </Callout>
          )}
          {info.missing.includes("fee") && <Callout kind="warning">Add an expected fee or a fee from the middle of your range so the plan can evaluate this prospect.</Callout>}
          <dl className="kv">
            <dt>Fee</dt>
            <dd>
              <EditableNumber label="Fee" value={e.fee} allowEmpty format={(v) => (v === null ? "Unknown, add one" : money(v))} onCommit={(v) => upd({ fee: v === null ? null : Math.round(v) })} disabled={!manager} />
              <span className="hint" style={{ marginLeft: 8 }}>{SOURCE_LABEL[e.feeSource]}</span>
            </dd>
            <dt>Direct costs</dt>
            <dd><EditableNumber label="Direct costs" value={e.directCost} format={(v) => money(v)} onCommit={(v) => v !== null && upd({ directCost: Math.round(v) })} disabled={!manager} /></dd>
            {e.stage !== "active" && e.stage !== "completed" && (
              <>
                <dt>Chance of signing</dt>
                <dd><EditableNumber label="Chance of signing" value={e.probability} allowEmpty scale={100} max={100} format={(v) => (v === null ? "Not set (assumes 100%)" : pct(v))} onCommit={(v) => upd({ probability: v })} disabled={!manager} /></dd>
                <dt>Expected contribution</dt>
                <dd className="num" style={{ textAlign: "left" }}>{money(info.value)} <span className="hint">chance × (fee − direct costs)</span></dd>
              </>
            )}
            <dt>Estimated effort</dt>
            <dd>
              <EditableNumber label="Total effort in hours" value={totalHours(info.hours)} format={(v) => hours(v)} min={0.25} onCommit={(v) => v !== null && upd({ effortOverrideMinutes: Math.round(v * 60) })} disabled={!manager} />
              <span className="hint" style={{ marginLeft: 8 }}>
                {e.effortOverrideMinutes ? `Edited; template is ${hours(tpl ? templateTotalMinutes(tpl) / 60 : 0)}` : "From template"}
              </span>
            </dd>
            <dt>Hours by skill</dt>
            <dd className="row wrap" style={{ gap: 4 }}>
              {Object.entries(info.hours).map(([s, h]) => (
                <span key={s} className="tag">{ws.skills.find((k) => k.id === s)?.name ?? s} {hours(h)}</span>
              ))}
            </dd>
            <dt>Due</dt>
            <dd>
              <input type="date" className="input compact" style={{ width: 170 }} value={e.dueDate ?? ""} aria-label="Due date" disabled={!manager} onChange={(ev) => upd({ dueDate: ev.target.value || null })} />
            </dd>
            <dt>Eligibility</dt>
            <dd className="stack" style={{ gap: 6 }}>
              <select className="input compact" style={{ width: 200 }} aria-label="Eligibility" value={e.eligibility} disabled={!manager} onChange={(ev) => upd({ eligibility: ev.target.value as Engagement["eligibility"] })}>
                <option value="eligible">Eligible</option>
                <option value="needs-review">Needs review</option>
                <option value="ineligible">Not eligible</option>
              </select>
              {e.eligibility !== "eligible" && (
                <input className="input compact" aria-label="Eligibility note" placeholder="Why (your screening rule)" defaultValue={e.eligibilityNote} disabled={!manager} onBlur={(ev) => ev.target.value !== e.eligibilityNote && upd({ eligibilityNote: ev.target.value })} />
              )}
            </dd>
            <dt>Lead</dt>
            <dd>
              <select className="input compact" style={{ width: 200 }} aria-label="Engagement lead" value={e.leadId ?? ""} disabled={!manager} onChange={(ev) => upd({ leadId: ev.target.value || null })}>
                <option value="">Not set</option>
                {ws.employees.filter((x) => x.skills.includes("review") || x.isOwner).map((x) => (
                  <option key={x.id} value={x.id}>{x.name}</option>
                ))}
              </select>
              <div className="hint">Reviews client submissions and answers client questions.</div>
            </dd>
            <dt>Inquiry</dt>
            <dd>{fmtDate(c.inquiryDate)} · {c.referral ?? "Source unknown"}</dd>
          </dl>
          {c.notes && <p className="small muted">{c.notes}</p>}
        </div>
      )}
      {tab === "workflow" && (
        <div className="stack">
          {e.stage !== "active" && <p className="small muted">These steps come from the {tpl?.name ?? "custom"} template. They open when the client signs. Edit estimates here to refine the plan.</p>}
          <table className="table">
            <thead>
              <tr>
                <th>Step</th>
                <th>Status</th>
                <th className="num">Estimate</th>
              </tr>
            </thead>
            <tbody>
              {tasks.map((t) => {
                const who = accountable(ws, t);
                return (
                  <tr key={t.id} className={e.stage === "active" ? "clickable" : undefined} onClick={() => e.stage === "active" && go(`work/${t.id}`)}>
                    <td>
                      <div className="primary-cell" style={{ fontWeight: 560 }}>{t.name}</div>
                      <div className="sub">
                        {t.actor === "client" ? "Client step" : ws.skills.find((s) => s.id === t.skill)?.name}
                        {t.dueDate ? ` · due ${fmtDate(t.dueDate)} (${relDay(ws.today, t.dueDate)})` : ""}
                      </div>
                    </td>
                    <td>
                      <span className={`status ${stateClass(t.state, who.kind === "owner")}`}>{TASK_STATE_LABEL[t.state]}</span>
                      {who.label && !["done", "not-ready"].includes(t.state) && <div className="sub">{who.label}</div>}
                    </td>
                    <td className="num">
                      {t.actor === "staff" ? (
                        <EditableNumber
                          label={`${t.name} estimate in hours`}
                          value={t.estimateMinutes / 60}
                          format={(v) => hours(v, 2)}
                          onCommit={(v) => v !== null && act((w, r) => updateTaskEstimate(w, r, t.id, v * 60), { success: "Estimate saved." })}
                          overridden={!!tplMins && tplMins.get(t.key) !== t.estimateMinutes}
                          disabled={!manager || t.state === "done"}
                        />
                      ) : (
                        <span className="muted small">No staff time</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <p className="hint">Client steps take no staff time; their review is part of the lead's work. Waiting time is tracked separately from effort.</p>
        </div>
      )}
      {tab === "history" && (
        <ul className="timeline">
          {history.length === 0 && <li className="muted">No history yet.</li>}
          {history.slice(0, 60).map((h, i) => (
            <li key={i}>
              <span className="dot"><Icon name="dot" size={12} /></span>
              <div>
                <div className="small">{h.text}</div>
                <div className="hint">{h.at.slice(0, 10)} {h.at.slice(11, 16)} · {h.by}</div>
              </div>
            </li>
          ))}
        </ul>
      )}
    </Drawer>
  );
}
