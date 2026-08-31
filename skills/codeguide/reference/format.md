# codeguide guide format (`codeguide: "1"`)

A guide is one JSON file. Everything the viewer needs is inside it, so the file can be
committed, attached to a PR, or emailed, and anyone with the plugin can render it.

Unknown fields are ignored, so a newer guide still opens in an older engine.

## Top level

| Field | Type | Required | Notes |
| --- | --- | --- | --- |
| `codeguide` | string | yes | Format version. `"1"` today. |
| `id` | string | yes | Slug. Names the feedback file and the built HTML. |
| `title` | string | yes | Shown in the header and the browser tab. |
| `subtitle` | string | | One line under the title. |
| `summary` | markdown | | Read this before step 1; shown in the Overview panel. |
| `audience` | string | | Who this was written for. |
| `repo` | object | | `{ name, branch, base, baseSha, headSha }`, all optional. |
| `generated` | object | | `{ by, at, source }`. Set by `capture`. |
| `chapters` | array | | Groups steps in the rail. |
| `steps` | array | yes | At least one. Order is the reading order. |
| `flows` | array | | Runtime paths through the change. |
| `checklist` | array | | Decisions to put to the reviewer. |

## `chapters[]`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Referenced by `steps[].chapter`. |
| `title` | string | Rail heading. |
| `summary` | string | Optional. |

## `steps[]`

| Field | Type | Notes |
| --- | --- | --- |
| `id` | string | Stable slug; used by flows, checklist items, and URL hashes. |
| `title` | string | The claim the step makes, not the file name. |
| `kind` | enum | `change` (default when a diff is present), `context`, `concept`, `test`, `config`, `note`. Colours the chip. |
| `chapter` | string | A `chapters[].id`. |
| `file` | string | Shown in the rail. Defaults to `diff.file`. |
| `narrative` | markdown | The explanation. Headings, lists, `code`, fenced blocks, links. |
| `takeaway` | string | One sentence, pinned in an accent box under the narrative. |
| `focus` | array | Lines to spotlight — see below. |
| `callouts` | array | Same shape as `focus`, but always shown as a note without dimming. |
| `flow` | string | A `flows[].id` this step belongs to. |
| `tags` | string[] | Free-form. |
| `diff` | object | Embedded change — see below. |
| `snippet` | object | Unchanged code worth showing — see below. |

A step needs neither `diff` nor `snippet`; a prose-only step is a fine way to set up
the next three.

### `focus[]` / `callouts[]`

```json
{ "line": 42, "endLine": 47, "side": "new", "title": "The race", "note": "Why this is one transaction." }
```

- `line` (required), `endLine` (optional) — a range.
- `side` — `"new"` (default) or `"old"` for a removed line.
- `title`, `note` — the note renders under the last line of the range. Inline
  markdown is supported.

When a step has `focus` markers the viewer dims the rest of the block, unless the
focused lines are most of it. The reader can toggle that with `s`.

Line numbers are the numbers shown in the gutter, which come from `oldStart` /
`newStart` — get those right or the highlight lands on the wrong row.

### `diff`

```json
{
  "file": "src/auth/store.ts",
  "language": "typescript",
  "status": "modified",
  "hunks": [
    { "header": "function rotate()", "oldStart": 40, "newStart": 40,
      "lines": [" const row = await tx.get(id);", "-  return row.token;", "+  return rotate(row);"] }
  ]
}
```

- `status` — `modified` | `added` | `deleted` | `renamed`.
- `language` — for syntax highlighting; inferred from the extension when omitted.
- `hunks[].lines` — either the string form (`"+"`, `"-"`, `" "` prefix, the rest is
  the line verbatim) or the object form
  `{ "type": "add" | "del" | "ctx", "content": "...", "oldNumber": 41, "newNumber": 41 }`.
  With the string form, numbers are counted from `oldStart` / `newStart`.
- `header` — what git prints after `@@`, typically the enclosing function.

`{ "file": "...", "auto": true }` leaves the hunks to `codeguide sync`, which fills
them from git. Sync before sharing.

### `snippet`

```json
{ "file": "src/auth/store.ts", "start": 30, "end": 60, "ref": "HEAD" }
```

Shows code as context, with no +/- markers. Omit `lines` and run `codeguide sync` to
read them from `ref` (or the working tree when `ref` is absent). Or embed them
directly as an array of strings.

## `flows[]`

A flow is the call path through a concrete scenario. It renders as an animated stack
in the side panel; each frame is clickable and jumps to the step that implements it.

```json
{
  "id": "login",
  "title": "Refreshing an expired access token",
  "trigger": "POST /auth/refresh with a token that was already used once",
  "summary": "Optional sentence.",
  "frames": [
    { "kind": "entry", "label": "POST /auth/refresh", "file": "src/routes/auth.ts", "line": 22, "step": "route" },
    { "kind": "call", "symbol": "store.rotate", "file": "src/auth/store.ts", "line": 42, "step": "store",
      "detail": "Marks the old token used inside the same transaction." },
    { "kind": "branch", "label": "row.usedAt !== null", "file": "src/auth/store.ts", "line": 48, "step": "store" },
    { "kind": "error", "label": "TokenReuseError", "file": "src/auth/store.ts", "line": 51, "step": "store" },
    { "kind": "return", "label": "401 token_reused", "file": "src/routes/auth.ts", "line": 30, "step": "route" }
  ]
}
```

`kind` is one of `entry`, `call`, `branch`, `async`, `error`, `return` (default
`call`); it only colours the frame label. `symbol` is shown in preference to `label`
when both are present. `step` should name a real step id — the engine warns otherwise.

Write the trigger as something that really happens. "The fourth request in one
second" beats "a request".

## `checklist[]`

```json
[{ "text": "Is failing open right here?", "step": "store" }]
```

Renders as checkboxes in the Overview panel. `step` adds a jump button. Ticks are
saved with the feedback.

## Feedback file (`codeguideFeedback: "1"`)

Written next to the guide as `<id>.feedback.json`.

```json
{
  "codeguideFeedback": "1",
  "guideId": "refresh-token-rotation",
  "guideTitle": "Refresh token rotation",
  "reviewer": "Anton",
  "updatedAt": "2026-03-01T09:12:44.000Z",
  "progress": { "visited": ["store", "route"], "checked": ["check-0"], "total": 6 },
  "notes": [
    {
      "id": "note-lz3k-9f2",
      "type": "change",
      "stepId": "store",
      "stepTitle": "Refresh tokens become single-use",
      "file": "src/auth/store.ts",
      "side": "new",
      "line": 48,
      "snippet": "if (row.usedAt !== null) {",
      "body": "Should this be a 409 rather than a 401?",
      "author": "Anton",
      "createdAt": "2026-03-01T09:12:44.000Z",
      "resolved": false
    }
  ]
}
```

`type` is `question`, `change`, `note`, or `praise`. `change` means "I want this code
changed" — those are the ones to work through first.

Merging is by note `id`, so two people can review the same guide and their files can
be combined with `codeguide import`.
