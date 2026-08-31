'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { normalizeGuide } = require('./schema');

const ASSETS = path.join(__dirname, 'assets');

function readAsset(name) {
  return fs.readFileSync(path.join(ASSETS, name), 'utf8');
}

/**
 * JSON embedded in a <script type="application/json"> block: the only sequence
 * that can break out is a literal "</script", so neutralize the angle brackets.
 */
function safeJSON(value) {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

function renderGuide(rawGuide, options = {}) {
  const guide = rawGuide && rawGuide._normalized === true
    ? rawGuide
    : normalizeGuide(rawGuide, { warn: options.warn });

  const payload = {
    guide,
    feedback: options.feedback || null,
    config: {
      mode: options.mode || 'static',
      promptForName: options.promptForName !== false,
      generatedAt: new Date().toISOString(),
    },
  };

  return readAsset('template.html')
    .replace('__TITLE__', guide.title.replace(/[<>&]/g, ''))
    .replace('__STYLES__', () => readAsset('styles.css'))
    .replace('__DATA__', () => safeJSON(payload))
    .replace('__APP__', () => readAsset('app.js'));
}

module.exports = { renderGuide };
