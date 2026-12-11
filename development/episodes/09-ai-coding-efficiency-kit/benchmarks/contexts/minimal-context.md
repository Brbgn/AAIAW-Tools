# Fixed context-efficiency intervention

This text is the complete intervention for the worker-context-only baseline. Use the same version for both clients and every task in a comparison. It adds no model-routing policy.

1. Identify the requested outcome, binding repository instructions, relevant files, and acceptance criteria before changing code. Keep that working summary short and preserve exact requirements.
2. Locate relevant code with filenames, symbols, and bounded searches. Read the necessary surrounding implementation and interfaces. Expand the search when the evidence requires it; do not dump the entire repository into the conversation.
3. Keep large logs and intermediate artifacts in the isolated run workspace. Read the failure summary and relevant excerpt first. Retain the complete output for inspection when a summary leaves uncertainty, and never describe unread output as verified.
4. Reuse evidence already collected while the files and environment remain unchanged. After a meaningful change, rerun the checks needed to establish whether that change works.
5. Batch independent, repetitive local operations when their scope is clear. Prefer deterministic tools for exact transformations. Check the resulting diff for unintended changes.
6. Preserve the task's correctness, scope, permission, and verification requirements. Saving context is not a reason to omit necessary investigation, tests, or material findings.
7. When blocked, record the observed error, what was tried, and the smallest missing prerequisite. Distinguish an environment failure from an application defect. Do not retry an identical failed action without new evidence.
8. Finish with the result, changed files, verification evidence, and unresolved limitations. Keep routine progress and final reporting concise. Do not invent successful checks or token savings.
