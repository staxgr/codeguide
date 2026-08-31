---
name: codeguide
description: Author an interactive, animated walkthrough of code changes that a human steps through in a browser and comments on, then read their feedback back. Use when asked to explain a change, walk someone through a diff or a branch, produce a guided code review, onboard someone to a code path, or when the user says "codeguide", "make a walkthrough", "walk me through what you built", or asks for their review comments back.
---

# codeguide

Turn a set of code changes into a guide a human can fly through: one step per idea,
each with the real diff, an explanation, and — where it helps — the runtime path
through the new code. The reviewer leaves questions and marks lines they want
changed; that feedback comes back to you as markdown.

A guide is a single JSON file (`.codeguide/<id>.guide.json`). It is committable and
sendable: anyone with this plugin can render it, which is what makes it useful for
code review, not just for explaining your own work.

## The loop

```bash
CG="node ${CLAUDE_PLUGIN_ROOT}/engine/bin/codeguide.js"

$CG capture --base main                 # 1. draft: one step per changed file, code embedded
#                                          2. edit the JSON: narrative, order, focus, flows
$CG validate .codeguide/<id>.guide.json # 3. check it
$CG open .codeguide/<id>.guide.json --wait   # 4. reviewer reads it; blocks until they send back
$CG feedback .codeguide/<id>.guide.json # 5. re-read their comments any time
```

`--wait` blocks until the reviewer presses "Send to the agent" and then prints their
feedback on stdout. Use it when you intend to act on the answers right away. Without
it the server keeps running until interrupted.

If the user is sending the guide to someone else, use `$CG build` instead — it writes
one self-contained `.html` with no server, and the reviewer hands back a downloaded
`.feedback.json` that you merge with `$CG import`.

## Step 1 — capture

```bash
$CG capture --base main --title "Refresh token rotation"
$CG capture --working          # uncommitted work, untracked files included
$CG capture --staged           # just the index
$CG capture --base HEAD~3 --path src/auth --path test/auth
```

Capture writes a draft with every changed file as its own step, code already
embedded, and empty narratives. Never hand-write hunks when the change is in git —
capture them, then restructure.

## Step 2 — author the guide

This is the part only you can do. The draft is a file list; a guide is an argument.

**Restructure the steps.** One step = one idea a reader must hold in their head, not
one file. Split a file that does two things into two steps; merge three files that
implement one idea into one step with several `diff` blocks — or, more usefully,
into consecutive steps that follow the call order. Delete steps for noise
(lockfiles, generated code, formatting) or collapse them into a single "mechanical
changes" step at the end.

**Order by the path a reader should walk**, not alphabetically. Usually: the new
core concept first, then how a request reaches it, then callers, then tests. If
someone must understand X before Y makes sense, X comes first.

**Write the narrative for a reader who has not seen the branch.** Say what the code
does, and — the part a diff cannot show — why it is this way, what the alternative
was, what breaks if it changes. Two to five short paragraphs. Markdown works
(`**bold**`, `` `code` ``, lists, fenced blocks).

**Point at the lines that matter** with `focus`. A step whose narrative discusses one
tricky branch should focus that branch; the viewer dims everything else. Put the
argument in the focus note.

**Trace the runtime path** with `flows` whenever the change spans more than one file.
This is what makes the guide better than the diff: a reader can follow one concrete
request through the new code, frame by frame, and click a frame to land on the step
that implements it. Give each flow a `trigger` (a real, concrete input — "POST /login
with an expired refresh token", not "a request") and frames in execution order,
including the branch that gets taken and where the value returns.

**Add a `checklist`** of the decisions you want a human to actually rule on. This is
where you surface the things you were unsure about.

## Step 3 — review it yourself

Read your own guide as the reader before you serve it. If a step's narrative is
"this adds a function that does X" and X is legible from the diff, you have not
written anything — say why it exists, or fold the step into its neighbour.

Then `$CG validate <file>`. It exits non-zero while any step has an empty narrative.

## Step 4 — serve it and read the feedback

```bash
$CG open .codeguide/<id>.guide.json --wait
```

Tell the user the URL is open and that they should press **Send to the agent** when
done. Feedback arrives grouped:

- **Change requests** — lines they want changed. Treat each as a task; work them and
  say what you did per item.
- **Questions** — answer them. If the answer belongs in the guide, put it there and
  re-serve, rather than only in chat.
- **Notes / Praise** — context; no action needed.

Feedback is stored next to the guide as `<id>.feedback.json`, so it survives across
sessions. Re-read it any time with `$CG feedback <guide>`.

## Format

Full field reference: `reference/format.md` in this skill directory. A complete,
working example: `examples/tour.guide.json` in the plugin root (`$CG demo` opens it).

The shape, in brief:

```json
{
  "codeguide": "1",
  "id": "refresh-token-rotation",
  "title": "Refresh token rotation",
  "summary": "Markdown. Why this change exists, read before step 1.",
  "repo": { "name": "acme/api", "branch": "feat/rotation", "base": "main" },
  "chapters": [{ "id": "core", "title": "The rotation itself" }],
  "steps": [
    {
      "id": "store",
      "chapter": "core",
      "kind": "change",
      "title": "Refresh tokens become single-use",
      "file": "src/auth/store.ts",
      "narrative": "Markdown. What it does, and why it is like this.",
      "takeaway": "One sentence the reader should leave with.",
      "focus": [{ "line": 42, "endLine": 47, "title": "The race", "note": "Why this is one transaction." }],
      "flow": "login",
      "diff": {
        "file": "src/auth/store.ts",
        "language": "typescript",
        "status": "modified",
        "hunks": [{ "header": "function rotate()", "oldStart": 40, "newStart": 40,
                    "lines": [" const row = await tx.get(id);", "-return row.token;", "+return rotate(row);"] }]
      }
    }
  ],
  "flows": [
    {
      "id": "login",
      "title": "Refreshing an expired access token",
      "trigger": "POST /auth/refresh with a token that was already used once",
      "frames": [
        { "kind": "entry", "label": "POST /auth/refresh", "file": "src/routes/auth.ts", "line": 22, "step": "route" },
        { "kind": "call", "symbol": "store.rotate", "file": "src/auth/store.ts", "line": 42, "step": "store",
          "detail": "Marks the old token used inside the same transaction." },
        { "kind": "error", "label": "TokenReuseError", "file": "src/auth/store.ts", "line": 51, "step": "store" }
      ]
    }
  ],
  "checklist": [{ "text": "Is failing open right here?", "step": "store" }]
}
```

Key points when writing it by hand:

- `hunks[].lines` accept the plain diff string form: `"+added"`, `"-removed"`,
  `" context"` (leading space). Line numbers are counted from `oldStart`/`newStart`,
  so those must be right for `focus` and flow `line` to land on the correct row.
- `focus` and flow frames address **new-file** line numbers by default; pass
  `"side": "old"` to point at a removed line.
- To show code that did not change (a function the reader needs to see), use
  `"snippet": { "file": "...", "start": 30, "end": 60 }` and run `$CG sync` to fill it
  from the working tree.
- To have the engine fill a diff from git instead of embedding it yourself, write
  `"diff": { "file": "...", "auto": true }` then run `$CG sync`. Always `sync` before
  sharing — an unresolved `auto` step renders empty for anyone else.

## Reviewing someone else's guide

If the user hands you a `.guide.json` (from a colleague, or committed on a branch),
`$CG open <file> --wait` renders it for them. Their comments come back to you the
same way, and `$CG feedback <file>` reprints them later.

## Rules

- Never invent code in a `diff`. Capture from git; if you hand-write a hunk, it must
  match the file on disk exactly.
- Prefer `focus` over long narratives that describe line by line what the reader can
  already see highlighted.
- Do not create a step per file when files share one idea, and do not bury two ideas
  in one step because they live in one file.
- Run `$CG validate` before serving. Do not serve a guide with empty narratives.
- Do not commit `.codeguide/*.feedback.json` unless the user asks — it is one
  person's review, not part of the change.
