# Stage 2 validation record

Runtime: 0.2.0-preview.1. This record separates offline behavior, metadata checks and live client observations.

## Offline coverage

The standard-library suite covers foundation contracts, token normalization, owned-file installation, command construction, subprocess bounds, direct work, optional advice, follow-up limits, stale tasks, failed terminal events, pending advice, unknown usage and preservation of existing configuration.

The fictional smoke without --live creates and validates a temporary project installation. It makes no client or model requests. Ordinary repository CI always uses this offline mode.

On December 11, 2026, the final local suite contained 154 tests: 152 passed on Linux and two native Windows tests were skipped there. The native Windows job runs those operating-system checks, plus installation and offline workflow coverage, in [PR #102](https://github.com/Brbgn/AAIAW-Tools/pull/102). Consult the current PR checks for its result. POSIX-specific tests are skipped on Windows.

The first Windows CI run exposed CRLF skill parsing, a Linux-only mock without a platform guard, and a newline-dependent preservation assertion. The fixes accept Windows line endings, preserve the original installed bytes, and keep the actual Windows process-lifetime tests enabled. Both compact skills also passed the skill validator.

A subsequent run exercised the workflow and exposed Windows short-path aliases in temporary directories. The project-boundary comparison now resolves both paths after checking for links, so equivalent paths are accepted without relaxing containment. The byte-count fixture writes explicit bytes to avoid automatic Windows newline conversion. These failures and fixes remain visible in the PR check history.

## Client and platform status

| Surface | Evidence |
| --- | --- |
| Linux Codex | Metadata preflight observed on 0.172.0-alpha.2; two live smoke attempts failed before the requested patch; no successful live integration is claimed |
| Windows Codex | Native Windows offline CI and shim-resolution coverage are separate from the pending user-machine Codex account test |
| Claude Code | Command and trace handling have offline coverage; executable unavailable in the development environment |
| macOS managed execution | Not advertised in this preview |
| Comparative savings and quality | Not run |

Unknown served model, effective effort and cache-write fields remain unknown. Synthetic traces are labeled fixtures and cannot become live evidence. A passing fixture does not establish broad compatibility or savings.

## Observed Linux attempts

Both trials used a disposable fictional project, requested Terra High for the worker and stopped after the worker check failed. The advisor was not invoked. The worker timeout was 180 seconds; Codex has no asserted turn or dollar cap in this preview.

| Record | Observed outcome |
| --- | --- |
| [Initial smoke](../tests/validation/codex-linux-20261211.json) | 9,773 ms; no requested edit; no normalized usage or recognized terminal event; the original summary did not retain execution diagnostics |
| [Diagnostic retry](../tests/validation/codex-linux-20261211-diagnostic.json) | 5,759 ms; exit code 1; zero captured stdout bytes and 1,254 captured stderr bytes; no timeout, capture limit or requested edit; failure category unknown |

The cause remains unconfirmed. Metadata preflight accepted the ordinary worker startup configuration, but strict configuration validation warned about inherited settings. Those settings and environment restrictions were preserved. Neither failed attempt verifies model availability, served identity, advisor connectivity or useful task completion. Unknown consumption remains unknown.

Diagnostic exports now retain fixed failure hints, exit status, timeout and capture flags, and captured-byte counts. They exclude raw client output and raw exception text. The initial result is preserved as originally recorded; the second result supplies the additional fields.

The implementation is a reviewable source preview. [Issue #101](https://github.com/Brbgn/AAIAW-Tools/issues/101) stays open for a successful supported-client integration record. The first user target is Windows with Codex. Claude Code live testing and comparative savings remain unverified.

## Reproduce the offline checks

```sh
python3 development/episodes/09-ai-coding-efficiency-kit/tools/validate.py
python3 -m unittest discover -s development/episodes/09-ai-coding-efficiency-kit/tests -p 'test_*.py'
python3 development/episodes/09-ai-coding-efficiency-kit/tools/smoke.py
```

The optional live procedure and its recorded limits are in [INSTALLATION.md](INSTALLATION.md#optional-fictional-live-smoke). Live execution is never part of ordinary CI.
