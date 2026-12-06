/**
 * "Export for Excel": inputs and results as CSV so a teammate can rebuild and check the numbers.
 * Where the host blocks downloads (the shared claude.ai page), the CSV is copied to the clipboard
 * instead; paste it into cell A1 of an empty sheet.
 */
import { CAN_DOWNLOAD } from "../ui/components";
import { toast } from "./store";

export function toCsv(rows: (string | number | null | undefined)[][]): string {
  const cell = (v: string | number | null | undefined) => {
    if (v === null || v === undefined) return "";
    const s = String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return rows.map((r) => r.map(cell).join(",")).join("\r\n");
}

export async function downloadCsv(name: string, rows: (string | number | null | undefined)[][]) {
  const text = toCsv(rows);
  if (CAN_DOWNLOAD) {
    const url = URL.createObjectURL(new Blob(["﻿" + text], { type: "text/csv;charset=utf-8" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(`Saved ${name}.`, "success");
    return;
  }
  try {
    // Excel pastes tab-separated text into columns.
    await navigator.clipboard.writeText(rows.map((r) => r.map((v) => (v === null || v === undefined ? "" : String(v))).join("\t")).join("\n"));
    toast("Copied. Paste into cell A1 of an empty Excel sheet.", "success");
  } catch {
    toast("This page cannot save or copy files. Run the app locally to export.", "error");
  }
}
