# Meeting Intelligence & Action Tracker | AAIAW #05

[Build a smaller version with your company-approved AI](https://github.com/Brbgn/AAIAW-Tools/blob/main/docs/build-with-ai/05.md)

Actual AI at Work / 05 · Version 1.2.1

Keep a record of commitments across recurring meetings. Use an AI assistant to extract proposals from notes, then review the proposed changes in the tracker before they are recorded.

**[Launch the application](https://brbgn.github.io/AAIAW-Tools/05-Meeting-Intelligence-Tracker/)** or [Download the release HTML](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Meeting-Intelligence-Tracker.html) and open it in a browser that permits local HTML files. The tracker requires no account, API key or additional software.

[Download as ZIP](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Meeting-Intelligence-Tracker.zip). Extract it and open its top-level `index.html`. The ZIP and standalone HTML do not require AAIAW installation.

## Getting started

1. Select **New workspace** and name the meeting group or project.
2. Open **New meeting**, choose the meeting date and paste the transcript or notes. A plain text file also works.
3. For one action, open **Add a proposal without AI**. Choose an existing action or create a new one, enter the proposed details, and paste or select one exact passage from these notes. Select **Review manual proposal**.
4. To extract several proposals with AI instead, select **Generate AI prompt**, then **Copy AI prompt**. Review the prompt before sharing it with an approved assistant: it contains the notes, current records and a context code. Paste or upload the JSON response, then select **Validate and review**.
5. In **Review**, check the evidence and accept, reject, or edit the proposal. Select **Apply reviewed changes** to record the meeting. New accepted proposals keep the quote and record ID in History. A rename also keeps the previous title. Older history entries are unchanged. Staging a proposal does not change Tracker, and a rejected proposal does not update the action.

Each new file selection replaces an earlier pending upload for the same field. Typing in the field while a file is being read preserves the newer text.

If validation fails, ask the assistant for the requested JSON format. Generate a fresh prompt if the notes or records have changed. Responses without the current context code cannot be imported. Read each quotation and check that it supports the proposed update. Review possible duplicates and missing details.

## Fictional examples and expected results

Select **Try demo** to explore a workspace containing three recorded operations meetings. To practice the import process yourself, create a separate empty workspace and use these examples in order:

| Meeting date | Notes | Example response |
| --- | --- | --- |
| 2026-11-27 | [Meeting 01](examples/01-meeting-transcript.txt) | [Response 01](examples/01-ai-response.json) |
| 2026-12-04 | [Meeting 02](examples/02-meeting-transcript.txt) | [Response 02](examples/02-ai-response.json) |
| 2026-12-07 | [Meeting 03](examples/03-meeting-transcript.txt) | [Response 03](examples/03-ai-response.json) |

Use the exact example notes and dates. Accept the three proposals from Meeting 01 in their supplied order. The later example responses use the resulting IDs. After all three meetings, the tracker contains four records: two completed actions, one open action and one unconfirmed suggestion. The analysis deadline changes once.

The [sample backup](examples/demo-workspace.json) and [sample CSV](examples/sample-action-tracker.csv) represent the state after Meeting 01. Restoring a backup replaces all workspaces, so export existing data first. The confirmation names the selected backup file. Selecting another backup or leaving Data while a file is being read cancels the pending restore. The response files contain authored examples for practice. No live AI service was used to produce them.

## Use the tracker between meetings

- **Dashboard:** See overdue records, upcoming deadlines and completion counts by owner.
- **Tracker:** Search records as you type, filter by status or type, add or edit records in one dialog and export CSV for Excel or other spreadsheet software. **Export all records (CSV)** includes the entire active workspace. **Export shown records (CSV)** includes only records that match the current search, status and type filters. Review evidence quotations before sharing either file. After editing, keyboard focus returns to the edited record or to the status filter if the record is no longer visible.
- **History:** Inspect recorded meeting notes and accepted changes, including their supporting quotations. Manual amendments are labeled separately; the previous record and quotation remain in the change history.
- **Agenda & email:** Prepare a next-meeting agenda and copy a follow-up draft. Review the draft before sending it.
- **Data:** Export or restore a JSON backup. A CSV export is for reporting and cannot restore meeting history.

## Privacy and limitations

The application does not send notes or tracker data to a server. It generates a prompt for manual use with an external AI assistant. Submitting that prompt shares its contents with the chosen service, including the notes and existing records. Follow organizational data handling policies and do not publish real workplace data in public repositories.

Browser storage is not encrypted by the application. It may be unavailable in restricted browsers or cleared by browser policies. Storage is specific to the browser profile and site or file location; moving from a downloaded copy to a hosted copy does not transfer records automatically. Keep JSON backups in an approved location and restore them when moving between copies. Unapplied meeting drafts are not persisted; the app asks before discarding them when switching workspaces or leaving the page. If saving to browser storage fails after an edit, the tracker also asks before leaving. Export a JSON backup while the changes are still open. Copy important notes or AI responses separately. Use one tab per tracker. If another tab changes the saved data, export your unsaved work and reload. If existing storage cannot be read, it is preserved until you explicitly restore a backup.

The tracker does not provide shared access, live transcription or automatic email delivery. It checks the structure of AI responses and whether evidence quotations appear in the notes. Read the original notes to verify the meaning of each quotation and check for missing commitments.

## License

Distributed under the repository's [MIT License](../LICENSE). No external libraries are bundled with this application.
