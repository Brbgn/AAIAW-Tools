/** Pure runtime helpers shared by later Core modules. */
namespace AAIAWCore {
  export const VERSION = "0.4.2";

  export function success<T>(value: T, diagnostics: readonly Notice[] = []): Result<T> {
    return { status: "ok", value, diagnostics: [...diagnostics] };
  }
  export function failure(code: string, message: string, location?: SourceLocation): Result<never> {
    const diagnostic: Diagnostic<"error"> = location === undefined
      ? { code, severity: "error", message }
      : { code, severity: "error", message, location: { ...location } };
    return { status: "error", diagnostics: [diagnostic] };
  }
  export function cancelled(diagnostics: readonly Notice[] = []): Result<never> {
    return { status: "cancelled", diagnostics: [...diagnostics] };
  }
}
