import type { Workspace } from "./types";
import type { QuickAdd } from "./workflow";

/** Minimal RFC-4180 style CSV parser (quotes, escaped quotes, commas, newlines in quotes). */
export function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (ch === '"') q = false;
      else cell += ch;
    } else if (ch === '"') q = true;
    else if (ch === ",") {
      row.push(cell);
      cell = "";
    } else if (ch === "\n" || ch === "\r") {
      if (ch === "\r" && text[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += ch;
  }
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim() !== ""));
  if (nonEmpty.length < 1) return [];
  const head = nonEmpty[0].map((h) => h.trim().toLowerCase());
  return nonEmpty.slice(1).map((r) => Object.fromEntries(head.map((h, i) => [h, (r[i] ?? "").trim()])));
}

export interface ImportRow {
  line: number;
  raw: Record<string, string>;
  value: QuickAdd | null;
  templateName: string | null;
  errors: string[];
}

const num = (s: string) => Number(s.replace(/[$,%\s]/g, ""));

export function mapImportRows(ws: Workspace, rows: Record<string, string>[]): ImportRow[] {
  return rows.map((raw, i) => {
    const errors: string[] = [];
    const name = (raw.name ?? raw.client ?? "").trim();
    if (!name) errors.push("Missing name.");
    if (name.length > 60) errors.push("Name over 60 characters.");
    const svc = (raw.service ?? raw.template ?? "").trim().toLowerCase();
    const tpl = ws.templates.find((t) => t.name.toLowerCase() === svc) ?? ws.templates.find((t) => svc && t.name.toLowerCase().startsWith(svc));
    if (!tpl) errors.push(svc ? `Unknown service "${raw.service}".` : "Missing service.");
    let fee: number | null = null;
    if (raw.fee) {
      fee = num(raw.fee);
      if (!Number.isFinite(fee) || fee < 0) errors.push("Fee must be a number.");
    }
    let h: number | null = null;
    if (raw.hours) {
      h = num(raw.hours);
      if (!Number.isFinite(h) || h <= 0) errors.push("Hours must be above zero.");
    }
    let due: string | null = null;
    if (raw.due) {
      if (/^\d{4}-\d{2}-\d{2}$/.test(raw.due)) due = raw.due;
      else errors.push("Due must be yyyy-mm-dd.");
    }
    let p: number | null = null;
    if (raw.chance) {
      p = num(raw.chance);
      if (raw.chance.includes("%") || p > 1) p = p / 100;
      if (!(p >= 0 && p <= 1)) errors.push("Chance must be 0 to 100%.");
    }
    const dup = ws.clients.some((c) => c.name.toLowerCase() === name.toLowerCase());
    if (dup) errors.push("A client with this name already exists.");
    return {
      line: i + 2,
      raw,
      templateName: tpl?.name ?? null,
      errors,
      value: errors.length
        ? null
        : { clientName: name, kind: tpl!.id === "tpl-business" ? "business" : "individual", templateId: tpl!.id, fee, effortHours: h, dueDate: due, probability: p, referral: "Imported" },
    };
  });
}
