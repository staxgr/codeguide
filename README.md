# codeguide

Turn a set of code changes into an **interactive walkthrough** — one step per idea,
with the real diff, an explanation of why the code is like that, and an animated trace
of the runtime path through it. The reader flies through it in a browser, asks
questions on any line, marks the code they want changed, and sends it all back to the
agent in the terminal.

The guide is a single JSON file. Commit it, attach it to a PR, or email it: anyone
with this plugin can render it. That is what makes it a code review tool and not just
a fancy `git show`.

```
┌ agent ─────────────┐        ┌ browser ───────────────┐        ┌ agent ──────────┐
│ capture the diff   │        │ step through the guide │        │ change requests │
│ write the guide  ──┼───────▶│ replay the call path   ├───────▶│ questions       │
│ serve it           │        │ comment · mark lines   │        │ act on them     │
└────────────────────┘        └────────────────────────┘        └─────────────────┘
```

## What the reviewer gets

- **Steps, not files.** The agent orders the change into a reading order and explains
  each part; the rail tracks what has been read.
- **The diff, focused.** Lines that carry the argument are spotlighted, with the
  reasoning attached to them, and the rest of the block dims out.
- **The runtime path.** A flow panel replays one concrete request through the changed
  code, frame by frame — click a frame to land on the step that implements it.
- **Comments on any line.** Question, "change this", note, or praise. Change requests
  are collected separately, because those are the ones that become work.
- **Keyboard-first**: `j`/`k` move, `c` comment, `f` replay the flow, `s` toggle the
  spotlight, `e` finish, `?` for the rest.

No build step, no dependencies, no network: one Node process and a `<script>` tag.

## Install (Claude Code)

```
/plugin marketplace add staxgr/codeguide
/plugin install codeguide@codeguide
```

Then restart Claude Code. Requires Node 18+ (only for the renderer, no `npm install`).

From a local checkout instead:

```
/plugin marketplace add /path/to/codeguide
/plugin install codeguide@codeguide
```

Verify it landed:

```
/codeguide:open        # with no guide it will tell you to capture one first
```

## Use it

In Claude Code:

| Command | What it does |
| --- | --- |
| `/codeguide:create main` | Author a guide for this branch versus `main`, then open it |
| `/codeguide:create --working` | Same, for uncommitted work |
| `/codeguide:open` | Re-open the newest guide and wait for feedback |
| `/codeguide:feedback` | Read the comments back and work through them |
| `/codeguide:review <file\|branch>` | Render a guide someone else wrote, for you to review |

Or just ask: *"walk me through what you built"*, *"make me a codeguide for this
branch"*, *"what did the reviewer say?"* — the skill triggers on its own.

## Use it from the terminal

```bash
codeguide capture --base main          # draft: a step per changed file, code embedded
codeguide validate .codeguide/x.guide.json
codeguide open .codeguide/x.guide.json --wait   # serve; block until "Send to the agent"
codeguide feedback .codeguide/x.guide.json      # reprint the comments as markdown
codeguide build .codeguide/x.guide.json         # one self-contained .html to send anywhere
codeguide demo                                  # the bundled example guide
```

`bin/codeguide` in this repo is a wrapper; symlink it onto your `PATH` if you want the
bare command, or run `node engine/bin/codeguide.js` directly.

### Full command list

| Command | |
| --- | --- |
| `capture` | Draft a guide from a git diff. `--base <ref>`, `--staged`, `--working`, `--path <p>`, `--context <n>`, `--title`, `--out`, `--stdout`, `--force` |
| `sync <guide>` | Refill code for steps written as `"diff": { "auto": true }` or empty snippets |
| `validate <guide>` | Check the format; non-zero while narratives are missing |
| `build <guide>` | Render a standalone `.html` (`--out`) |
| `open <guide>` | Serve on `127.0.0.1` (`--port`, `--no-open`, `--wait`) |
| `feedback <guide>` | Print the review as markdown (`--json`, `--open-only`, `--clear`) |
| `import <guide> <f>` | Merge a downloaded `.feedback.json` back in |
| `demo` | Open the bundled example |

## Reviewing with it

The guide file is the artifact. Commit `.codeguide/<id>.guide.json` on the branch and
the PR carries its own walkthrough:

```bash
git add .codeguide/refresh-tokens.guide.json && git commit -m "Add walkthrough"
```

A reviewer with the plugin runs `/codeguide:review .codeguide/refresh-tokens.guide.json`,
steps through it, and their comments land in `<id>.feedback.json`, which their agent
reads. Feedback files are git-ignored by default — one person's review is not part of
the change.

For someone **without** the plugin, `codeguide build` produces a single HTML file that
works offline from `file://`. They comment the same way and hit **Download JSON**;
`codeguide import <guide> <that file>` merges it back. Notes merge by id, so several
reviewers can be combined.

## The format

A guide is one JSON document: `title`, `summary`, `chapters`, `steps` (each with a
`narrative`, an embedded `diff` or `snippet`, and `focus` markers), `flows` (call
paths through the change), and a `checklist`.

- Field reference: [`skills/codeguide/reference/format.md`](skills/codeguide/reference/format.md)
- Authoring rules the agent follows: [`skills/codeguide/SKILL.md`](skills/codeguide/SKILL.md)
- A complete example: [`examples/tour.guide.json`](examples/tour.guide.json)

Unknown fields are ignored, so a guide written against a later version still opens.

## Layout

```
.claude-plugin/     plugin + marketplace manifests
commands/           /codeguide:create, :open, :feedback, :review
skills/codeguide/   the format spec and authoring rules the agent reads
engine/             the renderer and CLI (Node, zero dependencies)
  bin/codeguide.js  CLI entry
  src/              capture · diff · schema · render · serve · feedback
  src/assets/       the viewer: template.html, styles.css, app.js
examples/           the bundled demo guide
```

## Notes

- The server binds to `127.0.0.1` only and serves exactly one guide.
- Guides embed the code they show, so they render with no repository present.
- Everything a reviewer types is stored in `<id>.feedback.json` next to the guide, and
  mirrored to browser storage so a reload never loses a comment.

MIT.
