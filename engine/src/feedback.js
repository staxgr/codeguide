'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { readJSON, writeJSON } = require('./util');

const TYPE_HEADINGS = {
  change: 'Change requests',
  question: 'Questions',
  note: 'Notes',
  praise: 'Praise',
};
const TYPE_ORDER = ['change', 'question', 'note', 'praise'];

function feedbackPathFor(guideFile, guide) {
  const dir = path.dirname(path.resolve(guideFile));
  const id = (guide && guide.id) || path.basename(guideFile).replace(/\.(guide\.)?json$/, '');
  return path.join(dir, `${id}.feedback.json`);
}

function emptyFeedback(guide) {
  return {
    codeguideFeedback: '1',
    guideId: guide.id,
    guideTitle: guide.title,
    reviewer: '',
    updatedAt: null,
    progress: { visited: [], checked: [], total: (guide.steps || []).length },
    notes: [],
  };
}

function loadFeedback(file, guide) {
  if (!fs.existsSync(file)) return emptyFeedback(guide);
  const doc = readJSON(file);
  if (!doc || typeof doc !== 'object') return emptyFeedback(guide);
  doc.notes = Array.isArray(doc.notes) ? doc.notes : [];
  doc.progress = doc.progress || { visited: [], checked: [], total: (guide.steps || []).length };
  return doc;
}

function saveFeedback(file, doc) {
  writeJSON(file, doc);
  return file;
}

/** Merge notes from `incoming` into `base`, de-duplicated by note id. */
function mergeFeedback(base, incoming) {
  const merged = { ...base };
  const byId = new Map();
  for (const note of base.notes || []) byId.set(note.id, note);
  for (const note of incoming.notes || []) {
    const existing = byId.get(note.id);
    if (!existing || new Date(note.createdAt || 0) >= new Date(existing.createdAt || 0)) byId.set(note.id, note);
  }
  merged.notes = Array.from(byId.values()).sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt)));
  merged.reviewer = incoming.reviewer || base.reviewer;
  merged.updatedAt = new Date().toISOString();
  const visited = new Set([...(base.progress?.visited || []), ...(incoming.progress?.visited || [])]);
  const checked = new Set([...(base.progress?.checked || []), ...(incoming.progress?.checked || [])]);
  merged.progress = {
    visited: Array.from(visited),
    checked: Array.from(checked),
    total: incoming.progress?.total ?? base.progress?.total ?? 0,
  };
  return merged;
}

/** The terminal/agent-facing rendering of a review. */
function feedbackMarkdown(doc, guide) {
  const notes = doc.notes || [];
  const open = notes.filter((n) => !n.resolved);
  const lines = [];
  lines.push(`# codeguide feedback: ${doc.guideTitle || (guide && guide.title) || doc.guideId}`);
  lines.push('');
  lines.push(`- guide: \`${doc.guideId}\``);
  if (doc.reviewer) lines.push(`- reviewer: ${doc.reviewer}`);
  const total = doc.progress?.total || (guide && guide.steps ? guide.steps.length : 0);
  lines.push(`- reviewed: ${(doc.progress?.visited || []).length}/${total} steps`);
  lines.push(`- comments: ${notes.length} (${open.length} open)`);
  if (doc.updatedAt) lines.push(`- updated: ${doc.updatedAt}`);
  lines.push('');

  for (const type of TYPE_ORDER) {
    const items = notes.filter((n) => n.type === type);
    if (!items.length) continue;
    lines.push(`## ${TYPE_HEADINGS[type]} (${items.length})`);
    lines.push('');
    items.forEach((note, i) => {
      const loc = `${note.file || 'guide'}${note.line ? `:${note.line}` : ''}`;
      lines.push(`${i + 1}. **${loc}** — step "${note.stepTitle || note.stepId}"${note.resolved ? ' _(resolved)_' : ''}`);
      if (note.snippet) lines.push(`   > \`${String(note.snippet).trim().slice(0, 160)}\``);
      String(note.body || '').split('\n').forEach((bodyLine) => lines.push(`   ${bodyLine}`));
      lines.push('');
    });
  }
  if (!notes.length) lines.push('_No comments were left._');
  return lines.join('\n');
}

module.exports = {
  feedbackPathFor,
  emptyFeedback,
  loadFeedback,
  saveFeedback,
  mergeFeedback,
  feedbackMarkdown,
};
