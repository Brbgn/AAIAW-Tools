# Stage 1 design

Status: agreed direction, implementation specification. Episode 09. Documentation checked December 11, 2026. See [sources](SOURCES.md) and [compatibility](COMPATIBILITY.md) for product claims. The limits below are initial design choices to evaluate, not measured optima.

## Goal and scope

Optimize resource use per accepted task while preserving explicit quality criteria. Record total tokens and usage by model, execution time, retries, acceptance, and the basis of any cost estimate. Do not equate shorter parent context with lower whole-workflow usage or API estimates with subscription allowance.

Stage 1 defines a small common policy and stable contracts. It does not install agents, change accounts or models, execute model evaluations, or register a public episode. The staged location under `development/episodes/` avoids describing a specification as a usable public tool.

## System boundaries

1. A routing skill interprets the task and chooses direct work, bounded delegation, or focused advice.
2. Role definitions configure advisor, builder, routine worker, and exceptional specialist behavior.
3. A shared policy supplies profiles, defaults, escalation conditions, and handoff requirements.
4. Client adapters implement only capabilities the installed client supports. Mechanical controls stay outside prose instructions.
5. Local utilities install, diagnose compatibility, and account for usage. Benchmark tooling evaluates the outcome independently.

Expose two user actions: work efficiently and get advice. Keep role coordination internal. Author shared rules once; generate and validate client-specific artifacts. User-facing setup and reference documentation remain outside active skill bodies.

## Profiles and selection

The [policy](../policy/profiles.json) is the configuration source of truth. Simple is the recommended initial installation. Advanced and Super Saver are options for tasks that justify extra coordination. Preserve the user's High setting where supported; an adaptive-effort experiment is a separate benchmark condition.

Selection order:

1. Honor an explicit profile.
2. If auto was requested, map a verified root model family to its profile.
3. If the root identity is unavailable or unrecognized, report an unresolved selection and request an explicit profile. Do not guess from the assistant's self-description.

Record requested and effective models separately. A profile request does not change the root conversation. A mismatch must be resolved through a supported model change or new session before claiming the profile is active. Recheck at a new task boundary after model changes. Existing work keeps its original assignment and provenance.

Codex and Claude model tiers are role counterparts. Test each provider separately; aliases, prices, effort meanings, access, and performance can differ. The installer will resolve capabilities, and live evaluation will lock exact versions.

## Routing policy

| Evidence about the task | Route |
| --- | --- |
| Small, clear change already understood by the root | Work directly |
| Exact transformation supported by an existing script, formatter, parser, or codemod | Use that deterministic tool |
| Bounded search, extraction, or repeated edit following an approved pattern | Routine worker when handoff and review are worthwhile |
| Defined feature or fix with clear behavior, interfaces, file ownership, and checks | Implementation worker or current economical root |
| Competing approaches, important interface change, unfamiliar diagnosis, or consequential uncertainty | Advisor |
| Unresolved specialist question with an explicit advisor escalation recommendation | Exceptional specialist in Super Saver |
| Missing access, missing dependency, or unavailable service | Resolve or report the environment condition; do not loop through stronger models |

Complexity and consequence matter more than file count. A short change to permissions or calculation semantics can require substantial judgment. Missing product requirements require clarification rather than invented requirements.

Delegate when worker effort, handoff, verification, and expected rework are likely to cost less than direct execution, or when independent work materially improves the requested speed or coverage. Initial estimates are heuristics. Record routing outcomes so later revisions can use evidence.

## Ownership and escalation

The root owns assignments, acceptance, integration, and the final reply. Workers do not create another delegation hierarchy. Advisors recommend action and return a structured result; the root launches any approved escalation. This flat structure is a product choice even on clients that support nesting.

Simple uses only the main worker and advisor. Its failure path returns to the root for reassessment; it does not quietly enable a third tier. Advanced allows the premium root to request Astra/Fable advice directly. Super Saver requires a current Sol/Opus advisor response with `escalate`, a concrete unresolved question, evidence, and a reason. The task identifier and revision must match the pending task so stale advice cannot unlock an unrelated escalation.

The root may choose not to escalate when the evidence identifies an access problem or a requirement only the user can decide. User budget and access restrictions still apply. Provider unavailability is visible; a cheap role is never silently replaced with a premium role by this kit. If the client performs a fallback, record the observed model and flag the run as a configuration deviation.

## Task and advisor contracts

Use the [task contract](CONTRACTS.md) for each delegation. Include the goal, applicable project constraints, relevant evidence, read and write scope, checks, and stop conditions. Use paths and symbols to locate evidence; permit targeted additional reads when needed for correctness.

Preserve applicable repository instructions and user constraints when reducing context. An assigned write scope is an ownership contract, not an operating-system sandbox. Unexpected writes or conflicting ownership require root reassessment and diff inspection.

Advisor outcomes are proceed, need evidence, revise, or escalate. Request an actionable conclusion and its evidence, not a narrated private reasoning trace. A need-evidence result should cause targeted retrieval, not a speculative recommendation.

Return status, changed artifacts, verification results, and unresolved issues. Keep large logs local and provide their paths when useful. Never treat a claimed test pass as equivalent to an observed command result.

## Context and coordination

- Keep metadata and the active skill brief. Load model details, examples, and troubleshooting only when needed.
- Give a worker its task context rather than copying the whole conversation. Include necessary interfaces and project rules.
- Batch independent same-pattern mechanical changes when one brief and verification pass suffice.
- Preserve raw evidence locally when summarizing logs; keep failures and exit codes visible. Truncation must be apparent and recoverable.
- Keep stable prompt prefixes when practical. Measure fresh and continued sessions separately because cache behavior changes costs.
- Maintain a small run state: task, revision, decisions, ownership, completed work, checks, and blockers. Do not inject a growing session diary into every assignment.

Start with at most two concurrent leaf workers and one writer for overlapping files. For parallel edits, use isolated worktrees from the exact selected task revision, then integrate and verify the combined result. Client default branches may differ from the intended task revision; validate the worktree base explicitly.

## Verification and recovery

Set acceptance criteria before implementation. Prefer deterministic behavior checks and existing relevant regression tests. Use review where judgment is needed. A second model is not a substitute for executing a test.

Return concrete failures to the responsible worker. Allow one corrective retry for an identifiable implementation failure, then reassess the approach, missing evidence, or environment. This limit is per assignment, not a promise that every project finishes in two attempts. New scope requires a new recorded assignment rather than disguising repeated failures as fresh tasks.

The initial advisor allowance is one consultation plus one follow-up when new evidence appears. These defaults are policy requests until a supported adapter enforces them. Any extension must be explicit in run state with its reason. Avoid token caps too small to finish the assigned work.

Final acceptance requires the expected behavior and relevant checks, with remaining limitations disclosed. Do not require an additional planner or reviewer on every small task.

## Accounting and privacy

Account for the whole agent tree, including retries, advice, compaction when exposed, and failed attempts. Use either provider whole-tree totals or deduplicated agent events for an accounting scope. Do not add both. Unknown measurements stay null, and incomplete coverage is reported explicitly.

Use disjoint normalized input categories and record whether reasoning is already included in output. Cached input is not an extra additive category when the provider's input total already contains it. See the [usage contract](CONTRACTS.md).

Local numeric reporting is the intended default. Do not put prompts, source code, raw tool transcripts, credentials, or personal records into aggregate exports. Any optional retained trace must be deliberate, local, excluded from version control, and reviewed before sharing. Future provider requests use the account and permissions chosen by the user; this specification introduces no hosted routing service.

## Decisions recorded for Stage 2

| Decision | Rationale |
| --- | --- |
| One kit, three profiles | Shared behavior and fixes without maintaining separate products |
| Simple first | Lowest coordination overhead and clearest experiment |
| Conditional advice and delegation | Avoid paying for roles a task does not need |
| Separate client adapters | Permissions, hooks, and accounting differ |
| Explicit effective-model reporting | Detect fallback and inherited expensive settings |
| Flat dispatch | Make ownership, usage, and escalation understandable |
| Whole-workflow metrics | Prevent hidden worker usage from looking like savings |
| Native advisor as a baseline | Demonstrate value against functionality users already have |
| Public packaging after a usable runtime | Keep development specifications distinct from released tools |

See [Stage 2](STAGE2.md) for the next implementation and acceptance gates.
