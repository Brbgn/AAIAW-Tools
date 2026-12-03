import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { buildStandalone } from "./standalone.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const out = new URL("../.build/", import.meta.url);
mkdirSync(out, { recursive: true });
// Reuse the exact existing vendored JSZip script, including its attribution.
// No new runtime package or network dependency; fail closed if the source changes shape.
const excel = read("../03-Excel-Difference-Detective/index.html");
const vendor = excel.match(/<script>\s*(\/\*![\s\S]*?JSZip v3\.10\.1[\s\S]*?)<\/script>/);
if (!vendor || !vendor[1].includes("pako") || !vendor[1].includes("Dual licenced")) {
  throw new Error("Expected existing licensed JSZip bundle");
}
const html = buildStandalone({
  template: read("demo/template.html"),
  style: read("demo/style.css"),
  script: vendor[1] + "\n" + read(".build/demo.js")
});
writeFileSync(new URL("index.html", out), html, "utf8");
const studio = html.replace("<title>AAIAW Core | Foundation preview</title>", "<title>AAIAW Performance Management Studio | Candidate</title>")
  .replace("<h1>AAIAW Core</h1>", "<h1>Performance Management Studio</h1>")
  .replace("Data pipeline preview | Version", "Studio candidate | Core version");
writeFileSync(new URL("performance-studio.html", out), studio, "utf8");
console.log("Built aaiaw-core/.build/index.html and performance-studio.html");

// The public episode uses the exact same compiled Core. Synchronize its tracked
// index.html explicitly after building, then verify equality in the test suite.
const sample = studio.match(/<div class="studio-example">[\s\S]*?<\/div>/);
const engineering = studio.match(/<section aria-labelledby="preview-title">[\s\S]*?<\/section>/);
if (!sample || !engineering) throw new Error("Public Studio template anchors missing");
const welcome = '<section class="studio-welcome" aria-labelledby="welcome-title"><h2 id="welcome-title">Start with a fictional example</h2><p>Turn separate business exports into a reusable data workflow. Try an example first, or import your own approved file below. After loading an example, open Workflows and select Preview workflow.</p>' + sample[0] + '<p><a href="#workflow-title">Go to workflow preview</a> · <a href="#import-title">Import a file instead</a></p></section>';
const studioEntry = JSON.parse(read("../development/config/apps.json"))
  .find((app) => app.episode === 6 && app.slug === "06-Performance-Management-Studio");
if (!studioEntry || !/^\d+\.\d+\.\d+$/.test(studioEntry.version)) {
  throw new Error("Missing or invalid public Studio version in the application registry");
}
const publicStudio = studio
  .replace('<title>AAIAW Performance Management Studio | Candidate</title>', '<title>Performance Management Studio | AAIAW #06</title>')
  .replace('Studio candidate | Core version', `AAIAW Episode #06 · v${studioEntry.version} · Core`)
  .replace('Engineering candidate · Use fictional data only · No automatic persistence', 'Local processing · No automatic persistence · Use fictional or approved data')
  .replace(sample[0], '')
  .replace(engineering[0], welcome)
  .replace('Universal import preview', 'Import your data')
  .replace('KPI and analytics preview', 'Configure KPIs and analytics');
writeFileSync(new URL("public-studio.html", out), publicStudio, "utf8");
console.log("Built public Studio episode artifact");
