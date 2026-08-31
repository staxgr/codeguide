---
description: Open an existing codeguide in the browser and wait for the reviewer's feedback
argument-hint: "[path to .guide.json — defaults to the newest guide in .codeguide/]"
allowed-tools: Bash, Read
---

Open the guide at **$ARGUMENTS** (or the most recent one in `.codeguide/` if that is
empty):

```bash
node "${CLAUDE_PLUGIN_ROOT}/engine/bin/codeguide.js" open $ARGUMENTS --wait
```

Tell the user the guide is open in their browser, and that pressing **Send to the
agent** in the review summary returns their comments here. When the command returns,
summarise what came back: change requests first, then questions. Then act on them.
