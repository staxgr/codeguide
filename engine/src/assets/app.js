/* codeguide viewer runtime */
(function () {
  'use strict';

  var BOOT = window.__CODEGUIDE__ || {};
  var GUIDE = BOOT.guide;
  var CONFIG = BOOT.config || { mode: 'static' };
  var STORAGE_KEY = 'codeguide:' + (GUIDE && GUIDE.id ? GUIDE.id : 'guide');

  // ---------------------------------------------------------------- helpers

  function h(tag, attrs, children) {
    var node = document.createElement(tag);
    if (attrs) {
      Object.keys(attrs).forEach(function (key) {
        var value = attrs[key];
        if (value === null || value === undefined || value === false) return;
        if (key === 'class') node.className = value;
        else if (key === 'html') node.innerHTML = value;
        else if (key === 'text') node.textContent = value;
        else if (key.slice(0, 2) === 'on' && typeof value === 'function') node.addEventListener(key.slice(2), value);
        else if (key === 'style' && typeof value === 'object') Object.assign(node.style, value);
        else node.setAttribute(key, value === true ? '' : value);
      });
    }
    (children || []).forEach(function (child) {
      if (child === null || child === undefined || child === false) return;
      node.appendChild(typeof child === 'string' ? document.createTextNode(child) : child);
    });
    return node;
  }

  function esc(text) {
    return String(text === undefined || text === null ? '' : text)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function uid(prefix) {
    return (prefix || 'n') + '-' + Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 7);
  }

  function qs(sel, root) { return (root || document).querySelector(sel); }
  function qsa(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }

  function debounce(fn, ms) {
    var timer = null;
    return function () {
      var args = arguments;
      clearTimeout(timer);
      timer = setTimeout(function () { fn.apply(null, args); }, ms);
    };
  }

  function relTime(iso) {
    if (!iso) return '';
    var diff = (Date.now() - new Date(iso).getTime()) / 1000;
    if (diff < 60) return 'just now';
    if (diff < 3600) return Math.floor(diff / 60) + 'm ago';
    if (diff < 86400) return Math.floor(diff / 3600) + 'h ago';
    return new Date(iso).toLocaleDateString();
  }

  // ------------------------------------------------------------- markdown

  function inlineMd(text) {
    var out = esc(text);
    out = out.replace(/`([^`]+)`/g, function (_, code) { return '<code>' + code + '</code>'; });
    out = out.replace(/\*\*([^*]+)\*\*/g, '<strong>$1</strong>');
    out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, '$1<em>$2</em>');
    out = out.replace(/\[([^\]]+)\]\(([^)\s]+)\)/g, function (_, label, href) {
      if (!/^(https?:|mailto:|#)/.test(href)) return label;
      return '<a href="' + href + '" target="_blank" rel="noopener">' + label + '</a>';
    });
    return out;
  }

  function markdown(text) {
    if (!text) return '';
    var lines = String(text).replace(/\r\n/g, '\n').split('\n');
    var out = [];
    var listType = null;
    var para = [];
    var fence = null;
    var fenceLines = [];

    function flushPara() {
      if (para.length) { out.push('<p>' + inlineMd(para.join(' ')) + '</p>'); para = []; }
    }
    function flushList() {
      if (listType) { out.push('</' + listType + '>'); listType = null; }
    }

    for (var i = 0; i < lines.length; i += 1) {
      var line = lines[i];
      var fenceMatch = line.match(/^```(\w*)\s*$/);
      if (fence !== null) {
        if (fenceMatch) {
          out.push('<pre><code class="lang-' + esc(fence) + '">' + highlight(fenceLines.join('\n'), fence) + '</code></pre>');
          fence = null; fenceLines = [];
        } else fenceLines.push(line);
        continue;
      }
      if (fenceMatch) { flushPara(); flushList(); fence = fenceMatch[1] || 'text'; continue; }
      if (/^\s*$/.test(line)) { flushPara(); flushList(); continue; }
      var heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        flushPara(); flushList();
        var level = Math.min(4, heading[1].length + 1);
        out.push('<h' + level + '>' + inlineMd(heading[2]) + '</h' + level + '>');
        continue;
      }
      if (/^\s*(---|\*\*\*)\s*$/.test(line)) { flushPara(); flushList(); out.push('<hr>'); continue; }
      if (/^\s*>\s?/.test(line)) {
        flushPara(); flushList();
        out.push('<blockquote>' + inlineMd(line.replace(/^\s*>\s?/, '')) + '</blockquote>');
        continue;
      }
      var bullet = line.match(/^\s*[-*+]\s+(.*)$/);
      var ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
      if (bullet || ordered) {
        flushPara();
        var want = bullet ? 'ul' : 'ol';
        if (listType !== want) { flushList(); out.push('<' + want + '>'); listType = want; }
        out.push('<li>' + inlineMd((bullet || ordered)[1]) + '</li>');
        continue;
      }
      para.push(line.trim());
    }
    if (fence !== null) out.push('<pre><code>' + esc(fenceLines.join('\n')) + '</code></pre>');
    flushPara(); flushList();
    return out.join('\n');
  }

  // ---------------------------------------------------------- highlighting

  var C_KEYWORDS = 'abstract as async await break case catch class const constructor continue debugger default delete do else enum export extends false finally for from function get if implements import in instanceof interface let new null of override package private protected public readonly return satisfies set static super switch this throw true try type typeof undefined var void while with yield';
  var FAMILIES = {
    javascript: { style: 'c', keywords: C_KEYWORDS },
    typescript: { style: 'c', keywords: C_KEYWORDS + ' declare namespace keyof infer asserts unknown never any string number boolean' },
    java: { style: 'c', keywords: 'abstract assert boolean break byte case catch char class const continue default do double else enum extends final finally float for goto if implements import instanceof int interface long native new package private protected public return short static strictfp super switch synchronized this throw throws transient try void volatile while var record true false null' },
    csharp: { style: 'c', keywords: 'abstract as async await base bool break byte case catch char checked class const continue decimal default delegate do double else enum event explicit extern false finally fixed float for foreach goto if implicit in int interface internal is lock long namespace new null object operator out override params private protected public readonly ref return sbyte sealed short sizeof stackalloc static string struct switch this throw true try typeof uint ulong unchecked unsafe ushort using var virtual void volatile while yield' },
    go: { style: 'c', keywords: 'break case chan const continue default defer else fallthrough for func go goto if import interface map package range return select struct switch type var nil true false error string int int64 float64 bool byte rune make new len cap append' },
    rust: { style: 'c', keywords: 'as async await break const continue crate dyn else enum extern false fn for if impl in let loop match mod move mut pub ref return self Self static struct super trait true type unsafe use where while Some None Ok Err Option Result String Vec' },
    c: { style: 'c', keywords: 'auto break case char const continue default do double else enum extern float for goto if inline int long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while NULL true false' },
    cpp: { style: 'c', keywords: 'alignas auto bool break case catch char class const constexpr continue decltype default delete do double else enum explicit export extern false float for friend goto if inline int long mutable namespace new noexcept nullptr operator private protected public return short signed sizeof static struct switch template this throw true try typedef typename union unsigned using virtual void volatile while' },
    swift: { style: 'c', keywords: 'associatedtype class deinit enum extension fileprivate func import init inout internal let open operator private protocol public rethrows static struct subscript typealias var break case continue default defer do else fallthrough for guard if in repeat return switch where while as catch false is nil self super throw throws true try' },
    kotlin: { style: 'c', keywords: 'as break by catch class continue do else false for fun if in interface is null object package return super this throw true try typealias val var when while suspend data sealed override private public internal' },
    scala: { style: 'c', keywords: 'abstract case catch class def do else extends false final finally for if implicit import lazy match new null object override package private protected return sealed super this throw trait try true type val var while with yield' },
    php: { style: 'c', keywords: 'abstract and array as break callable case catch class clone const continue declare default do echo else elseif empty enddeclare endfor endforeach endif endswitch endwhile enum extends final finally fn for foreach function global if implements include include_once instanceof insteadof interface isset list match namespace new or print private protected public readonly require require_once return static switch throw trait try unset use var while xor yield true false null' },
    python: { style: 'hash', keywords: 'and as assert async await break class continue def del elif else except False finally for from global if import in is lambda None nonlocal not or pass raise return True try while with yield self match case' },
    ruby: { style: 'hash', keywords: 'alias and begin break case class def defined do else elsif end ensure false for if in module next nil not or redo rescue retry return self super then true undef unless until when while yield require attr_accessor' },
    bash: { style: 'hash', keywords: 'if then else elif fi for while until do done case esac function return in local export set unset echo printf source shift read trap exit cd' },
    yaml: { style: 'hash', keywords: 'true false null yes no on off' },
    toml: { style: 'hash', keywords: 'true false' },
    elixir: { style: 'hash', keywords: 'def defp defmodule do end case cond if else unless fn when import alias require use receive after rescue try catch raise true false nil' },
    sql: { style: 'sql', keywords: 'select from where insert into values update set delete create table alter drop index join left right inner outer on group by order having limit offset union all as and or not null distinct primary key foreign references default constraint returning with case when then end' },
    json: { style: 'json', keywords: 'true false null' },
    css: { style: 'css', keywords: '' },
    html: { style: 'html', keywords: '' },
    markdown: { style: 'none', keywords: '' },
    graphql: { style: 'hash', keywords: 'query mutation subscription fragment on type input enum interface union schema scalar implements extend directive true false null' },
    text: { style: 'none', keywords: '' },
  };

  var regexCache = {};

  function buildRegex(lang) {
    if (regexCache[lang]) return regexCache[lang];
    var family = FAMILIES[lang] || FAMILIES.text;
    var parts = [];
    if (family.style === 'c') {
      parts.push('(?<com>\\/\\/[^\\n]*|\\/\\*[\\s\\S]*?(?:\\*\\/|$))');
      parts.push('(?<str>"(?:\\\\.|[^"\\\\])*"?|\'(?:\\\\.|[^\'\\\\])*\'?|`(?:\\\\.|[^`\\\\])*`?)');
    } else if (family.style === 'hash') {
      parts.push('(?<com>#[^\\n]*)');
      parts.push('(?<str>"""[\\s\\S]*?"""|\'\'\'[\\s\\S]*?\'\'\'|"(?:\\\\.|[^"\\\\])*"?|\'(?:\\\\.|[^\'\\\\])*\'?)');
    } else if (family.style === 'sql') {
      parts.push('(?<com>--[^\\n]*)');
      parts.push('(?<str>\'(?:\'\'|[^\'])*\'?)');
    } else if (family.style === 'json') {
      parts.push('(?<com>\\/\\/[^\\n]*)');
      parts.push('(?<str>"(?:\\\\.|[^"\\\\])*"?)');
    } else if (family.style === 'css') {
      parts.push('(?<com>\\/\\*[\\s\\S]*?(?:\\*\\/|$))');
      parts.push('(?<str>"(?:\\\\.|[^"\\\\])*"?|\'(?:\\\\.|[^\'\\\\])*\'?)');
      parts.push('(?<type>[.#][A-Za-z_-][\\w-]*|@[a-z-]+|:[a-z-]+)');
      parts.push('(?<fn>[a-z-]+(?=\\s*:))');
    } else if (family.style === 'html') {
      parts.push('(?<com><!--[\\s\\S]*?(?:-->|$))');
      parts.push('(?<str>"(?:\\\\.|[^"\\\\])*"?|\'(?:\\\\.|[^\'\\\\])*\'?)');
      parts.push('(?<type><\\/?[A-Za-z][\\w:-]*|\\/?>)');
      parts.push('(?<fn>[A-Za-z-]+(?==))');
    } else {
      parts.push('(?<com>\\u0000never\\u0000)');
      parts.push('(?<str>\\u0000never2\\u0000)');
    }
    if (family.keywords) {
      parts.push('(?<key>\\b(?:' + family.keywords.trim().split(/\s+/).join('|') + ')\\b)');
    }
    parts.push('(?<num>\\b(?:0[xXbBoO][0-9a-fA-F_]+|\\d[\\d_]*(?:\\.\\d+)?(?:[eE][+-]?\\d+)?)\\b)');
    if (family.style === 'c' || family.style === 'hash') {
      parts.push('(?<type2>\\b[A-Z][A-Za-z0-9_]*\\b)');
      parts.push('(?<fn2>\\b[A-Za-z_$][\\w$]*(?=\\s*\\())');
    }
    var re = new RegExp(parts.join('|'), 'g');
    regexCache[lang] = re;
    return re;
  }

  function highlight(code, lang) {
    var language = FAMILIES[lang] ? lang : 'text';
    if (language === 'text' || !code) return esc(code);
    var re;
    try { re = buildRegex(language); } catch (e) { return esc(code); }
    re.lastIndex = 0;
    var out = '';
    var last = 0;
    var match;
    var guard = 0;
    while ((match = re.exec(code)) !== null && guard < 5000) {
      guard += 1;
      if (match.index > last) out += esc(code.slice(last, match.index));
      var groups = match.groups || {};
      var cls = groups.com ? 'tok-com'
        : groups.str ? 'tok-str'
        : groups.key ? 'tok-key'
        : groups.num ? 'tok-num'
        : groups.fn || groups.fn2 ? 'tok-fn'
        : groups.type || groups.type2 ? 'tok-type'
        : 'tok-punct';
      out += '<span class="' + cls + '">' + esc(match[0]) + '</span>';
      last = match.index + match[0].length;
      if (match[0].length === 0) re.lastIndex += 1;
    }
    out += esc(code.slice(last));
    return out;
  }

  // ------------------------------------------------------------- state

  var state = {
    stepIndex: 0,
    visited: {},
    checked: {},
    notes: [],
    reviewer: '',
    theme: 'dark',
    spotlight: true,
    tab: 'flow',
    filter: 'all',
    search: '',
    selection: null,
    composerAt: null,
    railOpen: false,
    inspectorOpen: false,
    animateCode: true,
    dirty: false,
  };

  var stepById = {};
  (GUIDE.steps || []).forEach(function (step) { stepById[step.id] = step; });

  function currentStep() { return GUIDE.steps[state.stepIndex]; }

  function notesForStep(stepId) {
    return state.notes.filter(function (note) { return note.stepId === stepId; });
  }

  function noteKey(note) {
    return [note.stepId, note.side || 'new', note.line === null || note.line === undefined ? 'x' : note.line].join(':');
  }

  // ---------------------------------------------------------- persistence

  function feedbackDoc() {
    return {
      codeguideFeedback: '1',
      guideId: GUIDE.id,
      guideTitle: GUIDE.title,
      reviewer: state.reviewer || '',
      updatedAt: new Date().toISOString(),
      progress: {
        visited: Object.keys(state.visited),
        checked: Object.keys(state.checked),
        total: GUIDE.steps.length,
      },
      notes: state.notes,
    };
  }

  function loadLocal() {
    try {
      var raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) { return null; }
  }

  function applyFeedback(doc) {
    if (!doc) return;
    state.notes = Array.isArray(doc.notes) ? doc.notes : [];
    state.reviewer = doc.reviewer || state.reviewer;
    var progress = doc.progress || {};
    (progress.visited || []).forEach(function (id) { state.visited[id] = true; });
    (progress.checked || []).forEach(function (id) { state.checked[id] = true; });
  }

  var persist = debounce(function () {
    var doc = feedbackDoc();
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(doc)); } catch (e) { /* private mode */ }
    if (CONFIG.mode === 'server') {
      fetch('./api/feedback', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(doc),
      }).then(function (res) {
        if (!res.ok) throw new Error('save failed');
        setSaveState('saved');
      }).catch(function () { setSaveState('error'); });
    } else {
      setSaveState('local');
    }
  }, 350);

  function setSaveState(kind) {
    var pill = qs('#save-pill');
    if (!pill) return;
    if (kind === 'saved') { pill.textContent = 'saved to disk'; pill.className = 'pill live'; }
    else if (kind === 'local') { pill.textContent = 'saved in browser'; pill.className = 'pill local'; }
    else { pill.textContent = 'save failed'; pill.className = 'pill local'; }
  }

  function touch() {
    state.dirty = true;
    persist();
  }

  // ------------------------------------------------------------- toasts

  function toast(message, kind) {
    var wrap = qs('#toasts');
    var node = h('div', { class: 'toast' + (kind === 'error' ? ' error' : ''), text: message });
    wrap.appendChild(node);
    setTimeout(function () {
      node.style.transition = 'opacity .25s';
      node.style.opacity = '0';
      setTimeout(function () { node.remove(); }, 260);
    }, 2600);
  }

  // ---------------------------------------------------------- rail render

  function renderRail() {
    var rail = qs('#rail');
    rail.innerHTML = '';
    rail.appendChild(h('div', { class: 'rail-search' }, [
      h('input', {
        id: 'search-input',
        type: 'search',
        placeholder: 'Filter steps...',
        value: state.search,
        oninput: function (event) { state.search = event.target.value; renderRail(); },
      }),
    ]));

    var term = state.search.trim().toLowerCase();
    var chapters = GUIDE.chapters && GUIDE.chapters.length ? GUIDE.chapters : null;
    var groups = [];
    if (chapters) {
      chapters.forEach(function (chapter) {
        groups.push({ title: chapter.title, steps: GUIDE.steps.filter(function (s) { return s.chapter === chapter.id; }) });
      });
      var orphans = GUIDE.steps.filter(function (s) { return !s.chapter; });
      if (orphans.length) groups.push({ title: 'Other', steps: orphans });
    } else {
      groups.push({ title: 'Steps', steps: GUIDE.steps });
    }

    groups.forEach(function (group) {
      var steps = group.steps.filter(function (step) {
        if (!term) return true;
        return (step.title + ' ' + (step.file || '') + ' ' + step.narrative).toLowerCase().indexOf(term) !== -1;
      });
      if (!steps.length) return;
      rail.appendChild(h('div', { class: 'chapter-title', text: group.title }));
      steps.forEach(function (step) {
        var count = notesForStep(step.id).filter(function (n) { return !n.resolved; }).length;
        var classes = ['step-link'];
        if (step.index === state.stepIndex) classes.push('active');
        if (state.visited[step.id]) classes.push('visited');
        rail.appendChild(h('button', {
          class: classes.join(' '),
          'data-step': step.id,
          onclick: function () { goTo(step.index); state.railOpen = false; syncShell(); },
        }, [
          h('span', { class: 'step-num', text: String(step.index + 1).padStart(2, '0') }),
          h('span', { class: 'step-link-text' }, [
            h('span', { class: 'step-link-title', text: step.title }),
            step.file ? h('span', { class: 'step-link-file', text: step.file }) : null,
          ]),
          count ? h('span', { class: 'step-badge has-notes', text: String(count) }) : null,
        ]));
      });
    });
  }

  // --------------------------------------------------------- stage render

  function lineNumberOf(line, side) {
    return side === 'old' ? line.oldNumber : line.newNumber;
  }

  function buildCodeCard(step) {
    var code = step.code || { mode: 'none' };
    if (code.mode === 'none') return null;

    var focusSet = {};
    (step.focus || []).forEach(function (marker) {
      var end = marker.endLine || marker.line;
      for (var n = marker.line; n <= end; n += 1) focusSet[(marker.side || 'new') + ':' + n] = marker;
    });
    var calloutMap = {};
    (step.callouts || []).forEach(function (marker) {
      calloutMap[(marker.side || 'new') + ':' + marker.line] = marker;
    });

    var totalLines = 0;
    if (code.mode === 'diff') {
      (code.hunks || []).forEach(function (hunk) { totalLines += (hunk.lines || []).length; });
    } else if (code.mode === 'snippet') {
      totalLines = (code.lines || []).length;
    }
    // Dimming most of a card hurts more than it helps, so spotlight only when
    // the focused lines are genuinely a small part of what is on screen.
    var focusCount = Object.keys(focusSet).length;
    var spotlight = state.spotlight && focusCount > 0 && focusCount < totalLines * 0.6;

    var stats = { add: 0, del: 0 };
    var card = h('div', { class: 'code-card' + (spotlight ? ' spotlight' : ''), id: 'code-card' });
    var body = h('div', { class: 'code-lines' + (state.animateCode ? ' animate' : ''), id: 'code-lines' });
    var counter = 0;

    function appendLine(line, hunkIndex) {
      var side = line.type === 'del' ? 'old' : 'new';
      var number = lineNumberOf(line, side);
      var key = side + ':' + number;
      var focus = focusSet[key];
      var lineNotes = notesForStep(step.id).filter(function (note) {
        return note.line === number && (note.side || 'new') === side;
      });
      var classes = ['line', line.type];
      if (focus) classes.push('focus');
      if (lineNotes.length) {
        classes.push('has-notes');
        classes.push('note-' + (lineNotes[0].type || 'note'));
      }
      if (line.type === 'add') stats.add += 1;
      if (line.type === 'del') stats.del += 1;

      var row = h('div', {
        class: classes.join(' '),
        style: { '--i': String(counter) },
        'data-line': number === undefined || number === null ? '' : String(number),
        'data-side': side,
        'data-hunk': String(hunkIndex),
      }, [
        h('span', {
          class: 'ln old',
          text: line.oldNumber === undefined ? '' : String(line.oldNumber),
          onclick: function (event) { onLineClick(event, step, line, side, number); },
        }),
        h('span', {
          class: 'ln new',
          text: line.newNumber === undefined ? '' : String(line.newNumber),
          onclick: function (event) { onLineClick(event, step, line, side, number); },
        }),
        h('span', { class: 'marker', text: line.type === 'add' ? '+' : line.type === 'del' ? '-' : ' ' }),
        h('span', { class: 'code', html: highlight(line.content, code.language || 'text') }),
        h('span', { class: 'line-actions' }, [
          h('button', {
            class: 'line-add-note',
            title: 'Comment on this line (c)',
            onclick: function (event) { event.stopPropagation(); openComposer(step, side, number, line.content); },
          }, ['+']),
        ]),
      ]);
      counter += 1;
      body.appendChild(row);

      // A focus range spans several lines; its note belongs after the last one.
      if (focus && focus.body && number === (focus.endLine || focus.line)) {
        body.appendChild(h('div', { class: 'focus-note' }, [
          focus.title ? h('b', { text: focus.title }) : null,
          h('span', { html: inlineMd(focus.body) }),
        ]));
      }
      var callout = calloutMap[key];
      if (callout && callout.body) {
        body.appendChild(h('div', { class: 'focus-note' }, [
          h('b', { text: callout.title || 'Note' }),
          h('span', { html: inlineMd(callout.body) }),
        ]));
      }
      lineNotes.forEach(function (note) {
        body.appendChild(renderNoteThread(note));
      });
      if (state.composerAt && state.composerAt.stepId === step.id
        && state.composerAt.side === side && state.composerAt.line === number) {
        body.appendChild(renderComposer(step, side, number, line.content));
      }
    }

    if (code.mode === 'diff') {
      (code.hunks || []).forEach(function (hunk, hunkIndex) {
        body.appendChild(h('div', { class: 'hunk-head', text: '@@ ' + (hunk.header || ('lines ' + hunk.newStart)) }));
        (hunk.lines || []).forEach(function (line) { appendLine(line, hunkIndex); });
      });
    } else if (code.mode === 'snippet') {
      (code.lines || []).forEach(function (line) { appendLine(line, 0); });
    }

    card.appendChild(h('div', { class: 'code-head' }, [
      h('span', { class: 'status-tag ' + (code.status || 'modified'), text: code.status || (code.mode === 'snippet' ? 'context' : 'modified') }),
      h('span', { class: 'code-file', html: fileLabel(code.file || step.file || '') }),
      stats.add ? h('span', { class: 'stat-add', text: '+' + stats.add }) : null,
      stats.del ? h('span', { class: 'stat-del', text: '-' + stats.del }) : null,
      focusCount ? h('button', {
        class: 'btn ghost icon',
        title: 'Toggle spotlight (s)',
        onclick: function () { state.spotlight = !state.spotlight; renderStage(); },
      }, ['focus']) : null,
    ]));
    card.appendChild(body);
    return card;
  }

  function fileLabel(file) {
    if (!file) return '';
    var parts = String(file).split('/');
    var name = parts.pop();
    return esc(parts.length ? parts.join('/') + '/' : '') + '<b>' + esc(name) + '</b>';
  }

  function renderStage() {
    var step = currentStep();
    var stage = qs('#stage');
    var inner = h('div', { class: 'stage-inner' });

    var chapter = (GUIDE.chapters || []).filter(function (c) { return c.id === step.chapter; })[0];
    inner.appendChild(h('div', { class: 'step-eyebrow' }, [
      h('span', { class: 'kind-chip', 'data-kind': step.kind, text: step.kind }),
      chapter ? h('span', { text: chapter.title }) : null,
      h('span', { text: 'Step ' + (step.index + 1) + ' of ' + GUIDE.steps.length }),
      step.file ? h('span', { class: 'frame-loc', text: step.file }) : null,
    ]));
    inner.appendChild(h('h2', { class: 'step-title', text: step.title }));
    if (step.narrative) inner.appendChild(h('div', { class: 'prose', html: markdown(step.narrative) }));
    if (step.takeaway) {
      inner.appendChild(h('div', { class: 'takeaway' }, [
        h('strong', { text: 'Takeaway' }),
        h('span', { html: inlineMd(step.takeaway) }),
      ]));
    }
    var card = buildCodeCard(step);
    if (card) inner.appendChild(card);

    var flow = (GUIDE.flows || []).filter(function (f) {
      return f.id === step.flow || (f.frames || []).some(function (frame) { return frame.step === step.id; });
    })[0];
    if (flow) {
      inner.appendChild(h('div', { class: 'prose' }, [
        h('p', { class: 'frame-detail', html: 'Runtime path: <b>' + esc(flow.title) + '</b> — see the Flow panel, or press <kbd>f</kbd> to replay it.' }),
      ]));
    }

    stage.innerHTML = '';
    stage.appendChild(inner);
    stage.scrollTop = 0;

    var lines = qs('#code-lines');
    if (lines && lines.classList.contains('animate')) {
      var count = lines.querySelectorAll('.line').length;
      setTimeout(function () { lines.classList.remove('animate'); }, count * 14 + 1100);
    }
    state.animateCode = false;
  }

  // ---------------------------------------------------------- notes UI

  var TYPES = [
    { id: 'question', label: 'Question' },
    { id: 'change', label: 'Change this' },
    { id: 'note', label: 'Note' },
    { id: 'praise', label: 'Praise' },
  ];

  function renderNoteThread(note) {
    return h('div', { class: 'line-thread' }, [renderNoteCard(note, false)]);
  }

  function renderNoteCard(note, compact) {
    return h('div', { class: 'note-card' + (note.resolved ? ' resolved' : ''), 'data-type': note.type }, [
      h('div', { class: 'note-head' }, [
        h('span', { class: 'note-type', text: (TYPES.filter(function (t) { return t.id === note.type; })[0] || { label: note.type }).label }),
        h('span', { text: note.author || 'reviewer' }),
        h('span', { text: relTime(note.createdAt) }),
        compact ? h('span', { class: 'note-loc', text: (note.file || '') + (note.line ? ':' + note.line : '') }) : null,
        h('span', { class: 'note-actions' }, [
          h('button', {
            title: note.resolved ? 'Reopen' : 'Mark resolved',
            text: note.resolved ? 'reopen' : 'resolve',
            onclick: function (event) {
              event.stopPropagation();
              note.resolved = !note.resolved;
              touch(); renderAll();
            },
          }),
          h('button', {
            title: 'Delete',
            text: 'delete',
            onclick: function (event) {
              event.stopPropagation();
              state.notes = state.notes.filter(function (n) { return n.id !== note.id; });
              touch(); renderAll();
            },
          }),
        ]),
      ]),
      note.snippet ? h('div', { class: 'note-snippet', text: note.snippet }) : null,
      h('div', { class: 'note-body', text: note.body }),
    ]);
  }

  function renderComposer(step, side, line, snippet) {
    var textarea = h('textarea', {
      placeholder: 'Ask a question, or describe the change you want...',
      oninput: function (event) { state.composerAt.body = event.target.value; },
      onkeydown: function (event) {
        if (event.key === 'Escape') { event.stopPropagation(); closeComposer(); }
        if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); submit(); }
      },
    });
    textarea.value = state.composerAt.body || '';

    function submit() {
      var body = textarea.value.trim();
      if (!body) { toast('Write something first', 'error'); return; }
      var note = {
        id: uid('note'),
        type: state.composerAt.type || 'question',
        stepId: step.id,
        stepTitle: step.title,
        file: (step.code && step.code.file) || step.file || null,
        side: side,
        line: line === undefined ? null : line,
        snippet: snippet ? String(snippet).slice(0, 240) : null,
        body: body,
        author: state.reviewer || 'reviewer',
        createdAt: new Date().toISOString(),
        resolved: false,
      };
      state.notes.push(note);
      state.composerAt = null;
      touch();
      renderAll();
      toast(note.type === 'change' ? 'Marked for change' : 'Comment added');
    }

    var typeRow = h('div', { class: 'composer-types' }, TYPES.map(function (type) {
      return h('button', {
        class: 'type-btn',
        'data-type': type.id,
        'aria-pressed': String((state.composerAt.type || 'question') === type.id),
        text: type.label,
        onclick: function () { state.composerAt.type = type.id; state.composerAt.body = textarea.value; renderStage(); focusComposer(); },
      });
    }));

    return h('div', { class: 'line-thread', id: 'composer' }, [
      h('div', { class: 'composer' }, [
        typeRow,
        textarea,
        h('div', { class: 'composer-actions' }, [
          h('button', { class: 'btn primary', text: 'Add comment', onclick: submit }),
          h('button', { class: 'btn ghost', text: 'Cancel', onclick: closeComposer }),
          h('span', { class: 'composer-hint', text: (line ? 'line ' + line : 'step comment') + ' — Cmd/Ctrl+Enter to save' }),
        ]),
      ]),
    ]);
  }

  function focusComposer() {
    var composer = qs('#composer textarea');
    if (composer) {
      composer.focus();
      composer.setSelectionRange(composer.value.length, composer.value.length);
    }
  }

  function openComposer(step, side, line, snippet) {
    state.composerAt = { stepId: step.id, side: side, line: line, type: state.composerAt ? state.composerAt.type : 'question', body: '', snippet: snippet };
    renderStage();
    focusComposer();
    var composer = qs('#composer');
    if (composer) composer.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function closeComposer() {
    state.composerAt = null;
    renderStage();
  }

  function onLineClick(event, step, line, side, number) {
    event.stopPropagation();
    openComposer(step, side, number, line.content);
  }

  // ------------------------------------------------------- inspector

  function renderInspector() {
    var openNotes = state.notes.filter(function (n) { return !n.resolved; });
    var tabs = qs('#tabs');
    tabs.innerHTML = '';
    [
      { id: 'flow', label: 'Flow' },
      { id: 'notes', label: 'Notes', count: openNotes.length },
      { id: 'overview', label: 'Overview' },
    ].forEach(function (tab) {
      tabs.appendChild(h('button', {
        class: 'tab' + (state.tab === tab.id ? ' active' : ''),
        onclick: function () { state.tab = tab.id; renderInspector(); },
      }, [
        document.createTextNode(tab.label),
        tab.count ? h('span', { class: 'count', text: String(tab.count) }) : null,
      ]));
    });

    var panels = qs('#tab-panels');
    panels.innerHTML = '';
    if (state.tab === 'flow') panels.appendChild(renderFlowPanel());
    else if (state.tab === 'notes') panels.appendChild(renderNotesPanel());
    else panels.appendChild(renderOverviewPanel());
  }

  function renderFlowPanel() {
    var panel = h('div', { class: 'panel active' });
    var flows = GUIDE.flows || [];
    if (!flows.length) {
      panel.appendChild(h('div', { class: 'empty', text: 'This guide has no runtime flows. Flows show the call path through the changed code.' }));
      return panel;
    }
    var step = currentStep();
    flows.forEach(function (flow) {
      var card = h('div', { class: 'flow-card' });
      card.appendChild(h('div', { class: 'flow-name' }, [
        document.createTextNode(flow.title),
        h('button', {
          class: 'btn ghost icon',
          title: 'Replay this flow (f)',
          style: { float: 'right' },
          onclick: function () { playFlow(flow.id); },
        }, ['play']),
      ]));
      if (flow.trigger) card.appendChild(h('div', { class: 'frame-loc', text: flow.trigger }));
      if (flow.summary) card.appendChild(h('div', { class: 'flow-summary', text: flow.summary }));
      var frames = h('div', { class: 'frames', 'data-flow': flow.id });
      (flow.frames || []).forEach(function (frame, i) {
        frames.appendChild(h('button', {
          class: 'frame' + (frame.step === step.id ? ' current' : ''),
          'data-kind': frame.kind,
          style: { '--i': String(i) },
          onclick: function () {
            if (frame.step && stepById[frame.step]) {
              goTo(stepById[frame.step].index);
              if (frame.line) setTimeout(function () { flashLine(frame.line); }, 380);
            }
          },
        }, [
          h('span', { class: 'frame-kind', text: frame.kind }),
          h('div', { class: 'frame-label', text: frame.symbol ? frame.symbol : frame.label }),
          frame.file ? h('div', { class: 'frame-loc', text: frame.file + (frame.line ? ':' + frame.line : '') }) : null,
          frame.detail ? h('div', { class: 'frame-detail', text: frame.detail }) : null,
        ]));
      });
      card.appendChild(frames);
      panel.appendChild(card);
    });
    return panel;
  }

  function playFlow(flowId) {
    var flows = GUIDE.flows || [];
    var flow = flowId ? flows.filter(function (f) { return f.id === flowId; })[0] : null;
    if (!flow) {
      var step = currentStep();
      flow = flows.filter(function (f) {
        return f.id === step.flow || (f.frames || []).some(function (fr) { return fr.step === step.id; });
      })[0] || flows[0];
    }
    if (!flow) { toast('No flow to replay'); return; }
    state.tab = 'flow';
    if (window.matchMedia('(max-width: 1180px)').matches) { state.inspectorOpen = true; syncShell(); }
    renderInspector();
    var container = qs('.frames[data-flow="' + flow.id + '"]');
    if (!container) return;
    container.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    var frames = qsa('.frame', container);
    container.classList.remove('playing');
    container.style.setProperty('--travel', (frames.length * 0.16 + 0.5) + 's');
    void container.offsetWidth;
    container.classList.add('playing');
    frames.forEach(function (frame) {
      frame.classList.remove('reveal');
      void frame.offsetWidth;
      frame.classList.add('reveal');
    });
  }

  function flashLine(line) {
    var row = qs('.line[data-line="' + line + '"]');
    if (!row) return;
    row.classList.remove('flash');
    void row.offsetWidth;
    row.classList.add('flash');
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }

  function renderNotesPanel() {
    var panel = h('div', { class: 'panel active' });
    panel.appendChild(h('div', { class: 'filters' }, ['all'].concat(TYPES.map(function (t) { return t.id; })).map(function (id) {
      return h('button', {
        class: 'type-btn',
        'data-type': id,
        'aria-pressed': String(state.filter === id),
        text: id === 'all' ? 'All' : (TYPES.filter(function (t) { return t.id === id; })[0].label),
        onclick: function () { state.filter = id; renderInspector(); },
      });
    })));
    var list = state.notes.filter(function (note) { return state.filter === 'all' || note.type === state.filter; });
    if (!list.length) {
      panel.appendChild(h('div', { class: 'empty', text: 'No comments yet. Click a line number in the diff, or press c, to ask a question or mark code you want changed.' }));
      return panel;
    }
    var wrap = h('div', { class: 'note-list' });
    list.slice().reverse().forEach(function (note) {
      var card = renderNoteCard(note, true);
      card.addEventListener('click', function () {
        var step = stepById[note.stepId];
        if (!step) return;
        goTo(step.index);
        if (note.line) setTimeout(function () { flashLine(note.line); }, 380);
      });
      wrap.appendChild(card);
    });
    panel.appendChild(wrap);
    return panel;
  }

  function renderOverviewPanel() {
    var panel = h('div', { class: 'panel active' });
    var stats = GUIDE.stats || {};
    panel.appendChild(h('div', { class: 'stat-grid' }, [
      h('div', { class: 'stat' }, [h('div', { class: 'v', text: String(stats.steps || GUIDE.steps.length) }), h('div', { class: 'k', text: 'steps' })]),
      h('div', { class: 'stat' }, [h('div', { class: 'v', text: String(stats.files || 0) }), h('div', { class: 'k', text: 'files' })]),
      h('div', { class: 'stat' }, [h('div', { class: 'v', style: { color: 'var(--add)' }, text: '+' + (stats.additions || 0) }), h('div', { class: 'k', text: 'added' })]),
      h('div', { class: 'stat' }, [h('div', { class: 'v', style: { color: 'var(--del)' }, text: '-' + (stats.deletions || 0) }), h('div', { class: 'k', text: 'removed' })]),
    ]));
    if (GUIDE.summary) {
      panel.appendChild(h('div', { class: 'panel-title', text: 'Summary' }));
      panel.appendChild(h('div', { class: 'prose', html: markdown(GUIDE.summary) }));
    }
    if (GUIDE.checklist && GUIDE.checklist.length) {
      panel.appendChild(h('div', { class: 'panel-title', text: 'Review checklist' }));
      var list = h('ul', { class: 'checklist' });
      GUIDE.checklist.forEach(function (item, i) {
        var key = 'check-' + i;
        var box = h('input', {
          type: 'checkbox',
          checked: Boolean(state.checked[key]),
          onchange: function (event) {
            if (event.target.checked) state.checked[key] = true; else delete state.checked[key];
            touch();
          },
        });
        list.appendChild(h('li', {}, [
          box,
          h('span', {}, [
            h('span', { html: inlineMd(item.text) }),
            item.step && stepById[item.step] ? h('button', {
              class: 'btn ghost icon',
              text: 'go',
              onclick: function () { goTo(stepById[item.step].index); },
            }) : null,
          ]),
        ]));
      });
      panel.appendChild(list);
    }
    var repo = GUIDE.repo || {};
    if (repo.name || repo.branch) {
      panel.appendChild(h('div', { class: 'panel-title', text: 'Source' }));
      panel.appendChild(h('div', { class: 'frame-loc', text: [repo.name, repo.branch, repo.base ? 'base ' + repo.base : null].filter(Boolean).join(' · ') }));
    }
    return panel;
  }

  // ------------------------------------------------------------ chrome

  function renderChrome() {
    var progress = Object.keys(state.visited).length;
    var pct = Math.round((progress / GUIDE.steps.length) * 100);
    qs('#progress-fill').style.width = pct + '%';
    qs('#progress-label').textContent = progress + '/' + GUIDE.steps.length;
    qs('#prev-btn').disabled = state.stepIndex === 0;
    var nextBtn = qs('#next-btn');
    nextBtn.textContent = state.stepIndex === GUIDE.steps.length - 1 ? 'Finish review' : 'Next step';
    var openCount = state.notes.filter(function (n) { return !n.resolved; }).length;
    qs('#finish-btn').textContent = openCount ? 'Send ' + openCount + ' back' : 'Send feedback';
  }

  function syncShell() {
    var app = qs('#app');
    app.classList.toggle('rail-open', state.railOpen);
    app.classList.toggle('inspector-open', state.inspectorOpen);
  }

  function renderAll() {
    renderRail();
    renderStage();
    renderInspector();
    renderChrome();
  }

  function goTo(index, direction) {
    if (index < 0 || index >= GUIDE.steps.length) return;
    var dir = direction || (index > state.stepIndex ? 'next' : 'prev');
    state.stepIndex = index;
    state.visited[GUIDE.steps[index].id] = true;
    state.composerAt = null;
    state.animateCode = true;
    var stage = qs('#stage');
    stage.classList.remove('enter-next', 'enter-prev');
    void stage.offsetWidth;
    stage.classList.add(dir === 'prev' ? 'enter-prev' : 'enter-next');
    renderAll();
    persist();
    if (location.hash !== '#' + GUIDE.steps[index].id) {
      history.replaceState(null, '', '#' + GUIDE.steps[index].id);
    }
  }

  function next() {
    if (state.stepIndex === GUIDE.steps.length - 1) { openFinish(); return; }
    goTo(state.stepIndex + 1, 'next');
  }
  function prev() { goTo(state.stepIndex - 1, 'prev'); }

  // ------------------------------------------------------------- export

  function feedbackMarkdown() {
    var doc = feedbackDoc();
    var lines = [];
    lines.push('# codeguide feedback: ' + GUIDE.title);
    lines.push('');
    lines.push('- guide: `' + GUIDE.id + '`');
    if (doc.reviewer) lines.push('- reviewer: ' + doc.reviewer);
    lines.push('- reviewed: ' + doc.progress.visited.length + '/' + doc.progress.total + ' steps');
    lines.push('- comments: ' + doc.notes.length + ' (' + doc.notes.filter(function (n) { return !n.resolved; }).length + ' open)');
    lines.push('');
    var order = ['change', 'question', 'note', 'praise'];
    order.forEach(function (type) {
      var items = doc.notes.filter(function (n) { return n.type === type; });
      if (!items.length) return;
      var heading = { change: 'Change requests', question: 'Questions', note: 'Notes', praise: 'Praise' }[type];
      lines.push('## ' + heading + ' (' + items.length + ')');
      lines.push('');
      items.forEach(function (note, i) {
        var loc = (note.file || 'guide') + (note.line ? ':' + note.line : '');
        lines.push((i + 1) + '. **' + loc + '** — step "' + (note.stepTitle || note.stepId) + '"' + (note.resolved ? ' _(resolved)_' : ''));
        if (note.snippet) lines.push('   > `' + String(note.snippet).trim().slice(0, 160) + '`');
        String(note.body).split('\n').forEach(function (bodyLine) { lines.push('   ' + bodyLine); });
        lines.push('');
      });
    });
    if (!doc.notes.length) lines.push('_No comments were left._');
    return lines.join('\n');
  }

  function download(filename, text, type) {
    var blob = new Blob([text], { type: type || 'application/json' });
    var url = URL.createObjectURL(blob);
    var anchor = h('a', { href: url, download: filename });
    document.body.appendChild(anchor);
    anchor.click();
    anchor.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1000);
  }

  function copy(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text).then(function () { toast('Copied to clipboard'); })
        .catch(function () { toast('Copy blocked by the browser', 'error'); });
    }
    toast('Clipboard unavailable', 'error');
    return Promise.resolve();
  }

  // ------------------------------------------------------------- modals

  function modal(title, subtitle, contentNodes, actionNodes) {
    var backdrop = h('div', { class: 'modal-backdrop', id: 'modal' });
    var box = h('div', { class: 'modal' }, [
      h('h2', { text: title }),
      subtitle ? h('div', { class: 'sub', text: subtitle }) : null,
    ].concat(contentNodes || []).concat([
      h('div', { class: 'modal-actions' }, (actionNodes || []).concat([
        h('button', { class: 'btn ghost', text: 'Close', onclick: closeModal }),
      ])),
    ]));
    backdrop.appendChild(box);
    backdrop.addEventListener('click', function (event) { if (event.target === backdrop) closeModal(); });
    document.body.appendChild(backdrop);
    return backdrop;
  }

  function closeModal() {
    var node = qs('#modal');
    if (node) node.remove();
  }

  function openFinish() {
    var md = feedbackMarkdown();
    var doc = feedbackDoc();
    var textarea = h('textarea', { readonly: true });
    textarea.value = md;
    var actions = [
      h('button', { class: 'btn', text: 'Copy markdown', onclick: function () { copy(md); } }),
      h('button', {
        class: 'btn',
        text: 'Download JSON',
        onclick: function () { download(GUIDE.id + '.feedback.json', JSON.stringify(doc, null, 2)); },
      }),
    ];
    if (CONFIG.mode === 'server') {
      actions.unshift(h('button', {
        class: 'btn primary',
        text: 'Send to the agent',
        onclick: function (event) {
          var button = event.currentTarget;
          button.disabled = true;
          button.textContent = 'Sending...';
          fetch('./api/finish', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ feedback: doc, markdown: md }),
          }).then(function (res) {
            if (!res.ok) throw new Error('send failed');
            closeModal();
            toast('Sent — the terminal has your feedback');
            state.dirty = false;
          }).catch(function () {
            button.disabled = false;
            button.textContent = 'Send to the agent';
            toast('Could not reach the codeguide server', 'error');
          });
        },
      }));
    }
    modal(
      'Review summary',
      CONFIG.mode === 'server'
        ? 'Send this back to the terminal session that opened the guide, or copy it anywhere.'
        : 'This guide is running from a file, so hand the feedback over yourself: download the JSON (drop it next to the guide) or copy the markdown.',
      [
        h('div', { class: 'stat-grid' }, [
          h('div', { class: 'stat' }, [h('div', { class: 'v', text: String(doc.notes.filter(function (n) { return n.type === 'change'; }).length) }), h('div', { class: 'k', text: 'change requests' })]),
          h('div', { class: 'stat' }, [h('div', { class: 'v', text: String(doc.notes.filter(function (n) { return n.type === 'question'; }).length) }), h('div', { class: 'k', text: 'questions' })]),
        ]),
        textarea,
      ],
      actions
    );
  }

  function openShortcuts() {
    var rows = [
      ['j / →', 'Next step'],
      ['k / ←', 'Previous step'],
      ['c', 'Comment on the focused line'],
      ['f', 'Replay the runtime flow'],
      ['s', 'Toggle spotlight on focused lines'],
      ['n', 'Toggle the notes panel'],
      ['t', 'Toggle theme'],
      ['/', 'Search steps'],
      ['e', 'Open the review summary'],
      ['?', 'This help'],
    ];
    var grid = h('div', { class: 'kbd-grid' });
    rows.forEach(function (row) {
      grid.appendChild(h('kbd', { text: row[0] }));
      grid.appendChild(h('span', { text: row[1] }));
    });
    modal('Keyboard shortcuts', null, [grid], []);
  }

  function openReviewerPrompt() {
    var input = h('input', { type: 'text', placeholder: 'Your name', value: state.reviewer });
    modal('Who is reviewing?', 'Your name is attached to every comment you leave.', [input], [
      h('button', {
        class: 'btn primary',
        text: 'Save',
        onclick: function () {
          state.reviewer = input.value.trim();
          qs('#reviewer-btn').textContent = state.reviewer || 'set name';
          touch();
          closeModal();
        },
      }),
    ]);
    setTimeout(function () { input.focus(); }, 30);
  }

  // ------------------------------------------------------------ keyboard

  function onKey(event) {
    var tag = (event.target.tagName || '').toLowerCase();
    var typing = tag === 'input' || tag === 'textarea' || event.target.isContentEditable;
    if (event.key === 'Escape') {
      if (qs('#modal')) { closeModal(); return; }
      if (state.composerAt) { closeComposer(); return; }
      if (typing) { event.target.blur(); return; }
    }
    if (typing) return;
    if (event.metaKey || event.ctrlKey || event.altKey) return;

    switch (event.key) {
      case 'j': case 'ArrowRight': case 'n':
        if (event.key === 'n') { state.tab = 'notes'; state.inspectorOpen = !state.inspectorOpen; syncShell(); renderInspector(); return; }
        event.preventDefault(); next(); break;
      case 'k': case 'ArrowLeft':
        event.preventDefault(); prev(); break;
      case 'c': {
        var step = currentStep();
        var target = qs('.line.focus') || qs('.line.add') || qs('.line');
        if (target) {
          openComposer(step, target.dataset.side || 'new', Number(target.dataset.line) || null, target.querySelector('.code').textContent);
        } else {
          openComposer(step, 'new', null, null);
        }
        event.preventDefault();
        break;
      }
      case 'f': playFlow(); break;
      case 's': state.spotlight = !state.spotlight; renderStage(); break;
      case 't': toggleTheme(); break;
      case 'e': openFinish(); break;
      case '/': event.preventDefault(); state.railOpen = true; syncShell(); qs('#search-input').focus(); break;
      case '?': openShortcuts(); break;
      default: break;
    }
  }

  function toggleTheme() {
    state.theme = state.theme === 'dark' ? 'light' : 'dark';
    document.documentElement.setAttribute('data-theme', state.theme);
    try { localStorage.setItem('codeguide:theme', state.theme); } catch (e) { /* ignore */ }
  }

  // --------------------------------------------------------------- boot

  function boot() {
    var stored = loadLocal();
    if (BOOT.feedback && (!stored || new Date(BOOT.feedback.updatedAt || 0) >= new Date(stored.updatedAt || 0))) {
      applyFeedback(BOOT.feedback);
    } else {
      applyFeedback(stored);
    }
    try {
      var theme = localStorage.getItem('codeguide:theme');
      if (theme) state.theme = theme;
      else if (window.matchMedia && window.matchMedia('(prefers-color-scheme: light)').matches) state.theme = 'light';
    } catch (e) { /* ignore */ }
    document.documentElement.setAttribute('data-theme', state.theme);

    qs('#guide-title').textContent = GUIDE.title;
    var repo = GUIDE.repo || {};
    qs('#guide-meta').textContent = [
      GUIDE.subtitle,
      repo.name,
      repo.branch ? 'branch ' + repo.branch : null,
      repo.base ? 'vs ' + String(repo.base).slice(0, 24) : null,
    ].filter(Boolean).join(' · ');
    document.title = GUIDE.title + ' — codeguide';

    qs('#prev-btn').addEventListener('click', prev);
    qs('#next-btn').addEventListener('click', next);
    qs('#finish-btn').addEventListener('click', openFinish);
    qs('#theme-btn').addEventListener('click', toggleTheme);
    qs('#help-btn').addEventListener('click', openShortcuts);
    qs('#reviewer-btn').addEventListener('click', openReviewerPrompt);
    qs('#rail-toggle').addEventListener('click', function () { state.railOpen = !state.railOpen; syncShell(); });
    qs('#inspector-toggle').addEventListener('click', function () { state.inspectorOpen = !state.inspectorOpen; syncShell(); });
    qs('#reviewer-btn').textContent = state.reviewer || 'set name';
    setSaveState(CONFIG.mode === 'server' ? 'saved' : 'local');
    if (CONFIG.mode !== 'server') qs('#save-pill').textContent = 'browser storage';

    document.addEventListener('keydown', onKey);
    window.addEventListener('pagehide', function () {
      if (CONFIG.mode !== 'server' || !state.dirty) return;
      // The debounced save may not have fired yet; a beacon survives the unload.
      try {
        var blob = new Blob([JSON.stringify(feedbackDoc())], { type: 'application/json' });
        navigator.sendBeacon('./api/feedback', blob);
      } catch (e) { /* nothing more we can do here */ }
    });
    window.addEventListener('beforeunload', function (event) {
      if (CONFIG.mode === 'server' || !state.dirty) return undefined;
      event.preventDefault();
      event.returnValue = '';
      return '';
    });

    var hash = location.hash.replace('#', '');
    var start = hash && stepById[hash] ? stepById[hash].index : 0;
    state.stepIndex = start;
    state.visited[GUIDE.steps[start].id] = true;
    renderAll();
    if (!state.reviewer && CONFIG.promptForName !== false) {
      setTimeout(openReviewerPrompt, 400);
    }
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot);
  else boot();
})();
