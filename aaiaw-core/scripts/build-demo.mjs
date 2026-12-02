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
console.log("Built aaiaw-core/.build/index.html");
