'use strict';

const http = require('node:http');
const { spawn } = require('node:child_process');
const path = require('node:path');
const { readJSON, info, ok, warn, paint } = require('./util');
const { normalizeGuide } = require('./schema');
const { renderGuide } = require('./render');
const { feedbackPathFor, loadFeedback, saveFeedback, mergeFeedback, feedbackMarkdown } = require('./feedback');

const MAX_BODY = 8 * 1024 * 1024;

function readBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) {
        reject(new Error('payload too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function openBrowser(url) {
  const command = process.platform === 'darwin' ? 'open'
    : process.platform === 'win32' ? 'cmd'
      : 'xdg-open';
  const args = process.platform === 'win32' ? ['/c', 'start', '', url] : [url];
  try {
    const child = spawn(command, args, { stdio: 'ignore', detached: true });
    child.on('error', () => {});
    child.unref();
  } catch {
    // The URL is printed anyway.
  }
}

function listen(server, port, host) {
  return new Promise((resolve, reject) => {
    const onError = (err) => {
      server.removeListener('error', onError);
      reject(err);
    };
    server.once('error', onError);
    server.listen(port, host, () => {
      server.removeListener('error', onError);
      resolve(server.address().port);
    });
  });
}

/**
 * Serve one guide on localhost. Resolves with the collected feedback once the
 * reviewer clicks "Send to the agent" (or immediately, when `wait` is false).
 */
async function serveGuide(guideFile, options = {}) {
  const host = '127.0.0.1';
  const startPort = Number(options.port) || 4310;
  const feedbackFile = options.feedbackFile || null;

  const load = () => {
    const raw = readJSON(guideFile);
    const guide = normalizeGuide(raw, { warn: options.quiet ? undefined : warn });
    const file = feedbackFile || feedbackPathFor(guideFile, guide);
    return { guide, file };
  };

  let finished = null;
  const done = new Promise((resolve) => { finished = resolve; });

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url, `http://${host}`);
    const send = (status, body, type) => {
      res.writeHead(status, {
        'Content-Type': type || 'application/json; charset=utf-8',
        'Cache-Control': 'no-store',
      });
      res.end(body);
    };

    try {
      if (req.method === 'GET' && (url.pathname === '/' || url.pathname === '/index.html')) {
        const { guide, file } = load();
        const html = renderGuide(guide, {
          mode: 'server',
          feedback: loadFeedback(file, guide),
          promptForName: options.promptForName !== false,
        });
        send(200, html, 'text/html; charset=utf-8');
        return;
      }
      if (url.pathname === '/api/guide' && req.method === 'GET') {
        send(200, JSON.stringify(load().guide));
        return;
      }
      if (url.pathname === '/api/feedback') {
        const { guide, file } = load();
        if (req.method === 'GET') {
          send(200, JSON.stringify(loadFeedback(file, guide)));
          return;
        }
        if (req.method === 'PUT' || req.method === 'POST') {
          const incoming = JSON.parse(await readBody(req));
          const merged = mergeFeedback(loadFeedback(file, guide), incoming);
          saveFeedback(file, merged);
          send(200, JSON.stringify({ okay: true, saved: file, notes: merged.notes.length }));
          return;
        }
      }
      if (url.pathname === '/api/finish' && req.method === 'POST') {
        const { guide, file } = load();
        const payload = JSON.parse(await readBody(req));
        const merged = mergeFeedback(loadFeedback(file, guide), payload.feedback || {});
        saveFeedback(file, merged);
        send(200, JSON.stringify({ okay: true, saved: file }));
        setTimeout(() => finished({ feedback: merged, file, guide, markdown: feedbackMarkdown(merged, guide) }), 60);
        return;
      }
      send(404, JSON.stringify({ error: 'not found' }));
    } catch (err) {
      send(400, JSON.stringify({ error: err.message }));
    }
  });

  let port = startPort;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    try {
      port = await listen(server, startPort + attempt, host);
      break;
    } catch (err) {
      if (err.code !== 'EADDRINUSE' || attempt === 19) throw err;
    }
  }

  const url = `http://${host}:${port}/`;
  const { guide, file } = load();
  info(`serving ${paint('bold', guide.title)} (${guide.steps.length} steps)`);
  info(`open ${paint('cyan', url)}`);
  info(`feedback is written to ${path.relative(process.cwd(), file) || file}`);
  if (options.open !== false) openBrowser(url);

  if (!options.wait) {
    info('Ctrl+C to stop serving');
    return { server, url, port, done };
  }

  info('waiting for the reviewer to press "Send to the agent" — Ctrl+C to stop');
  const result = await done;
  server.close();
  ok(`review received: ${result.feedback.notes.length} comment(s)`);
  return { ...result, server, url, port };
}

module.exports = { serveGuide };
