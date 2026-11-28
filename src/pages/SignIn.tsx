import { useStore, setRole, resetDemo } from "../app/store";
import { Icon } from "../ui/components";
import type { Role } from "../domain/types";

/**
 * Demo sign-in. Every person has their own account, and what they can see and do follows from it.
 * This public demo has no server, so it cannot check passwords: choosing an account is the sign-in.
 * A real deployment must authenticate on a server (password + MFA or single sign-on) and enforce
 * permissions there for every record. See docs/SECURITY.md.
 */
export function SignInPage() {
  const ws = useStore((s) => s.ws);
  const firm = [...ws.employees].sort((a, b) => Number(!!b.isOwner) - Number(!!a.isOwner));
  const clients = ws.clients.filter((c) => c.status === "active");
  const go = (r: Role) => {
    setRole(r);
    window.location.hash = r.kind === "client" ? `#/portal/${r.clientId}` : "#/today";
  };
  const initials = (n: string) => n.split(/\s+/).filter((w) => /^[A-Za-z]/.test(w)).slice(0, 2).map((w) => w[0]).join("").toUpperCase();
  return (
    <div style={{ minHeight: "100vh", background: "var(--bg)" }}>
      <div className="demo-banner" role="note" style={{ textAlign: "center" }}>
        Demo with fictional data. Choosing an account signs you in; a real deployment uses individual passwords or single sign-on.
      </div>
      <main style={{ maxWidth: 760, margin: "0 auto", padding: "40px 16px 64px" }}>
        <div className="row" style={{ gap: 12, marginBottom: 8 }}>
          <div className="brand-mark" aria-hidden>DR</div>
          <div>
            <div className="brand-name">DROverview</div>
            <div className="brand-sub">{ws.firmName}</div>
          </div>
        </div>
        <h1 style={{ fontSize: 26, marginTop: 24 }}>Sign in</h1>
        <p className="muted" style={{ marginTop: 4, marginBottom: 24 }}>Each person has their own account. You see your own work first and can switch to the team overview at any time.</p>

        <section aria-labelledby="firm-h" style={{ marginBottom: 28 }}>
          <h2 id="firm-h" style={{ fontSize: 15, marginBottom: 10 }}>Firm accounts</h2>
          <div className="card list">
            {firm.map((e) => (
              <button key={e.id} className="list-item" onClick={() => go(e.isOwner ? { kind: "manager", employeeId: e.id } : { kind: "staff", employeeId: e.id })} aria-label={`Sign in as ${e.name}`}>
                <span className="dot now" style={{ width: 36, height: 36, fontWeight: 700, fontSize: 13 }} aria-hidden>{initials(e.name)}</span>
                <div style={{ flex: 1 }}>
                  <div className="title">{e.name}</div>
                  <div className="meta">{e.role} · {e.isOwner ? "Owner: plans, prices and approves" : "Staff: own tasks and schedule, plus team overview"}</div>
                </div>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
        </section>

        <section aria-labelledby="client-h">
          <h2 id="client-h" style={{ fontSize: 15, marginBottom: 10 }}>Client portal accounts</h2>
          <div className="card list">
            {clients.map((c) => (
              <button key={c.id} className="list-item" onClick={() => go({ kind: "client", clientId: c.id })} aria-label={`Sign in as client ${c.name}`}>
                <span className="dot" style={{ width: 36, height: 36, fontWeight: 700, fontSize: 13 }} aria-hidden>{initials(c.name)}</span>
                <div style={{ flex: 1 }}>
                  <div className="title">{c.name}</div>
                  <div className="meta">Sees only their own requests, status and messages</div>
                </div>
                <Icon name="chevron" size={16} />
              </button>
            ))}
          </div>
        </section>
        <p className="hint" style={{ marginTop: 24 }}>
          Everything stays in this browser. <button className="btn ghost sm" onClick={() => resetDemo()}>Reset demo data</button>
        </p>
      </main>
    </div>
  );
}
