---
description: Build an interactive walkthrough of the current code changes and open it in the browser
argument-hint: "[base ref or what to explain, e.g. main | --working | \"the auth rewrite\"]"
allowed-tools: Bash, Read, Edit, Write, Glob, Grep
---

Author a codeguide for the changes described by: **$ARGUMENTS** (if that is empty,
use the changes on this branch versus its base).

Use the `codeguide` skill for the format and the authoring rules. In short:

1. Work out the range. A ref in the arguments is the base; `--working` or an empty
   working tree hint means uncommitted changes. Run
   `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/codeguide.js" capture` with the right flag.
2. Read the actual changed code — the draft only carries diffs, and you cannot
   explain a change you have not read. Look at the callers and callees too, so the
   flows are real.
3. Rewrite the draft into a guide: one step per idea in reading order, a narrative
   that says *why*, `focus` on the lines that carry the argument, `flows` tracing at
   least one concrete runtime path through the change, and a `checklist` of the
   decisions you want ruled on.
4. `... validate <file>` and fix everything it reports.
5. `... open <file> --wait`, tell the user the browser is open and that they should
   press **Send to the agent** when they are done.
6. When their feedback arrives, summarise it, then work the change requests and
   answer the questions.
