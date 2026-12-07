/**
 * End-to-end journey against a running build (npm run build && npm run preview).
 * Usage: node tests/e2e/journey.mjs [baseUrl] [screenshotDir]
 * Uses the Playwright library (no test runner). Exits non-zero on the first failed check.
 */
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

/** Screenshots for the presentation: hide passing toasts so they do not cover content. */
async function shot(page, path, opts = {}) {
  const tag = await page.addStyleTag({ content: ".toasts{display:none !important}" });
  await page.screenshot({ path, fullPage: true, ...opts });
  await tag.evaluate((n) => n.remove());
}

const require = createRequire(import.meta.url);
let playwright;
try {
  playwright = require("playwright");
} catch {
  playwright = require(`${execSync("npm root -g").toString().trim()}/playwright`);
}
const BASE = process.argv[2] ?? "http://localhost:4173/";
const SHOTS = process.argv[3] ?? "test-results/e2e";
mkdirSync(SHOTS, { recursive: true });

const results = [];
function check(name, cond, detail = "") {
  results.push({ name, ok: !!cond, detail });
  console.log(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? `  (${detail})` : ""}`);
  if (!cond) {
    process.exitCode = 1;
  }
}

const browser = await playwright.chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 950 } });
const page = await ctx.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(e.message));
// External fonts cannot load in an offline sandbox; that is not an app error.
page.on("console", (m) => m.type() === "error" && !/net::ERR_(TUNNEL_CONNECTION_FAILED|NAME_NOT_RESOLVED|INTERNET_DISCONNECTED)/.test(m.text()) && errors.push(m.text()));

/** Sign out of whatever account is active, then sign in as the named account. */
async function role(label) {
  const name = label.replace(/ \((owner|staff|client)\)$/, "");
  const menu = page.locator("button[aria-haspopup='menu']");
  const portalOut = page.getByRole("button", { name: "Sign out" }).first();
  if (await menu.isVisible().catch(() => false)) {
    await menu.click();
    await page.getByRole("menuitem", { name: "Sign out" }).click();
  } else if (await portalOut.isVisible().catch(() => false)) {
    await portalOut.click();
  }
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  // Wrong password is refused
  await page.getByLabel("Email").fill("avery@demofirm.example");
  await page.getByLabel("Password").fill("wrong");
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  if (!(await page.getByText("Email or password is incorrect.").isVisible())) throw new Error("bad password accepted");
  await page.getByRole("button", { name: "Demo accounts" }).click();
  await page.locator(".demo-accounts button", { hasText: name }).first().click();
  await page.getByRole("button", { name: "Sign in", exact: true }).click();
  await page.waitForTimeout(150);
}

try {
  // Fresh demo
  await page.goto(`${BASE}#/today`);
  await page.evaluate(() => localStorage.clear());
  await page.reload();
  await page.getByRole("heading", { name: "Sign in" }).waitFor();
  check("Signed-out visitors see the sign-in screen", true);
  await role("Avery Morgan (owner)");
  let t0 = Date.now();
  await page.getByRole("heading", { name: "Team today" }).waitFor();
  check("Owner lands on the team overview", true, `${Date.now() - t0} ms`);
  check("Today lists the pending client review", await page.getByText("Brennan & Vale LLC: Upload financial statements").isVisible());

  // 1. Plan: run optimizer and check the known demo answer
  await page.goto(`${BASE}#/plan`);
  t0 = Date.now();
  await page.getByRole("button", { name: "Get recommendation" }).click();
  await page.getByText(/^Fees after direct costs, /).waitFor({ timeout: 20000 });
  const planMs = Date.now() - t0;
  check("Plan runs in the browser", true, `${planMs} ms including worker start`);
  check("Plan objective matches the validated domain result", await page.getByText("$149,474").first().isVisible());
  check("Baseline comparison shown", await page.getByText("vs first come, first served").isVisible());
  check("Limiting resource explained", (await page.getByText(/Fully booked: /).count()) > 0);
  await page.locator(".whatif tbody tr", { hasText: "Fees after costs 20% higher" }).waitFor({ timeout: 30000 });
  const ruleRow = (t) => page.locator(".whatif tr", { hasText: t }).first().innerText();
  const bar = (t) => page.locator(".hbar", { hasText: t }).first().innerText();
  check("Bar chart: recommended vs both simple rules", (await bar("Recommended")).includes("$149,474") && (await bar("First come, first served")).includes("$125,777") && (await bar("Highest value per hour first")).includes("$119,054"));
  await page.locator(".wi-details summary").first().click();
  check("Comparison table still available", (await ruleRow("First come, first served")).includes("$125,777"));
  await page.locator(".comb-stats").waitFor({ timeout: 30000 });
  const comb = await page.locator(".comb-stats").innerText();
  check("Combinations: possible, fitting and solver steps shown", /77,760\s+possible combinations/.test(comb) && /fit the team's hours/.test(comb) && /solver steps? to prove the best/.test(comb));
  check("Combinations: checked one by one agrees with the solver", (await page.getByText(/Checking all 77,760 one by one gives the same answer/).count()) === 1);
  await page.locator(".hours-chart").waitFor({ timeout: 30000 });
  const hrsRow = (t) => page.locator(".whatif tr", { hasText: t }).first().innerText();
  check("Extra hours chart for Marcus with illustrative cost", (await hrsRow("+20 h")).includes("$1,274") && (await hrsRow("+20 h")).includes("$1,500") && (await page.locator(".wi-controls .tag").innerText()) === "Illustrative");
  await page.getByRole("button", { name: "Cost of an extra hour" }).click();
  await page.getByLabel("Cost of an extra hour").fill("50");
  await page.getByLabel("Cost of an extra hour").press("Enter");
  await page.waitForTimeout(300);
  check("Entering the real hourly cost recalculates cost, net and marks it firm input", (await hrsRow("+20 h")).includes("$1,000") && (await hrsRow("+20 h")).includes("+$274") && (await page.locator(".wi-controls .tag").innerText()) === "Firm input");
  await page.locator(".wi-controls select").selectOption("emp-priya");
  await page.locator(".whatif tr", { hasText: "Extra hours for Priya" }).waitFor({ timeout: 30000 });
  check("Extra hours chart switches person and re-solves", (await hrsRow("+80 h")).length > 0);
  check("What-if: 5 more hours for Priya re-solved", (await ruleRow("Priya +5 h")).includes("+$1,274"));
  check("What-if: fewer hours reported as not fitting", (await page.getByText("Committed work no longer fits.").count()) > 0);
  await shot(page, `${SHOTS}/01-plan.png`);
  await page.locator(".whatif").scrollIntoViewIfNeeded();
  {
    const tag = await page.addStyleTag({ content: ".toasts{display:none !important} .topbar{position:static !important}" });
    await page.locator(".whatif").screenshot({ path: `${SHOTS}/01b-plan-whatif.png` });
    await tag.evaluate((n) => n.remove());
  }

  // 2. Edit an input and see the result go stale
  await page.getByRole("button", { name: /Fee for Grace Wu/ }).click();
  await page.getByRole("textbox", { name: /Fee for Grace Wu/ }).fill("2600");
  await page.keyboard.press("Enter");
  check("Editing an input marks the plan stale", await page.getByText(/Something changed\. Click Update recommendation/).isVisible());
  await page.getByRole("button", { name: "Get recommendation" }).click();
  await page.getByText(/^Fees after direct costs, /).waitFor({ timeout: 20000 });
  check("Rerun after edit gives a current plan", await page.getByText(/^Best combination found · /).isVisible());

  // 3. Scenario: copy, reduce owner hours, run, compare; live data untouched
  await page.getByRole("button", { name: "New what-if" }).click();
  await page.getByRole("textbox", { name: "Scenario name" }).fill("Owner at 30 h");
  await page.getByRole("button", { name: "Save copy" }).click();
  await page.getByRole("button", { name: /Avery Morgan weekly hours/ }).click();
  await page.getByRole("textbox", { name: /Avery Morgan weekly hours/ }).fill("30");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Get recommendation" }).click();
  await page.getByText(/^Fees after direct costs, /).waitFor({ timeout: 20000 });
  const compareRows = await page.locator("table:has-text('Compare') tbody tr, .card:has(h2:text('What-ifs')) tbody tr").count();
  check("Scenario comparison lists live and scenario", compareRows >= 2, `${compareRows} rows`);
  await page.screenshot({ path: `${SHOTS}/02-scenario.png`, fullPage: true });
  await page.locator("#scenario").selectOption({ label: "Current data" });
  check("Live data still has original owner hours", await page.getByRole("button", { name: /Avery Morgan weekly hours: 50 h\/week/ }).isVisible());

  // 4. Apply the approved plan (live)
  const applyBtn = page.getByRole("button", { name: /Send proposals to \d+ prospects?/ });
  check("Apply button available on live data with a current run", await applyBtn.isVisible());
  await applyBtn.click();
  await page.getByText(/Moved \d+ to proposal/).waitFor();
  check("Approved prospects moved to proposal", true);

  // 5. Clients: mark a proposal signed
  await page.goto(`${BASE}#/clients`);
  await page.getByText("Lindqvist Architects").click();
  await page.getByRole("button", { name: "Client signed: start work" }).click();
  await page.getByText(/Signed\. Work and client requests are now open/).waitFor();
  check("Proposal can be marked signed", true);
  await page.screenshot({ path: `${SHOTS}/03-client-drawer.png` });
  await page.keyboard.press("Escape");

  // 6. Client portal: Daniel Ruiz submits a document
  await role("Daniel Ruiz (client)");
  await page.getByRole("heading", { name: /Hi Daniel/ }).waitFor();
  check("Client sees what they owe", await page.getByText("We need one thing from you.").isVisible());
  const portalText = await page.locator("body").innerText();
  check("Portal shows no internal fees", !/\$\d/.test(portalText));
  check("Portal shows no other clients", !portalText.includes("Hollis") && !portalText.includes("Okafor"));
  await page.locator("select[id^='f-']").selectOption("W-2_2025_sample.pdf");
  await page.getByRole("button", { name: "Send file" }).click();
  await page.getByText("Received, being reviewed").waitFor();
  check("Client submission enters review (not auto-approved)", true);

  // Mobile portal screenshot
  await page.setViewportSize({ width: 393, height: 852 });
  await page.screenshot({ path: `${SHOTS}/04-portal-mobile.png`, fullPage: true });
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth > window.innerWidth + 1);
  check("Portal has no horizontal scroll on a phone", !overflow);
  // Cross-client access: a client cannot open another client's portal
  await page.goto(`${BASE}#/portal/cl-hollis`);
  await page.waitForTimeout(300);
  const after = await page.locator("body").innerText();
  check("Client cannot view another client's portal", after.includes("do not have access") && !after.includes("Hollis"));
  await page.setViewportSize({ width: 1440, height: 950 });

  // 7. Staff (Marcus, the lead) reviews and accepts; the next step unlocks
  await role("Marcus Lee (staff)");
  await page.getByRole("heading", { name: "My day" }).waitFor();
  check("Staff land on their own work", true);
  const myText = await page.locator("main").innerText();
  check("My day excludes other people's reviews", !myText.includes("Brennan"));
  await page.getByRole("button", { name: "Team", exact: true }).click();
  await page.getByRole("heading", { name: "Team today" }).waitFor();
  check("Staff can switch to the team overview", await page.getByText("Brennan & Vale LLC: Upload financial statements").isVisible());
  await page.getByRole("button", { name: "My work" }).click();
  await page.getByText("Daniel Ruiz: Upload tax documents").first().click();
  await page.getByRole("button", { name: "Accept" }).click();
  await page.getByText("Accepted. The next step is now ready.").waitFor();
  await page.keyboard.press("Escape");
  await page.goto(`${BASE}#/work`);
  await page.getByRole("button", { name: /All open/ }).click();
  const readyNow = await page.locator("tr:has-text('Prepare return'):has-text('Daniel Ruiz')").count();
  check("Accepting the submission unlocked Prepare return", readyNow === 1);
  check("Staff navigation hides Plan", (await page.locator(".sidebar a[href='#/plan']").count()) === 0);

  // 7b. Staff review an intake questionnaire and recommend
  await page.goto(`${BASE}#/intake/eng-p-boone`); // Harbor moved to a proposal when the 12-month plan was applied
  await page.getByLabel("Summary for the owner").fill("First-year S corp, organized, good fit.");
  await page.getByRole("button", { name: "Send to owner" }).click();
  await page.getByText("Sent to the owner for approval.").waitFor();
  check("Staff submit an intake recommendation", true);

  // 8. Owner approves it, then proposes and approves a schedule
  await role("Avery Morgan (owner)");
  await page.goto(`${BASE}#/today`);
  await page.getByText("Approve intake: Boone Hardware").click();
  await page.getByRole("button", { name: "Approve", exact: true }).click();
  await page.getByText("Approved.").waitFor();
  check("Owner approves the intake recommendation", true);
  await page.keyboard.press("Escape");
  await page.goto(`${BASE}#/work/schedule`);
  t0 = Date.now();
  await page.getByRole("button", { name: /Propose schedule/ }).click();
  await page.locator(".planner").waitFor({ timeout: 30000 });
  check("Schedule proposed", true, `${Date.now() - t0} ms`);
  await shot(page, `${SHOTS}/05-schedule.png`);
  const blockTexts = await page.locator(".planner .sblock .sb-meta strong").allTextContents();
  check("Schedule shows assignments with real hours (no 0 h blocks)", blockTexts.length > 0 && blockTexts.every((x) => x.trim() !== "0 h"), `${blockTexts.length} blocks`);
  const names = await page.locator(".planner .sblock .sb-client").allTextContents();
  check("Schedule blocks show full client names", names.every((n) => n.trim().length > 0 && !n.includes("…")));
  check("Schedule says which steps are not in the proposal", (await page.getByText(/not in this proposal/).count()) > 0);
  await page.getByRole("button", { name: "List", exact: true }).click();
  await page.locator(".agenda").waitFor();
  check("Schedule list view renders", (await page.locator(".agenda .sblock").count()) > 0);
  await page.getByRole("button", { name: "Week", exact: true }).click();
  await page.setViewportSize({ width: 390, height: 844 });
  const schedOverflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  check("Phone width: no page-level horizontal scroll on the schedule", schedOverflow <= 1, `${schedOverflow}px`);
  await page.screenshot({ path: `${SHOTS}/05b-schedule-phone.png`, fullPage: true });
  await page.setViewportSize({ width: 1440, height: 950 });
  await page.getByRole("button", { name: "Approve schedule" }).click();
  await page.getByText(/Approved \d+ assignments/).waitFor();
  check("Schedule approved", true);

  // 9. Plan shows stale after workflow changes, never a silent old result
  await page.goto(`${BASE}#/plan`);
  const stale = (await page.getByText(/Something changed\. Click Update recommendation/).count()) + (await page.getByText(/Click Get recommendation/).count());
  check("Old plan is flagged as stale after real changes", stale > 0);

  // 10. Reset
  await page.locator("button[aria-haspopup='menu']").click();
  await page.getByRole("menuitem", { name: "Reset demo data" }).click();
  await page.getByText("Demo reset to the original fictional data.").waitFor();
  await page.goto(`${BASE}#/today`);
  check("Reset restores seed", await page.getByText("Brennan & Vale LLC: Upload financial statements").isVisible());

  // 11. Other screens render without errors
  for (const r of ["plan/pricing", "plan/screening", "plan/reserve", "plan/hiring", "performance", "settings/team", "settings/templates", "settings/model"]) {
    await page.goto(`${BASE}#/${r}`);
    await page.waitForTimeout(250);
  }
  await page.goto(`${BASE}#/plan/hiring`);
  await page.getByRole("button", { name: /Run the year [\d,]+ times/ }).click();
  await page.getByText(/Typical year /).first().waitFor({ timeout: 30000 });
  check("Hiring simulation runs", true);
  check("No page errors during the journey", errors.length === 0, errors.slice(0, 3).join(" | "));
} catch (e) {
  check("Journey completed without exceptions", false, e.message.split("\n")[0]);
  await page.screenshot({ path: `${SHOTS}/failure.png`, fullPage: true });
} finally {
  await browser.close();
  const failed = results.filter((r) => !r.ok).length;
  console.log(`\n${results.length - failed} passed, ${failed} failed`);
}
