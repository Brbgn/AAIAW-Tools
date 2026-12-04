/** Isolated preview: never replaces the working dataset, recipe or project. */
(() => {
  function control<K extends keyof HTMLElementTagNameMap>(id: string, tag: K): HTMLElementTagNameMap[K] {
    const node = document.getElementById("weekly-" + id);
    if (!node || node.tagName.toLowerCase() !== tag) throw new Error("Missing weekly report control: " + id);
    return node as HTMLElementTagNameMap[K];
  }
  const runbookFile = control("runbook", "input"), source = control("file", "input"),
    clearSource = control("clear", "button"), sourceSummary = control("source-summary", "p"),
    review = control("review", "div"), config = control("config", "p"), grouping = control("grouping", "p"), metrics = control("metrics", "ul"),
    details = control("details", "pre"), confirm = control("confirm", "input"),
    preview = control("preview", "button"), cancel = control("cancel", "button"),
    status = control("status", "p"), createLink = control("create-link", "p"), trace = control("trace", "div"), results = control("result", "div"),
    chart = control("chart", "div"), scores = control("scores", "div"), exportButton = control("export", "button");

  let runbook: AAIAWCore.WeeklyRunbook | undefined, table: AAIAWCore.RawTable | undefined;
  let report: AAIAWCore.ReportTable | undefined, revision = 0, controller: AbortController | undefined;
  function clearResults() {
    revision++;
    controller?.abort();
    controller = undefined;
    report = undefined;
    for (const region of [trace, results, chart, scores]) {
      region.replaceChildren();
      AAIAWCore.setPreviewKeyboardRegion(region);
    }
    exportButton.hidden = exportButton.disabled = true;
    cancel.hidden = cancel.disabled = true;
  }
  function updateButtons() {
    confirm.disabled = !table || !!controller;
    preview.disabled = !(runbook && table && confirm.checked) || !!controller;
  }
  function explain(result: AAIAWCore.Result<unknown>) {
    return result.diagnostics.map(item => item.message).join(" ");
  }
  function describe(value: AAIAWCore.WeeklyRunbook) {
    const p = value.profile;
    config.textContent = p.format.toUpperCase() + (p.format === "xlsx" ? ", worksheet " + p.sheet : "") +
      (p.format === "json" ? ", object keys" : p.headerRow ? ", header row " + p.headerRow : ", no header row") +
      " · " + p.mappings.length + " mapped field" + (p.mappings.length === 1 ? "" : "s") +
      " · " + value.recipe.steps.length + " workflow step" + (value.recipe.steps.length === 1 ? "" : "s");
    metrics.replaceChildren();
    // Imported recipes are deeply checked against the actual output schema during preview.
    const short = (v: unknown) => typeof v === "string" ? v.slice(0, 100) : "";
    const header = (v: unknown) => short(v) && (p.mappings.find(m => m.targetFieldId === v)?.observedHeader || short(v));
    const analysis = value.recipe.analysis!;
    const groupBy = Array.isArray(analysis.options.groupBy) ? analysis.options.groupBy.map(header).filter(Boolean).join(", ") : "";
    grouping.textContent = "Group by: " + (groupBy || "no groups specified") +
      (value.recipe.steps.length ? " · Check the workflow steps below before confirming." : "");
    for (const d of analysis.definitions) {
      if (!d || typeof d !== "object") continue;
      const item = document.createElement("li");
      const numerator = header(d.numeratorField), denominator = header(d.denominatorField);
      const aggregation = d.aggregation === "ratio" && numerator && denominator ?
        "sum(" + numerator + ") ÷ sum(" + denominator + ")" + (d.ratioScale === 100 ? " × 100" : "") :
        [short(d.aggregation), header(d.valueField)].filter(Boolean).join(" ");
      const grain = Array.isArray(d.grain) ? d.grain.map(header).filter(Boolean).join(", ") : "";
      item.textContent = (short(d.name) || "Unnamed KPI") + (aggregation ? ": " + aggregation : "") +
        (short(d.unit) ? " (" + short(d.unit) + ")" : "") +
        (grain ? " · Row grain: " + grain : "") +
        (d.expression ? " · Review the expression below." : "");
      metrics.append(item);
    }
    details.textContent = JSON.stringify({ mappings: p.mappings, recipe: value.recipe }, null, 2);
  }

  runbookFile.addEventListener("change", async () => {
    clearResults();
    runbook = table = undefined;
    confirm.checked = false;
    source.value = "";
    sourceSummary.hidden = clearSource.hidden = true;
    source.disabled = review.hidden = true;
    createLink.hidden = false;
    metrics.replaceChildren();
    details.textContent = "";
    updateButtons();
    const current = revision, file = runbookFile.files?.[0];
    if (!file) { status.textContent = "Choose a saved runbook to start."; return; }
    if (file.size > AAIAWCore.WEEKLY_RUNBOOK_MAX_BYTES) { status.textContent = "The report runbook is too large."; return; }
    status.textContent = "Reading the report runbook…";
    try {
      const text = await file.text();
      if (current !== revision) return;
      const decoded = AAIAWCore.decodeWeeklyRunbook(text);
      if (decoded.status !== "ok") { status.textContent = explain(decoded); return; }
      runbook = decoded.value;
      describe(runbook);
      source.disabled = review.hidden = false;
      createLink.hidden = true;
      status.textContent = "Runbook loaded. Choose this week’s export.";
    } catch {
      if (current === revision) status.textContent = "Could not read the report runbook.";
    }
  });

  async function checkSource() {
    clearResults();
    table = undefined;
    confirm.checked = false;
    updateButtons();
    const file = source.files?.[0], saved = runbook;
    sourceSummary.hidden = true;
    clearSource.hidden = !file;
    if (!saved || !file) { status.textContent = "Choose this week’s export."; return; }
    const current = revision, active = new AbortController();
    controller = active;
    status.textContent = "Checking the export against the saved mapping…";
    try {
      const p = saved.profile;
      const inspected = await AAIAWCore.inspectFile(file, { signal: active.signal, ...(p.delimiter ? { delimiter: p.delimiter } : {}) });
      if (current !== revision) return;
      if (inspected.status !== "ok") { status.textContent = explain(inspected); return; }
      const session = inspected.value, sheets = session.sheets.filter(sheet => sheet.name === p.sheet);
      if (session.format !== p.format || sheets.length !== 1) {
        status.textContent = "The file format or worksheet changed. Use the original format and worksheet, or review the mapping in Import.";
        return;
      }
      const read = await session.readSelection(sheets[0]!.id, active.signal);
      if (current !== revision) return;
      if (read.status !== "ok") { status.textContent = explain(read); return; }
      const checked = AAIAWCore.checkProfileDrift(read.value, p);
      if (checked.status !== "ok") { status.textContent = explain(checked); return; }
      table = read.value;
      sourceSummary.textContent = file.name + " · " + table.rows.length + " raw rows";
      sourceSummary.hidden = false;
      status.textContent = "The saved layout matches. Review the report inputs before previewing." +
        (checked.diagnostics.length ? " " + explain(checked) : "") +
        (sheets[0]!.hidden ? " The saved worksheet is hidden in this workbook." : "");
    } catch {
      if (current === revision) status.textContent = "Could not check the export. Try opening the file in Import.";
    } finally {
      if (current === revision) { controller = undefined; updateButtons(); }
    }
  }
  source.addEventListener("change", () => void checkSource());
  clearSource.addEventListener("click", () => {
    source.value = "";
    void checkSource();
    source.focus();
  });

  confirm.addEventListener("change", () => {
    if (!confirm.checked) {
      clearResults();
      status.textContent = "Confirm the report inputs before previewing.";
    }
    updateButtons();
  });

  preview.addEventListener("click", async () => {
    if (!runbook || !table || !confirm.checked || controller) return;
    clearResults();
    const current = revision, active = new AbortController();
    controller = active;
    updateButtons();
    cancel.hidden = cancel.disabled = false;
    status.textContent = "Running the weekly preview. No project data will change.";
    try {
      const normalized = AAIAWCore.applyImportProfile(table, runbook.profile, "weekly-input");
      if (normalized.status !== "ok") { status.textContent = explain(normalized); return; }
      const result = await AAIAWCore.runWorkflow(JSON.stringify(runbook.recipe), normalized.value, undefined, {
        signal: active.signal, yieldBetweenSteps: () => new Promise(resolve => setTimeout(resolve, 0))
      });
      if (current !== revision) return;
      if (result.status !== "ok") {
        status.textContent = result.status === "cancelled" ? "Preview cancelled. Nothing was changed." : explain(result);
        return;
      }
      const value = result.value;
      if (!value.analysis || !value.configuration) { status.textContent = "The recipe did not produce a KPI report."; return; }
      const definitions = value.configuration.definitions;
      const built = AAIAWCore.analysisReport(value.analysis, definitions);
      if (built.status !== "ok") { status.textContent = explain(built); return; }
      const precision = new Map(definitions.map(item => [item.id, item.precision]));
      const valueColumn = built.value.headers.indexOf("Value"), metricColumn = built.value.headers.indexOf("Metric ID");
      const displayColumns = ["Group", "Metric", "Value", "Unit", "Numerator", "Denominator", "Status"];
      const indices = displayColumns.map(name => built.value.headers.indexOf(name));
      const displayRows = built.value.rows.map(row => indices.map(index => {
        const cell = row[index] ?? null;
        return index === valueColumn && typeof cell === "number" ? cell.toFixed(precision.get(String(row[metricColumn])) ?? 2) : cell;
      }));
      AAIAWCore.setPreviewKeyboardRegion(results, "Weekly metric results");
      AAIAWCore.renderReportTable(results, { name: "Weekly metrics", headers: displayColumns, rows: displayRows });
      if (value.trace.length) {
        AAIAWCore.setPreviewKeyboardRegion(trace, "Weekly report workflow steps");
        AAIAWCore.renderReportTable(trace, { name: "Workflow steps", headers: ["Step", "Operation", "Input rows", "Output rows", "Notices"],
          rows: value.trace.map(s => [s.step, s.operation, s.inputRows, s.outputRows, s.notices.map(n => n.message).join(" ")]) }, 12);
      }
      const model = AAIAWCore.metricChart(value.analysis, definitions[0]!);
      if (model.status === "ok") {
        AAIAWCore.setPreviewKeyboardRegion(chart, "Weekly metric chart");
        AAIAWCore.renderMetricChart(chart, model.value);
        const chartValues = chart.querySelector<HTMLElement>(".preview");
        if (chartValues) AAIAWCore.setPreviewKeyboardRegion(chartValues, "Weekly chart values");
      }
      if (value.scores) {
        const labels = new Map(value.analysis.groups.map(g => [g.key, g.labels.map(String).join(" / ") || "All rows"]));
        AAIAWCore.setPreviewKeyboardRegion(scores, "Weekly weighted scores");
        AAIAWCore.renderReportTable(scores, { name: "Weighted scorecard (%)", headers: ["Group", "Score"],
          rows: value.scores.map(s => [labels.get(s.key) ?? "All rows", s.score]) });
      }
      report = built.value;
      exportButton.hidden = exportButton.disabled = false;
      status.textContent = "Preview complete: " + value.dataset.rows.length + " output rows. Nothing was applied or saved. " +
        [explain(normalized), explain(result)].filter(Boolean).join(" ");
    } catch {
      if (current === revision) { clearResults(); confirm.checked = false; updateButtons(); status.textContent = "The report preview could not finish. Nothing was changed."; }
    } finally {
      if (current === revision) {
        controller = undefined;
        cancel.hidden = cancel.disabled = true;
        confirm.checked = false;
        updateButtons();
      }
    }
  });

  cancel.addEventListener("click", () => controller?.abort());
  exportButton.addEventListener("click", async () => {
    if (!report) return;
    const current = revision;
    exportButton.disabled = true;
    try {
      const result = await AAIAWCore.exportReportXlsx(report);
      if (current !== revision) return;
      if (result.status !== "ok") { status.textContent = explain(result); return; }
      AAIAWCore.downloadLocalFile(result.value, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet", "aaiaw-weekly-metrics.xlsx");
    } catch {
      if (current === revision) status.textContent = "Could not prepare the Excel report.";
    } finally {
      if (current === revision) exportButton.disabled = false;
    }
  });
})();
