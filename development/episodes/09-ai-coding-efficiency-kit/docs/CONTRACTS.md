# Foundation contracts

Status: unpublished Stage 1. Contract version: `1.0`.

These files define a proposed routing policy and an offline interchange format. They do not install a skill, launch a model, enforce a spending limit, or demonstrate savings. The examples describe a fictional application. Their paths and findings are not observations of this repository.

## Files and validation boundary

| File | Purpose |
| --- | --- |
| [profiles.json](../policy/profiles.json) | Agreed roles, model requests, effort, and dispatch policy |
| [task.schema.json](../schemas/task.schema.json) | A bounded assignment and acceptance criteria |
| [advice.schema.json](../schemas/advice.schema.json) | An advisor's recommendation and supporting evidence |
| [run.schema.json](../schemas/run.schema.json) | Whole-tree usage, model resolution, cost provenance, and verification |
| [examples](../examples/) | Fictional contract examples, including an unmeasured run |

Schemas declare JSON Schema Draft 2020-12 and use a deliberately small subset. Objects reject unspecified fields, except the numeric provider counter names inside `raw_usage[].counts`. A general JSON Schema validator checks structure. The local validator adds the semantic checks described in its documentation and tests. Neither validates that a model actually ran, that evidence is accurate, or that a client's permissions were enforced.

All contracts require `schema_version: "1.0"`. An unknown version must be rejected rather than interpreted as this version. All token counters are nonnegative integers no larger than `9007199254740991`, or `null`. Booleans are not token counts. Use `null` for unavailable measurements. A zero is an observed count, never a placeholder for missing data.

## Profiles and resolution

Simple is the default when no profile or automatic selection is requested. Explicit profile selection wins. Automatic selection requires a verified root model: Sol or Opus selects Advanced; Terra or Sonnet selects Super Saver. For Claude Code, the adapter must resolve the observed model against the configured alias mapping. It must not infer the root model from a model's self-description or an approximate name match.

Unknown roots, unavailable models, unsupported High effort, and unverified alias resolution are reported as unresolved or unsupported. The system does not silently substitute models or effort. Automatic profile selection does not change the root model of an existing conversation.

The Codex IDs in policy are documented target IDs, not evidence that an account can invoke them. Claude aliases are requests, not immutable model identities. Record the actual served model, effective effort, and client version when observed. Account access and client compatibility require later verification. See [COMPATIBILITY.md](COMPATIBILITY.md).

Only the root orchestrator dispatches work. The initial proposed limits are two concurrent workers, one corrective retry before root reassessment, and one advisor consultation plus one follow-up when new evidence appears. Advice and delegation are optional. Advisors are read-only by design. A future adapter must enforce applicable permissions; prose and path declarations do not create a sandbox. Native advisor inheritance must be disabled or reported as unresolved so that a small worker does not silently create premium advisor calls.

## Task

The task contract includes:

- A stable `task_id`, positive integer `task_revision`, goal, selected profile, and `owner_role`.
- Explicit read and write paths relative to the project root.
- Constraints and observable acceptance criteria.
- Evidence references and decisions needed for this assignment.
- Verification commands and expected outcomes.
- Conditions that require stopping and returning to the root.

`owner_role` must exist in the selected profile. Increment `task_revision` when the assignment changes materially. Advice and run records carry the same task ID and revision; stale advice cannot unlock an escalation for a revised assignment. This task revision is distinct from a repository commit or benchmark fixture revision.

Advisory assignments have an empty write scope. Root-relative paths cannot contain parent traversal, Windows drive prefixes, backslashes, newlines, or null bytes. Paths do not authorize arbitrary shell commands or protect against symlinks. The later adapter remains responsible for effective filesystem scope and client permissions.

Commands are data describing intended verification. The Stage 1 validator never executes them. A worker should return changed paths, verification evidence, and unresolved issues without copying the conversation or raw logs into the root context.

## Advice

| Decision | Meaning | Required semantic content |
| --- | --- | --- |
| `proceed` | The current approach can continue | A useful summary; no escalation object |
| `need_evidence` | A material question is unanswered | A nonempty question; no escalation object |
| `revise` | The proposed approach needs adjustment | At least one recommended change; no escalation object |
| `escalate` | The root should consider exceptional expertise | A nonempty question, evidence, and escalation reason |

An escalation recommendation is not permission to dispatch a model. In Super Saver, the root checks the recommendation and the configured role before launching the escalation. A profile without an escalation role cannot acquire one implicitly. The fictional escalation example illustrates the advice format, not a valid dispatch from the Simple profile.

Evidence identifies a relative path and a finding. A path alone is insufficient to explain why an escalation is useful. If evidence is missing, use `need_evidence`. Advice must not invent inspections or successful tests.

## Run and model identity

`run_id` identifies one logical task attempt. Exporting another snapshot of that attempt must retain its run ID. A retry that starts a separately counted attempt uses a new run ID and remains part of the task's overall evaluation costs.

`evidence_kind` distinguishes fictional examples from measured executions. The included run is `example` and `not_run`; all usage and cost values are null. It must never enter a benchmark as a successful run or as zero-cost work.

Each `models` entry records the roles covered, requested model, actual model, requested effort, actual effort, raw counters, normalized counters, and completeness. Group observed records consistently. If a provider reports only one per-model total spanning multiple roles, retain that single total and list the covered roles. Do not copy it into a separate entry for each role.

Requested and actual model identifiers may differ because an alias resolves to a concrete ID. A different exact Codex ID or an unapproved effort change is not successful resolution. Unresolved identity cannot support a `success` result. Keep the run `incomplete` or `blocked` and record any independently passed functional checks under `verification`.

A successful profile claim must also match the role's requested model and effort in the policy supplied to validation. Stage 1 uses the agreed default policy. Future explicit user overrides require a separately frozen effective policy that the adapter records with the run manifest; they cannot silently change what a default-profile result means. Diagnostic blocked or incomplete records may retain observed configuration deviations. Complete whole-tree accounting must include an orchestrator entry.

`success` requires the task's acceptance criteria to be verified, a known client version, and resolved model and effort identities. It does not by itself establish complete cost accounting. A functionally successful task may still have `accounting.completeness: "partial"`; such a run cannot substantiate a complete savings comparison.

## Whole-tree accounting

`accounting.scope` is always `whole_tree`. Include the root, workers, advisors, exceptional escalations, retries, and any inherited advisor activity within the run window. Reducing the root's visible context does not remove child usage.

Choose one `source_mode`:

- `provider_tree_totals`: authoritative provider/client counters already include the agent tree, grouped by model. Do not add leaf counters to these totals.
- `agent_events`: individual agent records are collected once and aggregated after all required scopes are accounted for.
- `unknown`: the adapter has not established coverage. Keep the result incomplete or unknown.

Provider-reported usage is evidence of counts. It is not necessarily authoritative billing. A client estimate can use provider counts while still relying on a local price table.

### Raw counters and deduplication

Keep raw counter names and values unchanged inside `counts`. Use original provider field paths as keys for nested counters. The ledger contains numeric counters only, without prompts, code, transcripts, credentials, or raw tool output. `source` names the field path or event source, not a transcript.

Every raw record includes `record_id`, `scope_id`, `counter_kind`, `baseline_record_id`, `source`, and a structured `source_mode`. Record modes must agree with the whole-run mode. A tree-total record and a leaf-agent record cannot be mixed into one aggregate. The validator checks this declared provenance; it cannot establish that the label matches the provider's actual semantics.

Derive stable record IDs from observed provider events. `scope_id` identifies the provider, session or agent, and actual model, for example `openai/session-123/gpt-6.1-terra` or `anthropic/session-123/agent-2/actual-model-id`. A whole-tree result containing multiple model slices therefore has separate model-qualified scopes even when those slices share one provider event ID. A stable model suffix in the record ID is also acceptable, but never invent new record IDs when the same event is exported again.

Deduplicate the key `(source, scope_id, record_id)` across the entire tree and across imported snapshots. Repeated keys with different counter values are an error. Repeated exports of the same run are snapshots, not additional billable work.

For `delta` records, sum each eligible record once; `baseline_record_id` is null. A source and scope cannot mix delta and cumulative records.

For `cumulative` records, retain a single linear chain for each `(source, scope_id)`. The first record has a null baseline reference. Every successor references the included preceding record in that same source and scope. Multiple roots, branches, cycles, missing references, cross-scope references, and decreasing known counters are invalid. Keep provider field names stable throughout the chain. These are provenance checks, not a provider normalization adapter.

Never add cumulative snapshots together. If `fresh_session` is true, the root starts from an established zero counter and the terminal counter gives the run's consumption. If `fresh_session` is false or unknown, the root is a baseline only; consumption is the terminal counter minus that baseline. At least one successor is required before complete normalization.

A lone initial resumed-session baseline is allowed only with partial or unknown model completeness and all normalized counts null. The baseline's numeric values contribute zero to accumulated consumption until later differences can be computed. That accounting exclusion does not mean the task consumed zero tokens; do not turn unavailable output or other measurements into fabricated zeros.

Retain records in source order. Resumed or exported runs retain included baseline records with their original IDs. Importers deduplicate those observations; they do not count a baseline as new consumption. Counter resets and mixed counter types are rejected from accepted aggregate ledgers; a future adapter can preserve them as separate diagnostic evidence. Mixed coverage and overlapping run windows require adapter-specific handling and an incomplete result until resolved. A single JSON file cannot prove that a provider omitted no child calls.

`deduplicated: true` records a completed accounting operation, not a requested operation. `method` identifies the adapter's normalization procedure and version. Do not declare complete accounting merely because a schema validates.

### Normalized tokens

The four accounting buckets are mutually exclusive:

| Field | Meaning |
| --- | --- |
| `uncached_input` | Input processed at the ordinary uncached rate, excluding cache writes and reads |
| `cache_read_input` | Input read from a provider cache |
| `cache_write_input` | Input written at a separately reported cache creation rate |
| `output` | All billed generated tokens, including billed reasoning exactly once |
| `reasoning_output` | Diagnostic subset of `output`; never add it again |

Total normalized tokens are the sum of the first four fields only. If any accounting bucket is unknown, the complete total is unknown. A missing reasoning breakdown may remain null while the four accounting buckets are complete. If known, reasoning output cannot exceed output.

Provider fields can overlap. An input total may already contain cached input. Reasoning may already be included in the provider's output total; add it only if the documented output counter excludes it. Normalize using the documented semantics for that provider and client version, not a universal formula. A missing cache field must not automatically become zero. Some client result fields exclude subagents while other fields include them; the adapter must document which source it used. Preserve raw counters so an auditor can reconstruct the transformation.

The schema checks the shape of the ledger. Runtime adapters and fixture tests must later establish field mapping, scope coverage, cumulative differencing, reset handling, and deduplication. No live adapter is delivered in Stage 1.

## Cost and verification

`cost.kind` is `estimated`, `authoritative`, or `unknown`. A known amount requires currency and provenance. An estimate also needs its price basis, such as a versioned rate table. A client-side USD estimate is not an authoritative bill. Authoritative cost requires a provider billing record covering the same run window. Subscription quota is a different measurement and must not be inferred from an API cost estimate.

Keep `amount`, `currency`, `source`, and `price_basis` null when unavailable. Never apply today's prices silently to an older run. Cost records must include failed and repeated work when comparing profiles across a task set.

`verification.status` separates execution checks from accounting completeness. Evidence consists of local artifact paths, not a worker's unsupported assertion. Raw logs may be retained under an approved local policy; this aggregate contract only references the relevant evidence.

Stage 1 has no measured savings. Passing its offline validator confirms structural and declared semantic consistency only.

## Local validator scope

Run the commands in the [foundation README](../README.md#validate-locally). The validator reads only repository files. It does not execute verification commands, invoke a model, fetch a schema, inspect a user's configuration, or validate the truth of fictional evidence.

The standard-library schema interpreter supports object schemas with `$schema`, `$defs`, local `$ref`, `title`, `description`, `type`, `properties`, `required`, `additionalProperties`, `enum`, `const`, `items`, `minItems`, `minLength`, `minimum`, `maximum`, `anyOf`, and `pattern`. It rejects other keywords, remote references, recursive definitions, and unsupported schema forms. Patterns use the Python regular-expression engine and only the constructs present in these schemas. This is not a general Draft 2020-12 implementation.

Semantic checks add task-revision matching, profile eligibility, read-only advisory assignments, escalation evidence, actual model and effort resolution, raw-source separation, duplicate and cumulative-chain checks, reasoning-subset bounds, cost provenance, and explicit unmeasured state. They do not reconstruct provider-specific normalization or prove that every provider call was collected. The later adapters need independent trace fixtures and observed integration tests for those claims.
