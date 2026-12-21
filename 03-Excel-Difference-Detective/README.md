# Excel Difference Detective | AAIAW #03

[Build a smaller version with your company-approved AI](https://github.com/Brbgn/AAIAW-Tools/blob/main/docs/build-with-ai/03.md)

Version 1.3.1. A standalone browser tool for comparing `.xlsx` and `.csv` files by a unique record ID or an exact pair of columns. Part of Actual AI at Work (AAIAW #03).

[Download as ZIP](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Excel-Difference-Detective.zip). Extract it and open its top-level `index.html`. The ZIP and standalone HTML do not require AAIAW installation.

## Getting started

- **Online:** [Open the application](https://brbgn.github.io/AAIAW-Tools/03-Excel-Difference-Detective/).
- **Local:** [Download the release HTML](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Excel-Difference-Detective.html), then open it in a browser that permits local HTML files. Select **Try sample data**.
- **Sample workbooks:** Upload [Sample_Original.xlsx](Sample_Original.xlsx) and [Sample_Updated.xlsx](Sample_Updated.xlsx). Choose worksheet `Projects` and unique ID `Record ID`.
- **Sample report:** [Sample_Difference_Report.csv](Sample_Difference_Report.csv) contains the expected differences for the fictional workbooks.
- **Make your own:** [Codex_Build_Prompt.txt](Codex_Build_Prompt.txt) provides the requirements and testing instructions for building a similar tool.

## Fictional examples and expected results

| Metric | Result |
| --- | ---: |
| Records in original | 75 |
| Records in updated | 77 |
| Added records | 6 |
| Removed records | 4 |
| Changed records | 8 |
| Changed individual fields | 11 |
| Unchanged matching records | 63 |

The sample workbooks contain fictional project records.

## Compare your files

1. Choose the original and updated files. Select a worksheet in each, then choose a unique identifier shared by both. If it repeats, turn on **Match using two columns** and pick a second shared column, such as a month or location.
2. If a CSV uses decimal commas, open **CSV number formats** and select the numeric columns for that file. Leave dot-decimal and text columns unchecked.
3. Click **Compare files**. Review the summary, the before-and-after details and any comparison notes.
4. Use the result filters and search field to find records. **Export CSV** downloads the full report, including any unverified values and comparison notes. A successful comparison with no differences can produce a header-only CSV.
5. Run the comparison again after changing a file, sheet, key column or number format. File and sheet changes reset number formats and require you to choose the second column again if two-column matching is enabled.

Each nonempty row needs a unique, nonblank ID or a unique pair of nonblank values. Two-column matching checks the complete pair, so an ID can repeat in different periods. An actual Excel error or unavailable formula result cannot be used as a key value. Text that only looks like an Excel error remains valid. A change to either part appears as a removal and an addition, not a field update. Both selected sheets need a header row on row 1, and populated columns must have names. Missing or duplicate IDs, duplicate headers and populated cells without headers are rejected. Row order does not affect the matching. ID matching is case-sensitive after trimming surrounding whitespace. Column header matching ignores case and repeated whitespace.

In a two-column export, the **Record ID** cell contains an ordered JSON pair such as `["001","December"]`. The first note row names the two columns in that order. This preserves literal zeros and separators in the CSV without changing the existing five-column layout or the normal single-column export.

## Limitations

- Supports standard `.xlsx` workbooks and CSV files encoded as UTF-8 (with or without BOM) or UTF-16 with a byte-order mark. Comma, semicolon and tab delimiters are supported. Legacy `.xls` and password-protected workbooks are unsupported.
- Each input file is capped at 25 MiB. Each selected worksheet or CSV supports up to 125,000 rows, 201 columns and 500,000 cells. The comparison also counts blank fields under named headers towards its 500,000-cell limit per input. Cell text is limited to 10 Mi characters in total per selection, including repeated XLSX shared strings, and 262,144 characters per field.
- For XLSX, the decompressed workbook metadata, shared strings and selected worksheet must fit within 32 MiB combined. A workbook can contain up to 2,000 archive entries and 100 sheet definitions. Unselected sheets are not decompressed; an oversized unselected worksheet does not normally block a comparison. Populated worksheet data beyond column 201 is rejected, but empty formatted cells beyond the limit can be ignored. Split the files or remove unnecessary rows and columns if you reach a limit.
- Compares stored cell values. Formatting, charts, macros, workbook formulas, and Excel's displayed date formatting are outside the comparison scope. Dates stored as Excel serial numbers remain numeric.
- Formula results come from cached workbook values. Formulas are never recalculated. Missing cached results are reported as unverified and excluded from confirmed change counts. A record with confirmed differences can also contain unverified fields.
- A stored Excel error (for example, `#N/A`) is different from text containing that label, and reports mark it as an Excel error. An identical stored error on both sides is unchanged; this does not verify the formula behind it.
- Numeric strings with decimal or scientific notation (including `+1`, `.5` and `1.`) are compared by their exact numeric value. Text with leading zeros stays distinct. Other text comparisons preserve case and whitespace.
- For selected CSV columns, comma fractions (such as `1,20`) and correctly grouped period thousands with a comma fraction (such as `1.234,50`) compare by exact numeric value. A bare period (such as `1.234`) and unfamiliar forms remain text in those columns. You can compare against dot-decimal columns in another CSV or numeric cells in an XLSX. The option never applies to the matching key columns and does not change the stored or reported values.
- Columns appearing in only one selected sheet are listed in the comparison notes and excluded from field comparisons. When no common non-ID columns exist, matching records are unverified.
- CSV exports include the UTF-8 byte-order mark, quote fields and protect formula-like cells by prefixing text where needed. Open the CSV with the correct character encoding and review any import formatting in your spreadsheet application.

## Privacy and limitations

The application reads the files inside your browser and does not change the original files or send their contents to a server. For business-critical use, verify the results with representative data and follow your organization's security and retention policies.

## License

The original application code is available under the repository's [MIT License](../LICENSE). The HTML includes JSZip v3.10.1 and its bundled pako dependency. Their MIT notices are included in the standalone file. See the [third-party notices](../docs/policies/THIRD_PARTY_NOTICES.md).
