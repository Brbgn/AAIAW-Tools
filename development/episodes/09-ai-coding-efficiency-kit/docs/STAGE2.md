# Stage 2 implementation handoff

Status: implementation preview; live acceptance remains open in [issue #101](https://github.com/Brbgn/AAIAW-Tools/issues/101). The [installation guide](INSTALLATION.md) describes the delivered commands; [validation](VALIDATION.md) distinguishes offline tests from observed client behavior. Advanced and Super Saver remain outside this stage. The sequence and acceptance criteria below remain the implementation checklist.

## Implementation sequence

1. Build one short routing skill and one focused-advice action from the shared policy. Keep installation and reference prose out of active instructions.
2. Generate Codex and Claude agent definitions from the same role source. Validate the installed client's schema, model availability, effort support, and inherited settings. Preserve existing project instructions and unrelated configuration.
3. Validate explicit Simple selection against verified client metadata and record requested and effective models. Prepare the resolver interface for Stage 3 automatic selection. Report an unresolved or incompatible selection without claiming a profile is active.
4. Implement a focused advisor invocation using the task/advice contracts. Enforce restricted tools where supported; clearly distinguish instruction-only restrictions from an actual execution boundary.
5. Implement local usage normalization and completeness reporting against the run contract. Keep raw counters available as numeric provenance, deduplicate cumulative snapshots, and reconcile main plus child usage.
6. Add project-scoped installation, compatibility diagnostics, update, and uninstall. Use an owned-file manifest, preview conflicts, and restore only kit-owned settings. Repeated installation must not duplicate hooks or instructions.
7. Build isolated fictional integration fixtures, then run bounded real-client smoke tests. Live tests require a configured account, client preflight, and a recorded run budget. No model invocation should occur during ordinary offline CI.

## Simple acceptance criteria

- A routine task can finish with zero advisor calls.
- A suitable uncertainty triggers a separate Sol/Opus advisor with focused context.
- The advisor can request evidence and resume from a specific answer.
- The parent performs and reports relevant acceptance checks.
- An advisor cannot silently become an implementation worker or invoke the exceptional tier.
- Model and effort mismatches are visible, including client substitutions and unavailable roles.
- Accounting includes both parent and advisor; incomplete data does not become zero cost.
- An installed skill's own context overhead is reported or clearly marked unmeasured.
- Offline validation and synthetic trace tests pass, followed by at least one observed supported-client integration run before claiming that adapter works.
- Installation, repeat installation, update, conflict handling, and uninstall preserve unrelated user configuration.

## Concrete failure cases to test

| Case | Expected behavior |
| --- | --- |
| Requested cheap model is unavailable | Visible configuration mismatch; no silent kit substitution |
| Claude global effort override changes the requested effort | Doctor identifies override and run records actual setting |
| Native Claude advisor is already configured | Doctor reports it; custom Simple explicitly handles the conflict |
| Codex advisor inherits writable parent permissions | Do not describe the role as sandbox-enforced read-only |
| Root model changes during a session | Revalidate explicit Simple selection at the next task boundary using verified state |
| Advisor sees insufficient evidence | Return need-evidence with a targeted request |
| Repeated implementation failure | Return a concrete blocker for reassessment after the allowed retry |
| Usage event is duplicated or cumulative | Count the increment once or mark accounting incomplete |
| Background worker is still running | Do not finalize a complete usage total prematurely |
| Client stops at a budget or turn boundary | Preserve partial outcome and observed spend; do not mark success |
| Installer is run twice | No duplicate hooks, agents, or instruction blocks |
| Existing file has the same target name | Show the collision and preserve the user's file |

## Later stages

Stage 3 adds bounded implementation/routine workers, verified automatic profile selection, and the exceptional escalation path. Stage 4 runs the comparative [evaluation plan](EVALUATION.md), decides which claims the results support, and prepares the public episode using the repository starter, registry, release, and offline-validation process.

Keep task fixtures and graders independent from routing advice. A successful smoke test demonstrates connectivity and basic behavior; it does not establish savings or broad quality equivalence.
