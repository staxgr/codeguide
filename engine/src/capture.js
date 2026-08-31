'use strict';

const path = require('node:path');
const { git, repoRoot, resolveBase, revParse, slugify, fail } = require('./util');
const { readDiff, readFileSlice } = require('./diff');

const TEST_RE = /(^|\/)(tests?|__tests__|spec|e2e)\//i;
const TEST_FILE_RE = /\.(test|spec)\.[a-z]+$|_test\.[a-z]+$|^test_/i;
const CONFIG_RE = /(package(-lock)?\.json|yarn\.lock|pnpm-lock\.yaml|go\.(mod|sum)|Cargo\.(toml|lock)|requirements\.txt|pyproject\.toml|Dockerfile|\.ya?ml|\.toml|\.ini|\.cfg|tsconfig.*\.json|\.env.*)$/i;
const DOC_RE = /\.(md|mdx|rst|txt)$/i;

function classify(file) {
  if (TEST_RE.test(file.path) || TEST_FILE_RE.test(path.basename(file.path))) return 'test';
  if (CONFIG_RE.test(file.path)) return 'config';
  if (DOC_RE.test(file.path)) return 'note';
  return 'change';
}

/** Source files first, then tests, then config/docs; alphabetical inside a bucket. */
function orderFiles(files) {
  const weight = { change: 0, test: 1, config: 2, note: 3 };
  return [...files].sort((a, b) => {
    const wa = weight[classify(a)];
    const wb = weight[classify(b)];
    if (wa !== wb) return wa - wb;
    const da = a.path.split('/').length;
    const db = b.path.split('/').length;
    if (da !== db) return da - db;
    return a.path.localeCompare(b.path);
  });
}

function chapterFor(file) {
  const kind = classify(file);
  if (kind === 'test') return { id: 'tests', title: 'Tests' };
  if (kind === 'config') return { id: 'config', title: 'Config and dependencies' };
  if (kind === 'note') return { id: 'docs', title: 'Docs' };
  const parts = file.path.split('/');
  const dir = parts.length > 1 ? parts.slice(0, Math.min(2, parts.length - 1)).join('/') : 'root';
  return { id: slugify(dir, 'root'), title: dir === 'root' ? 'Top level' : dir };
}

function describeStatus(status) {
  return { added: 'New file', deleted: 'Deleted', renamed: 'Renamed', modified: 'Changed' }[status] || 'Changed';
}

function captureGuide(options = {}) {
  const cwd = options.cwd || process.cwd();
  const root = repoRoot(cwd);
  if (!root) fail('not inside a git repository (run codeguide from your project, or hand-write the guide JSON)');

  const staged = Boolean(options.staged);
  const working = Boolean(options.working);
  let range = null;
  let baseSha = null;
  let label = 'working tree';

  if (staged) {
    range = '--cached';
    baseSha = revParse('HEAD', root);
    label = 'staged changes';
  } else if (working) {
    range = null;
    baseSha = revParse('HEAD', root);
  } else {
    const base = resolveBase(options.base, root);
    if (!base) fail('could not work out a base commit; pass --base <ref>, or use --working for uncommitted changes');
    baseSha = revParse(base, root);
    range = `${base}...HEAD`;
    label = `${options.base || base} to HEAD`;
  }

  const context = Number(options.context) || 4;
  const paths = options.paths || [];
  const files = readDiff({
    range: range === '--cached' ? '--cached' : range,
    paths,
    context,
    cwd: root,
    includeUntracked: working && options.untracked !== false,
  });

  if (!files.length) fail(`no changes found for ${label}. Try --base <ref>, --staged, or --working.`);

  const ordered = orderFiles(files).slice(0, Number(options.maxFiles) || 60);
  const chapters = [];
  const seenChapters = new Set();
  const steps = [];

  for (const file of ordered) {
    const chapter = chapterFor(file);
    if (!seenChapters.has(chapter.id)) {
      seenChapters.add(chapter.id);
      chapters.push({ id: chapter.id, title: chapter.title, summary: '' });
    }
    const kind = classify(file);
    const stepId = slugify(file.path.replace(/\.[^.]+$/, ''), `step-${steps.length + 1}`);
    steps.push({
      id: steps.some((s) => s.id === stepId) ? `${stepId}-${steps.length + 1}` : stepId,
      title: `${describeStatus(file.status)}: ${path.basename(file.path)}`,
      kind,
      chapter: chapter.id,
      file: file.path,
      narrative: '',
      takeaway: '',
      focus: [],
      callouts: [],
      diff: {
        file: file.path,
        language: file.language,
        status: file.status,
        hunks: file.hunks.map((h) => ({
          header: h.header,
          oldStart: h.oldStart,
          newStart: h.newStart,
          lines: h.lines,
        })),
      },
    });
  }

  const branch = (git(['rev-parse', '--abbrev-ref', 'HEAD'], { cwd: root, allowFailure: true }) || '').trim();
  const originUrl = (git(['config', '--get', 'remote.origin.url'], { cwd: root, allowFailure: true }) || '').trim();
  const repoName = originUrl
    ? originUrl.replace(/\.git$/, '').split(/[:/]/).slice(-2).join('/')
    : path.basename(root);

  const title = options.title || `Walkthrough: ${branch || 'working tree'}`;
  return {
    codeguide: '1',
    id: slugify(options.id || title, 'guide'),
    title,
    subtitle: '',
    summary: '',
    audience: '',
    repo: {
      name: repoName,
      branch: branch || null,
      base: options.base || (range === '--cached' ? 'HEAD (staged)' : range ? range.split('...')[0] : 'HEAD (working tree)'),
      baseSha,
      headSha: revParse('HEAD', root),
    },
    generated: {
      by: 'codeguide capture',
      at: new Date().toISOString(),
      source: label,
    },
    chapters,
    steps,
    flows: [],
    checklist: [],
  };
}

/** Refresh embedded code for steps marked `"diff": { "auto": true }` / pending snippets. */
function syncGuide(guide, options = {}) {
  const cwd = options.cwd || process.cwd();
  const root = repoRoot(cwd) || cwd;
  const defaultRange = options.range
    || (guide.repo && guide.repo.base && guide.repo.base !== 'HEAD (working tree)' ? `${guide.repo.base}...HEAD` : null);
  let updated = 0;

  for (const step of guide.steps || []) {
    const diff = step.diff || step.patch;
    if (diff && (diff.auto || diff.autoDiff)) {
      const file = diff.file || step.file;
      if (!file) continue;
      const files = readDiff({
        range: diff.range || defaultRange,
        paths: [file],
        context: Number(options.context) || 4,
        cwd: root,
      });
      const match = files.find((f) => f.path === file) || files[0];
      if (!match) continue;
      delete diff.auto;
      delete diff.autoDiff;
      diff.file = match.path;
      diff.language = match.language;
      diff.status = match.status;
      diff.hunks = match.hunks.map((h) => ({ header: h.header, oldStart: h.oldStart, newStart: h.newStart, lines: h.lines }));
      updated += 1;
      continue;
    }
    const snippet = step.snippet;
    if (snippet && (!snippet.lines || snippet.lines.length === 0)) {
      const file = snippet.file || step.file;
      if (!file) continue;
      const slice = readFileSlice({ file, ref: snippet.ref || null, start: snippet.start, end: snippet.end, cwd: root });
      if (!slice) continue;
      snippet.file = file;
      snippet.language = slice.language;
      snippet.start = slice.start;
      snippet.lines = slice.lines.map((l) => l.content);
      updated += 1;
    }
  }
  return { guide, updated };
}

module.exports = { captureGuide, syncGuide };
