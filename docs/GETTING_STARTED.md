# Getting started

Open the [AAIAW tools homepage](https://brbgn.github.io/AAIAW-Tools/) and choose a tool. No coding experience is required. Start with fictional examples. Use workplace data only with your organization's approval.

| Tool | First exercise |
| --- | --- |
| [Excel Difference Detective](../03-Excel-Difference-Detective/README.md) | Compare the included fictional project records; review and export differences. |
| [SOP Knowledge Kit](../04-SOP-Knowledge-Kit/README.md) | Explore the catalog, read the conflicting source pack and inspect the resulting SOP. |
| [Meeting Tracker](../05-Meeting-Intelligence-Tracker/README.md) | Open Try demo; then practice importing fictional meeting responses. |
| [Performance Management Studio](../06-Performance-Management-Studio/README.md) | Load a fictional sector example, preview the workflow and compare the KPI results. |
| [How Long Until We Catch Up?](../08-How-Long-Until-We-Catch-Up/README.md) | Compare two plans that both clear Thursday but miss different numbers of deadlines. |
| [Can We Cover It?](../07-Can-We-Cover-It/README.md) | Try moving two flexible hours from Thursday to Friday and compare the shortfalls. |

## Install or prepare offline access

The [collection homepage](https://brbgn.github.io/AAIAW-Tools/) can prepare the tools for offline use. Installation is optional and separate from offline preparation. See the [installation and troubleshooting guide](PWA_INSTALLATION.md) for browser instructions, readiness checks, backups and safe updates.

## Use a downloaded copy

Downloads come from the latest published release. The online tools may have newer fixes, and downloaded files do not update automatically.

1. Open the [download center](https://brbgn.github.io/AAIAW-Tools/downloads.html). For a standalone tool, download its HTML file and open it in a modern browser permitted by your IT policy. If you choose the individual ZIP instead, extract it and open its top-level `index.html`. Neither option requires the installed PWA. Do not save the GitHub preview page as the app.
2. For the SOP Knowledge Kit, download and extract the ZIP, then open `index.html` inside the extracted `04-SOP-Knowledge-Kit` folder. Keep the extracted folder structure intact so its links and resources work.
3. For the Complete Collection, extract the ZIP and open the top-level `index.html`. Keep the folders together. Its **All tools (offline)** link returns you to the local collection. The **AAIAW tools (online)** link on an individual HTML download needs an internet connection.
4. Before moving a Meeting Tracker workspace or Studio project between a hosted and downloaded copy, export a JSON backup to an approved location and review it before restoring. Browser storage does not move your data between copies automatically. A Meeting Tracker restore replaces that copy’s workspaces. A Studio restore replaces the current working data but does not overwrite saved projects.

Read [privacy](PRIVACY.md) before using any workplace information. Meeting Tracker's AI exchange is manual: use an approved external AI service, review every proposal and retain backups.

## Verify a download (optional)

On the [GitHub releases page](https://github.com/Brbgn/AAIAW-Tools/releases), choose the specific version you want. Download both the file and `SHA256SUMS.txt` from that same release. For ZIPs, check the downloaded ZIP before extracting it.

Open a terminal in your Downloads folder. Replace `AAIAW-Complete-Collection.zip` with the exact file name you downloaded:

- Windows PowerShell: `Get-FileHash -Algorithm SHA256 -LiteralPath 'AAIAW-Complete-Collection.zip'`
- macOS: `shasum -a 256 'AAIAW-Complete-Collection.zip'`
- Linux: `sha256sum 'AAIAW-Complete-Collection.zip'`

Compare the displayed hash with the line for that file in `SHA256SUMS.txt`. Uppercase and lowercase letters are equivalent. If the hashes differ, do not open the file. Download both files again from the same versioned release.

For an additional provenance check, use the [GitHub CLI attestation command](https://cli.github.com/manual/gh_attestation_verify): `gh attestation verify AAIAW-Complete-Collection.zip --repo Brbgn/AAIAW-Tools`. A matching checksum checks file integrity, not whether the tool is approved for workplace use.
