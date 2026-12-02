/** Fictional foundation smoke demo, not a production Studio. */
(() => {
  const version = document.getElementById("version");
  const button = document.getElementById("run-check");
  const output = document.getElementById("result");
  if (!version) throw new Error("Core version markup is incomplete");
  version.textContent = AAIAWCore.VERSION;
  // The public Studio omits the engineering smoke controls.
  if (!button && !output) return;
  if (!(button instanceof HTMLButtonElement && output)) throw new Error("Foundation demo markup is incomplete");
  button.addEventListener("click", () => {
    const result = AAIAWCore.success("Foundation check passed. No business data was processed.");
    output.textContent = result.status === "ok" ? result.value : "Foundation check failed.";
  });
})();

(() => {
  const inputElement = document.getElementById("source-file");
  const sheetElement = document.getElementById("sheet");
  const delimiterElement = document.getElementById("delimiter");
  const statusElement = document.getElementById("import-status");
  const previewElement = document.getElementById("preview");
  if (!(inputElement instanceof HTMLInputElement && sheetElement instanceof HTMLSelectElement &&
      delimiterElement instanceof HTMLSelectElement && statusElement && previewElement)) throw new Error("Import preview markup missing");
  // Capture validated, explicitly typed references for the asynchronous handlers.
  const fileInput: HTMLInputElement = inputElement;
  const selector: HTMLSelectElement = sheetElement;
  const delimiter: HTMLSelectElement = delimiterElement;
  const status: HTMLElement = statusElement;
  const preview: HTMLElement = previewElement;
  let session: AAIAWCore.ImportSession | undefined, revision = 0;
  let controller: AbortController | undefined;
  function clearPreview(){preview.replaceChildren();AAIAWCore.setPreviewKeyboardRegion(preview);}
  function show(table: AAIAWCore.RawTable, diagnostics: readonly AAIAWCore.Diagnostic[]) {
    preview.replaceChildren();
    status.textContent = table.rows.length + " raw rows · " + table.columnCount + " columns · " + table.sheet +
      (diagnostics.length ? " · " + diagnostics.map(d => d.message).join(" ") : "");
    const grid = document.createElement("table");
    const caption = grid.createCaption(); caption.textContent = "First 20 raw rows and 10 columns";
    const header = grid.createTHead().insertRow();
    const rowHead = document.createElement("th"); rowHead.textContent = "Row"; rowHead.scope = "col"; header.append(rowHead);
    for (let i = 1; i <= Math.min(table.columnCount, 10); i++) {
      const th = document.createElement("th"); th.scope = "col"; th.textContent = table.objectKeys?.[i-1] ?? "Column " + i; header.append(th);
    }
    const body = grid.createTBody();
    for (const row of table.rows.slice(0, 20)) {
      const tr = body.insertRow(); tr.insertCell().textContent = String(row.sourceRow);
      for (let i = 1; i <= Math.min(table.columnCount, 10); i++) {
        const cell = row.cells.find(item => item.sourceColumn === i);
        const td = tr.insertCell();
        td.textContent = cell?.status === "unavailable" ? "[Formula unavailable]" : cell?.status === "invalid" ? "[Invalid] " + String(cell.raw ?? "") : String(cell?.raw ?? "");
      }
    }
    preview.append(grid);
    AAIAWCore.setPreviewKeyboardRegion(preview,"Raw data preview");
    AAIAWMappingPreview.setTable(table);
  }
  async function selectSheet() {
    if (!session) return;
    controller?.abort(); controller = new AbortController();
    const current = ++revision;
    AAIAWMappingPreview.setTable(); clearPreview(); status.textContent = "Reading selection…";
    const result = await session.readSelection(selector.value, controller.signal);
    if (current !== revision) return;
    if (result.status === "ok") show(result.value, result.diagnostics);
    else status.textContent = result.status === "cancelled" ? "Cancelled." : result.diagnostics.map(d => d.message).join(" ");
  }
  async function load() {
    controller?.abort(); controller = new AbortController();
    const current = ++revision;
    AAIAWMappingPreview.setTable(); session = undefined; selector.replaceChildren(); selector.disabled = true; clearPreview();
    const file = fileInput.files?.[0];
    if (!file) { status.textContent = "Select a file."; return; }
    status.textContent = "Inspecting file…";
    const selected = delimiter.value === "tab" ? "\t" : delimiter.value;
    const options: AAIAWCore.ImportOptions = { signal: controller.signal,
      ...(selected === "," || selected === ";" || selected === "\t" ? { delimiter: selected } : {}) };
    const result = await AAIAWCore.inspectFile(file, options);
    if (current !== revision) return;
    if (result.status !== "ok") { status.textContent = result.status === "cancelled" ? "Cancelled." : result.diagnostics.map(d => d.message).join(" "); return; }
    session = result.value;
    for (const sheet of session.sheets) {
      const option = document.createElement("option"); option.value = sheet.id; option.textContent = sheet.name + (sheet.hidden ? " (hidden)" : ""); selector.append(option);
    }
    selector.disabled = false; await selectSheet();
  }
  fileInput.addEventListener("change", () => { void load(); });
  delimiter.addEventListener("change", () => { void load(); });
  selector.addEventListener("change", () => { void selectSheet(); });
})();

// Keep section links in step with the existing panel availability.
(() => {
  const links = new Map<HTMLElement, HTMLAnchorElement>();
  document.querySelectorAll<HTMLAnchorElement>('.studio-nav a[href^="#"]').forEach(link => {
    const panel = document.getElementById(link.hash.slice(1))?.closest("section");
    if (panel) links.set(panel, link);
  });
  const sync = () => links.forEach((link, panel) => { link.hidden = panel.hidden; });
  const observer = new MutationObserver(sync);
  links.forEach((_link, panel) => observer.observe(panel, { attributes: true, attributeFilter: ["hidden"] }));
  sync();
})();
