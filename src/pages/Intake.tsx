import { useState } from "react";
import { act, useStore } from "../app/store";
import { submitIntakeReview, decideIntakeReview } from "../domain/workflow";
import { ruleFlag, INCOME_LABEL, CONTACT_LABEL, REC_LABEL } from "../domain/screening";
import { fmtDate } from "../domain/dates";
import { Callout, Empty, Seg, go, Icon } from "../ui/components";
import type { Engagement, IntakeReview, Workspace } from "../domain/types";

/** Staff page: prospects whose intake needs a recommendation. */
export function IntakePage({ route }: { route: string[] }) {
  const ws = useStore((s) => s.ws);
  const list = ws.engagements.filter((e) => ["prospect", "screening", "deferred"].includes(e.stage) && e.intake);
  const openId = route[1] ?? list.find((e) => !e.intakeReview)?.id ?? list[0]?.id;
  const open = list.find((e) => e.id === openId);
  const status = (e: Engagement) => (!e.intakeReview ? "To review" : e.intakeReview.status === "submitted" ? "With owner" : e.intakeReview.status === "returned" ? "Sent back" : "Approved");
  return (
    <div className="page">
      <div className="page-head">
        <h1>Intake</h1>
      </div>
      {list.length === 0 ? (
        <div className="card"><Empty title="No intake questionnaires" /></div>
      ) : (
        <div className="grid-main-side" style={{ gridTemplateColumns: "300px minmax(0, 1fr)" }}>
          <div className="card">
            {list.map((e) => {
              const c = ws.clients.find((x) => x.id === e.clientId);
              const st = status(e);
              return (
                <button key={e.id} className="list-item" onClick={() => go(`intake/${e.id}`)} style={e.id === openId ? { background: "var(--accent-soft)" } : undefined}>
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="title">{c?.name}</div>
                    <div className="meta">{e.name}</div>
                  </div>
                  <span className={`kind ${st === "To review" || st === "Sent back" ? "kind-intake" : ""}`}>{st}</span>
                </button>
              );
            })}
          </div>
          <div className="card card-pad">{open && <IntakePanel ws={ws} e={open} />}</div>
        </div>
      )}
    </div>
  );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <>
    <dt>{label}</dt>
    <dd>{children || <span className="muted">Not answered</span>}</dd>
  </>
);

export function IntakePanel({ ws, e }: { ws: Workspace; e: Engagement }) {
  const role = useStore((s) => s.role);
  const i = e.intake;
  const rev = e.intakeReview;
  const c = ws.clients.find((x) => x.id === e.clientId);
  if (!i) return <Empty title="No intake answers yet" />;
  const list = (xs: string[]) => (xs.length ? xs.join(", ") : "");
  return (
    <div className="stack-lg">
      <div className="row wrap" style={{ gap: 10 }}>
        <h2 style={{ fontSize: 18 }}>{c?.name}</h2>
        <span className="muted small">Received {fmtDate(c?.inquiryDate ?? null)}</span>
      </div>
      <dl className="kv">
        <Row label="Returns filed">{list(i.returnTypes)}</Row>
        <Row label="Income">{i.incomeRange ? INCOME_LABEL[i.incomeRange] : ""}</Row>
        <Row label="Income sources">{list(i.incomeSources)}</Row>
        <Row label="Employees">{i.employees === null ? "" : `${i.employees}${i.familyEmployees ? ", including family" : ""}`}</Row>
        <Row label="Owns">{list(i.assets)}</Row>
        <Row label="Recent sales or purchases">{i.recentTransactions === null ? "" : i.recentTransactions ? "Yes" : "No"}</Row>
        <Row label="Next 12 to 24 months">{list(i.upcomingEvents)}</Row>
        <Row label="Current strategy">{i.currentStrategy}</Row>
        <Row label="Current CPA">{i.hasAdvisor === null ? "" : i.hasAdvisor ? `Yes, talks ${i.advisorContact ? CONTACT_LABEL[i.advisorContact].toLowerCase() : "unknown"}` : "No"}</Row>
        <Row label="Biggest concern or goal">{i.goal}</Row>
      </dl>
      <ReviewBox ws={ws} e={e} rev={rev} isOwner={role.kind === "manager"} />
    </div>
  );
}

function ReviewBox({ ws, e, rev, isOwner }: { ws: Workspace; e: Engagement; rev: IntakeReview | null; isOwner: boolean }) {
  const [rec, setRec] = useState<IntakeReview["recommendation"]>(rev?.recommendation ?? "take-on");
  const [summary, setSummary] = useState(rev?.status === "returned" ? rev.summary : "");
  const [note, setNote] = useState("");
  const [returning, setReturning] = useState(false);
  const [checks, setChecks] = useState(rev?.checks ?? { changedAdvisorsOften: false, ignoredPastAdvice: false });
  const flag = ruleFlag(rev && rev.status !== "returned" ? rev.checks : checks);
  const by = ws.employees.find((x) => x.id === rev?.byId)?.name;

  if (rev && rev.status !== "returned") {
    return (
      <div className="review-box">
        <div className="row wrap">
          <strong>{REC_LABEL[rev.recommendation]}</strong>
          <span className="muted small">{by} · {fmtDate(rev.at.slice(0, 10))}</span>
          <span className="spacer" />
          <span className={`kind ${rev.status === "approved" ? "kind-intake" : "kind-review"}`}>{rev.status === "approved" ? "Approved" : "Waiting for owner"}</span>
        </div>
        <p style={{ marginTop: 8 }}>{rev.summary}</p>
        {flag && <p className="rule-note">{flag === "decline" ? "Changed advisors often and did not act on past advice. Your rule: usually decline." : rev.checks.changedAdvisorsOften ? "Has changed advisors often." : "Did not act on past advice."}</p>}
        {isOwner && rev.status === "submitted" && !returning && (
          <div className="row" style={{ marginTop: 12 }}>
            <button className="btn primary" onClick={() => act((w, r) => decideIntakeReview(w, r, e.id, true), { success: "Approved.", undoLabel: "approve" })}>
              <Icon name="check" size={16} /> Approve
            </button>
            <button className="btn" onClick={() => setReturning(true)}>Send back</button>
          </div>
        )}
        {returning && (
          <form className="row" style={{ marginTop: 12 }} onSubmit={(ev) => { ev.preventDefault(); if (act((w, r) => decideIntakeReview(w, r, e.id, false, note), { success: "Sent back." })) setReturning(false); }}>
            <input className="input" autoFocus aria-label="What to look at again" placeholder="What to look at again" value={note} onChange={(ev) => setNote(ev.target.value)} />
            <button className="btn" type="submit" disabled={!note.trim()}>Send</button>
          </form>
        )}
      </div>
    );
  }
  if (isOwner && !rev) return <p className="muted small">Waiting for a staff recommendation.</p>;
  return (
    <form className="review-box stack" onSubmit={(ev) => { ev.preventDefault(); act((w, r) => submitIntakeReview(w, r, e.id, { recommendation: rec, summary, checks }), { success: "Sent to the owner for approval." }); }}>
      {rev?.status === "returned" && <Callout kind="warning">Owner: {rev.ownerNote}</Callout>}
      <span className="label">From your conversation</span>
      <label className="row small"><input type="checkbox" checked={checks.changedAdvisorsOften} onChange={(ev) => setChecks({ ...checks, changedAdvisorsOften: ev.target.checked })} /> Has changed CPAs or tax strategists often</label>
      <label className="row small"><input type="checkbox" checked={checks.ignoredPastAdvice} onChange={(ev) => setChecks({ ...checks, ignoredPastAdvice: ev.target.checked })} /> Did not act on earlier recommendations</label>
      {flag === "decline" && <p className="rule-note">Owner's rule: usually decline.</p>}
      <span className="label" style={{ marginTop: 6 }}>Your recommendation</span>
      <Seg label="Recommendation" value={rec} onChange={setRec} options={[{ value: "take-on", label: "Take on" }, { value: "more-info", label: "More info" }, { value: "decline", label: "Decline" }]} />
      <label className="label" htmlFor={`sum-${e.id}`}>Summary for the owner</label>
      <textarea id={`sum-${e.id}`} className="input" rows={3} maxLength={600} value={summary} onChange={(ev) => setSummary(ev.target.value)} />
      <div className="row">
        <button className="btn primary" type="submit" disabled={summary.trim().length < 10}>Send to owner</button>
      </div>
    </form>
  );
}
