# Build an AAIAW tool with your company-approved AI

Pick a lesson and build a small working version of the tool. You supply the business rules and decide whether the results are right. The AI helps you write, inspect and revise the implementation. You do not need to write code yourself.

| Lesson | What you will build | The mistake you will learn to catch |
| --- | --- | --- |
| [#07 Can We Cover It?](07.md) | A two-day capacity planner | Fixing Thursday by accidentally overloading Friday |
| [#04 SOP Knowledge Kit](04.md) | A source-backed SOP, decision log and index | Treating a newer message as an approved rule |
| [#03 Excel Difference Detective](03.md) | A comparison of two pasted spreadsheet tables | Matching by row order or silently accepting duplicate IDs |
| [#05 Meeting Intelligence & Action Tracker](05.md) | A small review-and-approve tracker | Turning a suggestion into an assigned action |
| [#06 Performance Management Studio](06.md) | A one-metric CSAT calculator | Averaging percentages instead of counting responses |
| [#08 How Long Until We Catch Up?](08.md) | A day-by-day backlog planner | Counting spare time before work arrives as future capacity |

Start with **#07** if you are new to this. Each lesson builds the core job, not every feature of the published app. To try the originals instead, use the [fictional walkthroughs](https://brbgn.github.io/AAIAW-Tools/tutorials.html).

## Before you start

- Use the AI chat your employer approves for this kind of work. Start a new chat for each lesson. Use the fictional data supplied here; don't paste real files, customer or employee data, credentials, or internal instructions.
- For the HTML lessons, you'll need an approved plain-text editor and a browser your employer allows to run local HTML. No GitHub account, terminal, installs, API keys, or preview feature required. Approval to use AI doesn't automatically authorize running AI-generated software.
- If local HTML is blocked, do the calculations in an approved spreadsheet or work through them in chat with fictional data. That's still useful practice, but it doesn't verify an HTML app. Don't work around IT controls. The SOP lesson uses documents and a spreadsheet instead.

## How to get from chat to a working file

1. **Agree on the rules.** Use the first prompt in your lesson. Read the AI's restatement and correct anything it assumed. A deadline, an owner, or a denominator is your decision, not a writing choice for the AI.
2. **Make an answer key.** Work out at least one correct output and one failure case before asking it to build. Keep your expected results to yourself until you've checked the first build.
3. **Build one small version.** Use this prompt after the lesson's build instructions. Include the fictional sample and the rules you agreed on:

   > Return one complete HTML file in one code block, with the layout and calculations inside it. Use clearly labeled controls, a button to load the fictional sample, and errors I can read without relying on color. Use no external scripts, fonts, requests, tracking, logins or storage. Treat pasted or typed values as text, not page markup. Don't overwrite my inputs, and don't leave stale calculated results visible after an input changes or validation fails. Keep previously reviewed records intact. Keep it small enough to return the complete file. Tell me what you inspected, what you actually ran, and what I still need to check in my browser.

4. **Open what you saved.** Copy the contents of the code block, not the surrounding backticks. In Windows Notepad, choose **Save As**, **All files**, UTF-8, and a name such as `my-tool-v1.html`. Open the file in your approved browser. If you see plain code or the editor opens, check that the filename doesn't end in `.html.txt`. If a response ends mid-file, ask for a smaller complete file rather than joining fragments.
5. **Observe, don't assume.** Run each lesson's test in the actual file and write down expected versus actual. Try Tab and Enter. Where allowed, close and reopen the saved file offline and rerun the fictional example. An offline run is a functionality check, not proof of data privacy, code security or IT approval.

## Review, repair and retest

Start a fresh approved chat. Give it the agreed requirements, fictional inputs, your own answer key and the generated file contents (only if policy allows). Ask:

> Review this as if the calculation might be wrong. Don't rewrite it yet. For each issue, name the violated rule, the smallest fictional input that would show a problem, and what I should see. Look for wrong totals, stale results, accidental data persistence or network calls. Separate code inspection from tests actually executed.

Then take one finding you can reproduce back to the builder:

> In case [name], I entered [inputs], expected [result] but got [actual]. Fix only the cause of this mismatch. Give me the complete replacement file and name what I should retest. Don't add features or change any other business rule.

Save a new version, keep the old one and rerun the original cases as well as the failed one. If nothing fails, use the lesson's challenge to test a new case rather than claiming that everything works. An AI's review is not an independent measurement. Your log can be as simple as **case / version / expected / observed / pass or fail**.

Before anyone uses the result for an actual decision, get any required workplace approval and have a colleague run your fictional checks. A successful tutorial doesn't certify the resulting tool for production.
