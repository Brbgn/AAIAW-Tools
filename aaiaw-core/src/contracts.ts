/** Shared Core contracts. */
namespace AAIAWCore {
  export type CellScalar = string | number | boolean | null;
  export type CellStatus = "value" | "missing" | "invalid" | "unavailable";
  export type ColumnType = "text" | "number" | "boolean" | "date" | "duration" | "unknown";

  export interface SourceLocation {
    readonly datasetId: string;
    readonly sheet?: string;
    readonly row?: number;
    readonly columnId?: string;
  }
  export interface Cell {
    readonly raw: CellScalar;
    readonly value: CellScalar;
    readonly status: CellStatus;
    readonly formula?: { readonly cached: boolean };
  }
  export interface Column {
    readonly id: string;
    readonly header: string;
    readonly sourceIndex: number;
    readonly type: ColumnType;
    readonly unit?: string;
    readonly locale?: string;
  }
  export interface RowOrigin {
    readonly datasetId: string;
    readonly sourceRow: number;
    readonly sheet?: string;
  }
  export interface Row {
    readonly sourceRow: number;
    readonly cells: Readonly<Record<string, Cell>>;
    readonly origins?: readonly RowOrigin[];
  }
  export interface Dataset {
    readonly id: string;
    readonly sourceLabel: string;
    readonly sheet?: string;
    readonly columns: readonly Column[];
    readonly rows: readonly Row[];
    readonly grain?: readonly string[];
    readonly provenance: readonly string[];
  }

  export type DiagnosticSeverity = "info" | "warning" | "error";
  export interface Diagnostic<S extends DiagnosticSeverity = DiagnosticSeverity> {
    readonly code: string;
    readonly severity: S;
    readonly message: string;
    readonly location?: SourceLocation;
  }
  export type Notice = Diagnostic<"info" | "warning">;
  export type Result<T> =
    | { readonly status: "ok"; readonly value: T; readonly diagnostics: readonly Notice[] }
    | { readonly status: "error"; readonly diagnostics: readonly [Diagnostic<"error">, ...Diagnostic[]] }
    | { readonly status: "cancelled"; readonly diagnostics: readonly Notice[] };

  export type NumberFormat = "decimal-dot" | "decimal-comma";
  export type NumberInput = "number" | "percent-text" | "fraction-as-percent";
  export type DateFormat = "iso" | "dmy" | "mdy" | "excel-serial";
  export interface FieldMapping {
    readonly sourceColumnId: string;
    readonly observedHeader: string;
    readonly targetFieldId: string;
    readonly type: ColumnType;
    readonly unit?: string;
    readonly locale?: string;
    readonly numberFormat?: NumberFormat;
    readonly numberInput?: NumberInput;
    readonly dateFormat?: DateFormat;
  }
  export interface ImportProfile {
    readonly schemaVersion: 1;
    readonly format: "csv" | "tsv" | "json" | "xlsx";
    readonly sheet?: string;
    readonly delimiter?: "," | ";" | "\t";
    readonly excelDateSystem?: "1900" | "1904";
    readonly headerRow: number;
    readonly headerSignature: readonly string[];
    readonly mappings: readonly FieldMapping[];
    readonly excludedRows: readonly number[];
    readonly transformations: readonly WorkflowStep[];
  }
  /** Allowlisted expression tree, not executable source code. */
  export type NumericExpression =
    | { readonly kind: "constant"; readonly value: number }
    | { readonly kind: "field"; readonly columnId: string }
    | { readonly kind: "operation"; readonly operator: "add" | "subtract" | "multiply" | "divide"; readonly left: NumericExpression; readonly right: NumericExpression };
  export interface MetricDefinition {
    readonly id: string;
    readonly name: string;
    readonly unit: string;
    readonly direction: "higher" | "lower" | "neutral";
    readonly target?: number;
    readonly weight?: number;
    readonly aggregation: "sum" | "mean" | "ratio" | "direct";
    readonly valueField?: string;
    readonly expression?: NumericExpression;
    readonly numeratorField?: string;
    readonly denominatorField?: string;
    readonly ratioScale?: 1 | 100;
    readonly grain: readonly string[];
    readonly missingPolicy: "exclude" | "error";
    readonly zeroDenominatorPolicy: "unavailable" | "error";
    readonly precision: number;
  }
  export type Parameter = CellScalar | readonly CellScalar[];
  export interface WorkflowStep {
    readonly operation: string;
    readonly inputIds: readonly string[];
    readonly outputId: string;
    readonly parameters: Readonly<Record<string, Parameter>>;
  }
  export interface WorkflowDefinition {
    readonly schemaVersion: 1;
    readonly steps: readonly WorkflowStep[];
  }
  export interface StorageEnvelope<T> {
    readonly namespace: string;
    readonly schemaVersion: number;
    readonly coreVersion: string;
    readonly revision: number;
    readonly payload: T;
  }
}
