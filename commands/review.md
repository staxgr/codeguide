---
description: Render a codeguide someone else wrote so you can review their change
argument-hint: "[path to a .guide.json, or a branch that has one committed]"
allowed-tools: Bash, Read, Glob, Grep
---

The user wants to review a change through a guide its author committed: **$ARGUMENTS**

1. Find the guide. If the argument is a file, use it. If it is a branch or a PR, look
   for `.codeguide/*.guide.json` on it (`git show <branch>:<path>`, checking out or
   copying it into a temporary file if needed). If there is no guide on the branch,
   say so and offer to author one from the diff instead.
2. `node "${CLAUDE_PLUGIN_ROOT}/engine/bin/codeguide.js" open <file> --wait`
3. Tell the user to step through it and leave comments — questions on anything
   unclear, "Change this" on lines they want changed — then press **Send to the
   agent**.
4. When their review comes back, turn it into something the author can act on: a
   grouped summary they can paste into a PR review, or, if the user asks, apply the
   changes here.
