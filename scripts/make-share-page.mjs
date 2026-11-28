// Builds the page file for the private claude.ai share link from dist-artifact/index.html.
// The host adds its own <html>/<head>/<body>, so the page keeps only title, styles, root and script.
import { readFileSync, writeFileSync, rmSync } from "node:fs";
const html = readFileSync("dist-artifact/index.html", "utf8");
const js = html.match(/src="(\.\/assets\/index-[^"]+\.js)"/)[1];
const css = html.match(/href="(\.\/assets\/index-[^"]+\.css)"/)[1];
writeFileSync(
  "dist-artifact/droverview.html",
  `<title>DROverview</title>
<meta name="description" content="DROverview: decision support and workflow for a small tax and advisory practice. Demo with fictional data." />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="${css}" />
<div id="root"></div>
<noscript>DROverview needs JavaScript to run.</noscript>
<script type="module" src="${js}"></script>
`,
);
rmSync("dist-artifact/index.html");
console.log("dist-artifact/droverview.html ready");
