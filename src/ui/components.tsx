import { useEffect, useRef, useState, type ReactNode } from "react";
import { dismissToast, undo, useStore } from "../app/store";

/** False in hosts that block file downloads (the hosted share build sets VITE_NO_DOWNLOADS=1). */
export const CAN_DOWNLOAD = import.meta.env.VITE_NO_DOWNLOADS !== "1";

/* ---------- Formatting ---------- */
export const money = (n: number | null | undefined, opts: { sign?: boolean } = {}) => {
  if (n === null || n === undefined || !Number.isFinite(n)) return "Unknown";
  const s = `$${Math.round(Math.abs(n)).toLocaleString("en-US")}`;
  if (n < 0) return `−${s}`;
  return opts.sign && n > 0 ? `+${s}` : s;
};
export const hours = (h: number | null | undefined, digits = 1) => {
  if (h === null || h === undefined || !Number.isFinite(h)) return "Unknown";
  const r = Math.round(h * 10 ** digits) / 10 ** digits;
  return `${r.toLocaleString("en-US", { maximumFractionDigits: digits })} h`;
};
export const pct = (x: number | null | undefined, digits = 0) =>
  x === null || x === undefined || !Number.isFinite(x) ? "Unknown" : `${(x * 100).toFixed(digits)}%`;
export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/* ---------- Icons (inline, stroke-based) ---------- */
const PATHS: Record<string, string> = {
  today: "M4 13h4l2 3h4l2-3h4M4 13l2.5-7h11L20 13v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1z",
  clients: "M16 19v-1a4 4 0 0 0-4-4H7a4 4 0 0 0-4 4v1M9.5 10a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7M21 19v-1a4 4 0 0 0-3-3.87M15.5 3.13a3.5 3.5 0 0 1 0 6.75",
  work: "M9 6h11M9 12h11M9 18h11M4 6l1 1 2-2M4 12l1 1 2-2M4 18l1 1 2-2",
  plan: "M4 20V10M10 20V4M16 20v-7M22 20H2",
  performance: "M3 3v18h18M7 15l4-4 3 3 5-6",
  settings: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
  plus: "M12 5v14M5 12h14",
  search: "M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16M21 21l-4.3-4.3",
  x: "M18 6 6 18M6 6l12 12",
  check: "M20 6 9 17l-5-5",
  alert: "M12 9v4M12 17h.01M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0",
  info: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 16v-4M12 8h.01",
  clock: "M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20M12 6v6l4 2",
  upload: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M17 8l-5-5-5 5M12 3v12",
  chevron: "m9 18 6-6-6-6",
  down: "m6 9 6 6 6-6",
  play: "M6 4l14 8-14 8z",
  lock: "M7 11V7a5 5 0 0 1 10 0v4M5 11h14v10H5z",
  user: "M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8",
  link: "M10 13a5 5 0 0 0 7.5.5l3-3a5 5 0 0 0-7-7l-1.7 1.7M14 11a5 5 0 0 0-7.5-.5l-3 3a5 5 0 0 0 7 7l1.7-1.7",
  file: "M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8zM14 2v6h6",
  bell: "M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9M10.3 21a1.9 1.9 0 0 0 3.4 0",
  phone: "M7 2h10a1 1 0 0 1 1 1v18a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V3a1 1 0 0 1 1-1M11 18h2",
  refresh: "M21 12a9 9 0 1 1-2.6-6.4L21 8M21 3v5h-5",
  sort: "m7 15 5 5 5-5M7 9l5-5 5 5",
  download: "M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4M7 10l5 5 5-5M12 15V3",
  copy: "M9 9h11v11H9zM5 15H4V4h11v1",
  flag: "M4 22V4M4 15s1-1 4-1 5 2 8 2 4-1 4-1V3s-1 1-4 1-5-2-8-2-4 1-4 1",
  arrow: "M5 12h14M13 6l6 6-6 6",
  dot: "M12 12h.01",
};

export function Icon({ name, size = 18, label, className }: { name: keyof typeof PATHS | string; size?: number; label?: string; className?: string }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden={label ? undefined : true}
      role={label ? "img" : undefined}
      aria-label={label}
      className={className}
    >
      <path d={PATHS[name] ?? PATHS.dot} />
    </svg>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" className="spin" aria-hidden>
      <circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" strokeOpacity="0.25" strokeWidth="3" />
      <path d="M21 12a9 9 0 0 0-9-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" />
    </svg>
  );
}

/* ---------- Editable number cell ---------- */
export function EditableNumber({
  value,
  onCommit,
  format,
  unit,
  label,
  min = 0,
  max,
  step,
  scale = 1,
  allowEmpty = false,
  overridden = false,
  disabled = false,
}: {
  value: number | null;
  onCommit: (v: number | null) => void;
  format: (v: number | null) => string;
  unit?: string;
  label: string;
  min?: number;
  max?: number;
  step?: number;
  /** Display multiplier (e.g. 100 for percentages, 1/60 for minutes shown as hours). */
  scale?: number;
  allowEmpty?: boolean;
  overridden?: boolean;
  disabled?: boolean;
}) {
  const [editing, setEditing] = useState(false);
  const [text, setText] = useState("");
  const [err, setErr] = useState<string | null>(null);
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (editing) ref.current?.select();
  }, [editing]);
  const start = () => {
    if (disabled) return;
    setText(value === null ? "" : String(Math.round(value * scale * 100) / 100));
    setErr(null);
    setEditing(true);
  };
  const commit = () => {
    const t = text.trim().replace(/[$,%h\s]/g, "");
    if (t === "") {
      if (allowEmpty) {
        onCommit(null);
        setEditing(false);
        return;
      }
      setErr("Enter a number");
      return;
    }
    const n = Number(t);
    if (!Number.isFinite(n)) return setErr("Enter a number");
    if (n < min) return setErr(`At least ${min}`);
    if (max !== undefined && n > max) return setErr(`At most ${max}`);
    onCommit(n / scale);
    setEditing(false);
  };
  if (editing) {
    return (
      <span className="stack" style={{ gap: 2, alignItems: "flex-end" }}>
        <input
          ref={ref}
          className="cell-input"
          inputMode="decimal"
          aria-label={label}
          aria-invalid={!!err}
          value={text}
          step={step}
          onChange={(e) => {
            setText(e.target.value);
            setErr(null);
          }}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              commit();
            }
            if (e.key === "Escape") {
              e.preventDefault();
              setEditing(false);
            }
          }}
          onBlur={() => {
            if (!err) commit();
          }}
          onClick={(e) => e.stopPropagation()}
        />
        {err ? <span className="error-text" role="alert">{err}</span> : unit ? <span className="hint">{unit}</span> : null}
      </span>
    );
  }
  return (
    <button
      type="button"
      className={`cell-edit${value === null ? " unknown" : ""}${overridden ? " overridden" : ""}`}
      onClick={(e) => {
        e.stopPropagation();
        start();
      }}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === "F2") {
          e.preventDefault();
          e.stopPropagation();
          start();
        }
      }}
      aria-label={`${label}: ${format(value)}. Press Enter to edit.`}
      title={disabled ? undefined : "Click to edit"}
      disabled={disabled}
    >
      {format(value)}
    </button>
  );
}

/* ---------- Drawer ---------- */
export function Drawer({ title, subtitle, onClose, children, footer, tabs }: { title: ReactNode; subtitle?: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; tabs?: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const prev = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      prev?.focus?.();
    };
  }, [onClose]);
  return (
    <>
      <div className="scrim" onClick={onClose} />
      <div className="drawer" role="dialog" aria-modal="true" aria-label={typeof title === "string" ? title : "Details"} tabIndex={-1} ref={ref}>
        <div className="drawer-head">
          <div style={{ flex: 1, minWidth: 0 }}>
            <h2 style={{ fontSize: 18 }}>{title}</h2>
            {subtitle && <div className="muted small" style={{ marginTop: 2 }}>{subtitle}</div>}
          </div>
          <button className="btn ghost icon-btn" onClick={onClose} aria-label="Close">
            <Icon name="x" />
          </button>
        </div>
        {tabs}
        <div className="drawer-body">{children}</div>
        {footer && <div className="drawer-foot">{footer}</div>}
      </div>
    </>
  );
}

/* ---------- Toasts ---------- */
export function Toasts() {
  const toasts = useStore((s) => s.toasts);
  const canUndo = useStore((s) => !!s.undo);
  const now = Date.now();
  const visible = toasts.filter((t) => t.expires > now); // compute expiry at render time too
  return (
    <div className="toasts" role="status" aria-live="polite">
      {visible.map((t) => (
        <div key={t.id} className={`toast ${t.kind === "error" ? "error" : ""}`}>
          <span>{t.text}</span>
          {t.undo && canUndo && (
            <button
              onClick={() => {
                undo();
              }}
            >
              Undo
            </button>
          )}
          <button aria-label="Dismiss" onClick={() => dismissToast(t.id)}>
            <Icon name="x" size={14} />
          </button>
        </div>
      ))}
    </div>
  );
}

/* ---------- Small pieces ---------- */
export function Callout({ kind = "info", children }: { kind?: "info" | "warning" | "danger" | "accent"; children: ReactNode }) {
  return (
    <div className={`callout ${kind === "info" ? "" : kind}`} role={kind === "danger" ? "alert" : undefined}>
      <Icon name={kind === "danger" || kind === "warning" ? "alert" : "info"} size={16} />
      <div>{children}</div>
    </div>
  );
}

export function Empty({ title, children, action }: { title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <h3>{title}</h3>
      {children && <p style={{ marginBottom: action ? 12 : 0 }}>{children}</p>}
      {action}
    </div>
  );
}

export function Seg<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="seg" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function UsageBar({ committed, planned, capacity, label }: { committed: number; planned: number; capacity: number; label: string }) {
  const cap = Math.max(capacity, 0.0001);
  const c = Math.min(100, (committed / cap) * 100);
  const p = Math.min(100 - c, (planned / cap) * 100);
  return (
    <div className={`bar ${committed + planned > capacity + 0.01 ? "over" : ""}`} role="img" aria-label={label}>
      <span className="committed" style={{ width: `${c}%` }} />
      <span className="planned" style={{ left: `${c}%`, width: `${p}%` }} />
    </div>
  );
}

export function useHashRoute(): string[] {
  const [h, setH] = useState(() => window.location.hash);
  useEffect(() => {
    const f = () => setH(window.location.hash);
    window.addEventListener("hashchange", f);
    return () => window.removeEventListener("hashchange", f);
  }, []);
  return h.replace(/^#\/?/, "").split("?")[0].split("/").filter(Boolean);
}

export function go(path: string) {
  window.location.hash = path.startsWith("#") ? path : `#/${path.replace(/^\//, "")}`;
}

export function SortHeader<K extends string>({ k, label, sort, setSort, num }: { k: K; label: string; sort: { key: K; dir: 1 | -1 }; setSort: (s: { key: K; dir: 1 | -1 }) => void; num?: boolean }) {
  const active = sort.key === k;
  return (
    <th className={num ? "num" : undefined} aria-sort={active ? (sort.dir === 1 ? "ascending" : "descending") : "none"}>
      <button className="sort" onClick={() => setSort({ key: k, dir: active ? (sort.dir === 1 ? -1 : 1) : 1 })}>
        {label}
        <span aria-hidden style={{ opacity: active ? 1 : 0.35 }}>{active ? (sort.dir === 1 ? "↑" : "↓") : "↕"}</span>
      </button>
    </th>
  );
}
