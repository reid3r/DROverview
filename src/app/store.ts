/**
 * Demo store: one workspace in memory, persisted to this browser only (localStorage).
 * The demo never sends data anywhere. Reset restores the fictional seed.
 */
import { useSyncExternalStore } from "react";
import type { Role, Workspace } from "../domain/types";
import { seedWorkspace, SCHEMA_VERSION } from "../domain/seed";
import { WorkflowError } from "../domain/workflow";
import { toISO } from "../domain/dates";

const KEY = "droverview.demo.workspace";
const ROLE_KEY = "droverview.demo.role";
const SESSION_KEY = "droverview.demo.signedIn";
const SCOPE_KEY = "droverview.demo.scope";

export type Scope = "mine" | "team";
export type Theme = "light" | "dark" | "system";
const THEME_KEY = "droverview.theme";

function applyTheme(t: Theme) {
  if (typeof document === "undefined") return;
  if (t === "system") delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}

export interface Toast {
  id: number;
  text: string;
  kind: "info" | "success" | "error";
  undo?: boolean;
  expires: number;
}

interface State {
  ws: Workspace;
  role: Role;
  /** Demo sign-in: who is using the app. A real deployment authenticates on a server. */
  signedIn: boolean;
  /** Each firm user can switch between their own work and the team overview. */
  scope: Scope;
  theme: Theme;
  undo: { ws: Workspace; label: string } | null;
  toasts: Toast[];
  busy: Record<string, boolean>;
}

function safeGet(k: string): string | null {
  try {
    return localStorage.getItem(k);
  } catch {
    return null;
  }
}
function safeSet(k: string, v: string) {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* storage unavailable: demo keeps working in memory */
  }
}

function load(): Workspace {
  const raw = safeGet(KEY);
  if (raw) {
    try {
      const ws = JSON.parse(raw) as Workspace;
      if (ws.schemaVersion === SCHEMA_VERSION) return ws;
    } catch {
      /* fall through to seed */
    }
  }
  return seedWorkspace(toISO(new Date()));
}

function loadRole(ws: Workspace): Role {
  const raw = safeGet(ROLE_KEY);
  if (raw) {
    try {
      const r = JSON.parse(raw) as Role;
      if (r.kind === "client" && ws.clients.some((c) => c.id === r.clientId)) return r;
      if (r.kind !== "client" && ws.employees.some((e) => e.id === r.employeeId)) return r;
    } catch {
      /* ignore */
    }
  }
  const owner = ws.employees.find((e) => e.isOwner) ?? ws.employees[0];
  return { kind: "manager", employeeId: owner.id };
}

const initialWs = load();
const initialRole = loadRole(initialWs);
let state: State = {
  ws: initialWs,
  role: initialRole,
  signedIn: safeGet(SESSION_KEY) === "1",
  scope: safeGet(SCOPE_KEY) === "mine" || (safeGet(SCOPE_KEY) === null && initialRole.kind === "staff") ? "mine" : "team",
  theme: (["light", "dark", "system"].includes(safeGet(THEME_KEY) ?? "") ? safeGet(THEME_KEY) : "light") as Theme,
  undo: null,
  toasts: [],
  busy: {},
};
applyTheme(state.theme);

export function setTheme(theme: Theme) {
  state = { ...state, theme };
  safeSet(THEME_KEY, theme);
  applyTheme(theme);
  emit();
}
const listeners = new Set<() => void>();
let toastSeq = 0;
let saveTimer: ReturnType<typeof setTimeout> | null = null;

function emit() {
  for (const l of listeners) l();
}

function persistSoon() {
  if (saveTimer) clearTimeout(saveTimer);
  saveTimer = setTimeout(() => safeSet(KEY, JSON.stringify(state.ws)), 150);
}

export function getState(): State {
  return state;
}

export function subscribe(l: () => void) {
  listeners.add(l);
  return () => listeners.delete(l);
}

export function useStore<T>(sel: (s: State) => T): T {
  return useSyncExternalStore(subscribe, () => sel(state), () => sel(state));
}

export function toast(text: string, kind: Toast["kind"] = "info", undo = false) {
  const t: Toast = { id: ++toastSeq, text, kind, undo, expires: Date.now() + (undo ? 6000 : 4000) };
  state = { ...state, toasts: [...state.toasts.slice(-2), t] };
  emit();
  setTimeout(() => dismissToast(t.id), t.expires - Date.now() + 50);
}

export function dismissToast(id: number) {
  state = { ...state, toasts: state.toasts.filter((t) => t.id !== id) };
  emit();
}

/**
 * Apply a pure workspace change. Workflow errors become a toast and change nothing.
 * Returns true if the change was applied.
 */
export function act(fn: (ws: Workspace, role: Role) => Workspace, opts: { success?: string; undoLabel?: string } = {}): boolean {
  try {
    const before = state.ws;
    const next = fn(before, state.role);
    state = { ...state, ws: next, undo: opts.undoLabel ? { ws: before, label: opts.undoLabel } : state.undo };
    persistSoon();
    emit();
    if (opts.success) toast(opts.success, "success", !!opts.undoLabel);
    return true;
  } catch (e) {
    if (e instanceof WorkflowError || e instanceof RangeError) toast(e.message, "error");
    else {
      console.error(e);
      toast("That change could not be saved. Nothing was changed.", "error");
    }
    return false;
  }
}

export function undo() {
  if (!state.undo) return;
  const label = state.undo.label;
  state = { ...state, ws: state.undo.ws, undo: null, toasts: [] };
  persistSoon();
  emit();
  toast(`Undid: ${label}`, "info");
}

/** Demo sign-in as one account. Staff start in their own view, the owner in the team view. */
export function setRole(role: Role) {
  const scope: Scope = role.kind === "staff" ? "mine" : "team";
  state = { ...state, role, signedIn: true, scope, toasts: [], undo: null };
  safeSet(ROLE_KEY, JSON.stringify(role));
  safeSet(SESSION_KEY, "1");
  safeSet(SCOPE_KEY, scope);
  emit();
}

export function signOut() {
  state = { ...state, signedIn: false, toasts: [], undo: null };
  safeSet(SESSION_KEY, "0");
  emit();
}

export function setScope(scope: Scope) {
  state = { ...state, scope };
  safeSet(SCOPE_KEY, scope);
  emit();
}

export function setBusy(key: string, v: boolean) {
  state = { ...state, busy: { ...state.busy, [key]: v } };
  emit();
}

export function resetDemo() {
  const ws = seedWorkspace(toISO(new Date()));
  const owner = ws.employees.find((e) => e.isOwner)!;
  state = { ws, role: { kind: "manager", employeeId: owner.id }, signedIn: state.signedIn, scope: "team", theme: state.theme, undo: null, toasts: [], busy: {} };
  safeSet(KEY, JSON.stringify(ws));
  safeSet(ROLE_KEY, JSON.stringify(state.role));
  emit();
  toast("Demo reset to the original fictional data.", "info");
}

export function exportWorkspace(): string {
  return JSON.stringify(state.ws, null, 2);
}

// Keep tabs in sync (e.g. manager in one tab, client portal in another).
if (typeof window !== "undefined") {
  window.addEventListener("storage", (ev) => {
    if (ev.key !== KEY || !ev.newValue) return;
    try {
      const ws = JSON.parse(ev.newValue) as Workspace;
      if (ws.schemaVersion !== SCHEMA_VERSION) return;
      state = { ...state, ws };
      emit();
    } catch {
      /* ignore */
    }
  });
}
