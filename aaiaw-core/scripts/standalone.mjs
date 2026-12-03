import { createHash } from "node:crypto";

const lf = (value) => value.replace(/\r\n?/g, "\n");
const hash = (value) => createHash("sha256").update(value, "utf8").digest("base64");

/** Trusted build-time source only. Never pass imported user content into this function. */
export function buildStandalone({ template, script, style }) {
  template = lf(template);
  script = lf(script);
  style = lf(style);
  if (/<\/script/i.test(script) || /<\/style/i.test(style)) {
    throw new Error("Inline source contains a closing HTML tag");
  }
  const appearanceHash = (tag) => {
    const match = template.match(new RegExp(`<${tag} id="aaiaw-appearance-${tag}">([\\s\\S]*?)</${tag}>`));
    return match ? " 'sha256-" + hash(match[1]) + "'" : "";
  };
  const replacements = {
    "{{CSP}}": "default-src 'none'; script-src 'sha256-" + hash(script) + "'" + appearanceHash("script") +
      "; style-src 'sha256-" + hash(style) + "'" + appearanceHash("style") +
      "; connect-src 'none'; img-src data:; base-uri 'none'; form-action 'none'; object-src 'none'",
    "{{STYLE}}": style,
    "{{SCRIPT}}": script
  };
  for (const token of Object.keys(replacements)) {
    if (template.split(token).length !== 2) throw new Error("Expected exactly one " + token);
  }
  return template.replace(' data-aaiaw-raw-template', '').replace('<script type="application/x-aaiaw-template">{{SCRIPT}}</script>', '<script>{{SCRIPT}}</script>')
    .replace(/\{\{(?:CSP|STYLE|SCRIPT)\}\}/g, (token) => replacements[token]);
}
