/**
 * Intake screening. The questionnaire does not ask about past advisors, so the reviewer records
 * two things from talking with the prospect. The owner's rule: someone who has changed CPAs or
 * strategists often and did not act on earlier advice is usually not a fit. Rules only flag;
 * the owner decides.
 */
import type { IntakeAnswers, IntakeReview } from "./types";

export function ruleFlag(checks: IntakeReview["checks"] | null | undefined): "decline" | "review" | null {
  if (!checks) return null;
  if (checks.changedAdvisorsOften && checks.ignoredPastAdvice) return "decline";
  if (checks.changedAdvisorsOften || checks.ignoredPastAdvice) return "review";
  return null;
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
