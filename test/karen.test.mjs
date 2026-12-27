// Every rule gets a page that breaks it and a page that is close but fine.
// The second half matters more: a false note is worse than a missed one.
import { execFile } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, describe, test } from 'node:test';
import assert from 'node:assert/strict';

const CLI = new URL('../skills/karen/scripts/karen.mjs', import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), 'karen-test-'));
after(() => rmSync(dir, { recursive: true, force: true }));

let n = 0;
const run = (args) => new Promise((ok) => execFile('node', [CLI, ...args], { maxBuffer: 1e8 }, (e, stdout, stderr) => ok({ code: e ? e.code : 0, stdout, stderr })));
async function look(body, { css = '', width = '1200', attr = 'lang="en"', extra = [] } = {}) {
  const id = ++n, file = join(dir, `p${id}.html`), out = join(dir, `o${id}`);
  writeFileSync(file, `<!doctype html><html ${attr}><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>t</title><style>*{box-sizing:border-box;margin:0}body{font:16px/1.6 Arial,sans-serif;padding:40px;color:#222}${css}</style><body>${body}</body></html>`);
  const r = await run([file, '--all', '--wait', '0', '--width', width, '--out', out, ...extra]);
  assert.notEqual(r.code, 2, r.stderr);
  return JSON.parse(readFileSync(join(out, 'report.json'), 'utf8'));
}
const rules = (r) => r.notes.map((q) => q.rule);
const P = '<p>Lessons move with the water, and students hear about it first.</p>';

const CASES = [
  ['too-close', '<span style="background:#dde;padding:4px 1px;display:inline-block">Fresh bread</span>', '<span style="background:#dde;padding:6px 12px;display:inline-block">Fresh bread</span>'],
  ['too-close', '<h2>Today <span style="background:#dde;padding:4px 1px">new</span></h2>', '<h2>Today <span style="background:#dde;padding:4px 12px">new</span></h2>'],
  ['off-centre', '<a style="display:inline-block;background:#234;color:#fff;padding:18px 24px 8px">Order now</a>', '<a style="display:inline-block;background:#234;color:#fff;padding:12px 24px">Order now</a>'],
  ['off-centre', '<nav style="width:200px"><a style="display:inline-block;background:#234;color:#fff;padding:12px 34px 12px 20px">Order now</a></nav>', '<nav style="width:200px"><a style="display:block;background:#234;color:#fff;padding:12px 14px">Today</a><a style="display:block;padding:12px 14px">Lessons</a><a style="display:block;padding:12px 14px">Payments</a></nav>'],
  ['off-centre', '<a style="display:inline-block;background:#234;color:#fff;padding:12px 34px 12px 20px">Order now</a>', '<a style="display:inline-flex;height:48px;align-items:center;background:#234;color:#fff;padding:0 24px">Order now</a>'],
  ['escaped-text', '<div style="width:120px;background:#dde;padding:12px;white-space:nowrap">A long line that does not wrap</div>', '<div style="width:120px;background:#dde;padding:12px">A long line that does wrap</div>'],
  ['stuck-to-picture', '<figure><canvas width="200" height="100" style="background:#888;display:block"></canvas><figcaption style="line-height:1">The oven</figcaption></figure>', '<figure><canvas width="200" height="100" style="background:#888;display:block"></canvas><figcaption style="margin-top:12px">The oven</figcaption></figure>'],
  ['uneven-gaps', '<ul style="list-style:none;padding:0"><li style="margin-bottom:20px">One<li style="margin-bottom:20px">Two<li style="margin-bottom:26px">Three<li>Four</ul>', '<ul style="list-style:none;padding:0;display:grid;gap:20px"><li>One<li>Two<li>Three<li>Four</ul>'],
  ['uneven-gaps', '<nav style="display:flex"><a class="l" style="margin-right:18px">One</a><a class="l" style="margin-right:18px">Two</a><a class="l" style="margin-right:25px">Three</a><a class="l">Four</a></nav>', '<nav style="display:flex;gap:18px"><a class="l">One</a><a class="l">Two</a><a class="l on">Three</a><a class="l">Four</a><a class="l">Five</a></nav>'],
  ['almost-same-size', '<div style="display:flex;gap:20px;align-items:start">' + [120, 120, 126].map((h) => `<div class="c" style="height:${h}px;width:200px;border:1px solid #999;padding:20px">Card</div>`).join('') + '</div>', '<div style="display:flex;gap:20px">' + [1, 2, 3].map(() => `<div class="c" style="height:120px;width:200px;border:1px solid #999;padding:20px">Card</div>`).join('') + '</div>'],
  ['almost-aligned', `<div>${P}<p style="margin-left:3px">Three pixels in.</p>${P}${P}</div>`, `<div>${P}<p style="margin-left:32px">Indented on purpose.</p>${P}${P}</div>`],
  ['uneven-air', '<section style="background:#eef;padding:80px 40px 50px"><h2>Week</h2>' + P + P + '</section>', '<section style="background:#eef;padding:60px 40px"><h2>Week</h2>' + P + P + '</section>'],
  ['head-gap', [12, 12, 18].map((g) => `<div class="b" style="margin-bottom:60px"><h2 style="margin-bottom:${g}px">Title</h2>${P}</div>`).join(''), [12, 12, 12].map((g, i) => `<div class="b" style="margin-bottom:60px"><h2 style="margin-bottom:${g}px">${['Title', 'Typography', 'Air'][i]}</h2>${P}</div>`).join('')],
  ['wrong-family', `${P}<h3 style="margin:8px 0 30px">Deposits</h3>${P}`, `${P}<h3 style="margin:40px 0 8px">Deposits</h3>${P}`],
  ['overlap', `<div style="position:relative"><p>Lessons move with the water</p><p style="position:absolute;top:6px">Deposits land first</p></div>`, `<div>${P}${P}</div>`],
  ['overlap', `<div style="position:relative;width:220px"><p>Lessons move with the water and students hear first</p><p style="position:absolute;top:30px;left:20px">Deposits land first</p></div>`, `<p style="width:260px"><b>The whole family, all weights</b> <span>and it is yours for good, on every screen</span></p>`],
  ['contrast', '<p style="color:#aaa">Hard to read</p>', '<p style="color:#666">Easy to read</p>'],
  ['nested-corners', '<div style="border-radius:16px;padding:8px;background:#dde;width:300px"><div style="border-radius:16px;background:#fff;padding:30px">In</div></div>', '<div style="border-radius:16px;padding:8px;background:#dde;width:300px"><div style="border-radius:8px;background:#fff;padding:30px">In</div></div>'],
  ['sideways-scroll', '<div style="width:1400px;height:20px;background:#ccc"></div><p>Hi</p>', '<div style="overflow:auto"><div style="width:1400px;height:20px;background:#ccc"></div></div><p>Hi</p>'],
  ['cut-text', `<div style="height:36px;overflow:hidden;width:200px">${P}</div>`, `<div style="overflow:hidden;width:200px">${P}</div>`],
  ['lonely-word', '<h2 style="white-space:pre-line">Lessons move with the\ntide</h2>', '<h2 style="white-space:pre-line">Lessons move\nwith the tide</h2>'],
  ['full-stops', '<ul><li>It moves with the water.<li>It lands before the lesson<li>It reaches all the parents.</ul>', '<ul><li>It moves with the water.<li>It lands before the lesson.<li>It reaches all the parents.</ul>'],
  ['twin-sizes', '<p style="font-size:15px">One</p><p>Two</p>', '<p style="font-size:13px">One</p><p>Two</p>'],
  ['twin-colours', '<p style="color:#444">One</p><p style="color:#474747">Two</p>', '<p style="color:#222">One</p><p style="color:#666">Two</p>'],
  ['gradient-text', '<h1 style="background:linear-gradient(red,blue);-webkit-background-clip:text;color:transparent">Hi</h1>', '<h1>Hi</h1>'],
  ['violet-gradient', '<div style="background:linear-gradient(90deg,#6d28d9,#a855f7);height:80px"></div><p>Hi</p>', '<div style="background:linear-gradient(90deg,#14532d,#1e6b3d);height:80px"></div><p>Hi</p>'],
  ['emoji-icons', '<div>🚀</div><p>Fast</p><div>🔒</div><p>Safe</p>', '<p>We bake 🍞 every day</p><p>Come 🙂 early</p>'],
  ['contrast-on-picture', '<div style="background:linear-gradient(90deg,#fff 0 50%,#111 50%);padding:40px;width:700px"><p style="color:#fff">White words that run over the white half and the dark half of it</p></div>', '<div style="background:linear-gradient(90deg,#222,#111);padding:40px;width:700px"><p style="color:#fff">White words that run over the grey half and the dark half of it</p></div>'],
  ['dead-link', '<a href="#">Prices</a> <a href="#nope">Hours</a>', '<a href="#here">Prices</a> <a href="/x">Hours</a><p id="here">Here</p>'],
  ['old-year', '<p>© 2019 Bakery</p>', `<p>© 2019 to ${new Date().getFullYear()} Bakery</p>`],
  ['mixed-quotes', '<p>We don\'t close</p><p>We don\u2019t open</p>', '<p>We don\u2019t close</p><p>We don\u2019t open</p>'],
  ['word-twice', '<p>Bread that is baked in the the morning</p>', '<p>Bread that is baked in the morning, the best</p>'],
];

describe('each rule', { concurrency: 4 }, () => {
  CASES.forEach(([rule, bad, good], i) => {
    test(`${rule} (${i + 1})`, async () => {
      const [b, g] = await Promise.all([look(bad), look(good)]);
      assert.ok(rules(b).includes(rule), `missed it, saw: ${rules(b)}`);
      assert.ok(!rules(g).includes(rule), `false alarm: ${g.notes.find((q) => q.rule === rule)?.fact}`);
    });
  });
});

describe('the rest of her', { concurrency: 4 }, () => {
  test('Hebrew is measured by its own letters, and from the right', async () => {
    const line = '<p>לחם מחמצת שנאפה הבוקר</p>';
    const r = await look(`<div>${line}<p style="margin-right:4px">חלה לשבת</p>${line}${line}</div><a style="display:inline-block;background:#234;color:#fff;padding:18px 24px 6px">להזמנה</a>`, { attr: 'lang="he" dir="rtl"' });
    assert.ok(rules(r).includes('almost-aligned'));
    assert.ok(rules(r).includes('off-centre'));
  });
  test('a clean page gets a compliment and no notes', async () => {
    const r = await look(`<h1>Bread, daily</h1><p style="margin-top:16px">Baked at four, gone by noon.</p>`, { width: '1200,390' });
    assert.deepEqual(r.notes, []);
    assert.match(r.verdict, /really beautiful/);
  });
  test('data-karen-ignore keeps her away', async () => {
    assert.deepEqual((await look('<p>Fine</p><p data-karen-ignore style="color:#ccc">Faint on purpose</p>')).notes, []);
  });
  test('--since says what was fixed', async () => {
    const first = await look('<p style="color:#bbb">Hard to read</p>');
    const file = join(dir, 'before.json');
    writeFileSync(file, JSON.stringify(first));
    const second = await look('<p style="color:#444">Hard to read</p>', { extra: ['--since', file] });
    assert.equal(second.since.fixed.length, 1);
    assert.equal(second.since.still.length, 0);
  });
  test('--since says what a fix pushed', async () => {
    const app = join(dir, 'pushed.html'), out = join(dir, 'pushed');
    const write = (pad) => writeFileSync(app, `<!doctype html><title>t</title><meta name="viewport" content="width=device-width"><style>body{margin:0;font:16px Arial}</style><p style="margin:0;padding:20px">Closed on Saturday, open again on Sunday morning.</p><header style="padding:${pad}px 20px">Bread</header>`);
    write(10);
    await run([app, '--width', '390', '--wait', '0', '--out', out]);
    const old = join(dir, 'pushed-old.json');
    writeFileSync(old, readFileSync(join(out, 'report.json')));
    write(32);
    const again = await run([app, '--width', '390', '--wait', '0', '--out', out, '--since', old]);
    const [m] = JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).since.moved;
    assert.equal(m.what, 'header height');
    assert.equal(Math.round(m.is - m.was), 44);
    assert.match(again.stdout, /These moved/);
    writeFileSync(old, readFileSync(join(out, 'report.json')));
    await run([app, '--width', '390', '--wait', '0', '--out', out, '--since', old]);
    assert.deepEqual(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).since.moved, []);
  });
  test('a narrow thing to press is called narrow', async () => {
    const link = (css) => `<a href="/x" style="display:inline-block;${css}">Go</a>`;
    const r = await look(link('width:20px;height:44px'), { width: '390' });
    assert.match(r.notes.find((q) => q.rule === 'small-target').fact, /20px wide and 44px tall/);
    assert.ok(!rules(await look(link('width:44px;height:44px'), { width: '390' })).includes('small-target'));
  });
  test('words drawn as a picture are owned up to, icons and photos are not', async () => {
    const pic = (w, h, alt = '') => `<img width="${w}" height="${h}" alt="${alt}" src="data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='${w}' height='${h}'/%3E">`;
    const vh = '<span style="position:absolute;width:1px;height:1px;overflow:hidden;clip-path:inset(50%)">Fresh bread</span>';
    const [a, b, c] = await Promise.all([look(`<h1><span>${vh}${pic(400, 90)}</span></h1>${P}`), look(`<h1>${pic(400, 90, 'Fresh bread')}</h1>${P}`), look(`<button>${vh}${pic(24, 24)}</button>${pic(400, 300, 'A loaf on a table')}${P}`)]);
    assert.match(a.look[0].why, /drawn as a picture/);
    assert.match(b.look[0].text, /Fresh bread/);
    assert.deepEqual(c.look, []);
  });
  test('the small print in a footer is not the body text of a short page', async () => {
    const long = 'Lessons move with the water, and students hear about it before anyone else does.';
    const page = (main, foot = 14) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>t</title><style>body{font:18px Arial;padding:40px;margin:0}</style><main>${main}</main><footer><p style="font-size:${foot}px">${long}</p></footer></html>`;
    const app = mkdtempSync(join(tmpdir(), 'karen-foot-'));
    const go = async (files) => {
      files.forEach((f, i) => writeFileSync(join(app, `${i}.html`), f));
      await run([...files.map((_, i) => join(app, `${i}.html`)), '--all', '--wait', '0', '--width', '1200', '--out', join(app, 'out')]);
      return JSON.parse(readFileSync(join(app, 'out', 'report.json'), 'utf8')).notes.map((q) => q.rule);
    };
    const p = `<p>${long}</p>`;
    assert.ok(!(await go([page(p), page(p), page('<p>Sign in</p>')])).includes('pages-disagree'));
    assert.ok(!(await go([page(p), page(p), page(`<a href="/x"><p style="font-size:15px">${long}</p></a>`)])).includes('pages-disagree'));
    assert.ok((await go([page(p), page(p), page(`<p style="font-size:15px">${long}</p>`)])).includes('pages-disagree'));
    rmSync(app, { recursive: true, force: true });
  });
  test('--strict fails on something broken, and bad input exits 2', async () => {
    const file = join(dir, 's.html');
    writeFileSync(file, '<!doctype html><title>t</title><p style="color:#ddd">Lorem ipsum</p>');
    const [a, b] = await Promise.all([run([file, '--strict', '--out', join(dir, 's')]), run(['not a page'])]);
    assert.equal(a.code, 1);
    assert.equal(b.code, 2);
  });
  test('screens of one app are compared, and links that sign out are left alone', async () => {
    const page = (size) => `<!doctype html><html lang="en"><meta name="viewport" content="width=device-width"><title>t</title><style>body{font:16px Arial;padding:40px;margin:0}h1{font-size:${size}px}</style><nav>${['a', 'b', 'c', 'logout'].map((q) => `<a href="${q}.html">${q}</a>`).join(' ')}</nav><h1>Bread</h1></html>`;
    const app = mkdtempSync(join(tmpdir(), 'karen-app-'));
    for (const [q, size] of [['a', 40], ['b', 40], ['c', 36], ['logout', 40]]) writeFileSync(join(app, `${q}.html`), page(size));
    await run([join(app, 'a.html'), '--crawl', '6', '--all', '--width', '1200', '--out', join(app, 'out')]);
    const r = JSON.parse(readFileSync(join(app, 'out', 'report.json'), 'utf8'));
    rmSync(app, { recursive: true, force: true });
    assert.equal(r.pages.length, 3);
    assert.match(r.notes.find((q) => q.rule === 'pages-disagree').fact, /40px on 2 screens and 36px on c\.html/);
  });
  test('the keyboard: a hidden focus is a note, the browser\'s own ring is not', async () => {
    const link = '<a href="/x" style="padding:12px">Prices</a>';
    assert.ok(rules(await look(link, { css: 'a:focus{outline:none}' })).includes('no-focus'));
    assert.ok(!rules(await look(link)).includes('no-focus'));
  });
  test('--click opens what is hidden', async () => {
    const page = `<button onclick="d.hidden=false">Open</button><div id="d" hidden><p style="color:#ccc">Faint in here</p></div>`;
    assert.ok(!rules(await look(page)).includes('contrast'));
    assert.ok(rules(await look(page, { extra: ['--click', 'button'] })).includes('contrast'));
  });
  test('--render writes the report in another language, and escapes it', async () => {
    const out = join(dir, 'words');
    await run([new URL('../examples/almost.he.html', import.meta.url).pathname, '--width', '1200', '--out', out]);
    const words = join(dir, 'words.json');
    writeFileSync(words, JSON.stringify({ lang: 'he', verdict: 'וואו, יפה!', notes: [{ n: 1, says: 'זה לא באמצע <script>', fact: 'א', fix: 'ב' }], ideas: [{ says: 'רעיון', why: 'כי' }] }));
    await run(['--render', words, '--out', out]);
    const page = readFileSync(join(out, 'report.html'), 'utf8');
    assert.match(page, /lang="he" dir="rtl"/);
    assert.ok(page.includes('וואו, יפה!') && page.includes('רעיון') && !page.includes('<script>'));
  });
  test('six notes unless asked for more', async () => {
    const out = join(dir, 'six');
    await run([new URL('../examples/almost.html', import.meta.url).pathname, '--out', out]);
    assert.equal(JSON.parse(readFileSync(join(out, 'report.json'), 'utf8')).notes.length, 6);
  });
});
