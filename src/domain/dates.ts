import type { ISODate } from "./types";

export function parseISO(d: ISODate): Date {
  const [y, m, day] = d.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, day));
}

export function toISO(d: Date): ISODate {
  return d.toISOString().slice(0, 10);
}

export function addDays(d: ISODate, n: number): ISODate {
  const x = parseISO(d);
  x.setUTCDate(x.getUTCDate() + n);
  return toISO(x);
}

/** 1 = Monday ... 7 = Sunday */
export function weekday(d: ISODate): number {
  const w = parseISO(d).getUTCDay();
  return w === 0 ? 7 : w;
}

export function isWorkday(d: ISODate): boolean {
  return weekday(d) <= 5;
}

export function addWorkdays(d: ISODate, n: number): ISODate {
  let x = d;
  let k = 0;
  const step = n >= 0 ? 1 : -1;
  while (k < Math.abs(n)) {
    x = addDays(x, step);
    if (isWorkday(x)) k++;
  }
  return x;
}

export function nextWorkday(d: ISODate): ISODate {
  let x = d;
  while (!isWorkday(x)) x = addDays(x, 1);
  return x;
}

export function workdaysFrom(start: ISODate, count: number): ISODate[] {
  const out: ISODate[] = [];
  let x = nextWorkday(start);
  while (out.length < count) {
    if (isWorkday(x)) out.push(x);
    x = addDays(x, 1);
  }
  return out;
}

export function daysBetween(a: ISODate, b: ISODate): number {
  return Math.round((parseISO(b).getTime() - parseISO(a).getTime()) / 86400000);
}

export function workdaysBetween(a: ISODate, b: ISODate): number {
  // number of workdays after a up to and including b (negative if b < a)
  if (a === b) return 0;
  const sign = b > a ? 1 : -1;
  let x = a;
  let n = 0;
  while (x !== b) {
    x = addDays(x, sign);
    if (isWorkday(x)) n += sign;
  }
  return n;
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const DAYS = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export function fmtDate(d: ISODate | null, withDay = false): string {
  if (!d) return "Not set";
  const x = parseISO(d);
  const s = `${MONTHS[x.getUTCMonth()]} ${x.getUTCDate()}`;
  return withDay ? `${DAYS[x.getUTCDay()]} ${s}` : s;
}

/** Plain relative phrase: "today", "tomorrow", "in 3 days", "2 days ago". */
export function relDay(today: ISODate, d: ISODate | null): string {
  if (!d) return "no date";
  const n = daysBetween(today, d);
  if (n === 0) return "today";
  if (n === 1) return "tomorrow";
  if (n === -1) return "yesterday";
  if (n > 1) return `in ${n} days`;
  return `${-n} days ago`;
}

export function nowStamp(today: ISODate, clockMinutes = 9 * 60): string {
  const h = Math.floor(clockMinutes / 60);
  const m = clockMinutes % 60;
  return `${today}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00`;
}
