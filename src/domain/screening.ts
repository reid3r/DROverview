/**
 * Intake screening rules. Rules only flag; the owner decides.
 * Owner rule: a volatile history with other CPAs or strategists, combined with not implementing
 * earlier recommendations, makes an otherwise profitable prospect a poor fit.
 */
import type { IntakeAnswers, ScreeningSettings } from "./types";

export interface ScreeningFlag {
  level: "decline" | "review";
  text: string;
}

export function screenIntake(i: IntakeAnswers | null, s: ScreeningSettings): ScreeningFlag[] {
  if (!i) return [];
  const flags: ScreeningFlag[] = [];
  const many = i.priorAdvisors3y !== null && i.priorAdvisors3y >= s.priorAdvisorsThreshold;
  const ignored = i.implementedAdvice === "no";
  if (many && ignored) flags.push({ level: "decline", text: `${i.priorAdvisors3y} advisors in 3 years and past advice not implemented` });
  else if (many) flags.push({ level: "review", text: `${i.priorAdvisors3y} advisors in 3 years` });
  else if (ignored) flags.push({ level: "review", text: "Past advice not implemented" });
  if (i.priorAdvisors3y === null || i.implementedAdvice === null) flags.push({ level: "review", text: "Advisor history not answered" });
  return flags;
}

export const INCOME_LABEL: Record<NonNullable<IntakeAnswers["incomeRange"]>, string> = {
  "under-100k": "Under $100k",
  "100k-250k": "$100k to $250k",
  "250k-500k": "$250k to $500k",
  "500k-1m": "$500k to $1M",
  "over-1m": "Over $1M",
};
export const CONTACT_LABEL: Record<NonNullable<IntakeAnswers["advisorContact"]>, string> = {
  never: "Never",
  yearly: "Once a year",
  quarterly: "Quarterly",
  ongoing: "Throughout the year",
};
export const REC_LABEL = { "take-on": "Take on", decline: "Decline", "more-info": "Ask for more information" } as const;
