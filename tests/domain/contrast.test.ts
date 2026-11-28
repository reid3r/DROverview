import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

/** WCAG contrast for every text/background token pair, in both themes. */
function tokens(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const m of block.matchAll(/--([a-z0-9-]+):\s*(#[0-9a-fA-F]{6})/g)) out[m[1]] = m[2];
  return out;
}
function lum(hex: string) {
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255).map((v) => (v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4));
  return 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
}
function ratio(a: string, b: string) {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
}
const css = readFileSync("src/ui/styles.css", "utf8");
const light = tokens(css.slice(css.indexOf(":root {"), css.indexOf("@media (prefers-color-scheme: dark)")));
const darkStart = css.indexOf(':root[data-theme="dark"]');
const dark = { ...light, ...tokens(css.slice(darkStart, css.indexOf("}", darkStart))) };

const PAIRS: [string, string, number][] = [
  ["text", "bg", 4.5], ["text", "surface", 4.5], ["text-2", "surface", 4.5], ["text-3", "surface", 4.5], ["text-3", "surface-2", 4.5], ["text-3", "bg", 4.5], ["text-3", "surface-sunk", 4.5],
  ["accent", "surface", 4.5], ["accent-text", "accent-soft", 4.5], ["on-accent", "accent", 4.5],
  ["success", "success-soft", 4.5], ["warning", "warning-soft", 4.5], ["danger", "danger-soft", 4.5], ["danger", "surface", 4.5],
  ["text-2", "warning-soft", 4.5], ["focus", "surface", 3], ["border-strong", "surface", 1.5],
];

describe("color contrast (WCAG 2.x)", () => {
  for (const [name, theme] of [["light", light], ["dark", dark]] as const) {
    for (const [fg, bg, min] of PAIRS) {
      it(`${name}: ${fg} on ${bg} >= ${min}`, () => {
        expect(theme[fg], `${fg} missing`).toBeDefined();
        expect(ratio(theme[fg], theme[bg])).toBeGreaterThanOrEqual(min);
      });
    }
  }
});
