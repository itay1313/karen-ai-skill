#!/usr/bin/env node
// Karen. She measures your page and tells you about it.
// No dependencies: Node 22 or later, and Chrome, Edge or Chromium.
import { spawn } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

const HERE = dirname(fileURLToPath(import.meta.url));
const HELP = `
karen <url or file> [options]

  --out <dir>        where the report goes (default: .karen)
  --width <list>     window widths (default: 1440,390)
  --max <n>          notes in the list (default: 6, because of course it is)
  --all              every note she has
  --scope <css>      look at one part of the page
  --ignore <rules>   rules to leave out, comma separated
  --since <file>     an earlier report.json: says what was fixed and what wasn't
  --wait <ms>        extra time before she looks (default: 400)
  --json             print the report as JSON
  --strict           exit 1 while something is broken (for CI)

Put data-karen-ignore on an element to keep her away from it.
Set KAREN_CHROME to the browser's path if she can't find one.
`;

const fail = (m) => { console.error(`karen: ${m}`); process.exit(2); };

let args;
try {
  args = parseArgs({
    allowPositionals: true,
    options: {
      out: { type: 'string', default: '.karen' }, width: { type: 'string', default: '1440,390' },
      max: { type: 'string', default: '6' }, all: { type: 'boolean' }, scope: { type: 'string' },
      ignore: { type: 'string', default: '' }, since: { type: 'string' }, wait: { type: 'string', default: '400' },
      json: { type: 'boolean' }, strict: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
} catch (e) { fail(e.message); }
const { values: opt, positionals } = args;
if (opt.help || !positionals.length) { console.log(HELP); process.exit(opt.help ? 0 : 2); }
if (typeof WebSocket === 'undefined') fail(`Node 22 or later, please. This is ${process.version}.`);

const target = /^(https?|file):\/\//.test(positionals[0]) ? positionals[0]
  : existsSync(positionals[0]) ? pathToFileURL(resolve(positionals[0])).href
    : /^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/|$)/.test(positionals[0]) ? `${/^(localhost|127\.)/.test(positionals[0]) ? 'http' : 'https'}://${positionals[0]}`
      : fail(`${positionals[0]} is not a page and not a file.`);
const widths = opt.width.split(',').map(Number).filter((n) => n >= 240 && n <= 4000);
if (!widths.length) fail('--width wants numbers between 240 and 4000.');
const max = Number(opt.max);
if (!(max >= 1)) fail('--max wants a number.');
let before = null;
if (opt.since) { try { before = JSON.parse(readFileSync(opt.since, 'utf8')); } catch { fail(`Can't read ${opt.since}.`); } }

// ---------- browser ----------
function findChrome() {
  if (process.env.KAREN_CHROME) return process.env.KAREN_CHROME;
  const env = process.env;
  const fixed = {
    darwin: ['Google Chrome', 'Chromium', 'Microsoft Edge', 'Brave Browser'].map((n) => `/Applications/${n}.app/Contents/MacOS/${n}`),
    win32: [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean)
      .flatMap((d) => [join(d, 'Google/Chrome/Application/chrome.exe'), join(d, 'Microsoft/Edge/Application/msedge.exe')]),
  }[process.platform] || [];
  const onPath = ['google-chrome', 'google-chrome-stable', 'chromium', 'chromium-browser', 'microsoft-edge']
    .flatMap((n) => (env.PATH || '').split(delimiter).map((d) => join(d, n)));
  return [...fixed, ...onPath].find((p) => existsSync(p));
}

async function openBrowser() {
  const bin = findChrome();
  if (!bin) fail('No Chrome, Edge or Chromium here. Install one, or set KAREN_CHROME.');
  const profile = mkdtempSync(join(tmpdir(), 'karen-'));
  const child = spawn(bin, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--hide-scrollbars', '--mute-audio', '--disable-extensions',
    ...(process.env.KAREN_CHROME_ARGS || '').split(' ').filter(Boolean), 'about:blank'], { stdio: ['ignore', 'ignore', 'pipe'] });
  let log = '';
  const address = await new Promise((ok, no) => {
    const t = setTimeout(() => no(new Error('The browser took more than 30 seconds to start.')), 30000);
    child.stderr.on('data', (d) => {
      log += d;
      const m = log.match(/DevTools listening on (ws:\S+)/);
      if (m) { clearTimeout(t); ok(m[1]); }
    });
    child.on('error', no);
    child.on('exit', () => no(new Error(`The browser closed at once.\n${log.slice(-600)}`)));
  });
  const ws = new WebSocket(address);
  await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = () => no(new Error('No connection to the browser.')); });
  let id = 0;
  const waiting = new Map(), listeners = new Set();
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) {
      const w = waiting.get(m.id);
      waiting.delete(m.id);
      if (m.error) w.no(new Error(`${w.method}: ${m.error.message}`)); else w.ok(m.result);
    } else listeners.forEach((f) => f(m));
  };
  ws.onclose = () => { for (const w of waiting.values()) w.no(new Error('The browser went away.')); };
  const send = (method, params = {}, sessionId) => new Promise((yes, no) => {
    const n = ++id, t0 = Date.now();
    const t = setTimeout(() => { waiting.delete(n); no(new Error(`The page didn't answer in 45 seconds (${method}).`)); }, 45000);
    const ok = (r) => { clearTimeout(t); if (process.env.KAREN_DEBUG) console.error(`${Date.now() - t0}ms ${method}`); yes(r); };
    waiting.set(n, { ok, no: (e) => { clearTimeout(t); no(e); }, method });
    ws.send(JSON.stringify({ id: n, method, params, sessionId }));
  });
  return {
    send,
    on: (f) => { listeners.add(f); return () => listeners.delete(f); },
    async close() {
      const gone = new Promise((ok) => child.once('exit', ok));
      await Promise.race([send('Browser.close').catch(() => {}), new Promise((ok) => setTimeout(ok, 2000))]);
      await Promise.race([gone, new Promise((ok) => setTimeout(ok, 3000))]);
      if (child.exitCode === null) child.kill('SIGKILL');
      try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch { /* the system clears its temp folder */ }
    },
  };
}

const sleep = (ms) => new Promise((ok) => setTimeout(ok, ms));

async function openPage(browser, width) {
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank' });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const send = (m, p) => browser.send(m, p, sessionId);
  const run = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  await send('Page.enable');
  await send('Runtime.enable');
  // A tab in the background stops painting.
  await send('Emulation.setFocusEmulationEnabled', { enabled: true });
  const phone = width < 600;
  await send('Emulation.setDeviceMetricsOverride', { width, height: phone ? 844 : 900, deviceScaleFactor: phone ? 2 : 1, mobile: false });
  if (phone) await send('Emulation.setTouchEmulationEnabled', { enabled: true });
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  // Dialogs would freeze the page.
  const off = browser.on((m) => {
    if (m.sessionId === sessionId && m.method === 'Page.javascriptDialogOpening') send('Page.handleJavaScriptDialog', { accept: false }).catch(() => {});
  });
  const loaded = new Promise((ok) => { const stop = browser.on((m) => { if (m.sessionId === sessionId && m.method === 'Page.loadEventFired') { stop(); ok(); } }); });
  const nav = await send('Page.navigate', { url: target });
  if (nav.errorText) throw new Error(`${target} doesn't open: ${nav.errorText}`);
  await Promise.race([loaded, sleep(20000)]);
  // Walk down the page once, so lazy pictures load and things that appear on scroll appear.
  await run(`(async () => {
    const nap = (ms) => new Promise((r) => setTimeout(r, ms));
    await Promise.race([document.fonts.ready, nap(4000)]);
    const h = () => document.scrollingElement.scrollHeight;
    for (let y = 0, n = 0; y < h() && n < 60; y += innerHeight * 0.8, n++) { scrollTo({ top: y, behavior: 'instant' }); await nap(60); }
    scrollTo({ top: 0, behavior: 'instant' });
    await Promise.race([Promise.all([...document.images].filter((i) => !i.complete).map((i) => new Promise((r) => { i.onload = i.onerror = r; }))), nap(3000)]);
    await nap(${Math.min(30000, Number(opt.wait) || 0)});
    for (const a of document.getAnimations()) { try { a.finish(); } catch { a.pause(); } }
    await nap(50);
  })()`);
  return { send, run, close: async () => { off(); await browser.send('Target.closeTarget', { targetId }); } };
}

// ---------- her voice ----------
const SAYS = {
  'window-edge': 'Is the text trying to leave?',
  'too-close': 'I can feel this text holding its breath.',
  'escaped-text': 'It got out of the box. Did nobody see it get out of the box?',
  'stuck-to-picture': 'Why is the text touching the picture? Give it some air.',
  overlap: "I'm sorry, which one of these am I supposed to read?",
  'stuck-together': 'These two need some space from each other.',
  'off-centre': "It's not in the middle. I didn't measure. Fine, I measured.",
  'icon-off-centre': 'The icon and the word are not on speaking terms.',
  'uneven-gaps': 'I noticed. Everybody notices. Only I say it.',
  'almost-same-size': 'Either the same or different. Not almost.',
  'uneven-air': 'More air on one side than on the other. On purpose? No.',
  'head-gap': 'Same job, same distance. Every time.',
  'wrong-family': 'Whose heading is this? Because it is standing with the wrong family.',
  'almost-aligned': 'Almost on the line is not on the line.',
  'full-stops': 'Some have a full stop and some don\'t. Pick a side.',
  'twin-sizes': 'You used two sizes and hoped I wouldn\'t see.',
  'too-many-sizes': 'How many text sizes does one page need?',
  'tiny-text': 'I shouldn\'t need my other glasses for this.',
  'twin-colours': 'These are the same colour. Except they aren\'t.',
  contrast: 'Is this written in invisible ink?',
  'tight-lines': 'The lines are sitting on each other\'s shoulders.',
  'long-lines': 'By the end of the line I forgot how it began.',
  'lonely-word': 'One word, all alone down there. It\'s sad.',
  'sideways-scroll': 'The page moves sideways. Pages don\'t move sideways.',
  'no-viewport': 'On my phone it looks like a stamp.',
  'cut-text': 'You cut the letters. With what, scissors?',
  'broken-picture': 'There is a picture missing. I assume there was a picture.',
  'squashed-picture': 'Nobody looks like this. You squashed them.',
  'nested-corners': 'The inner corner and the outer corner don\'t know each other.',
  'small-target': 'I have normal fingers and I can\'t press this.',
  'gradient-text': 'Rainbow text. What are we celebrating?',
  'violet-gradient': 'Let me guess. The AI picked the purple.',
  'emoji-icons': 'Emoji are for my group chat, not for your product.',
  'side-stripe': 'I\'ve seen this exact card on four hundred websites.',
  'all-centred': 'Everything is centred. It\'s a website, not a wedding invitation.',
  placeholder: 'Who is Lorem?',
};
const BADGE = { 3: 'broken', 2: 'bothers me', 1: 'tiny thing' };

// ---------- which notes make the list ----------
const keyOf = (n) => `${n.rule}|${n.where[0]?.selector}`;
function merge(pages) {
  const out = new Map();
  for (const p of pages) for (const n of p.notes) {
    // Six cards with one mistake are one note.
    const k = /^(twin|tight-lines|too-many|tiny|small)/.test(n.rule) ? n.rule : `${n.rule}|${n.kind}|${n.rule === 'contrast' ? n.fact : ''}`;
    const have = out.get(k);
    if (!have) out.set(k, { ...n, width: p.width, widths: [p.width], where: [...n.where] });
    else {
      if (!have.widths.includes(p.width)) have.widths.push(p.width);
      if (have.width === p.width) {
        have.count += n.count;
        for (const w of n.where) if (have.where.length < 8 && !have.where.some((x) => x.selector === w.selector)) have.where.push(w);
        if (n.sev > have.sev) Object.assign(have, { sev: n.sev, fact: n.fact, fix: n.fix, rect: n.rect });
      }
    }
  }
  // Spacing and alignment are why you called her.
  const HERS = /close|picture$|together|centre$|gap|size$|air|aligned|family|corners/;
  const score = (n) => n.sev * 10 + (HERS.test(n.rule) ? 6 : 0) + Math.min(n.count, 6) + (n.rect.y < 900 ? 4 : 0) + (n.widths.length > 1 ? 1 : 0);
  return [...out.values()].sort((a, b) => score(b) - score(a));
}
function pick(notes, n) {
  // One of each kind first. A list of six contrast notes is one note, said six times.
  const used = new Map(), list = [];
  for (let round = 1; list.length < n && round <= notes.length; round++) {
    for (const q of notes) {
      if (list.length >= n) break;
      if (list.includes(q) || (used.get(q.rule) || 0) >= round) continue;
      used.set(q.rule, (used.get(q.rule) || 0) + 1);
      list.push(q);
    }
  }
  return list.sort((a, b) => b.sev - a.sev);
}

const NUM = ['No', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten'];
function verdict(shown, all) {
  const broken = all.filter((n) => n.sev === 3).length, n = shown.length;
  const count = NUM[n] || String(n), more = count.toLowerCase();
  if (!n) return "Wow. This is really beautiful. I have nothing to add. I don't know what to do with my hands.";
  const notes = n === 1 ? 'note' : 'notes';
  if (broken >= 3) return `Who approved this? ${count} ${notes} to start with.`;
  if (broken) return `It could be beautiful. First, ${more} ${notes}.`;
  if (all.length > 12) return `It's nice. It's nice! ${count} ${notes}.`;
  return `Wow, this is really beautiful! Just ${more} more tiny ${n === 1 ? 'thing' : 'things'}.`;
}

// ---------- red pen ----------
const draw = (marks) => `((marks) => {
  document.getElementById('karen-pen')?.remove();
  const NS = 'http://www.w3.org/2000/svg', d = document.scrollingElement;
  const svg = document.createElementNS(NS, 'svg');
  svg.id = 'karen-pen';
  svg.setAttribute('style', 'position:absolute!important;left:0;top:0;width:' + innerWidth + 'px;height:' + d.scrollHeight + 'px;max-width:none;pointer-events:none;z-index:2147483647;overflow:visible;direction:ltr');
  const add = (tag, at, parent = svg) => { const e = document.createElementNS(NS, tag); for (const k in at) e.setAttribute(k, at[k]); parent.append(e); return e; };
  for (const m of marks) {
    const p = 7, x = Math.max(3, m.x - p), y = Math.max(3, m.y - p), w = Math.min(innerWidth - 4, m.x + m.w + p) - x, h = m.h + p * 2, r = Math.min(16, h / 2, w / 2);
    // Two passes that don't quite meet, the way a pen goes round.
    const path = (o) => 'M' + (x + r) + ' ' + (y - o) + ' L' + (x + w - r) + ' ' + (y + o) + ' Q' + (x + w + o) + ' ' + y + ' ' + (x + w) + ' ' + (y + r) + ' L' + (x + w - o) + ' ' + (y + h - r) + ' Q' + (x + w) + ' ' + (y + h + o) + ' ' + (x + w - r) + ' ' + (y + h) + ' L' + (x + r) + ' ' + (y + h + o) + ' Q' + (x - o) + ' ' + (y + h) + ' ' + x + ' ' + (y + h - r) + ' L' + (x + o) + ' ' + (y + r) + ' Q' + x + ' ' + (y - o) + ' ' + (x + r + 9) + ' ' + (y - o * 2);
    for (const o of [0, 1.6]) add('path', { d: path(o), fill: 'none', stroke: '#e0201b', 'stroke-width': 2.2, 'stroke-linecap': 'round', opacity: o ? 0.55 : 1 });
    if (m.n) {
      const cx = Math.min(Math.max(16, x + w), innerWidth - 16), cy = Math.max(16, y);
      add('circle', { cx, cy, r: 13, fill: '#e0201b', stroke: '#fff', 'stroke-width': 2 });
      add('text', { x: cx, y: cy + 5, 'text-anchor': 'middle', style: 'font:700 14px/1 system-ui,sans-serif;fill:#fff' }).textContent = m.n;
    }
  }
  document.documentElement.append(svg);
})(${JSON.stringify(marks)})`;

async function shoot(page, clip, format = 'png') {
  const { data } = await page.send('Page.captureScreenshot', { format, captureBeyondViewport: true, ...(format === 'jpeg' ? { quality: 82 } : {}), clip });
  return Buffer.from(data, 'base64');
}

// ---------- go ----------
const started = Date.now();
const browser = await openBrowser().catch((e) => fail(e.message));
const pages = [], shots = {};
let notes, shown;
try {
  const probe = readFileSync(join(HERE, 'probe.js'), 'utf8').replace(/^\s*\/\/.*$/gm, '').trim();
  const options = JSON.stringify({ scope: opt.scope, ignore: opt.ignore.split(',').map((s) => s.trim()).filter(Boolean) });
  const open = [];
  for (const width of widths) {
    const page = await openPage(browser, width);
    const seen = await page.run(`(${probe.replace(/;$/, '')})(${options})`);
    if (seen.error) throw new Error(seen.error);
    pages.push(seen);
    open.push(page);
  }
  if (pages.every((p) => !p.texts)) throw new Error('There is no text on this page. Is it behind a login, or still loading? Try --wait 3000.');
  notes = merge(pages);
  shown = opt.all ? notes : pick(notes, max);
  shown.forEach((n, i) => { n.n = i + 1; });
  mkdirSync(opt.out, { recursive: true });
  for (const [i, page] of open.entries()) {
    const { width, height } = pages[i];
    const mine = shown.filter((n) => n.width === width);
    const clean = join(opt.out, `page-${width}.png`);
    const h = Math.min(height, 12000);
    await page.send('Page.bringToFront');
    writeFileSync(clean, await shoot(page, { x: 0, y: 0, width, height: h, scale: 1 }));
    await page.run(draw(mine.map((n) => ({ ...{ x: n.rect.x, y: n.rect.y, w: n.rect.w, h: n.rect.h }, n: n.n }))));
    const marked = join(opt.out, `marked-${width}.png`);
    writeFileSync(marked, await shoot(page, { x: 0, y: 0, width, height: h, scale: 1 }));
    shots[width] = { clean, marked };
    for (const n of mine) {
      const cw = Math.min(width, Math.max(420, Math.min(n.rect.w + 120, 900))), ch = Math.max(150, Math.min(n.rect.h + 90, 420));
      const x = Math.min(Math.max(0, n.rect.x + Math.min(n.rect.w, cw - 80) / 2 - cw / 2), Math.max(0, width - cw));
      const y = Math.max(0, n.rect.h > 340 ? n.rect.y - 40 : n.rect.y + n.rect.h / 2 - ch / 2);
      n.crop = join(opt.out, `note-${n.n}.jpg`);
      writeFileSync(n.crop, await shoot(page, { x, y, width: cw, height: ch, scale: width < 600 ? 1 : 2 }, 'jpeg'));
    }
    await page.close();
  }
} catch (e) {
  await browser.close();
  fail(e.message);
}
await browser.close();

const report = {
  page: target, title: pages[0].title, verdict: verdict(shown, notes), seconds: Math.round((Date.now() - started) / 100) / 10,
  notes: shown.map(({ n, rule, sev, fact, fix, where, count, width, widths: ws, crop }) => ({ n, rule, weight: BADGE[sev], says: SAYS[rule], fact, fix, count, widths: ws, measuredAt: width, where, crop })),
  rest: notes.filter((n) => !shown.includes(n)).map((n) => ({ rule: n.rule, weight: BADGE[n.sev], fact: n.fact, count: n.count, selector: n.where[0]?.selector })),
  look: pages.flatMap((p) => p.look.map((l) => ({ ...l, width: p.width }))), shots,
  keys: notes.map(keyOf),
};
if (before?.keys && before.notes) {
  const now = new Set(report.keys), old = before.notes.map((n) => ({ n: n.n, rule: n.rule, fact: n.fact, key: `${n.rule}|${n.where[0]?.selector}` }));
  report.since = {
    fixed: old.filter((o) => !now.has(o.key)).map(({ key, ...o }) => o), still: old.filter((o) => now.has(o.key)).map(({ key, ...o }) => o),
    fresh: report.keys.filter((k) => !before.keys.includes(k)).length,
  };
}
writeFileSync(join(opt.out, 'report.json'), JSON.stringify(report, null, 2));
const { html } = await import('./report.mjs');
writeFileSync(join(opt.out, 'report.html'), html(report));

if (opt.json) console.log(JSON.stringify(report, null, 2));
else {
  const tty = process.stdout.isTTY && !process.env.NO_COLOR;
  const c = (code, s) => (tty ? `\x1b[${code}m${s}\x1b[0m` : s);
  console.log(`\n${c(1, report.verdict)}\n`);
  if (report.since) {
    const { fixed, still, fresh } = report.since;
    console.log(`Last time: ${fixed.length} fixed, ${still.length} not${still.length ? ` (${still.map((s) => s.n).join(', ')}). I noticed` : ''}.${fresh ? ` And ${fresh} new.` : ''}\n`);
  }
  for (const n of report.notes) {
    console.log(`${c(31, `${n.n}.`)} ${c(1, n.says)} ${c(2, `[${n.weight}, ${n.rule}]`)}`);
    console.log(`   ${n.fact}${n.count > 1 && !/^\d+ /.test(n.fact) ? ` (${n.count} places)` : ''}`);
    console.log(`   Fix: ${n.fix}`);
    console.log(c(2, `   ${n.where[0]?.selector} at ${n.measuredAt}px`));
  }
  if (report.rest.length) console.log(`\nI have ${report.rest.length} more. I'm being nice. (--all)`);
  console.log(`\n${c(2, `Marked page: ${join(opt.out, 'report.html')}`)}\n`);
}
process.exit(opt.strict && notes.some((n) => n.sev === 3) ? 1 : 0);
