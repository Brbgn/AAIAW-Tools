# Evaluation design

**Stage:** unpublished foundation

**Measurement status:** `not_run`

**Benchmark specification version:** `1.0`

The evaluation asks whether the kit reduces the resources needed to complete acceptable work, and whether it adds value beyond choosing a cheaper model or using concise context. Stage 1 defines the comparison. It contains no implemented task fixture, live client test, model run, or savings result.

## What exists now

| Artifact | Contents | Readiness |
| --- | --- | --- |
| [baselines.json](../benchmarks/baselines.json) | Native comparison arms and future kit arms | Static definitions; every arm has `launchable_in_stage1: false` |
| [tasks.json](../benchmarks/tasks.json) | Twelve fictional task specifications | `specification_only`; fixtures and graders are not implemented |
| [minimal-context.md](../benchmarks/contexts/minimal-context.md) | Fixed context-efficiency intervention | Text only; no routing or model invocation |
| [run contract](../schemas/run.schema.json) | Model identity, usage, cost provenance, and verification fields | Offline contract; not a usage collector |

The benchmark JSON files are versioned catalogs, not instances of the individual task or run schemas. A later adapter will create concrete task and run records when fixtures and execution support exist. The catalogs' `requested_alias` is a readable family label. `requested_model` is the documented Codex ID or requested Claude alias; `resolved_model_id` remains null until observed and locked.

## Comparison arms

| Arm | Codex | Claude Code | Question it answers |
| --- | --- | --- | --- |
| Premium alone | Sol High | Opus High | How does the kit compare with the requested premium model doing the whole task? |
| Worker alone | Terra High | Sonnet High | Does routing add value beyond switching the main model? |
| Worker with context guidance | Terra High plus the fixed context text | Sonnet High plus the same text | Does routing add value beyond reducing unnecessary context? |
| Native advisor | No equivalent arm asserted in this foundation | Sonnet with the native Opus advisor | Does the custom kit improve on the client's own advisor option? |
| Native `opusplan` | Not applicable | Optional Opus planning and Sonnet execution | How does the kit compare with a separate native hybrid workflow? |
| Kit Simple | Terra with Sol advice | Sonnet with Opus advice | Stage 2 comparison, unavailable now |
| Kit Advanced | Sol with Terra, Luna, and Astra roles | Opus with Sonnet, Haiku, and Fable roles | Stage 3 comparison, unavailable now |
| Kit Super Saver | Terra with Luna, Sol, and exceptional Astra escalation | Sonnet with Haiku, Opus, and exceptional Fable escalation | Stage 3 comparison, unavailable now |

The premium comparison is Sol or Opus. Astra and Fable belong to the agreed exceptional tier. Do not silently substitute that tier as the premium-alone baseline.

The first three arms are defined for each client. The native advisor and optional `opusplan` arms are Claude-specific. The three kit profiles are each represented for both clients, giving fourteen definitions in total. The [profile policy](../policy/profiles.json) remains authoritative for kit role assignments.

Native arms require client preflight and implemented fixtures before execution. Kit Simple additionally requires Stage 2; Advanced and Super Saver require Stage 3. An unsupported arm stays unavailable with a reason. It must not be relabeled as another arm or counted as a zero-cost result.

## Keep the interventions separate

Premium-alone and worker-alone receive the public task and common repository instructions. They receive no kit, advisor, or context-efficiency prompt. Worker-context-only receives the exact fixed context text once, appended in the same position for every run. Record its hash and count its input overhead.

Future kit arms use the same fixed context guidance plus the frozen profile and adapter. This permits an incremental comparison against worker-context-only. Keep optional optimizations such as external output compressors disabled in the primary comparison. If evaluated later, give them a separate arm so their effect is identifiable.

Disable inherited delegation and advisors in arms that do not include them. A concise root conversation is not sufficient evidence that the full run used only one model. Verify the actual calls and report any contamination. Do not suppress a managed control, mandatory hook, or organization policy to make a run look comparable; use a separately labeled stratum or mark the intended comparison unavailable.

## Native launch recipes, for later preflight

These are documented command shapes and setup conditions, not commands to execute in Stage 1. The machine-readable argument templates are in `baselines.json`. Braced values are unresolved manifest fields, not literal model IDs. A future runner must pass resolved values as an argument array, without shell interpolation.

### Codex single-model arms

Use the native `codex exec` entrypoint in a separate checkout of the frozen fixture. Set `--model` to the locked concrete ID, set `model_reasoning_effort` to `high` with `-c`, and set `agents.enabled=false` with `-c`. Use `--sandbox workspace-write` for coding fixtures and `--json` for structured output. The final `-` receives the prepared prompt through stdin. The surrounding runner captures stdout, stderr, status, and timing under the approved retention policy. The documented options are described in [non-interactive mode](https://learn.chatgpt.com/docs/non-interactive-mode), the [CLI reference](https://learn.chatgpt.com/docs/developer-commands?surface=cli#cli-codex-exec), and the [configuration reference](https://learn.chatgpt.com/docs/config-file/config-reference).

Do not use the removed `--full-auto` flag. Project trust and effective configuration need their own preflight. The recipe contains no trust bypass, permission bypass, rule suppression, or sandbox escalation. A task-level filesystem boundary is still required; an isolated branch alone is not a security sandbox.

### Claude single-model arms

Use `claude -p` with `--model` set to the locked model, `--effort high`, and `--output-format json`. Pass the prepared prompt as one argument. Use `--disallowedTools Agent` to remove native subagent dispatch for these arms. In the dedicated evaluation environment, set `CLAUDE_CODE_DISABLE_ADVISOR_TOOL=1` so a saved advisor setting cannot contaminate the comparison. These mechanisms are documented in the [CLI reference](https://code.claude.com/docs/en/cli-reference) and [advisor documentation](https://code.claude.com/docs/en/advisor).

Preserve the same approved client permission settings across comparable runs. Check that the isolated setup contains no unrelated optional plugins, memory, or background model processes. A model command launched indirectly through a shell is still a model call and still contaminates a single-model arm.

### Claude native-advisor arm

Use the same print-mode shape with a locked Sonnet main model and add the documented `--advisor` option with the locked Opus ID. Verify that the dedicated configuration permits the feature and does not have the advisor-disable variable set. Do not change managed restrictions or the user's normal configuration to enable it.

The native advisor receives the conversation and decides when to consult. Its own transcript read is uncached, and its usage must be included. Its activation can fail or be rejected by the provider, so requested configuration alone is insufficient evidence. Record whether the advisor was active and how many consultations actually occurred. Zero consultations can be valid on a small task when activation and coverage are verified. No independent advisor-effort control is claimed by this foundation; record it as unverified until the tested client establishes otherwise. See the [native advisor documentation](https://code.claude.com/docs/en/advisor).

### Optional Claude `opusplan` arm

This is a separately labeled interactive experiment. The documented `opusplan` selection uses Opus in plan mode and Sonnet during execution. Lock the family's concrete IDs through supported model configuration, start the native client with `--model opusplan` and the requested effort, and use a predefined operator protocol for entering plan mode and approving execution. Record both phases and every intervention. Merely starting with that alias does not prove that an Opus planning phase occurred. See [model configuration](https://code.claude.com/docs/en/model-config#opusplan-model-setting).

Keep the native advisor and custom subagents disabled. Verify the actual model and effort at each phase. Analyze the result separately from unattended print-mode runs because operator interaction and timing differ. Stage 1 supplies no automation for this interaction.

## Fixture and grading requirements

Every task in `tasks.json` is a proposed fictional miniature project. The specified defects are instructions for constructing future fixtures, not findings about AAIAW or another existing application.

The twelve tasks cover a tiny edit, repetitive changes, two local bugs, two features, a change across files, diagnosis with noisy output, architecture, an environment blocker, and two tasks with explicit safety boundaries. Category names help organize results. They are not an answer key telling an agent which model to choose.

Before a benchmark run:

1. Implement the fixture and pin its dependencies, runtime, commit, and content hash. Give every arm a clean copy of exactly that revision.
2. Freeze the public task, instructions, visible checks, and acceptance criteria. Record the expected initial failures and verify that no unrelated failure has been introduced.
3. Implement independent acceptance checks and held-out inputs. Keep their implementation outside all agent-readable paths. Do not include hidden test cases, grader prompts, expected patches, or scoring labels in an agent's context.
4. Preflight permissions, available tools, filesystem and network boundaries, versions, model identity, effort, and usage coverage. Record unresolved conditions before charging any evaluation run.
5. Freeze the evaluation manifest, including prompt hashes, adapter and policy revisions, budgets, timeouts, repetition count, ordering seed, cache protocol, and exclusion rules.

Task correctness must be judged independently of routing. A small edit can be functionally correct even if the agent delegated unnecessarily; record that delegation as a policy or efficiency observation. Architecture tasks require a written rubric tied to the public constraints, not a favored answer. The environment-failure task rewards an accurate blocked disposition. Report that category separately from successful code implementations.

Grade deterministic behavior first. For judgments such as architecture quality, use reviewers who receive the task, anonymized output or diff, and fixed rubric without model, profile, token, or cost labels. Review both baseline and kit outputs under the same process. Do not let the implementing agent's own statement decide acceptance. An automated judge, if introduced later, needs its own fixed version, calibration, and separate cost record.

## Screening and validation

The proposed first screen is twelve tasks with three independent repetitions per available arm. This is a plan for thirty-six attempted runs per arm, not an observed result or an adequate basis for a broad marketing claim.

Randomize arm order within matched task and repetition blocks. Use fresh conversations and identical fixture resets. Keep task input and acceptance checks fixed across arms. Record provider errors, rate limits, retries, timeouts, and human interventions. If an arm is unavailable, state that explicitly instead of changing the comparison set silently.

Use the screen to find implementation defects, poor routing, or incomplete accounting. Freeze any revised kit before a later validation set of at least thirty representative tasks with repeated runs. Keep validation tasks separate from tuning tasks. Set the acceptable quality margin, critical-failure rule, and target audience before examining validation results. Report paired task-level differences and uncertainty, rather than only an average that hides regressions.

Compare arms within each client and matched task stratum first. A cross-provider summary must preserve separate token units, prices, client behavior, and task outcomes. Do not infer model equivalence from similar role names.

## Cold and warm cache conditions

Keep cold and warm runs in separate reporting groups. A fresh chat or checkout does not prove that a provider cache is empty. Record the intended cache protocol and the observed cache counters. If cold status cannot be established, label it unverified.

For a warm condition, prescribe the same prewarming procedure and stable prefix for every applicable run, and include or separately disclose the prewarming resources according to the predeclared method. Do not give only the kit a prepared context or warmed cache. Do not infer cache hits from elapsed time or missing fields.

## Whole-run measurement

Use the [accounting contract](CONTRACTS.md#whole-tree-accounting). The measured boundary includes the root, all workers and advisors, exceptional escalations, failed requests with observed usage, retries, integration, and final verification. Record the requested and actual served models and efforts. Model aliases, fallbacks, and substitutions must remain visible.

| Measure | Required treatment |
| --- | --- |
| Task outcome | Accepted, failed, blocked, or invalid with verification evidence; preserve the distinction between code completion and an expected blocked disposition |
| Model usage | Provider-reported counters by actual model, normalized according to that provider's semantics |
| Coverage | Complete only after the root and every relevant child or server-side model request are accounted for |
| Cache and reasoning | Preserve raw fields; never add a cached-input subset or reasoning-output subset twice |
| Cost | Authoritative billing or a clearly labeled estimate with currency, rate source, rate date, and mapping to the same run window |
| Subscription usage | Record only supported quota evidence; an API-equivalent dollar estimate is not a subscription quota measurement |
| Time | Wall-clock time, execution time where available, and human intervention time |
| Rework | Corrective attempts, additional consultations, repeated reads where observable, and final integration work |
| Context overhead | Instruction, task-packet, handoff, and report contribution where measurable; estimates must identify their method |

Do not compare raw token counts across providers as if tokenization and billing were identical. A tokenizer estimate is not a provider measurement. A smaller output or lower per-call price is not proof of lower end-to-end usage.

Capture model identity from observed client or provider evidence, not the model's self-description. Reject unapproved fallback for the intended arm. If High is unsupported or unobservable for a required role, record that limitation and keep the result out of a matched High-effort claim. Requested settings are not evidence of effective settings.

### Missing and repeated data

An absent measurement is `null` or incomplete. It is never zero. A passing functional check does not repair missing usage coverage. Such a run can retain its functional result, but cannot substantiate a complete savings comparison.

Deduplicate provider events and repeated exports. Difference cumulative counters against the correct session baseline; do not sum snapshots. Do not add a provider tree total to child counters that it already contains. A resumed conversation requires a known starting point. Use the contract's source and scope identifiers to make the accounting reconstructable.

The Stage 1 catalogs and fictional examples must never enter measured aggregates. Keep all their result fields `not_run` and all unknown usage or cost fields null.

## Report cost per accepted task

For a fixed task set and declared accounting window, cost per accepted task is the total known cost of all attempts divided by the number of accepted task outcomes. Include failed attempts, repairs, and restarts in the numerator. Do not report only the cost of the successful final attempt.

If no task is accepted, the rate is undefined, not zero. If any included attempt has unknown cost or incomplete coverage, the complete rate is unknown. A known subtotal may be displayed only as a subtotal with its coverage stated. Apply the same rule to tokens per accepted task.

Keep intentionally blocked environment tasks in their own outcome stratum. Report infrastructure invalidations and their observed resource use separately, alongside the primary comparison. For paired savings, use only complete matched observations under the predeclared rules, and disclose all omitted pairs and attrition. Do not delete expensive failures or failed acceptance checks to improve the reported savings.

No monetary estimate belongs in a result without a dated price basis. Preserve the difference between a client estimate and an actual bill. Do not apply a current price table to an older run without labeling the recalculation.

## Publication gate for later stages

A future results page should identify the tested kit revision, client versions, exact models and efforts, task source, sample size, cache groups, acceptance method, usage completeness, failures, exclusions, and uncertainty. Show the strongest relevant native comparison, including worker-context-only and Claude native advice where available. Report quality regressions beside resource savings.

Keep aggregate records free of raw prompts, confidential code, credentials, and tool transcripts. Raw fictional evaluation traces may be retained locally only under an explicit retention and redaction decision. Publishing traces is a separate reviewed action; aggregate metrics should refer to evidence without embedding it.

Offline schema and policy validation demonstrates internal consistency only. Until the fixture, adapter, usage-collection, and quality comparisons have actually run, the correct public statement is: **evaluation designed; savings and client compatibility not yet measured.**
