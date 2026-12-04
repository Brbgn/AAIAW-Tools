/** A single-input report configuration, not a project snapshot or a data file. */
namespace AAIAWCore {
  export const WEEKLY_RUNBOOK_MAX_BYTES = 2 * 1024 * 1024;
  export interface WeeklyRunbook {
    readonly kind: "aaiaw-weekly-report";
    readonly schemaVersion: 1;
    readonly profile: ImportProfile;
    readonly recipe: WorkflowRecipe;
  }

  export function createWeeklyRunbook(profileInput: unknown, recipeInput: unknown): Result<WeeklyRunbook> {
    try {
      const profile = decodeImportProfile(JSON.stringify(profileInput));
      if (profile.status !== "ok") return profile;
      if (profile.value.format !== "json" && profile.value.headerRow === 0) {
        return failure("weekly.headers", "Report runbooks require named headings. Review and confirm the header row in Import.");
      }
      const heading = (name: string) => name.trim().toLowerCase();
      const names = new Map<string, number>();
      for (const header of profile.value.headerSignature) {
        const name = heading(header);
        names.set(name, (names.get(name) ?? 0) + 1);
      }
      if (profile.value.mappings.some(m => !heading(m.observedHeader) || names.get(heading(m.observedHeader)) !== 1)) {
        return failure("weekly.headers", "Each mapped column needs a unique, nonblank heading. Rename ambiguous columns and review the mapping in Import.");
      }
      const recipe = decodeWorkflowRecipe(JSON.stringify(recipeInput));
      if (recipe.status !== "ok") return recipe;
      if (!recipe.value.analysis || recipe.value.outputId === "reference" ||
          recipe.value.steps.some(step => step.operation === "join" || step.inputIds.includes("reference"))) {
        return failure("weekly.scope", "A report runbook requires a KPI recipe with one input and no reference steps.");
      }
      return success({ kind: "aaiaw-weekly-report", schemaVersion: 1, profile: profile.value, recipe: recipe.value });
    } catch {
      return failure("weekly.json", "Could not read the runbook configuration.");
    }
  }

  export function decodeWeeklyRunbook(text: string): Result<WeeklyRunbook> {
    if (text.length > WEEKLY_RUNBOOK_MAX_BYTES) return failure("weekly.size", "The report runbook is too large.");
    let input: unknown;
    try { input = JSON.parse(text); }
    catch { return failure("weekly.json", "The report runbook is not valid JSON."); }
    if (!input || typeof input !== "object" || Array.isArray(input) ||
        !("kind" in input) || input.kind !== "aaiaw-weekly-report" ||
        !("schemaVersion" in input) || input.schemaVersion !== 1 ||
        !("profile" in input) || !("recipe" in input) || Object.keys(input).length !== 4) {
      return failure("weekly.schema", "Choose a Studio report runbook (schema 1), not a profile, recipe, or project backup.");
    }
    return createWeeklyRunbook(input.profile, input.recipe);
  }
}
