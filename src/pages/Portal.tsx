import { useState } from "react";
import { act, useStore, signOut } from "../app/store";
import { clientSubmit } from "../domain/workflow";
import { fmtDate, relDay } from "../domain/dates";
import { Icon, Callout } from "../ui/components";
import type { Task, Workspace } from "../domain/types";

/**
 * Client portal: mobile-first. Shows only this client's engagements, open requests, status and messages.
 * No fees, costs, other clients or staff workload are ever rendered here.
 */
export function PortalPage({ clientId }: { clientId: string | undefined }) {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const client = ws.clients.find((c) => c.id === clientId);
  if (!client) {
    return (
      <div className="portal">
        <Callout kind="warning">This portal link is not valid.</Callout>
      </div>
    );
  }
  // Demo access rule: a client may only see their own portal. Firm users may preview it.
  const allowed = role.kind !== "client" || role.clientId === client.id;
  if (!allowed) {
    return (
      <div className="portal">
        <Callout kind="danger">You do not have access to this portal.</Callout>
        <div className="row" style={{ marginTop: 16 }}>
          {role.kind === "client" && <a className="btn" href={`#/portal/${role.clientId}`}>Go to my portal</a>}
          <button className="btn ghost" onClick={() => signOut()}>Sign out</button>
        </div>
      </div>
    );
  }
  const engagements = ws.engagements.filter((e) => e.clientId === client.id && (e.stage === "active" || e.stage === "completed"));
  const engIds = new Set(engagements.map((e) => e.id));
  const tasks = ws.tasks.filter((t) => engIds.has(t.engagementId));
  const owed = tasks.filter((t) => t.actor === "client" && t.state === "waiting-client");
  const inReview = tasks.filter((t) => t.actor === "client" && t.state === "in-review");
  const messages = ws.notifications.filter((n) => n.to.kind === "client" && n.to.id === client.id).slice(0, 6);
  const firstName = client.kind === "individual" ? client.name.split(" ")[0] : client.name;

  return (
    <div style={{ background: "var(--bg)", minHeight: "100vh" }}>
      <div className="demo-banner" role="note" style={{ textAlign: "center" }}>
        Demo client portal. Files are not uploaded and messages are not sent.
      </div>
      <div className="portal">
        <div className="portal-head">
          <div className="brand-mark" aria-hidden>DR</div>
          <div style={{ flex: 1 }}>
            <div className="small muted">{ws.firmName}</div>
          </div>
          {role.kind !== "client" ? (
            <button className="btn ghost" onClick={() => history.back()}>Back to firm view</button>
          ) : (
            <button className="btn ghost" onClick={() => signOut()}>Sign out</button>
          )}
        </div>
        <h1>Hi {firstName}</h1>
        <p className="muted" style={{ marginTop: 4, marginBottom: 20 }}>
          {owed.length ? `We need ${owed.length === 1 ? "one thing" : `${owed.length} things`} from you.` : inReview.length ? "Thanks. We are reviewing what you sent." : "Nothing is needed from you right now."}
        </p>

        {owed.length > 0 && (
          <section className="card" aria-label="What you owe" style={{ marginBottom: 20 }}>
            {owed.map((t) => (
              <RequestCard key={t.id} t={t} ws={ws} />
            ))}
          </section>
        )}

        {inReview.length > 0 && (
          <section className="card card-pad" style={{ marginBottom: 20 }}>
            <h2 style={{ marginBottom: 8 }}>Received, being reviewed</h2>
            {inReview.map((t) => (
              <div key={t.id} className="row" style={{ padding: "8px 0" }}>
                <Icon name="check" size={18} />
                <div>
                  <div>{t.name}</div>
                  <div className="hint">Sent {fmtDate(t.request?.submission?.at.slice(0, 10) ?? null)}. We will tell you if anything else is needed.</div>
                </div>
              </div>
            ))}
          </section>
        )}

        {engagements.map((e) => {
          const ts = tasks.filter((t) => t.engagementId === e.id);
          const current = ts.find((t) => !["done", "canceled", "not-ready"].includes(t.state));
          const done = ts.filter((t) => t.state === "done").length;
          return (
            <section key={e.id} className="card card-pad" style={{ marginBottom: 20 }}>
              <div className="row">
                <h2>{e.name}</h2>
                <span className="spacer" />
                <span className="tag">{e.stage === "completed" ? "Complete" : `Step ${Math.min(done + 1, ts.length)} of ${ts.length}`}</span>
              </div>
              {current && (
                <p className="small" style={{ marginTop: 6 }}>
                  {current.actor === "client" ? (current.state === "in-review" ? "We are checking what you sent." : "Waiting on you: see above.") : `We are working on: ${current.name.toLowerCase()}.`}
                </p>
              )}
              <ol className="timeline" style={{ marginTop: 10 }}>
                {ts.map((t) => {
                  const isNow = t === current;
                  return (
                    <li key={t.id}>
                      <span className={`dot ${t.state === "done" ? "done" : isNow ? "now" : ""}`}>
                        <Icon name={t.state === "done" ? "check" : t.actor === "client" ? "user" : "dot"} size={13} />
                      </span>
                      <div>
                        <div style={{ fontSize: 15, fontWeight: isNow ? 650 : 450 }}>{t.actor === "client" ? `You: ${t.name}` : t.name}</div>
                        <div className="hint">
                          {t.state === "done" ? "Done" : isNow ? (t.actor === "client" ? (t.state === "in-review" ? "Received" : "Your turn") : "In our hands") : "Later"}
                          {t.actor === "client" && t.dueDate && t.state !== "done" ? ` · due ${fmtDate(t.dueDate)}` : ""}
                        </div>
                      </div>
                    </li>
                  );
                })}
              </ol>
            </section>
          );
        })}

        <section className="card card-pad">
          <h2 style={{ marginBottom: 8 }}>Messages</h2>
          {messages.length === 0 && <p className="muted small">No messages yet.</p>}
          <ul className="timeline">
            {messages.map((m) => (
              <li key={m.id}>
                <span className="dot"><Icon name="bell" size={12} /></span>
                <div>
                  <div style={{ fontSize: 15 }}>{m.text}</div>
                  <div className="hint">
                    {fmtDate(m.at.slice(0, 10))} {m.at.slice(11, 16)} · {m.channel === "email-simulated" ? "Email (simulated, not sent)" : "In portal"}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </section>
        {role.kind === "client" && (
          <p className="hint" style={{ textAlign: "center", marginTop: 24 }}>
            <button className="btn ghost" onClick={() => signOut()}>Sign out</button>
          </p>
        )}
      </div>
    </div>
  );
}

const SAMPLE_FILES = ["W-2_2025_sample.pdf", "1099-INT_sample.pdf", "statements_sample.pdf"];

function RequestCard({ t, ws }: { t: Task; ws: Workspace }) {
  const r = t.request!;
  const [file, setFile] = useState<string | null>(null);
  const [choice, setChoice] = useState<string | null>(null);
  const [answer, setAnswer] = useState("");
  const submit = () => {
    act((w, role) => clientSubmit(w, role, t.id, { fileName: file ?? undefined, choice: choice ?? undefined, answer: answer.trim() || undefined }), {
      success: "Sent. We will review it and let you know if anything else is needed.",
    });
  };
  const ready = r.kind === "decision" ? !!choice : r.kind === "document" ? !!file : !!answer.trim() || !!file;
  return (
    <div className="req stack" style={{ gap: 12 }}>
      <div>
        <h2 style={{ fontSize: 18 }}>{t.name}</h2>
        {t.dueDate && <div className="hint">Due {fmtDate(t.dueDate, true)} ({relDay(ws.today, t.dueDate)})</div>}
      </div>
      <p style={{ fontSize: 15.5 }}>{r.instructions}</p>
      {r.returnReason && <Callout kind="warning">We need one more thing: {r.returnReason}</Callout>}
      {r.kind === "document" && (
        <div className="stack">
          <label className="label" htmlFor={`f-${t.id}`}>Choose a sample file (demo)</label>
          <select id={`f-${t.id}`} className="input" style={{ minHeight: 48 }} value={file ?? ""} onChange={(e) => setFile(e.target.value || null)}>
            <option value="">Select a file</option>
            {SAMPLE_FILES.map((f) => (
              <option key={f} value={f}>{f}</option>
            ))}
          </select>
          <span className="hint">In the demo nothing is uploaded. A real portal would use secure, encrypted storage.</span>
        </div>
      )}
      {r.kind === "decision" && (
        <fieldset className="stack" style={{ border: 0, padding: 0, margin: 0 }}>
          <legend className="sr-only">{t.name}</legend>
          {r.options?.map((o) => (
            <label key={o} className="choice">
              <input type="radio" name={`c-${t.id}`} value={o} checked={choice === o} onChange={() => setChoice(o)} />
              {o}
            </label>
          ))}
        </fieldset>
      )}
      {(r.kind === "link" || r.kind === "question" || (r.kind === "decision" && choice && choice !== r.options?.[0])) && (
        <div className="field">
          <label htmlFor={`a-${t.id}`}>{r.kind === "link" ? "Link or note" : r.kind === "decision" ? "Your question (optional)" : "Your answer"}</label>
          <textarea id={`a-${t.id}`} className="input" rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={r.kind === "link" ? "https://… (demo: any text)" : ""} />
        </div>
      )}
      <button className="btn primary lg" disabled={!ready} onClick={submit} style={{ width: "100%" }}>
        <Icon name={r.kind === "decision" ? "check" : "upload"} size={18} /> {r.kind === "decision" ? "Send my answer" : r.kind === "document" ? "Send file" : "Send"}
      </button>
    </div>
  );
}
