// The page Karen hands you. One file, nothing loaded from outside.
import { readFileSync } from 'node:fs';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const img = (file, type) => `data:image/${type};base64,${readFileSync(file).toString('base64')}`;

const RTL = /^(he|ar|fa|ur|yi)\b/;

// `w` holds Claude's own choice of notes, in the reader's language:
// { lang, verdict, notes: [{ n, says, fact, fix }], ideas: [{ says, why }], ideasTitle, footer }
export function html(r, w = {}) {
  const lang = /^[a-z]{2,3}(-[A-Za-z0-9]+)*$/.test(w.lang || '') ? w.lang : 'en';
  const list = w.notes ? w.notes.map((q, i) => ({ ...r.notes.find((n) => n.n === q.n), ...q, n: i + 1 })) : r.notes;
  const ideas = (w.ideas || []).map((q) => `<li><h3>${esc(q.says)}</h3><p>${esc(q.why)}</p></li>`).join('');
  const notes = list.map((n) => `
    <li class="note">
      <div class="words">
        <h2><span class="n">${n.n}</span><span>${esc(n.says)}</span></h2>
        <p dir="auto">${esc(n.fact)}</p>
        <p class="fix">${esc(n.fix)}</p>
        ${n.where?.[0] ? `<p class="at" dir="ltr"><code>${esc(n.where[0].selector)}</code></p>` : ''}
        ${n.measuredAt ? `<p class="at" dir="ltr">${w.lang ? '' : `${esc(n.weight)}, `}${r.pages?.length > 1 ? `${esc(n.page)}, ` : ''}${n.measuredAt}px</p>` : ''}
      </div>
      ${n.crop ? `<img src="${img(n.crop, 'jpeg')}" alt="${esc(n.fact)}">` : ''}
    </li>`).join('');
  return `<!doctype html>
<html lang="${lang}" dir="${RTL.test(lang) ? 'rtl' : 'ltr'}">
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<title>Karen: ${esc(r.title || r.page)}</title>
<style>
  :root { --ink: #1d1b19; --soft: #625c55; --paper: #fbfaf7; --line: #dcd7ce; --pen: #c81e1a; }
  * { box-sizing: border-box; margin: 0; }
  body { background: var(--paper); color: var(--ink); font: 400 17px/1.55 ui-sans-serif, system-ui, "Segoe UI", sans-serif; }
  main { max-width: 1120px; margin: 0 auto; padding: 72px 24px; }
  h1 { font: 500 clamp(32px, 5vw, 52px)/1.12 ui-serif, Georgia, "Times New Roman", serif; max-width: 20ch; text-wrap: balance; }
  .page { color: var(--soft); margin-bottom: 20px; overflow-wrap: anywhere; }
  .since { margin-top: 24px; }
  ol { list-style: none; padding: 0; margin-top: 64px; }
  .note { display: grid; grid-template-columns: minmax(0, 5fr) minmax(0, 7fr); gap: 40px; padding: 40px 0; border-top: 1px solid var(--line); align-items: start; }
  h2 { display: flex; gap: 12px; font: 500 24px/1.3 ui-serif, Georgia, "Times New Roman", serif; margin-bottom: 16px; text-wrap: balance; }
  .n { color: var(--pen); }
  .fix { margin-top: 8px; font-weight: 600; }
  .at { margin-top: 16px; color: var(--soft); overflow-wrap: anywhere; }
  .at + .at { margin-top: 4px; }
  code { font-family: ui-monospace, Menlo, Consolas, monospace; font-size: 14px; }
  img { display: block; width: 100%; height: auto; border: 1px solid var(--line); }
  .ideas { padding: 40px 0 56px; border-top: 1px solid var(--line); }
  .ideas ul { list-style: none; padding: 0; display: grid; gap: 24px; max-width: 62ch; }
  h3 { font: 600 17px/1.45 inherit; font-family: inherit; }
  [dir=rtl] h1, [dir=rtl] h2 { font-family: ui-sans-serif, system-ui, "Segoe UI", Arial, sans-serif; font-weight: 600; }
  [dir=rtl] .at, [dir=rtl] .from { text-align: right; }
  footer { padding-top: 40px; border-top: 1px solid var(--line); color: var(--soft); }
  .from { margin-top: 16px; max-width: 60ch; }
  .from a { color: var(--ink); }
  @media (max-width: 760px) { main { padding: 48px 20px; } .note { grid-template-columns: minmax(0, 1fr); gap: 24px; } ol { margin-top: 40px; } }
</style>
<main>
  <p class="page"><bdi>${esc(r.page)}</bdi></p>
  <h1>${esc(w.verdict || r.verdict)}</h1>
  ${r.since && !w.lang ? `<p class="since">Since last time: ${r.since.fixed.length} fixed, ${r.since.still.length} not. I noticed.</p>` : ''}
  <ol>${notes}
  </ol>
  ${ideas ? `<section class="ideas"><h2>${esc(w.ideasTitle || 'If it were mine')}</h2><ul>${ideas}</ul></section>` : ''}
  <footer>${w.lang ? esc(w.footer) : r.rest.length ? `I have ${r.rest.length} more. I'm being nice.` : 'That is everything. I looked twice.'}
    <p class="from" lang="en" dir="ltr">Karen is free and open source, from the maker of <a href="https://flashdsm.com/?utm_source=karen&amp;utm_medium=report">Flash DSM</a>, the design system your AI agent reads before it builds.</p></footer>
</main>
</html>
`;
}
