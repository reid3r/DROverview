import { useState } from "react";
import { useStore, setRole } from "../app/store";
import { accounts, signInCheck, DEMO_PASSWORD } from "../domain/accounts";
import { ThemeToggle } from "../ui/ThemeToggle";
import { BrandMark, hasBrand, brandName, brandLogo } from "../ui/Brand";

export function SignInPage() {
  const ws = useStore((s) => s.ws);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showDemo, setShowDemo] = useState(false);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const role = signInCheck(ws, email, password);
    if (!role) return setError("Email or password is incorrect.");
    setRole(role);
    window.location.hash = role.kind === "client" ? `#/portal/${role.clientId}` : "#/today";
  };
  return (
    <div className="signin">
      <div className="signin-top">
        <ThemeToggle />
      </div>
      <main className="signin-card">
        <div className="signin-brand">
          {hasBrand ? <img src={brandLogo} alt={brandName ?? ""} className="signin-logo" /> : <BrandMark size={40} />}
        </div>
        <h1>Sign in</h1>
        <form className="stack" style={{ gap: 14, marginTop: 20 }} onSubmit={submit} noValidate>
          <div className="field">
            <label htmlFor="email">Email</label>
            <input id="email" className="input" type="email" autoComplete="username" value={email} onChange={(e) => { setEmail(e.target.value); setError(null); }} autoFocus />
          </div>
          <div className="field">
            <label htmlFor="password">Password</label>
            <input id="password" className="input" type="password" autoComplete="current-password" value={password} onChange={(e) => { setPassword(e.target.value); setError(null); }} />
          </div>
          {error && <p className="error-text" role="alert">{error}</p>}
          <button className="btn primary lg" type="submit" style={{ width: "100%", marginTop: 4 }}>Sign in</button>
        </form>
        <button className="btn ghost sm" style={{ marginTop: 20 }} aria-expanded={showDemo} onClick={() => setShowDemo((s) => !s)}>
          Demo accounts
        </button>
        {showDemo && (
          <div className="demo-accounts">
            {accounts(ws).map((a) => (
              <button key={a.email} type="button" onClick={() => { setEmail(a.email); setPassword(DEMO_PASSWORD); setError(null); }}>
                <span>{a.name}</span>
                <span className="muted">{a.email}</span>
              </button>
            ))}
            <p className="muted small" style={{ padding: "8px 10px 2px" }}>Password: {DEMO_PASSWORD}</p>
          </div>
        )}
      </main>
    </div>
  );
}
