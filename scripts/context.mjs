// Session briefing for collaborators and their Claude instances.
// Usage: npm run context   (run `git fetch origin --prune` first for fresh data)
import { execSync } from "node:child_process";
import { readFileSync, existsSync } from "node:fs";

const sh = (cmd) => {
  try {
    return execSync(cmd, { stdio: ["ignore", "pipe", "ignore"] }).toString().trimEnd();
  } catch {
    return "";
  }
};
const line = (t) => console.log(`\n=== ${t} ===`);

const branch = sh("git rev-parse --abbrev-ref HEAD");
const hasMain = !!sh("git rev-parse --verify --quiet origin/main");
const base = hasMain ? "origin/main" : "HEAD";

line("You are on");
console.log(branch || "(unknown)");
const dirty = sh("git status --porcelain");
console.log(dirty ? `Uncommitted changes:\n${dirty}` : "No uncommitted changes.");
if (hasMain) {
  const counts = sh(`git rev-list --left-right --count ${base}...HEAD`);
  if (counts) {
    const [behind, ahead] = counts.split(/\s+/).map(Number);
    console.log(`Compared with ${base}: ${behind} commit(s) behind, ${ahead} commit(s) ahead.${behind ? " Merge it before opening a pull request: git merge " + base : ""}`);
  }
}
if (!hasMain) console.log("Note: there is no origin/main yet. See COLLABORATION.md, one-time setup.");

line(hasMain ? "Recent commits on origin/main" : "Recent commits on your branch");
console.log(sh(`git log ${base} -12 --date=short --format="%h %ad %an: %s"`) || "(none)");

line("Other branches (most recent first)");
const branches = sh(`git for-each-ref --sort=-committerdate refs/remotes/origin --format="%(refname:short)|%(committerdate:short)|%(authorname)|%(subject)"`)
  .split("\n")
  .filter((l) => l && !l.startsWith("origin/HEAD") && !l.startsWith("origin/main|") && !l.startsWith(`origin/${branch}|`) && !l.startsWith("origin|"));
for (const b of branches) {
  const [name, date, who, subject] = b.split("|");
  const short = name.replace(/^origin\//, "");
  const notMerged = hasMain ? sh(`git rev-list --count origin/main..${name}`) : "?";
  const files = hasMain ? sh(`git diff --name-only origin/main...${name}`).split("\n").filter(Boolean) : [];
  console.log(`- ${short} (${date}, ${who}, ${notMerged} unmerged commit(s)): ${subject}`);
  if (files.length) console.log(`    files: ${files.slice(0, 8).join(", ")}${files.length > 8 ? ` and ${files.length - 8} more` : ""}`);
}
if (!branches.length) console.log("(no other branches)");

if (hasMain) {
  const mine = sh(`git diff --name-only origin/main...HEAD`).split("\n").filter(Boolean);
  const overlaps = [];
  for (const b of branches) {
    const name = b.split("|")[0];
    const theirs = new Set(sh(`git diff --name-only origin/main...${name}`).split("\n").filter(Boolean));
    const both = mine.filter((f) => theirs.has(f));
    if (both.length) overlaps.push(`${name.replace(/^origin\//, "")}: ${both.join(", ")}`);
  }
  line("Possible overlap with your branch");
  console.log(overlaps.length ? overlaps.join("\n") : "None found.");
}

line("In progress (ROADMAP.md)");
if (existsSync("ROADMAP.md")) {
  const md = readFileSync("ROADMAP.md", "utf8");
  const m = md.match(/## In progress[\s\S]*?(\n\|[\s\S]*?)(\n\n|\n## )/);
  console.log(m ? m[1].trim() : "(table not found)");
}

line("Next");
console.log("Read CHANGELOG.md (newest first) and docs/DECISIONS.md before changing behavior. List open pull requests with your GitHub tools.");
