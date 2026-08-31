'use strict';

const { git, languageFor } = require('./util');

/**
 * Parse `git diff` output (unified format) into structured files and hunks.
 * Only the pieces the renderer needs are kept: paths, status, and hunk lines
 * carrying their old/new line numbers.
 */
function parseUnifiedDiff(text) {
  const files = [];
  if (!text) return files;
  const lines = text.split('\n');
  let file = null;
  let hunk = null;
  let oldNo = 0;
  let newNo = 0;

  const pushHunk = () => {
    if (file && hunk) file.hunks.push(hunk);
    hunk = null;
  };
  const pushFile = () => {
    pushHunk();
    if (file) files.push(file);
    file = null;
  };

  for (const raw of lines) {
    if (raw.startsWith('diff --git ')) {
      pushFile();
      const match = raw.match(/^diff --git a\/(.+?) b\/(.+)$/);
      file = {
        path: match ? match[2] : raw.slice('diff --git '.length),
        oldPath: match ? match[1] : null,
        status: 'modified',
        binary: false,
        language: 'text',
        hunks: [],
      };
      file.language = languageFor(file.path);
      continue;
    }
    if (!file) continue;
    if (raw.startsWith('new file mode')) { file.status = 'added'; continue; }
    if (raw.startsWith('deleted file mode')) { file.status = 'deleted'; continue; }
    if (raw.startsWith('rename from ')) { file.oldPath = raw.slice('rename from '.length); file.status = 'renamed'; continue; }
    if (raw.startsWith('rename to ')) { file.path = raw.slice('rename to '.length); file.status = 'renamed'; file.language = languageFor(file.path); continue; }
    if (raw.startsWith('Binary files ') || raw.startsWith('GIT binary patch')) { file.binary = true; continue; }
    if (raw.startsWith('--- ') || raw.startsWith('+++ ') || raw.startsWith('index ') || raw.startsWith('similarity index ') || raw.startsWith('old mode ') || raw.startsWith('new mode ')) {
      continue;
    }
    if (raw.startsWith('@@')) {
      pushHunk();
      const match = raw.match(/^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@ ?(.*)$/);
      if (!match) continue;
      oldNo = Number(match[1]);
      newNo = Number(match[3]);
      hunk = {
        header: match[5] || '',
        oldStart: oldNo,
        oldLines: match[2] === undefined ? 1 : Number(match[2]),
        newStart: newNo,
        newLines: match[4] === undefined ? 1 : Number(match[4]),
        lines: [],
      };
      continue;
    }
    if (!hunk) continue;
    const marker = raw[0];
    const content = raw.slice(1);
    if (marker === '+') {
      hunk.lines.push({ type: 'add', content, newNumber: newNo });
      newNo += 1;
    } else if (marker === '-') {
      hunk.lines.push({ type: 'del', content, oldNumber: oldNo });
      oldNo += 1;
    } else if (marker === ' ') {
      hunk.lines.push({ type: 'ctx', content, oldNumber: oldNo, newNumber: newNo });
      oldNo += 1;
      newNo += 1;
    } else if (raw.startsWith('\\ No newline')) {
      // ignore
    }
  }
  pushFile();
  return files;
}

function diffStats(file) {
  let additions = 0;
  let deletions = 0;
  for (const hunk of file.hunks || []) {
    for (const line of hunk.lines || []) {
      if (line.type === 'add') additions += 1;
      else if (line.type === 'del') deletions += 1;
    }
  }
  return { additions, deletions };
}

/**
 * Read a diff for `range` (e.g. "main...HEAD", "HEAD" for the working tree)
 * limited to `paths` when given.
 */
function readDiff({ range, paths = [], context = 4, cwd, includeUntracked = false }) {
  const args = ['--no-pager', 'diff', '--no-color', '--no-ext-diff', '-M', `-U${context}`];
  if (range) args.push(range);
  if (paths.length) args.push('--', ...paths);
  const text = git(args, { cwd }) || '';
  const files = parseUnifiedDiff(text);
  if (includeUntracked) {
    const listed = git(['ls-files', '--others', '--exclude-standard'], { cwd, allowFailure: true }) || '';
    for (const untracked of listed.split('\n').map((l) => l.trim()).filter(Boolean)) {
      if (paths.length && !paths.some((p) => untracked === p || untracked.startsWith(`${p}/`))) continue;
      const extra = git(
        ['--no-pager', 'diff', '--no-color', '--no-index', `-U${context}`, '/dev/null', untracked],
        { cwd, allowFailure: true, allowNonZero: true },
      );
      if (!extra) continue;
      for (const f of parseUnifiedDiff(extra)) {
        f.status = 'added';
        f.path = untracked;
        f.language = languageFor(untracked);
        files.push(f);
      }
    }
  }
  for (const f of files) Object.assign(f, diffStats(f));
  return files;
}

/** Fetch a slice of a file at a given ref (or the working tree when ref is null). */
function readFileSlice({ file, ref, start, end, cwd }) {
  const fs = require('node:fs');
  const path = require('node:path');
  let text;
  if (ref) {
    text = git(['show', `${ref}:${file}`], { cwd, allowFailure: true });
  } else {
    try {
      text = fs.readFileSync(path.resolve(cwd || process.cwd(), file), 'utf8');
    } catch {
      text = null;
    }
  }
  if (text === null || text === undefined) return null;
  const all = text.split('\n');
  const from = Math.max(1, start || 1);
  const to = Math.min(all.length, end || all.length);
  return {
    file,
    language: languageFor(file),
    start: from,
    lines: all.slice(from - 1, to).map((content, i) => ({ type: 'ctx', content, newNumber: from + i })),
  };
}

module.exports = { parseUnifiedDiff, readDiff, readFileSlice, diffStats };
