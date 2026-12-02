/** Browser XLSX adapter. Reuses the existing bundled JSZip; never evaluates formulas. */
interface CoreZipStream {
  on(event: "data", listener: (chunk: Uint8Array) => void): CoreZipStream;
  on(event: "error", listener: (error: unknown) => void): CoreZipStream;
  on(event: "end", listener: () => void): CoreZipStream;
  resume(): void;
  pause(): void;
}
interface CoreZipEntry {
  readonly dir: boolean;
  readonly unsafeOriginalName?: string;
  internalStream(type: "uint8array"): CoreZipStream;
}
interface CoreZipArchive {
  readonly files: Readonly<Record<string, CoreZipEntry>>;
  file(name: string): CoreZipEntry | null;
}
declare const JSZip: { loadAsync(bytes: ArrayBuffer): Promise<CoreZipArchive> };

namespace AAIAWCore {
  interface XmlBudget { used: number }
  function child(node: Element, name: string): Element | undefined {
    return Array.from(node.children).find(element => element.localName === name);
  }
  function children(node: Element, name: string): Element[] {
    return Array.from(node.children).filter(element => element.localName === name);
  }
  function xmlDocument(text: string, root: string): Element {
    if (/<!DOCTYPE|<!ENTITY/i.test(text)) throw new ImportError("import.xml_unsafe", "DTD and entity declarations are not supported.");
    const doc = new DOMParser().parseFromString(text, "application/xml");
    if (doc.documentElement.localName !== root || doc.getElementsByTagName("parsererror").length)
      throw new ImportError("import.xml_invalid", "Workbook XML is invalid.");
    return doc.documentElement;
  }
  async function boundedXml(zip: CoreZipArchive, name: string, budget: XmlBudget, root: string, signal?: AbortSignal): Promise<Element> {
    checkImportSignal(signal);
    const entry = zip.file(name);
    if (!entry || entry.dir) throw new ImportError("import.xlsx_part", "A required workbook part is missing.");
    const text = await new Promise<string>((resolve, reject) => {
      const chunks: Uint8Array[] = [];
      let total = 0, stopped = false;
      const stream = entry.internalStream("uint8array");
      const fail = (error: unknown) => {
        if (stopped) return;
        stopped = true; stream.pause(); reject(error);
      };
      stream.on("data", chunk => {
        if (stopped) return;
        try {
          checkImportSignal(signal);
          total += chunk.byteLength; budget.used += chunk.byteLength;
          if (budget.used > IMPORT_LIMITS.xmlBytes) throw new ImportError("import.xml_limit", "Expanded workbook XML exceeds 24 MiB.");
          chunks.push(chunk);
        } catch (error) { fail(error); }
      });
      stream.on("error", fail);
      stream.on("end", () => {
        if (stopped) return;
        try {
          const bytes = new Uint8Array(total); let offset = 0;
          for (const chunk of chunks) { bytes.set(chunk, offset); offset += chunk.byteLength; }
          resolve(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
        } catch (error) { fail(error); }
      });
      stream.resume();
    });
    checkImportSignal(signal);
    return xmlDocument(text, root);
  }
  function resolveWorksheet(target: string): string {
    // Restrict to standard internal worksheet paths; no traversal, URL or encoded path.
    const normalized = target.startsWith("/") ? target.slice(1) : target.startsWith("xl/") ? target : "xl/" + target;
    if (!/^xl\/worksheets\/[A-Za-z0-9_.-]+\.xml$/i.test(normalized) || normalized.includes(".."))
      throw new ImportError("import.xlsx_path", "Unsafe or unsupported worksheet path.");
    return normalized;
  }
  function excelColumn(label: string): number {
    let result = 0;
    for (const c of label.toUpperCase()) result = result * 26 + c.charCodeAt(0) - 64;
    return result;
  }
  // OOXML escaped UTF-16 code units are decoded once. In particular,
  // _x005F_x0041_ represents the literal string _x0041_, not "A".
  function decodeExcelText(text:string):string {
    return text.replace(/_x([0-9a-f]{4})_/gi,(_,hex:string)=>String.fromCharCode(parseInt(hex,16)));
  }
  function richText(element: Element): string {
    const texts: string[] = [];
    for (const node of Array.from(element.children)) {
      if (node.localName === "t") texts.push(decodeExcelText(node.textContent ?? ""));
      else if (node.localName === "r") texts.push(decodeExcelText(child(node, "t")?.textContent ?? ""));
    }
    return limitField(texts.join(""));
  }
  function parseXlsxCell(cell: Element, sourceColumn: number, shared: readonly string[]): RawCell {
    const type = cell.getAttribute("t") ?? "n";
    const style = cell.getAttribute("s");
    const formula = child(cell, "f");
    const v = child(cell, "v");
    const text = v?.textContent ?? null;
    const cached = text !== null && (text !== "" || type === "str");
    const metadata = { sourceColumn, excelType: type, ...(style === null ? {} : { styleIndex: style }),
      ...(formula ? { formula: { cached } } : {}) };
    if (formula && !cached) return { ...metadata, raw: null, status: "unavailable" };
    if (type === "inlineStr") {
      const inline = child(cell, "is");
      const raw = inline ? richText(inline) : "";
      return { ...metadata, raw, status: raw === "" ? "missing" : "value" };
    }
    if (text === null || (text === "" && !(formula && cached))) return { ...metadata, raw: null, status: "missing" };
    limitField(text);
    if (type === "s") {
      if (!/^\d+$/.test(text)) throw new ImportError("import.xlsx_shared", "Invalid shared string index.");
      const raw = shared[Number(text)];
      if (raw === undefined) throw new ImportError("import.xlsx_shared", "Invalid shared string index.");
      return { ...metadata, raw, status: raw === "" ? "missing" : "value" };
    }
    if (type === "b") {
      if (text !== "0" && text !== "1") return { ...metadata, raw: text, status: "invalid" };
      return { ...metadata, raw: text === "1", status: "value" };
    }
    // Preserve numeric XML lexemes exactly, including date serials. Mapping chooses interpretation.
    if (type === "n" && !/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?$/.test(text))
      return { ...metadata, raw: text, status: "invalid" };
    return { ...metadata, raw: type === "str" ? decodeExcelText(text) : text, status: type === "e" || !["n","str","d"].includes(type) ? "invalid" : "value" };
  }
  export async function inspectXlsx(sourceLabel: string, bytes: ArrayBuffer, signal?: AbortSignal): Promise<Result<ImportSession>> {
    try {
      checkImportSignal(signal);
      if (!bytes.byteLength || bytes.byteLength > IMPORT_LIMITS.fileBytes) throw new ImportError("import.file_limit", "Workbook exceeds the supported file size.");
      let zip: CoreZipArchive;
      try { zip = await JSZip.loadAsync(bytes); }
      catch { throw new ImportError("import.xlsx_zip", "Invalid or unsupported XLSX archive."); }
      checkImportSignal(signal);
      const entries = Object.entries(zip.files);
      if (entries.length > IMPORT_LIMITS.zipEntries) throw new ImportError("import.zip_limit", "Workbook has too many ZIP entries.");
      for (const [name, entry] of entries) {
        if (name.startsWith("/") || name.includes("\\") || name.split("/").includes("..") ||
            (entry.unsafeOriginalName !== undefined && entry.unsafeOriginalName !== name))
          throw new ImportError("import.xlsx_path", "Unsafe ZIP entry path.");
      }
      const budget = { used: 0 };
      const workbook = await boundedXml(zip, "xl/workbook.xml", budget, "workbook", signal);
      const relationships = await boundedXml(zip, "xl/_rels/workbook.xml.rels", budget, "Relationships", signal);
      const dateSystem = ["1", "true"].includes(child(workbook, "workbookPr")?.getAttribute("date1904") ?? "") ? "1904" : "1900";
      const relations = new Map<string, Element>();
      for (const relation of children(relationships, "Relationship")) {
        const id = relation.getAttribute("Id");
        if (!id || relations.has(id)) throw new ImportError("import.xlsx_relation", "Invalid workbook relationship.");
        if (relation.getAttribute("TargetMode")?.toLowerCase() === "external") throw new ImportError("import.xlsx_external", "External workbook relationships are not supported.");
        relations.set(id, relation);
      }
      const container = child(workbook, "sheets");
      if (!container) throw new ImportError("import.xlsx_sheet", "Workbook contains no worksheets.");
      const definitions = children(container, "sheet");
      if (definitions.length > IMPORT_LIMITS.sheets) throw new ImportError("import.sheet_limit", "Workbook has too many sheets.");
      const sheets: SheetInfo[] = [], locations = new Map<string, string>();
      for (const definition of definitions) {
        const relationId = Array.from(definition.attributes).find(a => a.localName === "id")?.value;
        const relation = relationId ? relations.get(relationId) : undefined;
        if (!relation) throw new ImportError("import.xlsx_relation", "Worksheet relationship is missing.");
        if (!relation.getAttribute("Type")?.endsWith("/worksheet")) continue;
        const name = limitField(definition.getAttribute("name") ?? "");
        const target = relation.getAttribute("Target");
        if (!name || !target) throw new ImportError("import.xlsx_sheet", "Worksheet name or path is missing.");
        const id = "sheet-" + (sheets.length + 1);
        sheets.push({ id, name, hidden: ["hidden","veryHidden"].includes(definition.getAttribute("state") ?? "") });
        locations.set(id, resolveWorksheet(target));
      }
      if (!sheets.length) throw new ImportError("import.xlsx_sheet", "No standard worksheets found.");
      const metadataBytes = budget.used;
      const session: ImportSession = {
        sourceLabel, format: "xlsx", sheets,
        async readSelection(id, readSignal) {
          try {
            checkImportSignal(readSignal);
            const location = locations.get(id), sheet = sheets.find(item => item.id === id);
            if (!location || !sheet) return failure("import.sheet", "Unknown worksheet selection.");
            const readBudget = { used: metadataBytes };
            const xml = await boundedXml(zip, location, readBudget, "worksheet", readSignal);
            const shared: string[] = [];
            if (zip.file("xl/sharedStrings.xml")) {
              const strings = await boundedXml(zip, "xl/sharedStrings.xml", readBudget, "sst", readSignal);
              for (const item of children(strings, "si")) {
                if (shared.length >= IMPORT_LIMITS.cells) throw new ImportError("import.cell_limit", "Too many shared strings.");
                shared.push(richText(item));
              }
            }
            const data = child(xml, "sheetData");
            if (!data) throw new ImportError("import.xlsx_sheet", "Worksheet data is missing.");
            const rows: RawRow[] = [];
            let lastRow = 0, total = 0, columnCount = 0, unavailable = 0, invalid = 0, expandedTextChars = 0;
            for (const row of children(data, "row")) {
              checkImportSignal(readSignal);
              const rowNumber = row.getAttribute("r");
              const sourceRow = rowNumber === null ? lastRow + 1 : Number(rowNumber);
              if (!Number.isInteger(sourceRow) || sourceRow <= lastRow || sourceRow > IMPORT_LIMITS.rows)
                throw new ImportError("import.row_limit", "Worksheet row positions are invalid or exceed 25,000.");
              lastRow = sourceRow;
              let lastColumn = 0;
              const cells: RawCell[] = [];
              for (const cell of children(row, "c")) {
                const reference = cell.getAttribute("r");
                const match = reference?.match(/^([A-Z]+)(\d+)$/i);
                if (reference !== null && (!match || Number(match[2]) !== sourceRow)) throw new ImportError("import.xlsx_ref", "Invalid cell reference.");
                const sourceColumn = match ? excelColumn(match[1] ?? "") : lastColumn + 1;
                if (!Number.isInteger(sourceColumn) || sourceColumn <= lastColumn || sourceColumn > IMPORT_LIMITS.columns || ++total > IMPORT_LIMITS.cells)
                  throw new ImportError("import.cell_limit", "Worksheet columns or cells exceed supported limits or are out of order.");
                lastColumn = sourceColumn;
                const raw = parseXlsxCell(cell, sourceColumn, shared);
                if(typeof raw.raw==="string") expandedTextChars+=raw.raw.length;
                if(expandedTextChars>IMPORT_LIMITS.fileBytes) throw new ImportError("import.xlsx_text_limit","Expanded cell text exceeds 10 Mi characters, including repeated shared strings.");
                if (raw.status === "unavailable") unavailable++;
                if (raw.status === "invalid") invalid++;
                cells.push(raw);
              }
              columnCount = Math.max(columnCount, lastColumn);
              rows.push({ sourceRow, cells });
            }
            if (!rows.length || !columnCount) throw new ImportError("import.empty", "The worksheet contains no cells.");
            const notices: Notice[] = [];
            if (unavailable) notices.push({ severity: "warning", code: "import.formula_unavailable", message: unavailable + " formula cell(s) have no cached result." });
            if (invalid) notices.push({ severity: "warning", code: "import.xlsx_invalid_cell", message: invalid + " cell(s) contain invalid or unsupported values." });
            return success({ sourceLabel, sheet: sheet.name, format: "xlsx", rows, columnCount, excelDateSystem: dateSystem }, notices);
          } catch (error) { return importResultError(error); }
        }
      };
      return success(session);
    } catch (error) { return importResultError(error); }
  }
}
