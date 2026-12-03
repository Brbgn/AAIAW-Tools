import { createHash } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { buildStandalone } from "./standalone.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const out = new URL("../.build/", import.meta.url);
mkdirSync(out, { recursive: true });
// Verify the vendored script against the reviewed npm distribution. Keep the
// source whitespace when compiling, so the existing standalone output is stable.
const excel = read("../03-Excel-Difference-Detective/index.html");
const { jszip } = JSON.parse(read("../development/config/vendor-runtime.json"));
const vendor = Array.from(excel.matchAll(/<script(?:\s[^>]*)?>\s*(\/\*![\s\S]*?)<\/script>/g))
  .map((match) => match[1])
  .filter((script) => script.includes("JSZip v" + jszip.version + " -"));
const digest = vendor.length === 1
  ? createHash("sha256").update(vendor[0].trim(), "utf8").digest("hex")
  : "";
if (digest !== jszip.bundleSha256) {
  throw new Error("Vendored JSZip does not match the reviewed npm bundle");
}
const html = buildStandalone({
  template: read("demo/template.html"),
  style: read("demo/style.css"),
  script: vendor[0] + "\n" + read(".build/demo.js")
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
const welcome = '<section class="studio-welcome" aria-labelledby="welcome-title"><h2 id="welcome-title">Start with a fictional example</h2><p>Choose a contact center, sales, or logistics example. Load it, then use Preview workflow to see the metrics the Studio calculates.</p>' + sample[0] + '<p><a href="#workflow-title">Go to workflow preview</a> · <a href="#import-title">Import a file instead</a></p></section>';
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
