#!/usr/bin/env node
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const {
  UserError, fail, parseArgs, readJSON, writeJSON, info, ok, warn, paint, repoRoot,
} = require('../src/util');
const { normalizeGuide } = require('../src/schema');
const { captureGuide, syncGuide } = require('../src/capture');
const { renderGuide } = require('../src/render');
const { serveGuide } = require('../src/serve');
const {
  feedbackPathFor, loadFeedback, saveFeedback, mergeFeedback, feedbackMarkdown,
} = require('../src/feedback');

const VERSION = require('../package.json').version;

const HELP = `codeguide ${VERSION} — interactive walkthroughs for code changes

USAGE
  codeguide <command> [options]

COMMANDS
  capture              Draft a guide from a git diff (agent then writes the narrative)
  sync <guide>         Refill embedded code for steps marked "auto"
  validate <guide>     Check a guide against the format
  build <guide>        Render a standalone .html file
  open <guide>         Serve the guide on localhost and open a browser
  feedback <guide>     Print the reviewer's comments as markdown
  import <guide> <f>   Merge a downloaded .feedback.json into the guide's feedback
  demo                 Open the bundled example guide

CAPTURE
  codeguide capture [--base <ref>] [--staged] [--working] [--title "..."]
                    [--out <file>] [--context <n>] [--path <glob>]... [--stdout]

  --base <ref>     diff <ref>...HEAD (default: merge-base with the main branch)
  --staged         diff the index instead
  --working        diff uncommitted work, including untracked files
  --context <n>    lines of context per hunk (default 4)
  --out <file>     where to write (default .codeguide/<id>.guide.json)

OPEN
  codeguide open <guide> [--port <n>] [--no-open] [--wait]

  --wait           block until the reviewer clicks "Send to the agent",
                   then print their feedback as markdown on stdout

FEEDBACK
  codeguide feedback <guide> [--json] [--file <feedback.json>] [--clear]

Docs: https://github.com/staxgr/codeguide
`;

function resolveGuideFile(candidate) {
  if (candidate) {
    if (fs.existsSync(candidate)) return path.resolve(candidate);
    const inDir = path.join('.codeguide', candidate.endsWith('.json') ? candidate : `${candidate}.guide.json`);
    if (fs.existsSync(inDir)) return path.resolve(inDir);
    fail(`no such guide: ${candidate}`);
  }
  const dir = '.codeguide';
  if (!fs.existsSync(dir)) fail('no guide given and no .codeguide/ directory found (run "codeguide capture" first)');
  const guides = fs.readdirSync(dir).filter((f) => f.endsWith('.guide.json'));
  if (!guides.length) fail('no *.guide.json files in .codeguide/');
  if (guides.length > 1) {
    const newest = guides
      .map((f) => ({ f, mtime: fs.statSync(path.join(dir, f)).mtimeMs }))
      .sort((a, b) => b.mtime - a.mtime)[0].f;
    warn(`several guides in .codeguide/; using the most recent one (${newest})`);
    return path.resolve(dir, newest);
  }
  return path.resolve(dir, guides[0]);
}

function loadGuide(file) {
  const raw = readJSON(file);
  return { raw, guide: normalizeGuide(raw, { warn }) };
}

const commands = {
  capture(argv) {
    const { flags, positional } = parseArgs(argv, {
      boolean: ['staged', 'working', 'stdout', 'untracked', 'force'],
      alias: { b: 'base', o: 'out', t: 'title', c: 'context', p: 'path' },
    });
    const paths = [].concat(flags.path || [], positional);
    const guide = captureGuide({
      base: typeof flags.base === 'string' ? flags.base : null,
      staged: flags.staged,
      working: flags.working,
      title: typeof flags.title === 'string' ? flags.title : null,
      id: typeof flags.id === 'string' ? flags.id : null,
      context: flags.context,
      maxFiles: flags.maxFiles,
      untracked: flags.untracked,
      paths: paths.filter(Boolean),
    });

    if (flags.stdout) {
      process.stdout.write(`${JSON.stringify(guide, null, 2)}\n`);
      return 0;
    }
    const root = repoRoot() || process.cwd();
    const out = typeof flags.out === 'string'
      ? path.resolve(flags.out)
      : path.join(root, '.codeguide', `${guide.id}.guide.json`);
    if (fs.existsSync(out) && !flags.force) {
      fail(`${path.relative(process.cwd(), out)} already exists (pass --force to overwrite)`);
    }
    writeJSON(out, guide);
    ok(`drafted ${paint('bold', path.relative(process.cwd(), out))}`);
    info(`${guide.steps.length} step(s) across ${new Set(guide.steps.map((s) => s.file)).size} file(s)`);
    info('now write the narrative for each step, then run: codeguide open');
    return 0;
  },

  sync(argv) {
    const { flags, positional } = parseArgs(argv, { alias: { b: 'base' } });
    const file = resolveGuideFile(positional[0]);
    const raw = readJSON(file);
    const { updated } = syncGuide(raw, {
      range: typeof flags.base === 'string' ? `${flags.base}...HEAD` : null,
      context: flags.context,
    });
    writeJSON(file, raw);
    normalizeGuide(raw, { warn });
    ok(`refreshed ${updated} step(s) in ${path.relative(process.cwd(), file)}`);
    return 0;
  },

  validate(argv) {
    const { positional } = parseArgs(argv, {});
    const file = resolveGuideFile(positional[0]);
    const { guide } = loadGuide(file);
    const pending = guide.steps.filter((s) => s.code && s.code.pending);
    const empty = guide.steps.filter((s) => !s.narrative.trim());
    ok(`${path.relative(process.cwd(), file)} is a valid codeguide`);
    info(`${guide.steps.length} steps · ${guide.stats.files} files · +${guide.stats.additions}/-${guide.stats.deletions} · ${guide.flows.length} flow(s)`);
    if (pending.length) warn(`${pending.length} step(s) still need "codeguide sync" to embed their code: ${pending.map((s) => s.id).join(', ')}`);
    if (empty.length) warn(`${empty.length} step(s) have an empty narrative: ${empty.map((s) => s.id).join(', ')}`);
    for (const message of guide.warnings) warn(message);
    return pending.length || empty.length ? 1 : 0;
  },

  build(argv) {
    const { flags, positional } = parseArgs(argv, { alias: { o: 'out' } });
    const file = resolveGuideFile(positional[0]);
    const { guide } = loadGuide(file);
    const feedbackFile = typeof flags.feedback === 'string' ? path.resolve(flags.feedback) : feedbackPathFor(file, guide);
    const out = typeof flags.out === 'string'
      ? path.resolve(flags.out)
      : path.join(path.dirname(file), `${guide.id}.html`);
    const html = renderGuide(guide, {
      mode: 'static',
      feedback: fs.existsSync(feedbackFile) ? loadFeedback(feedbackFile, guide) : null,
    });
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, html, 'utf8');
    ok(`built ${paint('bold', path.relative(process.cwd(), out))} (${Math.round(html.length / 1024)} KB, self-contained)`);
    return 0;
  },

  async open(argv) {
    const { flags, positional } = parseArgs(argv, {
      boolean: ['wait', 'open', 'quiet'],
      alias: { p: 'port', w: 'wait' },
    });
    const file = resolveGuideFile(positional[0]);
    loadGuide(file);
    const result = await serveGuide(file, {
      port: flags.port,
      open: flags.open !== false,
      wait: Boolean(flags.wait),
      feedbackFile: typeof flags.feedback === 'string' ? path.resolve(flags.feedback) : null,
    });
    if (flags.wait) {
      process.stdout.write(`${result.markdown}\n`);
      return 0;
    }
    // Keep serving until interrupted.
    await new Promise(() => {});
    return 0;
  },

  serve(argv) {
    return commands.open(['--no-open', ...argv]);
  },

  feedback(argv) {
    const { flags, positional } = parseArgs(argv, { boolean: ['json', 'clear', 'open-only'] });
    const file = resolveGuideFile(positional[0]);
    const { guide } = loadGuide(file);
    const feedbackFile = typeof flags.file === 'string' ? path.resolve(flags.file) : feedbackPathFor(file, guide);
    if (!fs.existsSync(feedbackFile)) {
      info(`no feedback yet (looked for ${path.relative(process.cwd(), feedbackFile)})`);
      return 0;
    }
    const doc = loadFeedback(feedbackFile, guide);
    if (flags.clear) {
      fs.unlinkSync(feedbackFile);
      ok(`removed ${path.relative(process.cwd(), feedbackFile)}`);
      return 0;
    }
    if (flags['open-only']) doc.notes = (doc.notes || []).filter((n) => !n.resolved);
    if (flags.json) {
      process.stdout.write(`${JSON.stringify(doc, null, 2)}\n`);
      return 0;
    }
    process.stdout.write(`${feedbackMarkdown(doc, guide)}\n`);
    return 0;
  },

  import(argv) {
    const { positional } = parseArgs(argv, {});
    if (positional.length < 2) fail('usage: codeguide import <guide> <downloaded.feedback.json>');
    const file = resolveGuideFile(positional[0]);
    const { guide } = loadGuide(file);
    const target = feedbackPathFor(file, guide);
    const incoming = readJSON(path.resolve(positional[1]));
    if (incoming.guideId && guide.id && incoming.guideId !== guide.id) {
      warn(`that feedback was written for guide "${incoming.guideId}", not "${guide.id}"`);
    }
    const merged = mergeFeedback(loadFeedback(target, guide), incoming);
    saveFeedback(target, merged);
    ok(`merged ${incoming.notes ? incoming.notes.length : 0} comment(s) into ${path.relative(process.cwd(), target)}`);
    process.stdout.write(`${feedbackMarkdown(merged, guide)}\n`);
    return 0;
  },

  async demo(argv) {
    const example = path.join(__dirname, '..', '..', 'examples', 'tour.guide.json');
    if (!fs.existsSync(example)) fail('the bundled example is missing from this install');
    // The example lives inside the install, which may be read-only and is
    // replaced on upgrade, so keep demo comments in the temp directory.
    const scratch = path.join(require('node:os').tmpdir(), 'codeguide-demo.feedback.json');
    return commands.open([example, '--feedback', scratch, ...argv]);
  },

  help() {
    process.stdout.write(HELP);
    return 0;
  },
};

async function main() {
  const argv = process.argv.slice(2);
  const name = argv[0];
  if (!name || name === 'help' || name === '--help' || name === '-h') return commands.help();
  if (name === '--version' || name === '-v' || name === 'version') {
    process.stdout.write(`${VERSION}\n`);
    return 0;
  }
  const command = commands[name];
  if (!command) fail(`unknown command "${name}" (try: codeguide help)`);
  return command(argv.slice(1));
}

main()
  .then((code) => { if (typeof code === 'number' && code !== 0) process.exitCode = code; })
  .catch((err) => {
    if (err instanceof UserError) {
      process.stderr.write(`${paint('red', 'codeguide')} ${err.message}\n`);
      process.exitCode = 1;
      return;
    }
    process.stderr.write(`${paint('red', 'codeguide')} unexpected error: ${err && err.stack ? err.stack : err}\n`);
    process.exitCode = 2;
  });
