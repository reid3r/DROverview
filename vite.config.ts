import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

/**
 * Firm branding (logo, name) lives in brand/ (committed now that the repository is private).
 * private/brand/ is still read as a local override. With VITE_NO_BRAND=1 (the shared claude.ai
 * build) or without a logo, the app shows the neutral DROverview mark.
 */
function brand(): Plugin {
  const id = "virtual:brand";
  return {
    name: "droverview-brand",
    resolveId: (s) => (s === id ? "\0" + id : null),
    load(s) {
      if (s !== "\0" + id) return null;
      const dir = [resolve(__dirname, "private/brand"), resolve(__dirname, "brand")].find((d) => existsSync(resolve(d, "logo.png"))) ?? resolve(__dirname, "brand");
      const logo = resolve(dir, "logo.png");
      if (process.env.VITE_NO_BRAND === "1" || !existsSync(logo)) return "export default null;";
      const meta = existsSync(resolve(dir, "brand.json")) ? JSON.parse(readFileSync(resolve(dir, "brand.json"), "utf8")) : {};
      return `import logo from ${JSON.stringify(logo + "?url")};\nexport default { logo, name: ${JSON.stringify(meta.name ?? "")}, short: ${JSON.stringify(meta.short ?? meta.name ?? "")} };`;
    },
  };
}

// base "./" keeps the build portable (GitHub Pages subpath or any static host).
export default defineConfig({
  base: "./",
  plugins: [react(), brand()],
  worker: { format: "es" },
});
