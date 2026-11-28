import { useEffect, useMemo, useState } from "react";
import { useStore, resetDemo, signOut, setScope } from "./store";
import { Icon, Toasts, useHashRoute, go } from "../ui/components";
import { todayItems } from "../domain/today";
import { fmtDate } from "../domain/dates";
import { TodayPage } from "../pages/Today";
import { ClientsPage } from "../pages/Clients";
import { WorkPage } from "../pages/Work";
import { PlanPage } from "../pages/Plan";
import { PerformancePage } from "../pages/Performance";
import { SettingsPage } from "../pages/Settings";
import { PortalPage } from "../pages/Portal";
import { warmSolver } from "./solverClient";
import { SignInPage } from "../pages/SignIn";
import { Seg } from "../ui/components";

const NAV = [
  { id: "today", label: "Today", icon: "today" },
  { id: "clients", label: "Clients", icon: "clients" },
  { id: "work", label: "Work", icon: "work" },
  { id: "plan", label: "Plan", icon: "plan" },
  { id: "performance", label: "Performance", icon: "performance" },
] as const;

const STAFF_NAV = new Set(["today", "work"]);

export function App() {
  const route = useHashRoute();
  const role = useStore((s) => s.role);
  const ws = useStore((s) => s.ws);
  const signedIn = useStore((s) => s.signedIn);
  const scope = useStore((s) => s.scope);
  const section = route[0] ?? "";

  useEffect(() => {
    warmSolver();
  }, []);

  // Default routes per role
  useEffect(() => {
    if (!signedIn) return;
    if (role.kind === "client" && (section !== "portal" || !route[1])) go(`portal/${role.clientId}`);
    else if (role.kind !== "client" && (section === "" || section === "portal")) go("today");
    else if (role.kind === "staff" && !STAFF_NAV.has(section) && section !== "settings") go("today");
  }, [role, section, route, signedIn]);

  const todayCount = useMemo(() => todayItems(ws, role, scope).length, [ws, role, scope]);

  if (!signedIn) {
    return (
      <>
        <SignInPage />
        <Toasts />
      </>
    );
  }

  if (role.kind === "client" || section === "portal") {
    const clientId = route[1] ?? (role.kind === "client" ? role.clientId : undefined);
    return (
      <>
        <PortalPage clientId={clientId} />
        <Toasts />
      </>
    );
  }

  const nav = role.kind === "staff" ? NAV.filter((n) => STAFF_NAV.has(n.id)) : NAV;
  let page;
  switch (section) {
    case "clients":
      page = <ClientsPage route={route} />;
      break;
    case "work":
      page = <WorkPage route={route} />;
      break;
    case "plan":
      page = <PlanPage route={route} />;
      break;
    case "performance":
      page = <PerformancePage />;
      break;
    case "settings":
      page = <SettingsPage route={route} />;
      break;
    default:
      page = <TodayPage />;
  }

  return (
    <div className="shell">
      <aside className="sidebar" aria-label="Main">
        <div className="brand">
          <div className="brand-mark" aria-hidden>
            DR
          </div>
          <div>
            <div className="brand-name">DROverview</div>
            <div className="brand-sub">{ws.firmName}</div>
          </div>
        </div>
        <nav className="nav">
          {nav.map((n) => (
            <a key={n.id} href={`#/${n.id}`} aria-current={section === n.id ? "page" : undefined}>
              <Icon name={n.icon} />
              {n.label}
              {n.id === "today" && todayCount > 0 && <span className="count" aria-label={`${todayCount} items`}>{todayCount}</span>}
            </a>
          ))}
        </nav>
        <div className="sidebar-foot">
          <nav className="nav">
            <a href="#/settings" aria-current={section === "settings" ? "page" : undefined}>
              <Icon name="settings" />
              Settings
            </a>
          </nav>
        </div>
      </aside>
      <div className="main">
        <div className="demo-banner" role="note">
          Demo with fictional data. Nothing is sent or uploaded. Demo date {fmtDate(ws.today, true)}.
        </div>
        <header className="topbar">
          <div className="show-sm brand-mark" aria-hidden>
            DR
          </div>
          {(section === "today" || section === "work") && (
            <Seg
              label="Whose work to show"
              value={scope}
              onChange={setScope}
              options={[
                { value: "mine", label: "My work" },
                { value: "team", label: "Team" },
              ]}
            />
          )}
          <div className="spacer" />
          <AccountMenu />
        </header>
        <main id="main">{page}</main>
        <nav className="mobile-nav" aria-label="Main">
          {nav.map((n) => (
            <a key={n.id} href={`#/${n.id}`} aria-current={section === n.id ? "page" : undefined}>
              <Icon name={n.icon} size={20} />
              {n.label}
            </a>
          ))}
        </nav>
      </div>
      <Toasts />
    </div>
  );
}

export function AccountMenu() {
  const ws = useStore((s) => s.ws);
  const role = useStore((s) => s.role);
  const [open, setOpen] = useState(false);
  const me = role.kind !== "client" ? ws.employees.find((e) => e.id === role.employeeId) : null;
  return (
    <div style={{ position: "relative" }}>
      <button className="btn ghost" aria-haspopup="menu" aria-expanded={open} onClick={() => setOpen((o) => !o)}>
        <span className="dot now" aria-hidden style={{ width: 26, height: 26, fontSize: 11, fontWeight: 700 }}>
          {me?.name.split(" ").map((w) => w[0]).join("").slice(0, 2)}
        </span>
        <span className="hide-sm">{me?.name}</span>
        <Icon name="down" size={14} />
      </button>
      {open && (
        <div className="card" style={{ position: "absolute", right: 0, top: 44, width: 290, padding: 12, zIndex: 50 }} role="menu">
          <div className="small" style={{ marginBottom: 2 }}><strong>{me?.name}</strong></div>
          <div className="hint" style={{ marginBottom: 12 }}>{me?.role} · {role.kind === "manager" ? "Owner access" : "Staff access"}</div>
          <button className="btn" style={{ width: "100%", marginBottom: 8 }} role="menuitem" onClick={() => { setOpen(false); signOut(); }}>
            Sign out
          </button>
          <button className="btn ghost danger" style={{ width: "100%" }} role="menuitem" onClick={() => { setOpen(false); resetDemo(); go("today"); }}>
            Reset demo data
          </button>
          <p className="hint" style={{ marginTop: 8 }}>Demo accounts have no passwords. Reset restores the fictional data in this browser.</p>
        </div>
      )}
    </div>
  );
}
