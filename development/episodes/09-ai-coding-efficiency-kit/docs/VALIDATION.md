# Stage 2 validation record

Runtime: 0.2.0-preview.1. This record separates offline behavior, metadata checks and live client observations.

## Offline coverage

The standard-library suite covers foundation contracts, token normalization, owned-file installation, command construction, subprocess bounds, direct work, optional advice, follow-up limits, stale tasks, failed terminal events, pending advice, unknown usage and preservation of existing configuration.

The fictional smoke without --live creates and validates a temporary project installation. It makes no client or model requests. Ordinary repository CI always uses this offline mode.

## Client and platform status

| Surface | Evidence |
| --- | --- |
| Linux Codex | Metadata preflight observed on 0.172.0-alpha.2; live smoke status is recorded after the bounded trial |
| Windows Codex | Installer, shim resolution and platform branches have offline coverage; live user-machine smoke pending |
| Claude Code | Command and trace handling have offline coverage; executable unavailable in the development environment |
| macOS managed execution | Not advertised in this preview |
| Comparative savings and quality | Not run |

Unknown served model, effective effort and cache-write fields remain unknown. Synthetic traces are labeled fixtures and cannot become live evidence. A passing fixture does not establish broad compatibility or savings.

## Reproduce the offline checks

```sh
python3 development/episodes/09-ai-coding-efficiency-kit/tools/validate.py
python3 -m unittest discover -s development/episodes/09-ai-coding-efficiency-kit/tests -p 'test_*.py'
python3 development/episodes/09-ai-coding-efficiency-kit/tools/smoke.py
```

The optional live procedure and its recorded limits are in [INSTALLATION.md](INSTALLATION.md#optional-fictional-live-smoke). Live execution is never part of ordinary CI.
