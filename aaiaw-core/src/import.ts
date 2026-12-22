/** Universal Import Engine: bounded raw tables, no semantic or header inference. */
namespace AAIAWCore {
  export const IMPORT_LIMITS = Object.freeze({
    fileBytes: 10 * 1024 * 1024, rows: 25000, columns: 201,
    cells: 500000, fieldChars: 262144, xmlBytes: 24 * 1024 * 1024,
    zipEntries: 2000, sheets: 100
  });
  export type ImportFormat = "csv" | "tsv" | "json" | "xlsx";
  export type Delimiter = "," | ";" | "\t";
  export interface RawCell {
    readonly raw: CellScalar;
    readonly status: CellStatus;
    readonly sourceColumn: number;
    readonly excelType?: string;
    readonly styleIndex?: string;
    readonly formula?: { readonly cached: boolean };
  }
  export interface RawRow {
    readonly sourceRow: number;
    readonly cells: readonly RawCell[];
  }
  export interface RawTable {
    readonly sourceLabel: string;
    readonly sheet: string;
    readonly format: ImportFormat;
    readonly rows: readonly RawRow[];
    readonly columnCount: number;
    readonly delimiter?: Delimiter;
    readonly objectKeys?: readonly string[];
    readonly excelDateSystem?: "1900" | "1904";
  }
  export interface SheetInfo {
    readonly id: string;
    readonly name: string;
    readonly hidden: boolean;
  }
  export interface ImportSession {
    readonly sourceLabel: string;
    readonly format: ImportFormat;
    readonly sheets: readonly SheetInfo[];
    readSelection(id: string, signal?: AbortSignal): Promise<Result<RawTable>>;
  }
  export interface ImportOptions {
    readonly delimiter?: Delimiter;
    readonly signal?: AbortSignal;
  }
  export class ImportError extends Error {
    constructor(readonly code: string, message: string) { super(message); }
  }
  export function importFail<T>(error: unknown): Result<T> {
    return error instanceof ImportError
      ? failure(error.code, error.message)
      : failure("import.invalid", "Could not read the file. Check its format and try again.");
  }
  export function checkImportSignal(signal?: AbortSignal): void {
    if (signal?.aborted) throw new ImportError("import.cancelled", "Import cancelled.");
  }
  export function importResultError<T>(error: unknown): Result<T> {
    return error instanceof ImportError && error.code === "import.cancelled"
      ? cancelled() : importFail(error);
  }
  export function limitField(value: string): string {
    if (value.length > IMPORT_LIMITS.fieldChars) throw new ImportError("import.field_limit", "A field exceeds the supported character limit.");
    return value;
  }
  export function decodeImportText(bytes: ArrayBuffer): string {
    const view = new Uint8Array(bytes);
    const encoding = view[0] === 255 && view[1] === 254 ? "utf-16le"
      : view[0] === 254 && view[1] === 255 ? "utf-16be" : "utf-8";
    try { return new TextDecoder(encoding, { fatal: true }).decode(bytes).replace(/^\uFEFF/, ""); }
    catch { throw new ImportError("import.encoding", "Use UTF-8 or UTF-16 with a byte-order mark."); }
  }
  const delimiters: readonly Delimiter[] = [",", ";", "\t"];
  /** Count matching multi-column record widths in a bounded, quote-aware sample. */
  function delimiterEvidence(text: string, separator: Delimiter) {
    const noEvidence = { matchingRows: 0, partial: false };
    const limit = Math.min(text.length, 65536), maxRecords = 10;
    const widths = new Map<number, number>();
    let mode: "start" | "bare" | "quoted" | "closed" = "start";
    let records = 0, width = 1, nonempty = false, best = 0;
    const finish = () => {
      if (width > 1 || nonempty) records++;
      if (width > 1) {
        const supportingRows = (widths.get(width) ?? 0) + 1;
        widths.set(width, supportingRows);
        best = Math.max(best, supportingRows);
      }
      mode = "start"; width = 1; nonempty = false;
    };
    for (let i = 0; i < limit && records < maxRecords; i++) {
      const c = text.charAt(i);
      if (mode === "quoted") {
        if (c === '"') {
          if (text[i + 1] === '"') i++; else mode = "closed";
        }
      } else if (c === separator) {
        width++; mode = "start";
      } else if (c === "\r" || c === "\n") {
        if (c === "\r" && text[i + 1] === "\n") i++;
        finish();
      } else if (mode === "closed") return noEvidence;
      else if (c === '"') {
        if (mode !== "start") return noEvidence;
        mode = "quoted"; nonempty = true;
      } else {
        if (c.trim()) nonempty = true;
        mode = "bare";
      }
    }
    // Don't count a partial logical record at the sample boundary.
    if (limit === text.length && records < maxRecords) {
      if (mode === "quoted") return noEvidence;
      finish();
    }
    return { matchingRows: best, partial: limit < text.length && records < maxRecords && width > 1 };
  }
  /** Prefer consistent column counts, not the most separator characters. */
  export function guessDelimiter(text: string): Delimiter {
    const scores = delimiters.map(delimiter => ({ delimiter, ...delimiterEvidence(text, delimiter) }));
    const best = Math.max(...scores.map(candidate => candidate.matchingRows));
    // If even the first record is very long, use only a unique hint from the
    // partial sample. Never let a partial record outweigh a complete one.
    const choices = scores.filter(candidate => best ? candidate.matchingRows === best : candidate.partial);
    if (!choices.length) return ","; // Keep ordinary single-column CSV and parser diagnostics.
    if (choices.length > 1) throw new ImportError("import.delimiter_ambiguous",
      "More than one text delimiter fits this file. Choose Comma, Semicolon, or Tab under Text delimiter.");
    return choices[0]!.delimiter;
  }
  function rawCell(raw: CellScalar, sourceColumn: number): RawCell {
    if (typeof raw === "string") limitField(raw);
    return { raw, sourceColumn, status: raw === null || raw === "" ? "missing" : "value" };
  }
  export function parseDelimited(text: string, sourceLabel: string, format: "csv" | "tsv", delimiter?: Delimiter, signal?: AbortSignal): Result<RawTable> {
    try {
      checkImportSignal(signal);
      if (text.length > IMPORT_LIMITS.fileBytes) throw new ImportError("import.file_limit", "Text exceeds the supported size.");
      text = text.replace(/^\uFEFF/, "");
      const separator = delimiter ?? (format === "tsv" ? "\t" : guessDelimiter(text));
      if (!delimiters.includes(separator)) throw new ImportError("import.delimiter", "Unsupported delimiter.");
      const rows: RawRow[] = [];
      let cells: RawCell[] = [], field = "", mode: "start" | "bare" | "quoted" | "closed" = "start";
      let columnCount = 0, total = 0;
      const pushField = () => {
        if (cells.length >= IMPORT_LIMITS.columns || ++total > IMPORT_LIMITS.cells)
          throw new ImportError("import.cell_limit", "The table exceeds the supported column or cell limit.");
        cells.push(rawCell(field, cells.length + 1)); field = ""; mode = "start";
      };
      const pushRow = () => {
        if (rows.length >= IMPORT_LIMITS.rows) throw new ImportError("import.row_limit", "The table exceeds 25,000 records.");
        pushField(); columnCount = Math.max(columnCount, cells.length);
        rows.push({ sourceRow: rows.length + 1, cells }); cells = [];
        checkImportSignal(signal);
      };
      for (let i = 0; i < text.length; i++) {
        const c = text.charAt(i);
        if (mode === "quoted") {
          if (c === '"') {
            if (text[i + 1] === '"') { field += '"'; i++; } else mode = "closed";
          } else field += c;
        } else if (c === separator) pushField();
        else if (c === "\n" || c === "\r") {
          if (c === "\r" && text[i + 1] === "\n") i++;
          pushRow();
        } else if (mode === "closed") throw new ImportError("import.csv_quote", "Unexpected character after a closing quote.");
        else if (c === '"') {
          if (mode !== "start") throw new ImportError("import.csv_quote", "Unexpected quote in an unquoted field.");
          mode = "quoted";
        } else { field += c; mode = "bare"; }
        if (field.length > IMPORT_LIMITS.fieldChars) limitField(field);
      }
      if (mode === "quoted") throw new ImportError("import.csv_quote", "Unclosed quoted field.");
      if (cells.length || field || mode === "closed") pushRow();
      if (!rows.length) throw new ImportError("import.empty", "The file has no records.");
      return success({ sourceLabel, sheet: format.toUpperCase(), format, rows, columnCount, delimiter: separator });
    } catch (error) { return importResultError(error); }
  }
  function scalar(value: unknown): CellScalar {
    if (value === null || typeof value === "boolean" || typeof value === "string") return value;
    if (typeof value === "number" && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return value;
    throw new ImportError("import.json_value", "JSON cells must be scalar values; encode large integers as strings.");
  }
  export function parseJsonTable(text: string, sourceLabel: string, signal?: AbortSignal): Result<RawTable> {
    try {
      checkImportSignal(signal);
      if (text.length > IMPORT_LIMITS.fileBytes) throw new ImportError("import.file_limit", "JSON exceeds the supported size.");
      // Bound nesting before parsing. Quotes and escapes are tracked to ignore braces in strings.
      let depth = 0, quoted = false, escaped = false;
      for (const c of text) {
        if (quoted) {
          if (escaped) escaped = false;
          else if (c === "\\") escaped = true;
          else if (c === '"') quoted = false;
        } else if (c === '"') quoted = true;
        else if (c === "{" || c === "[") {
          if (++depth > 2) throw new ImportError("import.json_shape", "Only flat arrays of rows or objects are supported.");
        } else if (c === "}" || c === "]") depth--;
      }
      let parsed: unknown;
      try { parsed = JSON.parse(text.replace(/^\uFEFF/, "")); }
      catch { throw new ImportError("import.json_syntax", "Invalid JSON."); }
      if (!Array.isArray(parsed) || !parsed.length) throw new ImportError("import.json_shape", "Expected a nonempty array of flat objects or row arrays.");
      if (parsed.length > IMPORT_LIMITS.rows) throw new ImportError("import.row_limit", "The table exceeds 25,000 records.");
      const first: unknown = parsed[0];
      const objectMode = first !== null && typeof first === "object" && !Array.isArray(first);
      const keys = new Map<string, number>();
      if (objectMode) {
        for (const item of parsed as unknown[]) {
          if (item === null || typeof item !== "object" || Array.isArray(item)) throw new ImportError("import.json_shape", "Rows must all have the same object or array shape.");
          for (const key of Object.keys(item)) {
            limitField(key);
            if (!keys.has(key)) {
              if (keys.size >= IMPORT_LIMITS.columns) throw new ImportError("import.cell_limit", "Too many JSON fields.");
              keys.set(key, keys.size + 1);
            }
          }
        }
      }
      const rows: RawRow[] = [];
      let total = 0, columnCount = keys.size;
      for (const item of parsed as unknown[]) {
        checkImportSignal(signal);
        let cells: RawCell[];
        if (objectMode) {
          if (item === null || typeof item !== "object" || Array.isArray(item)) throw new ImportError("import.json_shape", "Mixed JSON row shapes.");
          cells = Object.entries(item).map(([key, value]) => rawCell(scalar(value), keys.get(key)!));
        } else {
          if (!Array.isArray(item)) throw new ImportError("import.json_shape", "Rows must all be arrays or all be objects.");
          if (item.length > IMPORT_LIMITS.columns) throw new ImportError("import.cell_limit", "Too many JSON columns.");
          cells = item.map((value, i) => rawCell(scalar(value), i + 1));
          columnCount = Math.max(columnCount, cells.length);
        }
        total += cells.length;
        if (total > IMPORT_LIMITS.cells) throw new ImportError("import.cell_limit", "The table exceeds the supported cell limit.");
        rows.push({ sourceRow: rows.length + 1, cells });
      }
      if (!columnCount) throw new ImportError("import.empty", "The JSON table has no columns.");
      const table: RawTable = { sourceLabel, sheet: "JSON", format: "json", rows, columnCount,
        ...(objectMode ? { objectKeys: [...keys.keys()] } : {}) };
      return success(table, [{ severity: "info", code: "import.json_numbers", message: "JSON numeric literals use browser number precision; use strings for exact identifiers or decimals." }]);
    } catch (error) { return importResultError(error); }
  }
  export async function inspectFile(file: File, options: ImportOptions = {}): Promise<Result<ImportSession>> {
    try {
      checkImportSignal(options.signal);
      if (!file.size) throw new ImportError("import.empty", "The file is empty.");
      if (file.size > IMPORT_LIMITS.fileBytes) throw new ImportError("import.file_limit", "Files must be 10 MiB or smaller.");
      const extension = file.name.toLowerCase().split(".").pop();
      if (extension !== "csv" && extension !== "tsv" && extension !== "json" && extension !== "xlsx") throw new ImportError("import.format", "Supported formats: CSV, TSV, JSON and XLSX.");
      const bytes = await file.arrayBuffer();
      checkImportSignal(options.signal);
      if (bytes.byteLength > IMPORT_LIMITS.fileBytes) throw new ImportError("import.file_limit", "Files must be 10 MiB or smaller.");
      if (extension === "xlsx") return await inspectXlsx(file.name, bytes, options.signal);
      const text = decodeImportText(bytes);
      const result = extension === "json" ? parseJsonTable(text, file.name, options.signal)
        : parseDelimited(text, file.name, extension, options.delimiter, options.signal);
      if (result.status !== "ok") return result;
      const table = result.value;
      const session: ImportSession = {
        sourceLabel: file.name, format: extension, sheets: [{ id: "table", name: table.sheet, hidden: false }],
        async readSelection(id, signal) {
          if (signal?.aborted) return cancelled();
          return id === "table" ? result : failure("import.sheet", "Unknown table selection.");
        }
      };
      return success(session, result.diagnostics);
    } catch (error) { return importResultError(error); }
  }
}
