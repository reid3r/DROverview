// Builds the page for the private claude.ai share link from dist-artifact/index.html:
// a complete HTML document (doctype first) that loads the built script, styles, worker and solver.
import { readFileSync, writeFileSync } from "node:fs";
const html = readFileSync("dist-artifact/index.html", "utf8");
const js = html.match(/src="(\.\/assets\/index-[^"]+\.js)"/)[1];
const css = html.match(/href="(\.\/assets\/index-[^"]+\.css)"/)[1];
writeFileSync(
  "dist-artifact/index.html",
  `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<title>DROverview</title>
<meta name="description" content="DROverview: decision support and workflow for a small tax and advisory practice. Demo with fictional data." />
<link rel="preconnect" href="https://fonts.googleapis.com" />
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin />
<link href="https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600&family=Source+Serif+4:opsz,wght@8..60,600&display=swap" rel="stylesheet" />
<link rel="stylesheet" href="${css}" />
</head>
<body>
<div id="root"></div>
<noscript>DROverview needs JavaScript to run.</noscript>
<script type="module" src="${js}"></script>
</body>
</html>
`,
);
console.log("dist-artifact/index.html ready");
