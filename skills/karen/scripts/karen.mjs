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
karen <url or file> [more pages] [options]

  --out <dir>        where the report goes (default: .karen)
  --width <list>     window widths (default: 1440,390)
  --max <n>          notes in the list (default: 6, because of course it is)
  --all              every note she has
  --crawl <n>        follow links on the same site, up to n pages (at most 12)
  --click <css>      press this before looking: a menu, a tab, a dialog. Can be repeated
  --cookie <n=v>     for a page behind a login. Can be repeated
  --dark             ask the page for its dark colours
  --render <file>    write report.html again with your own words and language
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
      crawl: { type: 'string' }, click: { type: 'string', multiple: true }, cookie: { type: 'string', multiple: true },
      dark: { type: 'boolean' }, render: { type: 'string' }, json: { type: 'boolean' }, strict: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
    },
  });
} catch (e) { fail(e.message); }
const { values: opt, positionals } = args;
if (opt.render) {
  // No browser: the last report, in the words Claude chose.
  try {
    const report = JSON.parse(readFileSync(join(opt.out, 'report.json'), 'utf8')), words = JSON.parse(readFileSync(opt.render, 'utf8'));
    const { html } = await import('./report.mjs');
    writeFileSync(join(opt.out, 'report.html'), html(report, words));
    console.log(join(opt.out, 'report.html'));
    process.exit(0);
  } catch (e) { fail(`Can't write the report: ${e.message}`); }
}
if (opt.help || !positionals.length) { console.log(HELP); process.exit(opt.help ? 0 : 2); }
if (typeof WebSocket === 'undefined') fail(`Node 22 or later, please. This is ${process.version}.`);

const address = (p) => (/^(https?|file):\/\//.test(p) ? p
  : existsSync(p) ? pathToFileURL(resolve(p)).href
    : /^(localhost|[\w-]+(\.[\w-]+)+)(:\d+)?(\/|$)/.test(p) ? `${/^(localhost|127\.)/.test(p) ? 'http' : 'https'}://${p}`
      : fail(`${p} is not a page and not a file.`));
const targets = [...new Set(positionals.map(address))];
const crawl = opt.crawl === undefined ? 0 : Number(opt.crawl);
if (!(crawl >= 0)) fail('--crawl wants a number.');
if (targets.length > 12) fail('Twelve pages at a time. Even I get tired.');
const cookies = (opt.cookie || []).map((c) => ({ name: c.slice(0, c.indexOf('=')), value: c.slice(c.indexOf('=') + 1) }));
if (cookies.some((c) => !c.name)) fail('--cookie wants name=value.');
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

async function openPage(browser, width, target) {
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
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }, ...(opt.dark ? [{ name: 'prefers-color-scheme', value: 'dark' }] : [])] });
  for (const c of cookies) if (/^http/.test(target)) await send('Network.setCookie', { ...c, url: new URL(target).origin });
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
  for (const css of opt.click || []) {
    const hit = await run(`(async (css) => { const e = document.querySelector(css); if (!e) return false; e.click(); await new Promise((r) => setTimeout(r, 500)); for (const a of document.getAnimations()) { try { a.finish(); } catch { a.pause(); } } return true; })(${JSON.stringify(css)})`);
    if (!hit && targets.length === 1 && !crawl) throw new Error(`There is no ${css} to press on this page.`);
  }
  return { send, run, target, close: async () => { off(); await browser.send('Target.closeTarget', { targetId }); } };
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
  'contrast-on-picture': 'There is text on this, apparently. I had to look for it.',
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
  'no-focus': 'I use the keyboard. Where am I? Nobody knows.',
  'pages-disagree': 'Did two different people make these pages? They should talk.',
  'dead-link': 'I clicked. Nothing happened. I clicked again.',
  'old-year': 'Happy new year. Nobody told the footer.',
  'mixed-quotes': 'Two kinds of quotation marks. I counted.',
  'word-twice': 'You said that that twice.',
};
const BADGE = { 3: 'broken', 2: 'bothers me', 1: 'tiny thing' };

// ---------- which notes make the list ----------
const many = () => targets.length > 1;
const keyOf = (n) => `${n.rule}|${n.where[0]?.selector}${many() ? `|${short(n.page)}` : ''}`;
function merge(pages) {
  const out = new Map();
  for (const p of pages) for (const n of p.notes) {
    // Six cards with one mistake are one note.
    const k = /^(twin|tight-lines|long-lines|mixed|too-many|tiny|small)/.test(n.rule) ? n.rule : `${n.rule}|${n.kind}|${n.rule === 'contrast' ? n.fact : ''}`;
    const have = out.get(k);
    if (!have) out.set(k, { ...n, page: p.url, width: p.width, widths: [p.width], pages: [p.url], where: [...n.where] });
    else {
      if (!have.widths.includes(p.width)) have.widths.push(p.width);
      if (!have.pages.includes(p.url)) have.pages.push(p.url);
      if (have.width === p.width && have.page === p.url) {
        have.count += n.count;
        for (const w of n.where) if (have.where.length < 8 && !have.where.some((x) => x.selector === w.selector)) have.where.push(w);
        if (n.sev > have.sev) Object.assign(have, { sev: n.sev, fact: n.fact, fix: n.fix, rect: n.rect });
      }
    }
  }
  // Spacing and alignment are why you called her.
  const HERS = /close|picture$|together|centre$|gap|size$|air|aligned|family|corners/;
  const score = (n) => n.sev * 10 + (HERS.test(n.rule) ? 6 : 0) + Math.min(n.count, 6) + (n.rect.y < 900 ? 4 : 0) + (n.widths.length > 1 ? 1 : 0) + (n.rule === 'pages-disagree' ? 8 : 0) + Math.min(4, (n.pages.length - 1) * 2);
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
function verdict(shown, all, unseen) {
  const broken = all.filter((n) => n.sev === 3).length, n = shown.length;
  const count = NUM[n] || String(n), more = count.toLowerCase();
  if (!n && unseen) return "It's nice. But there are things here my tape can't reach, so don't tell anyone I approved it. Look at those first.";
  if (!n) return "Wow. This is really beautiful. I measured everything and there is nothing to fix. Give me a minute, I'll think of something.";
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

// ---------- text over a picture ----------
// Takes the words away, photographs what is left, and reads the ground behind each line at its worst spot.
async function overPictures(browser, page, list, width) {
  const texts = list.filter((t) => t.rect.x >= 0 && t.rect.y >= 0 && t.rect.w > 2 && t.rect.y + t.rect.h < 12000);
  if (!texts.length) return [];
  await page.run(`(() => { const s = document.createElement('style'); s.id = 'karen-hush'; s.textContent = '*,*::before,*::after{-webkit-text-fill-color:transparent!important;transition:none!important}'; document.documentElement.append(s); return new Promise((r) => setTimeout(r, 80)); })()`);
  const height = Math.ceil(Math.max(...texts.map((t) => t.rect.y + t.rect.h))) + 1;
  const png = (await shoot(page, { x: 0, y: 0, width, height, scale: 1 })).toString('base64');
  await page.run(`document.getElementById('karen-hush')?.remove()`);
  // The picture is read in an empty tab, where the page's own rules can't get in the way.
  const { targetId } = await browser.send('Target.createTarget', { url: 'about:blank', background: true });
  const { sessionId } = await browser.send('Target.attachToTarget', { targetId, flatten: true });
  const r = await browser.send('Runtime.evaluate', { returnByValue: true, awaitPromise: true, expression: `(async (b64, texts, width) => {
    const bmp = await createImageBitmap(new Blob([Uint8Array.from(atob(b64), (c) => c.charCodeAt(0))], { type: 'image/png' }));
    const k = bmp.width / width;
    const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
    const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
    return texts.map(({ ink, lines }) => {
      let worst = 21;
      for (const q of lines) {
        const w = Math.max(1, Math.round(q.w)), h = Math.max(1, Math.round(q.h));
        const g = new OffscreenCanvas(w, h).getContext('2d'), all = [];
        g.drawImage(bmp, q.x * k, q.y * k, w * k, h * k, 0, 0, w, h);
        const d = g.getImageData(0, 0, w, h).data;
        for (let i = 0; i < d.length; i += 4) {
          if (d[i + 3] < 250) continue;
          const bg = [d[i], d[i + 1], d[i + 2]], fg = bg.map((v, n) => ink[n] * ink[3] + v * (1 - ink[3]));
          const [a, b] = [lum(fg), lum(bg)].sort((m, n) => n - m);
          all.push((a + 0.05) / (b + 0.05));
        }
        all.sort((a, b) => a - b);
        // One bright pixel is not a problem. One word's worth is.
        if (all.length) worst = Math.min(worst, all[Math.floor(all.length * 0.05)]);
      }
      return worst;
    });
  })(${JSON.stringify(png)}, ${JSON.stringify(texts.map(({ ink, lines }) => ({ ink, lines })))}, ${width})` }, sessionId);
  await browser.send('Target.closeTarget', { targetId });
  await page.send('Page.bringToFront');
  if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
  return texts.flatMap((t, i) => {
    const k = r.result.value[i];
    return k >= t.need - 0.1 ? [] : [{
      rule: 'contrast-on-picture', sev: k < t.need * 0.5 ? 3 : 2, rect: t.rect, count: 1, kind: t.kind, where: [{ selector: t.selector, text: t.text }],
      fact: `Over what is behind it the contrast falls to ${k.toFixed(1)}:1 at its worst spot. It needs ${t.need}:1.`, fix: 'Put a darker (or lighter) layer behind the words, or move them to a calm spot.',
    }];
  });
}

// ---------- the keyboard ----------
// Goes through the page with Tab and looks for things that take the focus and show nothing.
async function byKeyboard(page) {
  await page.run(`(() => {
    const look = (e) => { const f = (s) => [s.outlineStyle === 'none' ? 0 : s.outlineWidth + s.outlineColor, s.boxShadow, s.borderColor, s.borderWidth, s.backgroundColor, s.color, s.textDecorationLine, s.opacity, s.transform].join();
      return [f(getComputedStyle(e)), f(getComputedStyle(e, '::before')), f(getComputedStyle(e, '::after')), e.parentElement ? f(getComputedStyle(e.parentElement)) : ''].join('|') + [...e.children].slice(0, 6).map((c) => f(getComputedStyle(c))).join('|'); };
    const st = document.createElement('style'); st.id = 'karen-still'; st.textContent = '*,*::before,*::after{transition:none!important}'; document.documentElement.append(st);
    const was = new Map([...document.querySelectorAll('a[href],button,summary,[tabindex]')].map((e) => [e, look(e)]));
    window.__karenFocus = () => { const e = document.activeElement; if (!e || e === document.body || !was.has(e)) return null; const b = e.getBoundingClientRect();
      return { bare: look(e) === was.get(e) && b.width > 4 && b.height > 4, first: !e.dataset.karenSeen && (e.dataset.karenSeen = '1') === '1', id: e.id, tag: e.tagName.toLowerCase(), cls: (typeof e.className === 'string' ? e.className.trim().split(/\\s+/)[0] : ''), text: (e.innerText || e.getAttribute('aria-label') || '').trim().slice(0, 60), rect: { x: b.left + scrollX, y: b.top + scrollY, w: b.width, h: b.height } }; };
  })()`);
  const bare = [];
  let seen = 0;
  for (let i = 0; i < 25; i++) {
    for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: 'Tab', code: 'Tab', windowsVirtualKeyCode: 9 });
    const f = await page.run('window.__karenFocus()');
    if (!f) continue;
    if (!f.first) break;
    seen++;
    if (f.bare) bare.push(f);
  }
  await page.run(`(() => { document.activeElement?.blur(); document.getElementById('karen-still')?.remove(); document.querySelectorAll('[data-karen-seen]').forEach((e) => e.removeAttribute('data-karen-seen')); delete window.__karenFocus; scrollTo({ top: 0, behavior: 'instant' }); })()`);
  if (!bare.length) return [];
  return [{
    rule: 'no-focus', sev: 2, kind: 'focus', count: bare.length, rect: bare[0].rect,
    where: bare.slice(0, 6).map((f) => ({ selector: f.id ? `#${f.id}` : f.tag + (f.cls ? `.${f.cls}` : ''), text: f.text })),
    fact: `With the keyboard, ${bare.length} of the first ${seen} things take the focus and show nothing.`, fix: ':focus-visible { outline: 2px solid; outline-offset: 2px } and never outline: none alone.',
  }];
}

// ---------- one app, many screens ----------
function acrossPages(pages) {
  const out = [];
  for (const width of widths) {
    const set = pages.filter((p) => p.width === width);
    if (set.length < 3) continue;
    for (const k of new Set(set.flatMap((p) => Object.keys(p.profile)))) {
      const have = set.filter((p) => p.profile[k]);
      if (have.length < 3) continue;
      const near = (v) => have.filter((p) => Math.abs(p.profile[k].v - v) <= 0.6);
      const most = have.map((p) => near(p.profile[k].v)).sort((a, b) => b.length - a.length)[0];
      const odd = have.filter((p) => !most.includes(p));
      if (!odd.length || most.length / have.length < 0.6) continue;
      const o = odd[0], q = o.profile[k];
      out.push({ page: o, note: {
        rule: 'pages-disagree', sev: 2, kind: k, count: odd.length, rect: q.rect, where: [{ selector: q.selector, text: q.text }],
        fact: `The ${k} is ${most[0].profile[k].v}px on ${most.length} screens and ${q.v}px on ${short(o.url)}.`, fix: 'One component for all the screens, not one for each.',
      } });
    }
  }
  return out;
}
const short = (url) => { const u = new URL(url); return u.protocol === 'file:' ? u.pathname.split('/').pop() : (u.pathname + u.search) || '/'; };
function follow(seen, from, room) {
  // One of each kind of page: /posts/a and /posts/b are the same screen.
  const base = new URL(from), here = (u) => (base.protocol === 'file:' ? u.protocol === 'file:' && u.pathname.startsWith(dirname(base.pathname)) && existsSync(fileURLToPath(u)) : u.origin === base.origin);
  const clean = (u) => u.href.split('#')[0].replace(/\/$/, ''), taken = new Set(targets.map((t) => clean(new URL(t)))), kinds = new Set(), out = [];
  for (const h of seen) {
    const u = new URL(h), parts = u.pathname.split('/').filter(Boolean), kind = parts.length > 1 && base.protocol !== 'file:' ? parts.slice(0, -1).join('/') : clean(u);
    if (!here(u) || taken.has(clean(u)) || kinds.has(kind) || out.length >= room) continue;
    taken.add(clean(u)); kinds.add(kind); out.push(h);
  }
  return out;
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
  for (let t = 0; t < targets.length; t++) for (const width of widths) {
    const page = await openPage(browser, width, targets[t]);
    const seen = await page.run(`(${probe.replace(/;$/, '')})(${options})`);
    if (seen.error) throw new Error(seen.error);
    if (!opt.ignore.split(',').includes('contrast-on-picture')) {
      await page.send('Page.bringToFront');
      try { seen.notes.push(...await overPictures(browser, page, seen.photo, width)); } catch {
        // Then Claude looks at them.
        seen.look.push(...seen.photo.map((t) => ({ why: 'text over a picture or a gradient', selector: t.selector, text: t.text })));
      }
    }
    if (width === Math.max(...widths) && width >= 600 && !opt.scope && !opt.click && !opt.ignore.split(',').includes('no-focus')) {
      await page.send('Page.bringToFront');
      seen.notes.push(...await byKeyboard(page));
    }
    seen.url = targets[t];
    pages.push(seen);
    if (t === 0 && crawl && width === widths[0]) targets.push(...follow(seen.links, targets[0], Math.min(crawl, 12) - targets.length));
    // One page stays open for the red pen. Many heavy pages at once would choke the browser, so they are opened again.
    if (many()) { seen.clean = await shoot(page, { x: 0, y: 0, width, height: Math.min(seen.height, 12000), scale: 1 }); await page.close(); open.push(null); } else open.push(page);
  }
  if (!opt.ignore.split(',').includes('pages-disagree')) for (const { page, note } of acrossPages(pages)) page.notes.push(note);
  if (pages.every((p) => !p.texts)) throw new Error('There is no text on this page. Is it behind a login, or still loading? Try --wait 3000.');
  notes = merge(pages);
  shown = opt.all ? notes : pick(notes, max);
  shown.forEach((n, i) => { n.n = i + 1; });
  mkdirSync(opt.out, { recursive: true });
  for (const [i, kept] of open.entries()) {
    const { width, height, url } = pages[i];
    const mine = shown.filter((n) => n.width === width && n.page === url);
    const name = many() ? `${targets.indexOf(url) + 1}-${width}` : `${width}`;
    const clean = join(opt.out, `page-${name}.png`);
    const h = Math.min(height, 12000);
    if (!kept) {
      writeFileSync(clean, pages[i].clean);
      shots[name] = { clean, page: url, width };
      if (!mine.length) continue;
    }
    const page = kept || await openPage(browser, width, url);
    await page.send('Page.bringToFront');
    if (kept) writeFileSync(clean, await shoot(page, { x: 0, y: 0, width, height: h, scale: 1 }));
    await page.run(draw(mine.map((n) => ({ ...{ x: n.rect.x, y: n.rect.y, w: n.rect.w, h: n.rect.h }, n: n.n }))));
    const marked = join(opt.out, `marked-${name}.png`);
    writeFileSync(marked, await shoot(page, { x: 0, y: 0, width, height: h, scale: 1 }));
    shots[name] = { clean, marked, page: url, width };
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
  page: targets[0], pages: targets, title: pages[0].title, verdict: verdict(shown, notes, pages.some((p) => p.look.length)), seconds: Math.round((Date.now() - started) / 100) / 10,
  notes: shown.map(({ n, rule, sev, fact, fix, where, count, width, widths: ws, crop, page, pages: ps }) => ({ n, page, pages: ps, rule, weight: BADGE[sev], says: SAYS[rule], fact, fix, count, widths: ws, measuredAt: width, where, crop })),
  rest: notes.filter((n) => !shown.includes(n)).map((n) => ({ rule: n.rule, weight: BADGE[n.sev], fact: n.fact, count: n.count, selector: n.where[0]?.selector, page: n.page })),
  look: pages.flatMap((p) => p.look.map((l) => ({ ...l, page: p.url, width: p.width }))), shots,
  keys: notes.map(keyOf),
  sizes: pages.map((p) => ({ page: short(p.url), width: p.width, ...Object.fromEntries(Object.entries(p.profile).map(([k, q]) => [k, q.v])) })),
};
if (before?.keys && before.notes) {
  const now = new Set(report.keys), old = before.notes.map((n) => ({ n: n.n, rule: n.rule, fact: n.fact, key: keyOf(n) }));
  report.since = {
    fixed: old.filter((o) => !now.has(o.key)).map(({ key, ...o }) => o), still: old.filter((o) => now.has(o.key)).map(({ key, ...o }) => o),
    fresh: report.keys.filter((k) => !before.keys.includes(k)).length,
    // A fix can push something else. These are the shared sizes that are not what they were.
    moved: report.sizes.flatMap((s) => {
      const was = before.sizes?.find((b) => b.page === s.page && b.width === s.width) || {};
      return Object.keys(s).filter((k) => typeof was[k] === 'number' && k !== 'width' && Math.abs(was[k] - s[k]) > 0.6).map((what) => ({ page: s.page, width: s.width, what, was: was[what], is: s[what] }));
    }),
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
    const { fixed, still, fresh, moved } = report.since;
    console.log(`Last time: ${fixed.length} fixed, ${still.length} not${still.length ? ` (${still.map((s) => s.n).join(', ')}). I noticed` : ''}.${fresh ? ` And ${fresh} new.` : ''}\n`);
    if (moved.length) console.log(`These moved. Did you mean to?\n${moved.slice(0, 8).map((m) => `   The ${m.what} went from ${m.was}px to ${m.is}px at ${m.width}px${many() ? ` on ${m.page}` : ''}`).join('\n')}${moved.length > 8 ? `\n   and ${moved.length - 8} more in report.json` : ''}\n`);
  }
  for (const n of report.notes) {
    console.log(`${c(31, `${n.n}.`)} ${c(1, n.says)} ${c(2, `[${n.weight}, ${n.rule}]`)}`);
    console.log(`   ${n.fact}${n.count > 1 && !/^\d+ /.test(n.fact) ? ` (${n.count} places)` : ''}`);
    console.log(`   Fix: ${n.fix}`);
    console.log(c(2, `   ${n.where[0]?.selector} at ${n.measuredAt}px${many() ? ` on ${short(n.page)}${n.pages.length > 1 ? ` and ${n.pages.length - 1} more` : ''}` : ''}`));
  }
  if (many()) console.log(`\nI looked at ${targets.length} pages: ${targets.map(short).join(', ')}`);
  if (report.look.length) {
    // One line for each reason, not one for each place.
    const why = new Map();
    for (const l of report.look) {
      const at = why.get(l.why) || why.set(l.why, new Map()).get(l.why), k = l.count ? short(l.page) : `${l.selector}${many() ? ` on ${short(l.page)}` : ''}`;
      at.set(k, Math.max(at.get(k) || 0, l.count || 0));
    }
    console.log(`\nI couldn't measure these. Look at them yourself:`);
    for (const [reason, at] of why) {
      const list = [...at].map(([k, n]) => (n ? `${k} (${n})` : k));
      console.log(`   ${reason[0].toUpperCase()}${reason.slice(1)}.\n   ${list.slice(0, 12).join(', ')}${list.length > 12 ? ` and ${list.length - 12} more` : ''}`);
    }
  }
  if (report.rest.length) console.log(`\nI have ${report.rest.length} more. I'm being nice. (--all)`);
  console.log(`\n${c(2, `Marked page: ${join(opt.out, 'report.html')}`)}\n`);
}
process.exit(opt.strict && notes.some((n) => n.sev === 3) ? 1 : 0);
