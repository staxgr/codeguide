---
description: Read the reviewer's codeguide comments and work through them
argument-hint: "[path to .guide.json — defaults to the newest guide in .codeguide/]"
allowed-tools: Bash, Read, Edit, Write, Glob, Grep
---

Read the feedback collected for **$ARGUMENTS** (or the newest guide in `.codeguide/`):

```bash
node "${CLAUDE_PLUGIN_ROOT}/engine/bin/codeguide.js" feedback $ARGUMENTS
```

If the reviewer used a standalone HTML build, they will have a downloaded
`*.feedback.json` instead — merge it first with
`node "${CLAUDE_PLUGIN_ROOT}/engine/bin/codeguide.js" import <guide> <downloaded.json>`.

Then:

- **Change requests** — implement each one. Report per item what you changed, or why
  you did not.
- **Questions** — answer them here. If the answer belongs in the guide, add it to the
  relevant step's narrative and say you have.
- **Notes / praise** — acknowledge, no action.

If you changed code that the guide explains, refresh the embedded diffs
(`... sync <guide>`) so the guide still matches the branch.
