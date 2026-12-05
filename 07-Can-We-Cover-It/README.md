# AAIAW #07: Can We Cover It?

[Build a smaller version with your company-approved AI](https://github.com/Brbgn/AAIAW-Tools/blob/main/docs/build-with-ai/07.md)

**Episode version 0.2.1**

A manager gets asked whether the team can take something on by Friday. This tool answers a narrower question: do the team's estimated work hours fit in the periods available before the deadline, and what decision would close any gap?

**[Open online](https://brbgn.github.io/AAIAW-Tools/07-Can-We-Cover-It/)** · [Download the release HTML](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Can-We-Cover-It.html)

[Download as ZIP](https://github.com/Brbgn/AAIAW-Tools/releases/latest/download/Can-We-Cover-It.zip). Extract it and open its top-level `index.html`. The ZIP and standalone HTML do not require AAIAW installation.

## Try the fictional example

1. Open `index.html`. The two-period fictional example starts 6 hours short on Thursday and 2 hours spare on Friday. The 2 spare hours don't automatically cancel the shortfall.
2. Select **Move 2 h from Thursday to Friday** under **Try a next step**. Thursday is now 4 hours short and Friday fits exactly.
3. Try **Add 4 h of help in Thursday**. The resulting plan fits both periods if the move and extra help are approved. Alternatively, remove the help row and defer 4 hours of Thursday's flexible work past the deadline. The brief records that the deferred work still needs to be done.
4. Review the per-period comparison and copy or download the plain-text decision brief. Nothing is sent for you.

## Compare two options (current site)

Select **Copy into a second plan** to copy the current changes into Plan B. Name each plan and switch between them to edit independently. Both use the same team hours. The side-by-side results show the remaining shortfall, additional help that needs approval, and work deferred past the deadline. The per-period table and decision brief show only the plan you’re editing.

If you change the team hours or periods, select **Recalculate both plans** before using the results or either brief. If you remove a period used by a change, pick a replacement explicitly or remove that change. A new period with the same name does not take its place. The second plan is optional and is never saved automatically.

## Use your own estimates

- **Start blank**, add or remove periods as needed, and keep only periods up to the deadline in chronological order. Name them distinctly, e.g. Thursday AM and Thursday PM. The tool does not infer a date from the name.
- **Available hours** are productive team hours after known absences and non-delivery time. If you already subtracted an item here, don't also enter it as committed work.
- **Committed hours** are work the team already owes. **New request hours** are the proposed extra work. **Flexible hours** are the portion of committed work you can move or defer, not additional workload or flexible new work.
- Add capacity, move work later, or defer it in **Build your what-if**. Each move consumes original flexible work in its source period; incoming work never becomes transferable again. A move can fill or overload a destination, so review both periods. Suggestions focus on the first short period in your current plan. Selecting one adds a change; once that period fits, suggestions move to the next short period. They fit the destination's current spare hours but aren't an optimized plan.
- **Fits** means the hours fit these assumptions, not that anyone is assigned or that staffing, skills, handoffs or approvals have been verified.

The arithmetic uses hundredths of an hour. A blank number is zero. Each row or adjustment accepts up to 9,999 hours, to two decimal places. At most seven periods and twelve changes keep the worksheet small. The baseline stays unchanged as you add changes. A what-if with invalid inputs won't produce a brief.

## Offline use and privacy

Open the single HTML file directly in a modern browser. There are no installs, macros, logins, external scripts, backend or automatic sends. The tool does not store your entries. Your browser may warn before leaving an edited scenario, but reloading or closing the page still clears the plan. Copy or download the brief before leaving. The clipboard and plain-text download are explicit. If your browser blocks clipboard access, select and copy the brief manually. Work devices may block local HTML, scripts or downloads, so test with fictional data on the intended device. Use only fictional or approved aggregate totals; don't enter employee names or other identifiable details.

This tool does not create schedules, rank employees, estimate future demand, or enforce workforce policy.
