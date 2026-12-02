import { readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { buildStandalone } from "./standalone.mjs";

const read = (path) => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const out = new URL("../.build/", import.meta.url);
mkdirSync(out, { recursive: true });
const html = buildStandalone({
  template: read("demo/template.html"),
  style: read("demo/style.css"),
  script: read(".build/demo.js")
});
writeFileSync(new URL("index.html", out), html, "utf8");
console.log("Built aaiaw-core/.build/index.html");
