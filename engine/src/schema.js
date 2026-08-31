'use strict';

const { fail, languageFor } = require('./util');

const FORMAT_VERSION = '1';
const STEP_KINDS = ['change', 'context', 'concept', 'test', 'config', 'note'];
const FEEDBACK_TYPES = ['question', 'change', 'note', 'praise'];

function asArray(value) {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

function str(value, fallback = '') {
  if (value === undefined || value === null) return fallback;
  return String(value);
}

/** Accept a hunk written either in engine form or in a loose authoring form. */
function normalizeHunk(hunk, index) {
  if (!hunk || typeof hunk !== 'object') fail(`hunk #${index + 1} must be an object`);
  const lines = asArray(hunk.lines).map((line, i) => {
    if (typeof line === 'string') {
      const marker = line[0];
      const content = line.slice(1);
      if (marker === '+') return { type: 'add', content };
      if (marker === '-') return { type: 'del', content };
      if (marker === ' ') return { type: 'ctx', content };
      return { type: 'ctx', content: line };
    }
    if (!line || typeof line !== 'object') fail(`hunk #${index + 1} line #${i + 1} is not valid`);
    const type = line.type === '+' ? 'add' : line.type === '-' ? 'del' : line.type === ' ' ? 'ctx' : line.type;
    if (!['add', 'del', 'ctx'].includes(type)) fail(`hunk #${index + 1} line #${i + 1} has unknown type "${line.type}"`);
    return {
      type,
      content: str(line.content),
      oldNumber: line.oldNumber,
      newNumber: line.newNumber,
    };
  });
  // Backfill line numbers when the author omitted them.
  let oldNo = Number(hunk.oldStart) || 1;
  let newNo = Number(hunk.newStart) || 1;
  for (const line of lines) {
    if (line.type === 'del') {
      if (line.oldNumber === undefined) line.oldNumber = oldNo;
      oldNo = line.oldNumber + 1;
    } else if (line.type === 'add') {
      if (line.newNumber === undefined) line.newNumber = newNo;
      newNo = line.newNumber + 1;
    } else {
      if (line.oldNumber === undefined) line.oldNumber = oldNo;
      if (line.newNumber === undefined) line.newNumber = newNo;
      oldNo = line.oldNumber + 1;
      newNo = line.newNumber + 1;
    }
  }
  return {
    header: str(hunk.header),
    oldStart: Number(hunk.oldStart) || 1,
    newStart: Number(hunk.newStart) || 1,
    lines,
  };
}

function normalizeMarker(entry, fallbackSide = 'new') {
  if (typeof entry === 'number') return { line: entry, side: fallbackSide };
  if (typeof entry === 'string' && /^\d+$/.test(entry)) return { line: Number(entry), side: fallbackSide };
  if (!entry || typeof entry !== 'object') return null;
  const marker = {
    line: Number(entry.line),
    side: entry.side === 'old' ? 'old' : fallbackSide,
  };
  if (entry.endLine !== undefined) marker.endLine = Number(entry.endLine);
  if (entry.title) marker.title = str(entry.title);
  if (entry.note || entry.body) marker.body = str(entry.note || entry.body);
  if (Number.isNaN(marker.line)) return null;
  return marker;
}

function normalizeStep(rawStep, index, ctx) {
  if (!rawStep || typeof rawStep !== 'object') fail(`step #${index + 1} must be an object`);
  const id = str(rawStep.id) || `step-${index + 1}`;
  if (ctx.seenIds.has(id)) fail(`duplicate step id "${id}"`);
  ctx.seenIds.add(id);

  const kind = STEP_KINDS.includes(rawStep.kind) ? rawStep.kind : (rawStep.diff || rawStep.patch ? 'change' : 'context');
  const file = rawStep.file ? str(rawStep.file) : (rawStep.diff && rawStep.diff.file ? str(rawStep.diff.file) : null);

  const step = {
    id,
    index,
    title: str(rawStep.title) || `Step ${index + 1}`,
    kind,
    chapter: rawStep.chapter ? str(rawStep.chapter) : null,
    file,
    narrative: str(rawStep.narrative || rawStep.body || rawStep.explanation),
    takeaway: rawStep.takeaway ? str(rawStep.takeaway) : null,
    tags: asArray(rawStep.tags).map((t) => str(t)),
    focus: asArray(rawStep.focus).map((f) => normalizeMarker(f)).filter(Boolean),
    callouts: asArray(rawStep.callouts).map((c) => normalizeMarker(c)).filter(Boolean),
    flow: rawStep.flow ? str(rawStep.flow) : null,
    code: null,
  };

  const diff = rawStep.diff || rawStep.patch;
  if (diff && Array.isArray(diff.hunks) && diff.hunks.length) {
    step.code = {
      mode: 'diff',
      file: str(diff.file || file || ''),
      language: str(diff.language || languageFor(diff.file || file)),
      status: str(diff.status || 'modified'),
      hunks: diff.hunks.map(normalizeHunk),
    };
  } else if (diff && (diff.auto || diff.autoDiff)) {
    step.code = {
      mode: 'diff',
      pending: true,
      file: str(diff.file || file || ''),
      language: str(diff.language || languageFor(diff.file || file)),
      status: 'modified',
      range: diff.range ? str(diff.range) : null,
      hunks: [],
    };
  }

  const snippet = rawStep.snippet;
  if (!step.code && snippet) {
    const lines = asArray(snippet.lines);
    step.code = {
      mode: 'snippet',
      file: str(snippet.file || file || ''),
      language: str(snippet.language || languageFor(snippet.file || file)),
      start: Number(snippet.start) || 1,
      end: snippet.end === undefined ? null : Number(snippet.end),
      pending: lines.length === 0,
      ref: snippet.ref ? str(snippet.ref) : null,
      lines: lines.map((line, i) => (typeof line === 'string'
        ? { type: 'ctx', content: line, newNumber: (Number(snippet.start) || 1) + i }
        : { type: 'ctx', content: str(line.content), newNumber: line.newNumber })),
    };
  }

  if (!step.code) step.code = { mode: 'none' };
  return step;
}

function normalizeFlow(rawFlow, index, ctx) {
  if (!rawFlow || typeof rawFlow !== 'object') fail(`flow #${index + 1} must be an object`);
  const id = str(rawFlow.id) || `flow-${index + 1}`;
  return {
    id,
    title: str(rawFlow.title) || `Flow ${index + 1}`,
    summary: str(rawFlow.summary || rawFlow.description),
    trigger: rawFlow.trigger ? str(rawFlow.trigger) : null,
    frames: asArray(rawFlow.frames).map((frame, i) => {
      if (!frame || typeof frame !== 'object') fail(`flow "${id}" frame #${i + 1} must be an object`);
      const stepId = frame.step ? str(frame.step) : null;
      if (stepId && !ctx.seenIds.has(stepId)) {
        ctx.warnings.push(`flow "${id}" frame #${i + 1} points at unknown step "${stepId}"`);
      }
      return {
        label: str(frame.label) || str(frame.file) || `frame ${i + 1}`,
        detail: str(frame.detail || frame.note),
        file: frame.file ? str(frame.file) : null,
        line: frame.line === undefined ? null : Number(frame.line),
        symbol: frame.symbol ? str(frame.symbol) : null,
        step: stepId,
        kind: ['entry', 'call', 'branch', 'return', 'async', 'error'].includes(frame.kind) ? frame.kind : 'call',
      };
    }),
  };
}

/** Validate and normalize an authored guide into the shape the renderer expects. */
function normalizeGuide(raw, options = {}) {
  if (!raw || typeof raw !== 'object') fail('guide must be a JSON object');
  const version = str(raw.codeguide || raw.version || FORMAT_VERSION);
  if (version.split('.')[0] !== FORMAT_VERSION) {
    fail(`unsupported guide format "${version}" (this engine reads format ${FORMAT_VERSION}.x)`);
  }
  if (!raw.title) fail('guide is missing a "title"');
  if (!Array.isArray(raw.steps) || raw.steps.length === 0) fail('guide needs a non-empty "steps" array');

  const ctx = { seenIds: new Set(), warnings: [] };
  const steps = raw.steps.map((step, i) => normalizeStep(step, i, ctx));
  const flows = asArray(raw.flows).map((flow, i) => normalizeFlow(flow, i, ctx));

  const chapterIds = new Set();
  const chapters = asArray(raw.chapters).map((chapter, i) => {
    const id = str(chapter.id) || `chapter-${i + 1}`;
    chapterIds.add(id);
    return {
      id,
      title: str(chapter.title) || `Chapter ${i + 1}`,
      summary: str(chapter.summary),
    };
  });
  for (const step of steps) {
    if (step.chapter && !chapterIds.has(step.chapter)) {
      ctx.warnings.push(`step "${step.id}" references unknown chapter "${step.chapter}"`);
      step.chapter = null;
    }
  }

  const guide = {
    _normalized: true,
    codeguide: FORMAT_VERSION,
    id: str(raw.id) || 'guide',
    title: str(raw.title),
    subtitle: str(raw.subtitle),
    summary: str(raw.summary),
    audience: str(raw.audience),
    repo: raw.repo && typeof raw.repo === 'object' ? { ...raw.repo } : {},
    generated: raw.generated && typeof raw.generated === 'object' ? { ...raw.generated } : {},
    chapters,
    steps,
    flows,
    checklist: asArray(raw.checklist).map((item) => (typeof item === 'string'
      ? { text: item }
      : { text: str(item.text), step: item.step ? str(item.step) : null })),
    stats: computeStats(steps),
  };
  if (options.warn && ctx.warnings.length) {
    for (const warning of ctx.warnings) options.warn(warning);
  }
  guide.warnings = ctx.warnings;
  return guide;
}

function computeStats(steps) {
  let additions = 0;
  let deletions = 0;
  const files = new Set();
  for (const step of steps) {
    if (step.file) files.add(step.file);
    if (step.code && step.code.file) files.add(step.code.file);
    if (step.code && step.code.mode === 'diff') {
      for (const hunk of step.code.hunks || []) {
        for (const line of hunk.lines) {
          if (line.type === 'add') additions += 1;
          else if (line.type === 'del') deletions += 1;
        }
      }
    }
  }
  return { steps: steps.length, files: files.size, additions, deletions };
}

module.exports = { normalizeGuide, normalizeHunk, computeStats, FORMAT_VERSION, STEP_KINDS, FEEDBACK_TYPES };
