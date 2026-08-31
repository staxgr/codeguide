'use strict';

const { execFileSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');

const CSI = String.fromCharCode(27) + '[';
const COLORS = {
  reset: CSI + '0m',
  dim: CSI + '2m',
  bold: CSI + '1m',
  red: CSI + '31m',
  green: CSI + '32m',
  yellow: CSI + '33m',
  blue: CSI + '34m',
  magenta: CSI + '35m',
  cyan: CSI + '36m',
};

const useColor = Boolean(process.stdout.isTTY) && !process.env.NO_COLOR;

function paint(color, text) {
  if (!useColor) return text;
  return `${COLORS[color] || ''}${text}${COLORS.reset}`;
}

function info(msg) {
  process.stderr.write(`${paint('cyan', 'codeguide')} ${msg}\n`);
}

function warn(msg) {
  process.stderr.write(`${paint('yellow', 'codeguide')} ${msg}\n`);
}

function ok(msg) {
  process.stderr.write(`${paint('green', 'codeguide')} ${msg}\n`);
}

class UserError extends Error {}

function fail(msg) {
  throw new UserError(msg);
}

function git(args, opts = {}) {
  try {
    return execFileSync('git', args, {
      encoding: 'utf8',
      maxBuffer: 256 * 1024 * 1024,
      cwd: opts.cwd || process.cwd(),
      stdio: ['ignore', 'pipe', 'pipe'],
    });
  } catch (err) {
    // `git diff --no-index` exits 1 whenever the files differ, which is the
    // normal case for us, so a non-zero exit with output is still a result.
    if (opts.allowNonZero && err.stdout) return err.stdout.toString();
    if (opts.allowFailure) return null;
    const detail = (err.stderr || err.message || '').toString().trim();
    fail(`git ${args.join(' ')} failed: ${detail}`);
  }
}

function repoRoot(cwd = process.cwd()) {
  const out = git(['rev-parse', '--show-toplevel'], { cwd, allowFailure: true });
  return out ? out.trim() : null;
}

function revParse(ref, cwd) {
  const out = git(['rev-parse', ref], { cwd, allowFailure: true });
  return out ? out.trim() : null;
}

/**
 * Pick a sensible base ref: an explicit one, the merge-base with the repo's
 * default branch, or the previous commit. Returns null when nothing works.
 */
function resolveBase(explicit, cwd) {
  if (explicit) {
    if (!revParse(explicit, cwd)) fail(`base ref "${explicit}" does not exist in this repository`);
    return explicit;
  }
  const candidates = ['origin/HEAD', 'origin/main', 'origin/master', 'main', 'master'];
  const head = revParse('HEAD', cwd);
  for (const candidate of candidates) {
    if (!revParse(candidate, cwd)) continue;
    const mergeBase = git(['merge-base', 'HEAD', candidate], { cwd, allowFailure: true });
    if (!mergeBase) continue;
    const sha = mergeBase.trim();
    if (sha && sha !== head) return sha;
  }
  if (revParse('HEAD~1', cwd)) return 'HEAD~1';
  return null;
}

function readJSON(file) {
  let raw;
  try {
    raw = fs.readFileSync(file, 'utf8');
  } catch (err) {
    if (err.code === 'ENOENT') fail(`no such file: ${file}`);
    throw err;
  }
  try {
    return JSON.parse(raw);
  } catch (err) {
    fail(`${file} is not valid JSON: ${err.message}`);
  }
}

function writeJSON(file, value) {
  fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  fs.writeFileSync(file, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
}

function slugify(text, fallback = 'guide') {
  const slug = String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);
  return slug || fallback;
}

function parseArgs(argv, spec = {}) {
  const flags = {};
  const positional = [];
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--') {
      positional.push(...argv.slice(i + 1));
      break;
    }
    if (!arg.startsWith('-') || arg === '-') {
      positional.push(arg);
      continue;
    }
    const eq = arg.indexOf('=');
    const name = (eq === -1 ? arg : arg.slice(0, eq)).replace(/^--?/, '');
    const key = spec.alias && spec.alias[name] ? spec.alias[name] : name;
    const booleans = spec.boolean || [];

    // --no-thing turns off a boolean flag, and never eats the next argument.
    if (name.startsWith('no-') && booleans.includes(name.slice(3))) {
      flags[name.slice(3)] = false;
      continue;
    }
    if (booleans.includes(key)) {
      flags[key] = eq === -1 ? true : arg.slice(eq + 1) !== 'false';
      continue;
    }
    const assign = (value) => {
      if (Object.prototype.hasOwnProperty.call(flags, key)) {
        flags[key] = [].concat(flags[key], value);
      } else {
        flags[key] = value;
      }
    };
    if (eq !== -1) {
      assign(arg.slice(eq + 1));
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[key] = true;
      continue;
    }
    assign(next);
    i += 1;
  }
  return { flags, positional };
}

const LANGUAGES = {
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  py: 'python', pyi: 'python',
  rb: 'ruby', go: 'go', rs: 'rust', java: 'java', kt: 'kotlin', kts: 'kotlin',
  swift: 'swift', c: 'c', h: 'c', cc: 'cpp', cpp: 'cpp', cxx: 'cpp', hpp: 'cpp',
  cs: 'csharp', php: 'php', scala: 'scala', ex: 'elixir', exs: 'elixir',
  sh: 'bash', bash: 'bash', zsh: 'bash', fish: 'bash',
  json: 'json', jsonc: 'json', yml: 'yaml', yaml: 'yaml', toml: 'toml',
  html: 'html', htm: 'html', vue: 'html', svelte: 'html',
  css: 'css', scss: 'css', less: 'css',
  md: 'markdown', mdx: 'markdown', sql: 'sql', graphql: 'graphql', gql: 'graphql',
  dockerfile: 'bash', makefile: 'bash',
};

function languageFor(file) {
  if (!file) return 'text';
  const base = path.basename(file).toLowerCase();
  if (LANGUAGES[base]) return LANGUAGES[base];
  const ext = path.extname(base).replace('.', '');
  return LANGUAGES[ext] || 'text';
}

module.exports = {
  UserError,
  fail,
  git,
  info,
  warn,
  ok,
  paint,
  repoRoot,
  revParse,
  resolveBase,
  readJSON,
  writeJSON,
  slugify,
  parseArgs,
  languageFor,
};
