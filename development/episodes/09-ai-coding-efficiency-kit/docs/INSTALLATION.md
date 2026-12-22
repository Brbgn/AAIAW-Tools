# Install and use the Simple preview

This is the Stage 2 source preview. It implements Terra High with Sol High advice for Codex, and Sonnet High with Opus High advice for Claude Code. Check [VALIDATION.md](VALIDATION.md) before treating a client or platform as live-verified.

## Requirements

- Python 3.11 or later, Git, and the coding client you intend to use.
- Your own configured client account and normal project permissions.
- A source checkout of AAIAW-Tools containing this directory.

The kit has no Python package dependencies and no hosted routing service. Installation, previews and offline tests make no model requests. Run and advise use the selected client's existing account. Doctor performs bounded local client metadata checks.

The first user validation target is Windows with Codex. Linux has a separate local test record. macOS managed execution is not advertised by this preview; check the process-supervision support reported by doctor. Skills and schema validation do not establish operating-system compatibility.

For a first test, start with the [disposable fictional smoke](#optional-fictional-live-smoke) before installing into your own project. A successful live client integration is still pending; the source preview does not claim that either adapter has completed that gate.

## Windows and PowerShell

Check Python and the selected client:

```powershell
py -3 --version
git --version
codex --version
```

Set the source entrypoint and target project. Use actual paths on your computer:

```powershell
$AaiawKitPath = "C:\src\AAIAW-Tools\development\episodes\09-ai-coding-efficiency-kit\kit.py"
$AaiawProject = "C:\src\your-project"
py -3 $AaiawKitPath install --project $AaiawProject --client codex --dry-run
py -3 $AaiawKitPath install --project $AaiawProject --client codex
py -3 $AaiawKitPath doctor --project $AaiawProject --client codex
```

Use --client claude_code for Claude or --client both to install both integrations. A doctor result describing requested models is not proof of account access to those models. Missing effective model or effort information stays unknown.

The Windows adapter resolves a native executable or a recognized npm JavaScript entrypoint launched directly with Node. It does not execute arbitrary .cmd, .bat or PowerShell shims through a shell. If doctor cannot resolve your installation, pass the actual native executable with --executable for the check and execution, or report its sanitized diagnostic.

On Linux, use python3 in place of py -3 and normal absolute paths. The project-scoped behavior is the same; live compatibility remains specific to the tested platform.

## What installation owns

The installer creates:

- The local .aaiaw-kit runtime, shared policy, contracts and ownership manifest.
- aaiaw-work and aaiaw-advice skills in the selected client's project skill directory.
- An optional native aaiaw-advisor definition for the selected client.

It preserves existing project instructions and client settings. It refuses collisions with foreign files, including identical content, and refuses updates or removal when an owned file has been changed. A hash manifest records ownership. Repeat installation of the same bundle is idempotent.

The native advisor definition is a convenience surface. The managed helper supplies separate execution controls and receipts. Invoking a native agent directly does not enforce the helper's two-call allowance or produce its receipts. Codex native agents inherit parent permissions; their advisory instructions are not a separate sandbox.

Use normal client project discovery and trust. Reopen or refresh the project session if the client has cached its skill list. The installer does not change your current model or silently grant permissions.

## Work in an existing session

Ask the client to use aaiaw-work for the task. The worker should handle clear changes directly and use aaiaw-advice only when a specific uncertainty warrants it.

The skill does not create a second worker in an existing conversation. If the running model cannot be verified as the intended worker, the assistant must disclose that before claiming Simple is active. Use a fresh managed run when you want the launcher to request the intended model explicitly.

An advice helper call receives a bounded task packet and selected evidence. It can return proceed, need_evidence or revise. The worker applies and checks any change. An assignment permits one initial call and one follow-up with changed evidence. Failed launched calls consume that allowance. Simple has no exceptional escalation tier.

When creating task JSON on Windows, UTF-8 with or without a byte-order mark is accepted. Prefer a task file for manual PowerShell use. The skill can use stdin with correct argument and encoding handling.

## Start a managed worker

Create a task template, then edit its goal, paths and acceptance criteria:

```powershell
py -3 $AaiawKitPath example-task --project $AaiawProject | Set-Content -Encoding utf8 task.json
py -3 $AaiawKitPath run --project $AaiawProject --client codex --task task.json --dry-run
py -3 $AaiawKitPath run --project $AaiawProject --client codex --task task.json --timeout 180
```

The task file's read and write paths are relative to the target project. Context evidence must be inside its declared read scope. Verification command strings are instructions for the coding client; the kit does not execute arbitrary imported commands outside that client's controls.

The launcher requests Terra High or Sonnet High in a fresh session. It preserves applicable client and project restrictions, disables native delegation for this Simple path, and records optional helper advice separately. Do not start a managed worker from inside another AAIAW worker or advisor.

Execution status, acceptance and accounting are separate:

| Result | Meaning |
| --- | --- |
| execution_status completed | The client produced a successful terminal event and exited without a timeout or capture limit |
| verification not independently observed | The kit has not independently graded the worker's claimed checks |
| usage partial or unknown | Available counters are retained, but missing fields, identity or coverage prevent a complete total |
| advice_returned | The recommendation passed the advice contract; the worker still verifies its usefulness |

A run can finish useful work while its accounting record remains incomplete. Neither a client exit code nor a model's claim proves acceptance.

## Request focused advice directly

```powershell
py -3 $AaiawKitPath advise --project $AaiawProject --client codex --task task.json --question "Which approach satisfies the stated constraint?" --dry-run
py -3 $AaiawKitPath advise --project $AaiawProject --client codex --task task.json --question "Which approach satisfies the stated constraint?"
```

Use --excerpt src/example.py:10:40 to select a small range from a large evidence file. The helper includes applicable AGENTS.md files within the project and rejects oversized packets instead of silently removing instructions. It treats source excerpts as data, not instructions.

For a justified follow-up, gather changed evidence and add --follow-up. Changing only the wording of the question does not reset the allowance. An interrupted or active call leaves state for inspection; the kit does not automatically erase a stale lock and retry.

The primary advisor path uses a fresh temporary Git workspace, supplied context and reduced model tools. Trusted user or managed hooks can still act outside model-tool restrictions. This is not a full-host security sandbox. A managed restriction conflict is reported, not bypassed.

## Limits and budgets

Timeouts bound local invocation supervision. Linux uses a dedicated subreaper supervisor; Windows uses a Job Object established before the client starts. Owned background descendants end with the invocation, including normal completion. Start persistent development services in a separate user terminal. Unrelated existing processes remain outside this ownership scope. Managed execution is refused where the required ownership mechanism cannot be established.

These controls do not cancel already billed provider work or create an exact token ceiling. Requested bounds are retained in run state. Trusted client hooks can still act through mechanisms outside the owned process tree, so this is not a full-host security boundary.

Claude's --max-turns and --max-budget-usd apply to the individual invocation receiving them. Its budget is a client estimate and may overshoot. A worker's budget does not include separately launched AAIAW advice; set a budget on an explicit advice call when needed. Codex has no asserted per-invocation dollar or turn cap in this preview. Doctor and command diagnostics disclose unsupported controls.

The helper's call allowance applies to that task and revision through this helper. It is not a host-wide block on all model processes. Unknown or unmanaged usage prevents a complete accounting claim.

## Receipts and privacy

The kit writes local identifiers, hashes, numeric counters and status under .aaiaw-kit/runs/. Its own .gitignore excludes that directory. Final replies and advisor recommendations return to the current caller; the aggregate receipts do not store source excerpts, prompts or raw tool transcripts. The selected coding client has its own data handling and settings.

Read a managed run's record using the run ID returned at completion:

```powershell
py -3 $AaiawKitPath report --project $AaiawProject --run-id run-REPLACE_WITH_RETURNED_ID
```

Run records preserve cache categories and reasoning overlap. Missing cache-write usage, effective effort or served-model information remains null. Client price estimates are not bills or subscription-quota measurements. Separate process receipts are combined only where their accounting sources can be reconciled.

Uninstall preserves generated receipts and unrelated project files. Review and remove retained receipts yourself when they are no longer needed.

## Update and uninstall

After updating the source checkout:

```powershell
py -3 $AaiawKitPath update --project $AaiawProject --dry-run
py -3 $AaiawKitPath update --project $AaiawProject
py -3 $AaiawKitPath uninstall --project $AaiawProject --dry-run
py -3 $AaiawKitPath uninstall --project $AaiawProject
```

Update without --client preserves the installed client selection. Supplying a client selection explicitly changes that selection. Changed owned files require review; there is no force overwrite or automatic deletion of your modifications.

If you press Ctrl+C while files are being replaced, the installer tries to restore the previous files and manifest. If another edit or interruption prevents restoration, leave the reported `.aaiaw-kit-stage-…` directory in place. Its `originals/` folder mirrors the project paths of the backups that still need review. Compare those copies with your project before retrying; do not overwrite an edit you want to keep. This is not automatic recovery after a power loss or a forcibly stopped process.

## Optional fictional live smoke

The smoke prepares a disposable fictional catalog, installs the kit there and removes the temporary project afterward. Without --live it makes no client or model calls:

```powershell
$AaiawSmokePath = "C:\src\AAIAW-Tools\development\episodes\09-ai-coding-efficiency-kit\tools\smoke.py"
py -3 $AaiawSmokePath --client codex
```

To use your configured account for up to two bounded client invocations:

```powershell
py -3 $AaiawSmokePath --client codex --live --record "$PWD\aaiaw-codex-windows-smoke.json"
```

The worker receives a tiny label correction. An independent check verifies the exact source change, allowing CRLF line endings, and preserved tests before executing the fixture tests. A separate direct advisor call checks structured advice and unchanged fixture files. The saved summary contains numeric evidence, statuses and fixed diagnostic hints, not raw conversation content. Existing evidence files are never overwritten. The script stops after a failed worker check, so a failed run may make only one client invocation attempt.

This smoke does not prove savings, benchmark quality equivalence or nested live routing. Share the numeric summary and any sanitized diagnostic to establish the Windows client result. Do not send account configuration, credentials or raw workplace traces.
