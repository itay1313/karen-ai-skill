// Runs inside the page. Returns what Karen measured, in page pixels.
// Distances are taken to the letters (cap height and baseline), not to the line box.
(opts) => {
  const RULES = {};
  const found = [];
  const W = innerWidth;
  const sx = scrollX, sy = scrollY;
  const r1 = (n) => Math.round(n * 10) / 10;
  const px = (n) => `${r1(n)}px`;
  const root = opts.scope ? document.querySelector(opts.scope) : document.body;
  if (!root) return { error: `Nothing on the page matches ${opts.scope}` };
  const skip = new Set(opts.ignore || []);

  // ---------- colour ----------
  const cv = document.createElement('canvas');
  cv.width = cv.height = 1;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const colours = new Map();
  const rgba = (c) => {
    if (!colours.has(c)) {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = 'rgba(0,0,0,0)';
      ctx.fillStyle = c;
      ctx.fillRect(0, 0, 1, 1);
      const d = ctx.getImageData(0, 0, 1, 1).data;
      colours.set(c, [d[0], d[1], d[2], d[3] / 255]);
    }
    return colours.get(c);
  };
  const over = (a, b) => [0, 1, 2].map((i) => a[i] * a[3] + b[i] * (1 - a[3])).concat(1);
  const lin = (v) => ((v /= 255) <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);
  const lum = (c) => 0.2126 * lin(c[0]) + 0.7152 * lin(c[1]) + 0.0722 * lin(c[2]);
  const contrast = (a, b) => {
    const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
    return (x + 0.05) / (y + 0.05);
  };
  const oklab = (c) => {
    const [r, g, b] = c.map(lin);
    const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
    const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
    const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
    return [
      0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s,
      1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s,
      0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s,
    ];
  };
  const hex = (c) => '#' + c.slice(0, 3).map((v) => Math.round(v).toString(16).padStart(2, '0')).join('');

  // ---------- elements ----------
  const styles = new Map();
  const cs = (el) => styles.get(el) || (styles.set(el, getComputedStyle(el)), styles.get(el));
  const rects = new Map();
  const box = (el) => {
    if (!rects.has(el)) {
      const r = el.getBoundingClientRect();
      rects.set(el, { l: r.left + sx, t: r.top + sy, r: r.right + sx, b: r.bottom + sy, w: r.width, h: r.height });
    }
    return rects.get(el);
  };
  const vis = new Map();
  const visible = (el) => {
    if (!vis.has(el)) {
      let ok = el.checkVisibility ? el.checkVisibility({ opacityProperty: true, visibilityProperty: true }) : true;
      if (ok) {
        const b = box(el);
        ok = b.w > 2 && b.h > 2 && b.r > 0 && b.l < W && b.b > 0;
        // Visually hidden text for screen readers.
        const s = cs(el);
        if (s.clipPath === 'inset(50%)' || s.clip === 'rect(0px, 0px, 0px, 0px)') ok = false;
      }
      if (ok && el.closest('[data-karen-ignore]')) ok = false;
      vis.set(el, ok);
    }
    return vis.get(el);
  };
  const up = function* (el) { for (let e = el; e && e.nodeType === 1; e = e.parentElement) yield e; };
  const pinned = (el) => { for (const e of up(el)) if (/fixed|sticky/.test(cs(e).position)) return true; return false; };
  const turned = (el) => {
    for (const e of up(el)) {
      const t = cs(e).transform;
      if (t && t !== 'none') {
        const m = new DOMMatrixReadOnly(t);
        if (!m.is2D || Math.abs(m.b) > 0.001 || Math.abs(m.a - 1) > 0.001) return true;
      }
      if (cs(e).rotate !== 'none') return true;
    }
    return false;
  };
  const classes = (el) => (typeof el.className === 'string' ? el.className.trim().split(/\s+/).filter(Boolean) : []);
  const sig = (el) => el.tagName + '.' + classes(el).sort().join('.');
  const selector = (el) => {
    const parts = [];
    for (const e of up(el)) {
      if (e === document.documentElement) break;
      if (e.id && /^[A-Za-z][\w-]*$/.test(e.id)) { parts.unshift('#' + e.id); break; }
      const tag = e.tagName.toLowerCase();
      if (tag === 'body') { if (!parts.length) parts.unshift('body'); break; }
      const c = classes(e).filter((x) => /^[A-Za-z][\w-]*$/.test(x))[0];
      let p = c ? `${tag}.${c}` : tag;
      const same = e.parentElement ? [...e.parentElement.children].filter((k) => k.tagName === e.tagName) : [];
      if (same.length > 1) p += `:nth-of-type(${same.indexOf(e) + 1})`;
      parts.unshift(p);
      if (document.querySelectorAll(parts.join(' > ')).length === 1) break;
    }
    return parts.join(' > ');
  };
  const words = (el) => (el.innerText || el.getAttribute('aria-label') || el.alt || '').replace(/\s+/g, ' ').trim().slice(0, 60);

  const note = (rule, sev, fact, fix, els, area) => {
    if (skip.has(rule)) return;
    els = [].concat(els);
    const b = area || box(els[0]);
    found.push({
      rule, sev, fact, fix,
      rect: { x: b.l, y: b.t, w: b.r - b.l, h: b.b - b.t },
      where: els.slice(0, 6).map((e) => ({ selector: selector(e), text: words(e) })),
      count: /^(uneven-gaps|overlap|stuck-together)$/.test(rule) ? 1 : els.length,
      kind: sig(els[0]),
    });
  };

  // ---------- letters ----------
  const HEB = /[\u0590-\u05FF]/, LAT = /[A-Za-z0-9\u00C0-\u024F]/;
  const metrics = new Map();
  const measure = (s) => {
    const font = `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`;
    if (!metrics.has(font)) {
      ctx.font = font;
      const H = ctx.measureText('H'), x = ctx.measureText('x'), h = ctx.measureText('\u05D4'), p = ctx.measureText('p');
      metrics.set(font, {
        asc: H.fontBoundingBoxAscent, desc: H.fontBoundingBoxDescent,
        cap: H.actualBoundingBoxAscent, x: x.actualBoundingBoxAscent,
        heb: h.actualBoundingBoxAscent, tail: p.actualBoundingBoxDescent,
      });
    }
    return metrics.get(font);
  };
  const EMOJI = /\p{Extended_Pictographic}/u;
  const units = [];
  const NOTEXT = /^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE|SVG|TEXTAREA|SELECT|OPTION|IFRAME|CANVAS|CODE|PRE|KBD|TITLE)$/i;
  // A tag or a button inside a sentence has a box of its own, so it is measured on its own.
  const hasBox = (e) => cs(e).display !== 'inline' || rgba(cs(e).backgroundColor)[3] > 0.04 || parseFloat(cs(e).borderTopWidth) > 0;
  const walk = (el) => {
    if (NOTEXT.test(el.tagName) || el.closest('svg')) return;
    const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.data.trim());
    if (own && visible(el)) {
      const s = cs(el), m = measure(s);
      const lines = [];
      const own = [...el.querySelectorAll('*')].filter((e) => !e.closest('svg') && visible(e) && hasBox(e));
      const tw = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      const range = document.createRange();
      let text = '';
      for (let n; (n = tw.nextNode());) {
        if (!n.data.trim() || !visible(n.parentElement) || own.some((e) => e.contains(n))) continue;
        text += n.data;
        range.selectNodeContents(n);
        for (const r of range.getClientRects()) {
          if (r.width < 1) continue;
          const mid = r.top + r.height / 2 + sy;
          const line = lines.find((q) => mid > q.t && mid < q.b);
          if (line) {
            line.l = Math.min(line.l, r.left + sx); line.r = Math.max(line.r, r.right + sx);
          } else lines.push({ l: r.left + sx, r: r.right + sx, t: r.top + sy, b: r.bottom + sy });
        }
      }
      text = text.replace(/\s+/g, ' ').trim();
      if (lines.length && text) {
        const heb = HEB.test(text), lat = LAT.test(text);
        const cap = heb ? m.heb : m.cap;
        const tail = heb ? /[\u05E7\u05DA\u05DF\u05E3\u05E5]/.test(text) : /[gjpqy,;]/.test(text);
        for (const q of lines) {
          q.base = q.t + (q.b - q.t - m.asc - m.desc) / 2 + m.asc;
          q.top = q.base - cap;
          q.bottom = q.base + (tail ? m.tail : 0);
          // Lower-case labels may be centred on the cap height or on the x-height. Karen accepts both.
          q.mids = heb ? [q.base - m.heb / 2] : /[A-Z0-9]/.test(text) && s.textTransform === 'uppercase'
            ? [q.base - m.cap / 2] : [q.base - m.cap / 2, q.base - m.x / 2];
        }
        const fs = parseFloat(s.fontSize);
        const u = {
          el, s, text, lines, fs, heb, readable: heb || lat, cap,
          l: Math.min(...lines.map((q) => q.l)), r: Math.max(...lines.map((q) => q.r)),
          t: Math.min(...lines.map((q) => q.top)), b: Math.max(...lines.map((q) => q.bottom)), base: Math.max(...lines.map((q) => q.base)),
          pinned: pinned(el), turned: turned(el), rtl: s.direction === 'rtl',
          head: /^H[1-6]$/.test(el.tagName),
        };
        if (u.r > 0 && u.l < W) units.push(u);
      }
      for (const e of own) if (!own.some((o) => o !== e && o.contains(e))) walk(e);
      return;
    }
    for (const k of el.children) walk(k);
  };
  walk(root);
  // Decoration: hidden from readers, struck out, or letters split up for an animation.
  for (const u of units) u.decor = !!u.el.closest('[aria-hidden=true]') || u.s.textDecorationLine.includes('line-through') || (u.text.length === 1 && !EMOJI.test(u.text) && !/\d/.test(u.text));
  const slides = (el) => { for (const e of up(el)) if (e !== document.body && e !== document.documentElement && /hidden|clip|auto|scroll/.test(cs(e).overflowX) && e.scrollWidth > e.clientWidth + 4) return true; return false; };
  const flat = units.filter((u) => !u.turned && !u.decor);
  const media = [...root.querySelectorAll('img,video,canvas,picture>img,svg')]
    .filter((e) => visible(e) && !e.parentElement.closest('svg'));
  const all = [...root.querySelectorAll('*')].filter((e) => !e.closest('svg') && visible(e));

  // ---------- boxes ----------
  const backdrop = (el) => {
    const stack = [];
    for (const e of up(el)) {
      const s = cs(e);
      if (s.backgroundImage !== 'none') return null;
      const c = rgba(s.backgroundColor);
      if (c[3] > 0) stack.push(c);
      if (c[3] >= 0.999) break;
    }
    return stack.reduceRight((b, c) => over(c, b), [255, 255, 255, 1]);
  };
  const edges = new Map();
  const edge = (el) => {
    if (edges.has(el)) return edges.get(el);
    const s = cs(el), out = { t: 0, r: 0, b: 0, l: 0, fill: false };
    for (const [k, n] of [['t', 'Top'], ['r', 'Right'], ['b', 'Bottom'], ['l', 'Left']]) {
      const w = parseFloat(s[`border${n}Width`]);
      if (w > 0 && s[`border${n}Style`] !== 'none' && rgba(s[`border${n}Color`])[3] > 0.04) out[k] = w;
    }
    const c = rgba(s.backgroundColor);
    if (s.backgroundImage !== 'none' && s.webkitBackgroundClip !== 'text') out.fill = true;
    else if (c[3] > 0.04 && el.parentElement) {
      const under = backdrop(el.parentElement);
      const mine = under && over(c, under);
      out.fill = !under || Math.hypot(...oklab(mine).map((v, i) => v - oklab(under)[i])) > 0.012;
    }
    out.any = out.fill || out.t || out.r || out.b || out.l;
    edges.set(el, out);
    return out;
  };
  const frame = (el) => {
    for (const e of up(el)) {
      if (e === document.body || e === document.documentElement) return null;
      if (edge(e).any) return e;
    }
    return null;
  };
  for (const u of units) u.frame = frame(u.el);
  const mode = (list, tol = 0.6) => {
    let best = null;
    for (const v of list) {
      const n = list.filter((x) => Math.abs(x - v) <= tol).length;
      if (!best || n > best.n) best = { v, n };
    }
    return best;
  };
  const kidsOf = new Map();
  for (const e of all) {
    const p = e.parentElement;
    if (!p || p.closest('[aria-hidden=true]')) continue;
    if (/absolute|fixed/.test(cs(e).position)) continue;
    if (!kidsOf.has(p)) kidsOf.set(p, []);
    kidsOf.get(p).push(e);
  }
  const twins = [...kidsOf].map(([p, k]) => [p, k.filter((e) => sig(e) === sig(k[Math.min(1, k.length - 1)]))])
    .filter(([p, k]) => k.length >= 3 && !turned(p));

  // ========== 1. too close ==========
  for (const u of flat) {
    if (!u.readable) continue;
    // The window's own edge.
    if (!u.pinned && u.lines.length && (u.l < 12 || u.r > W - 12) && u.l >= -1 && u.r <= W + 1 && u.r - u.l < W && !slides(u.el)) {
      const d = Math.min(u.l, W - u.r);
      note('window-edge', 2, `The text stands ${px(Math.max(0, d))} from the edge of the window.`, `Give the page a side margin of at least 16px.`, u.el, u);
    }
    if (!u.frame) continue;
    const f = u.frame, e = edge(f), b = box(f);
    if (b.w >= W - 1 && !e.t && !e.b) continue;
    const big = b.h > 90 && b.w > 160;
    const needX = big ? 12 : Math.max(5, Math.min(8, u.fs * 0.45));
    const needY = big ? 10 : Math.max(3, u.fs * 0.28);
    const sides = [
      ['left', e.fill || e.l, u.l - b.l - e.l, needX, b.w < W - 1],
      ['right', e.fill || e.r, b.r - e.r - u.r, needX, b.w < W - 1],
      ['top', e.fill || e.t, u.t - b.t - e.t, needY, true],
      ['bottom', e.fill || e.b, b.b - e.b - u.b, needY, true],
    ].filter((q) => q[1] && q[4]);
    const out = sides.filter((q) => q[2] < -2);
    const free = /absolute|fixed/.test(cs(u.el).position);
    if (out.length && !free && u.fs < 64 && !/auto|scroll|hidden|clip/.test(cs(f).overflowX)) {
      note('escaped-text', 3, `The text runs ${px(-out[0][2])} out of its box on the ${out[0][0]}.`, `Let the box grow with the words, or let the words wrap.`, u.el, u);
    } else {
      const tight = sides.filter((q) => q[2] >= -2 && q[2] < q[3] - 0.5).sort((a, c) => a[2] / a[3] - c[2] / c[3]);
      if (tight.length) {
        const q = tight[0];
        note('too-close', q[2] < q[3] / 2 ? 2 : 1, `${px(Math.max(0, q[2]))} between the letters and the ${q[0]} edge of the box.`, `Give it at least ${Math.round(q[3])}px on the ${q[0]}, measured to the letters.`, u.el, b.h < 400 ? b : u);
      }
    }
  }
  const pics = media.filter((m) => box(m).w >= 80 && box(m).h >= 60 && !turned(m));
  for (const m of pics) {
    const b = box(m);
    for (const u of flat) {
      if (u.pinned || m.contains(u.el)) continue;
      const near = m.parentElement?.parentElement?.contains(u.el) || m.parentElement?.contains(u.el);
      if (!near) continue;
      const overX = Math.min(u.r, b.r) - Math.max(u.l, b.l), overY = Math.min(u.b, b.b) - Math.max(u.t, b.t);
      const v = overX > 8 ? Math.max(u.t - b.b, b.t - u.b) : null;
      const h = overY > 4 ? Math.max(u.l - b.r, b.l - u.r) : null;
      const d = v !== null ? v : h;
      if (d !== null && d >= 0 && d < 8) {
        note('stuck-to-picture', 2, `The text stands ${px(d)} from the picture.`, `Give a caption or a title 12 to 16px of air, the same everywhere.`, u.el,
          { l: Math.min(u.l, u.l), r: u.r, t: Math.min(u.t, b.b - 24), b: Math.max(u.b, b.b) });
      }
    }
  }
  const order = flat.filter((u) => !u.pinned).sort((a, b) => a.t - b.t);
  // Line against line. The box around a text that wraps also covers words that aren't its own.
  const collide = (a, b) => a.lines.some((p) => b.lines.some((q) => Math.min(p.r, q.r) - Math.max(p.l, q.l) >= 6 && Math.min(p.bottom, q.bottom) - Math.max(p.top, q.top) > 3));
  for (let i = 0; i < order.length; i++) {
    const a = order[i];
    for (let j = i + 1; j < order.length; j++) {
      const b = order[j];
      if (b.t > a.b + 12) break;
      const x = Math.min(a.r, b.r) - Math.max(a.l, b.l), y = b.t - a.b;
      if (x < 6 || a.el.contains(b.el) || b.el.contains(a.el)) continue;
      // Lines of one headline may be set tight on purpose.
      const title = a.el.closest('h1,h2,h3,h4,h5,h6,[role=heading]');
      if (title && title.contains(b.el)) continue;
      const near = a.el.parentElement === b.el.parentElement || a.el.parentElement?.parentElement === b.el.parentElement?.parentElement;
      if (y < -3) {
        if (collide(a, b)) note('overlap', 3, `Two texts are printed over each other: "${a.text.slice(0, 28)}" and "${b.text.slice(0, 28)}".`, `Give them room, or take one out of the flow on purpose.`, [b.el, a.el], { l: Math.min(a.l, b.l), r: Math.max(a.r, b.r), t: Math.min(a.t, b.t), b: Math.max(a.b, b.b) });
      } else if (near && y >= -3 && y < Math.min(a.fs, b.fs) * 0.35 && a.frame === b.frame) {
        note('stuck-together', 2, `${px(Math.max(0, y))} between "${a.text.slice(0, 28)}" and the text under it.`, `Open the gap to at least half the text size.`, [b.el, a.el], { l: Math.min(a.l, b.l), r: Math.max(a.r, b.r), t: a.t, b: b.b });
      }
    }
  }

  // ========== 2. not in the middle ==========
  const inside = (f) => flat.filter((u) => f.contains(u.el));
  const seen = new Set();
  for (const u of flat) {
    const f = u.frame;
    if (!f || seen.has(f) || !u.readable) continue;
    seen.add(f);
    const e = edge(f), b = box(f);
    if (b.h > 90 || u.lines.length !== 1) continue;
    if (units.filter((q) => f.contains(q.el)).length !== 1) continue;
    const drawn = (e, w) => !/^(none|normal|"")$/.test(getComputedStyle(e, w).content);
    if ([f, u.el].some((q) => drawn(q, '::before') || drawn(q, '::after'))) continue;
    const prev = f.previousElementSibling;
    const topLine = e.fill || e.t || (prev && visible(prev) && edge(prev).b && Math.abs(box(prev).b - b.t) < 1);
    if (topLine && (e.fill || e.b) && !(e.fill && b.w >= W - 1)) {
      const mid = (b.t + e.t + b.b - e.b) / 2;
      const offs = u.lines[0].mids.map((m) => m - mid);
      const least = offs.reduce((p, q) => (Math.abs(q) < Math.abs(p) ? q : p));
      if (offs.every((o) => Math.sign(o) === Math.sign(least)) && Math.abs(least) > Math.max(1.4, u.fs * 0.08)) {
        const top = u.lines[0].top - b.t - e.t, bot = b.b - e.b - u.lines[0].base;
        note('off-centre', Math.abs(least) >= 2.5 ? 2 : 1, `${px(top)} above the letters, ${px(bot)} below. The text sits ${px(Math.abs(least))} too ${least > 0 ? 'low' : 'high'}.`,
          `Move ${px(Math.abs(least))} of padding from the ${least > 0 ? 'top' : 'bottom'} to the ${least > 0 ? 'bottom' : 'top'}.`, f);
      }
    }
    const media1 = f.querySelector('svg,img');
    if ((e.fill || (e.l && e.r)) && !media1 && b.w < 420 && /BUTTON|^A$/.test(f.tagName)) {
      const L = u.l - b.l - e.l, R = b.r - e.r - u.r;
      // Rows of a menu share one left (or right) edge. That is a list, not a crooked button.
      const row = flat.some((q) => q !== u && !f.contains(q.el) && f.parentElement.contains(q.el) && q.t !== u.t && (Math.abs(q.l - u.l) < 1.5 || Math.abs(q.r - u.r) < 1.5));
      if (Math.abs(L - R) > 2.5 && !row) note('off-centre', 2, `${px(L)} on the left of the label, ${px(R)} on the right.`, `Make the side padding equal.`, f);
    }
  }
  // An icon and the word beside it.
  for (const m of media) {
    const b = box(m);
    if (b.h > 40 || b.w > 40 || turned(m)) continue;
    const u = flat.find((q) => q.readable && q.lines.length === 1 && (q.el === m.parentElement || q.el.parentElement === m.parentElement || q.el.parentElement === m.parentElement?.parentElement)
      && Math.min(Math.abs(q.l - b.r), Math.abs(b.l - q.r)) < 24 && q.t < b.b && q.b > b.t);
    if (!u) continue;
    const c = (b.t + b.b) / 2;
    const offs = u.lines[0].mids.map((v) => c - v);
    const least = offs.reduce((p, q) => (Math.abs(q) < Math.abs(p) ? q : p));
    if (offs.every((o) => Math.sign(o) === Math.sign(least)) && Math.abs(least) > Math.max(1.5, u.fs * 0.1) && Math.abs(least) < 14)
      note('icon-off-centre', Math.abs(least) >= 3 ? 2 : 1, `The icon sits ${px(Math.abs(least))} ${least > 0 ? 'lower' : 'higher'} than the word beside it.`, `Align the icon to the middle of the letters, not of the line box.`, m, { l: Math.min(b.l, u.l), r: Math.max(b.r, u.r), t: Math.min(b.t, u.t), b: Math.max(b.b, u.b) });
  }

  // ========== 3. uneven ==========
  for (const [p, k] of twins) {
    const rows = [];
    for (const e of [...k].sort((a, b) => box(a).t - box(b).t || box(a).l - box(b).l)) {
      const b = box(e), row = rows.find((q) => Math.min(q.b, b.b) - Math.max(q.t, b.t) > Math.min(b.h, q.b - q.t) * 0.5);
      if (row) { row.k.push(e); row.b = Math.max(row.b, b.b); row.t = Math.min(row.t, b.t); } else rows.push({ t: b.t, b: b.b, k: [e] });
    }
    const kids = kidsOf.get(p);
    const next = (g) => Math.abs(kids.indexOf(g.a) - kids.indexOf(g.b)) === 1; // nothing else stands between them
    const check = (gaps, axis) => {
      gaps = gaps.filter(next);
      if (gaps.length < 2) return;
      const vals = gaps.map((g) => g.v);
      const m = mode(vals);
      const odd = gaps.filter((g) => Math.abs(g.v - m.v) > 0.9);
      if (!odd.length) return;
      if (vals.length > 2 && m.n / vals.length < 0.5) return;
      if (vals.length === 2 && Math.abs(vals[0] - vals[1]) > 16) return;
      const o = odd[0];
      note('uneven-gaps', Math.abs(o.v - m.v) >= 3 ? 2 : 1, `Gaps ${axis}: ${vals.slice(0, 8).map(r1).join(', ')}px. One of these is not like the others.`, `Use one gap for all of them (${r1(m.v)}px), set on the parent, not on the children.`, [o.b, o.a], o.area);
    };
    if (rows.length === k.length) {
      const s = rows.map((q) => q.k[0]);
      check(s.slice(1).map((e, i) => ({ a: s[i], b: e, v: box(e).t - box(s[i]).b, area: { l: box(e).l, r: box(e).r, t: box(s[i]).b - 14, b: box(e).t + 14 } })).filter((g) => g.v >= 0), 'down the list');
    } else for (const row of rows) {
      const s = row.k.sort((a, b) => box(a).l - box(b).l);
      check(s.slice(1).map((e, i) => ({ a: s[i], b: e, v: box(e).l - box(s[i]).r, area: { l: box(s[i]).r - 2, r: box(e).l + 2, t: box(e).t, b: box(e).b } })).filter((g) => g.v >= 0), 'across the row');
      // Things of one kind have one size.
      if (s.length >= 2 && box(s[0]).h > 60 && s.every((e) => edge(e).any || e.tagName === 'IMG' || e.tagName === 'FIGURE')) {
        const hs = s.map((e) => box(e).h), dh = Math.max(...hs) - Math.min(...hs);
        if (dh > 1.5 && dh < 40) note('almost-same-size', 2, `Heights in one row: ${hs.map(r1).join(', ')}px.`, `Stretch the row so they share one height.`, s[hs.indexOf(Math.min(...hs))]);
        const ws = s.map((e) => box(e).w), dw = Math.max(...ws) - Math.min(...ws);
        if (dw > 1.5 && dw < 24 && box(s[0]).w > 120) note('almost-same-size', 2, `Widths in one row: ${ws.map(r1).join(', ')}px.`, `Give them equal columns: repeat(${s.length}, minmax(0, 1fr)).`, s[ws.indexOf(Math.min(...ws))]);
      }
    }
    // Pictures inside twins.
    const imgs = k.map((e) => [...e.querySelectorAll('img,video')].find((m) => visible(m) && box(m).w > 60)).filter(Boolean);
    if (imgs.length >= 3 && imgs.length === k.length) {
      const hs = imgs.map((m) => box(m).h), m = mode(hs, 1), odd = imgs.filter((_, i) => Math.abs(hs[i] - m.v) > 1.5);
      if (odd.length && m.n >= imgs.length / 2) note('almost-same-size', 2, `Picture heights: ${hs.slice(0, 6).map(r1).join(', ')}px.`, `Give pictures of one kind one aspect-ratio and object-fit: cover.`, odd);
    }
    // One pattern of punctuation.
    const ends = k.map((e) => flat.filter((u) => e.contains(u.el) && !u.head && !/^(A|BUTTON)$/.test(u.el.tagName) && u.text.split(' ').length > 3).pop()).filter(Boolean);
    const kind = ends.length && mode(ends.map((u) => ends.findIndex((o) => sig(o.el) === sig(u.el))), 0).v;
    const kindSig = ends.length && sig(ends[kind].el);
    for (let i = ends.length - 1; i >= 0; i--) if (sig(ends[i].el) !== kindSig) ends.splice(i, 1);
    if (ends.length >= 3) {
      const dot = ends.filter((u) => /[.!?\u2026]$/.test(u.text)), bare = ends.filter((u) => /[\p{L}\p{N})]$/u.test(u.text));
      if (dot.length && bare.length) {
        const few = dot.length < bare.length ? dot : bare;
        note('full-stops', 1, `${dot.length} of ${ends.length} end with a full stop and ${bare.length} don't.`, `Pick one and use it for the whole set.`, few.map((u) => u.el), few[0]);
      }
    }
  }
  // Air above and below what a coloured section holds.
  for (const e of all) {
    const b = box(e);
    if (b.w < W * 0.6 || b.h < 160 || b.h > 1600 || !edge(e).fill || e === root || pinned(e)) continue;
    const u = inside(e), m = media.filter((q) => e.contains(q) && box(q).h < b.h * 0.9);
    const boxes = all.filter((q) => q !== e && e.contains(q) && edge(q).any && box(q).h < b.h * 0.9).map(box);
    if (!u.length || media.some((q) => e.contains(q) && box(q).h >= b.h * 0.9)) continue;
    const top = Math.min(...u.map((q) => q.t), ...m.map((q) => box(q).t), ...boxes.map((q) => q.t)) - b.t;
    const bot = b.b - Math.max(...u.map((q) => q.base), ...m.map((q) => box(q).b), ...boxes.map((q) => q.b));
    const d = Math.abs(top - bot);
    if (top > 12 && bot > 12 && d >= 6 && d / Math.max(top, bot) < 0.45 && d / Math.max(top, bot) > 0.08)
      note('uneven-air', 2, `${px(top)} of air over the content of this section, ${px(bot)} under it.`, `Make them equal, measured to the letters.`, e);
  }
  // One distance from a head to what it introduces.
  const heads = flat.filter((u) => u.head && !u.pinned);
  const under = (h) => {
    let best = null;
    for (const u of flat) {
      if (u === h || u.t < h.b - 1) continue;
      if (Math.min(u.r, h.r) - Math.max(u.l, h.l) < 4 && Math.abs(u.l - h.l) > 4) continue;
      if (!best || u.t < best.t) best = u;
    }
    return best;
  };
  for (const tag of ['H2', 'H3']) {
    const list = heads.filter((h) => h.el.tagName === tag).map((h) => ({ h, n: under(h) }))
      .filter((q) => q.n && q.n.t - q.h.base < 120 && q.h.el.parentElement === q.n.el.parentElement).map((q) => ({ ...q, v: q.n.t - q.h.base }));
    if (list.length < 3) continue;
    const fam = list.filter((q) => sig(q.n.el) === sig(list[0].n.el) && sig(q.h.el.parentElement) === sig(list[0].h.el.parentElement) && Math.abs(q.n.fs - list[0].n.fs) < 0.5);
    if (fam.length < 3) continue;
    const m = mode(fam.map((q) => q.v), 1.2), odd = fam.filter((q) => Math.abs(q.v - m.v) > 1.9);
    if (odd.length && m.n >= 2) note('head-gap', 2, `From ${tag.toLowerCase()} to the text under it: ${fam.slice(0, 7).map((q) => r1(q.v)).join(', ')}px.`, `One distance for one job: ${r1(m.v)}px everywhere.`, odd.map((q) => q.h.el), { l: odd[0].h.l, r: Math.max(odd[0].h.r, odd[0].n.r), t: odd[0].h.t, b: odd[0].n.b });
  }
  for (const h of heads) {
    const p = h.el.previousElementSibling, n = h.el.nextElementSibling;
    if (!p || !n || !visible(p) || !visible(n) || h.el.tagName === 'H1' || cs(h.el.parentElement).display.includes('flex')) continue;
    const before = flat.filter((u) => p.contains(u.el)).pop(), after = flat.find((u) => n.contains(u.el));
    if (!before || !after || before.head || before.fs < 13 || before.text.length < 40) continue;
    const a = h.t - before.base, z = after.t - h.base;
    if (a > 0 && z > 0 && a <= z * 1.15) note('wrong-family', 2, `"${h.text.slice(0, 30)}" stands ${px(a)} from the text it ends and ${px(z)} from the text it opens.`, `A heading belongs to what follows. Put at least twice as much space above it as below.`, h.el, { l: h.l, r: h.r, t: before.b - 10, b: after.t + 10 });
  }

  // ========== 4. almost aligned ==========
  const groups = new Map();
  for (const u of flat) {
    if (u.pinned || /center|end/.test(u.s.textAlign) || (u.rtl ? u.s.textAlign === 'left' : u.s.textAlign === 'right')) continue;
    if (u.frame && box(u.frame).h < 70) continue;
    const c = cs(u.el.parentElement);
    if (/flex/.test(c.display) && /center|between|around/.test(c.justifyContent)) continue;
    const key = u.frame || document.body;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push({ u, v: u.rtl ? u.r : u.l });
  }
  for (const list of groups.values()) {
    for (const q of list) {
      const same = list.filter((o) => Math.abs(o.v - q.v) <= 0.75).length;
      if (same > 2) continue;
      const line = list.filter((o) => Math.abs(o.v - q.v) > 1.2 && Math.abs(o.v - q.v) <= 7 && Math.abs(o.u.t - q.u.t) < 900);
      const kin = line.filter((o) => o.u.el.parentElement === q.u.el.parentElement);
      const pool = line.length >= 3 ? line : kin;
      const m = pool.length >= 2 && mode(pool.map((o) => o.v), 0.75);
      if (m && m.n >= (pool === kin ? 2 : 3)) note('almost-aligned', 2, `Starts ${px(Math.abs(q.v - m.v))} ${q.v > m.v ? 'right' : 'left'} of the line that ${m.n} other texts stand on.`, `Put it on the same edge.`, q.u.el, q.u);
    }
  }

  // ========== 5. type and colour ==========
  const bySize = new Map(), byColour = new Map();
  for (const u of units) {
    if (!u.readable) continue;
    const k = r1(u.fs);
    (bySize.get(k) || bySize.set(k, []).get(k)).push(u);
    const c = u.s.color;
    (byColour.get(c) || byColour.set(c, []).get(c)).push(u);
  }
  const sizes = [...bySize.keys()].sort((a, b) => a - b);
  const pairs = [], odd = [];
  for (let i = 1; i < sizes.length; i++) {
    const [a, b] = [sizes[i - 1], sizes[i]];
    if (b < 30 && b - a <= 1.01 && b - a > 0.05) {
      const few = bySize.get(a).length < bySize.get(b).length ? a : b;
      pairs.push(`${a} and ${b}px`);
      odd.push(...bySize.get(few));
    }
  }
  if (pairs.length) note('twin-sizes', 1, `Text sizes that are nearly the same: ${pairs.join(', ')}.`, `Keep one of each pair.`, odd.map((u) => u.el), odd[0]);
  if (sizes.length > 8) note('too-many-sizes', 2, `${sizes.length} text sizes on one page: ${sizes.slice(0, 12).join(', ')}${sizes.length > 12 ? ' and so on' : 'px'}.`, `Four for text and one or two for headlines is a scale. This is a collection.`, root);
  const tiny = units.filter((u) => u.readable && !u.decor && u.fs < 12);
  if (tiny.length) note('tiny-text', 2, `Text at ${px(Math.min(...tiny.map((u) => u.fs)))}.`, `Nothing that is meant to be read goes under 12px.`, tiny.map((u) => u.el), tiny[0]);
  const cl = [...byColour.keys()].filter((c) => rgba(c)[3] > 0.99);
  const same = [], extra = [];
  for (let i = 0; i < cl.length; i++) for (let j = i + 1; j < cl.length; j++) {
    const d = Math.hypot(...oklab(rgba(cl[i])).map((v, n) => v - oklab(rgba(cl[j]))[n]));
    if (d > 0.0005 && d < 0.035) {
      const few = byColour.get(cl[i]).length < byColour.get(cl[j]).length ? cl[i] : cl[j];
      same.push(`${hex(rgba(cl[i]))} and ${hex(rgba(cl[j]))}`);
      extra.push(...byColour.get(few));
    }
  }
  if (same.length) note('twin-colours', 1, `Text colours that are nearly the same: ${same.slice(0, 5).join(', ')}.`, `Keep one of each pair and make it a variable.`, [...new Set(extra)].map((u) => u.el), extra[0]);
  const blind = [], photo = [];
  for (const u of units) {
    if (!u.readable || u.decor || u.s.webkitBackgroundClip === 'text' || u.s.webkitTextFillColor !== u.s.color) continue;
    if (u.el.closest('[disabled],[aria-disabled=true]')) continue;
    const bg = backdrop(u.el);
    const behind = media.some((m) => !u.el.contains(m) && !m.contains(u.el) && box(m).l < u.r && box(m).r > u.l && box(m).t < u.b && box(m).b > u.t);
    let a = 1;
    for (const e of up(u.el)) a *= parseFloat(cs(e).opacity);
    const c = rgba(u.s.color), large = u.fs >= 24 || (u.fs >= 18.66 && +u.s.fontWeight >= 700), need = large ? 3 : 4.5;
    if (!bg || behind) {
      // Over a picture the ground is read from the pixels, after this script is done.
      if (photo.length < 40 && !u.turned) photo.push({ ink: [c[0], c[1], c[2], c[3] * a], need, text: u.text.slice(0, 60), selector: selector(u.el), kind: sig(u.el),
        lines: u.lines.map((q) => ({ x: q.l, y: q.top, w: q.r - q.l, h: q.base - q.top })), rect: { x: u.l, y: u.t, w: u.r - u.l, h: u.b - u.t } });
      else blind.push(u);
      continue;
    }
    const ink = over([c[0], c[1], c[2], c[3] * a], bg), k = contrast(ink, bg);
    if (k < need - 0.05) note('contrast', k < need * 0.65 ? 3 : 2, `Contrast ${k.toFixed(1)}:1 (${hex(ink)} on ${hex(bg)}). It needs ${need}:1.`, `Darken the text or the ground until it reads.`, u.el, u);
  }
  for (const u of flat) {
    const avg = u.text.length / u.lines.length;
    if (!u.head && u.lines.length >= 3 && u.fs < 24) {
      const lh = (u.lines[u.lines.length - 1].base - u.lines[0].base) / (u.lines.length - 1) / u.fs;
      if (lh > 0.8 && lh < 1.32) note('tight-lines', 2, `Line height ${lh.toFixed(2)} on ${u.lines.length} lines of text.`, `Open it to 1.5.`, u.el, u);
      if (avg > 92) note('long-lines', 1, `About ${Math.round(avg)} characters in a line.`, `Cap it near 70: max-width: 65ch.`, u.el, u);
    }
    if (u.lines.length >= 2 && (/^H[1-3]$/.test(u.el.tagName) || (u.s.textAlign === 'center' && u.lines.length < 6)) && /\s/.test(u.text)) {
      const last = u.lines[u.lines.length - 1], wide = Math.max(...u.lines.map((q) => q.r - q.l));
      const lw = last.r - last.l, tail = u.text.split(' ').pop().length;
      if (lw < wide * 0.3 && lw <= (tail + 1.5) * u.fs * 0.75) note('lonely-word', u.head ? 2 : 1, `The last line is one word: "${u.text.split(' ').pop()}".`, `text-wrap: balance on headlines, pretty on text.`, u.el, u);
    }
  }

  // ========== 6. broken ==========
  const doc = document.scrollingElement;
  if (doc.scrollWidth > W + 1 && !/hidden|clip/.test(cs(document.documentElement).overflowX + cs(document.body).overflowX)) {
    const wide = all.filter((e) => box(e).r > W + 1 && ![...up(e.parentElement)].some((p) => p !== document.body && p !== document.documentElement && /auto|scroll|hidden|clip/.test(cs(p).overflowX)));
    const last = wide.filter((e) => !wide.some((o) => o !== e && e.contains(o)));
    const e = last[0] || wide[0] || document.body;
    note('sideways-scroll', 3, `The page is ${doc.scrollWidth - W}px wider than the window, so it slides sideways.`, `Let this element shrink or wrap.`, e);
  }
  if (W < 600 && !document.querySelector('meta[name=viewport]')) note('no-viewport', 3, `The page has no viewport tag, so a phone shows it as a shrunken desktop.`, `<meta name="viewport" content="width=device-width, initial-scale=1">`, document.body, { l: 0, r: W, t: 0, b: 60 });
  for (const u of flat) {
    if (u.pinned) continue;
    for (const p of up(u.el)) {
      const s = cs(p);
      if (/hidden|clip/.test(s.overflowY) && s.webkitLineClamp === 'none') {
        const b = box(p), cut = u.lines.find((q) => q.top < b.b - 1 && q.base > b.b + 1);
        if (cut && b.h > 8) { note('cut-text', 3, `A line of text is cut in half by its box.`, `Let the height follow the text (min-height, not height).`, u.el, { l: u.l, r: u.r, t: u.t, b: Math.min(u.b, b.b + 6) }); break; }
      }
    }
  }
  for (const m of media.filter((e) => e.tagName === 'IMG')) {
    const b = box(m);
    if (m.complete && !m.naturalWidth && m.currentSrc) { note('broken-picture', 3, `The picture doesn't load.`, `Fix the path or remove it.`, m); continue; }
    if (!m.naturalWidth || b.w < 40 || turned(m)) continue;
    const s = cs(m), pad = parseFloat(s.paddingLeft) + parseFloat(s.paddingTop);
    const k = (b.w / b.h) / (m.naturalWidth / m.naturalHeight);
    if (s.objectFit === 'fill' && !pad && (k > 1.03 || k < 0.97)) note('squashed-picture', 3, `The picture is ${k > 1 ? 'stretched' : 'squeezed'} by ${Math.round(Math.abs(k > 1 ? k - 1 : 1 - 1 / k) * 100)}%.`, `object-fit: cover, or the picture's own aspect-ratio.`, m);
  }
  for (const e of all) {
    const b = box(e), p = e.parentElement;
    if (!p || b.w < 40 || b.h < 24) continue;
    const ro = parseFloat(cs(p).borderTopLeftRadius), ri = parseFloat(cs(e).borderTopLeftRadius), o = box(p);
    if (!(ro >= 6) || !ri || !edge(p).any || !edge(e).any || ro >= Math.min(o.w, o.h) / 2 - 1 || ri >= Math.min(b.w, b.h) / 2 - 1) continue;
    const gx = b.l - o.l, gy = b.t - o.t;
    if (gx > 0 && gx <= 16 && Math.abs(gx - gy) < 1.5 && ri > ro - gx + 3 && ri > 3)
      note('nested-corners', 1, `A ${px(ri)} corner inside a ${px(ro)} corner, ${px(gx)} apart. The curves don't run together.`, `Inner radius = outer radius minus the gap: ${px(Math.max(0, ro - gx))}.`, e);
  }
  if (W < 600) {
    const small = all.filter((e) => /^(A|BUTTON|SUMMARY)$/.test(e.tagName) && !units.some((u) => u.el !== e && u.el.contains(e)) && (box(e).h < 40 || box(e).w < 24));
    if (small.length) {
      const h = Math.min(...small.map((e) => box(e).h));
      // The one that misses by most, on whichever side it misses.
      const worst = small.map(box).sort((a, b) => Math.min(a.w / 24, a.h / 40) - Math.min(b.w / 24, b.h / 40))[0];
      note('small-target', h < 24 ? 2 : 1, `${small.length} thing${small.length > 1 ? 's' : ''} to press that ${small.length > 1 ? 'are' : 'is'} under 40px tall or 24px wide. The smallest is ${px(worst.w)} wide and ${px(worst.h)} tall.`, `Give a finger 44px each way. Padding is enough, the word can stay small.`, small);
    }
  }

  // ========== 7. made by a machine ==========
  const g = all.filter((e) => cs(e).webkitBackgroundClip === 'text' && cs(e).backgroundImage.includes('gradient'));
  if (g.length) note('gradient-text', 2, `Gradient-filled text.`, `One solid colour. Emphasis comes from weight or size.`, g);
  const violet = all.filter((e) => {
    const s = cs(e);
    if (!s.backgroundImage.includes('gradient') || s.webkitBackgroundClip === 'text' || box(e).w < 60) return false;
    const stops = (s.backgroundImage.match(/(?:rgba?|oklch|oklab|hsla?|color)\([^)]*\)/g) || []).map(rgba).filter((c) => c[3] > 0.3);
    return stops.length > 1 && stops.every((c) => { const [, a, b] = oklab(c), t = (Math.atan2(b, a) * 180 / Math.PI + 360) % 360; return Math.hypot(a, b) > 0.09 && t > 262 && t < 345; });
  });
  if (violet.length) note('violet-gradient', 2, `The violet gradient every AI-made page comes with.`, `Take a colour from the brand, the product or the photographs.`, violet);
  const emo = units.filter((u) => EMOJI.test(u.text) && !/[\d#*]$/.test(u.text) && (u.text.replace(/[\p{Extended_Pictographic}\uFE0F\u200D\s]/gu, '') === '' || (u.head && /^\p{Extended_Pictographic}/u.test(u.text))));
  if (emo.length >= 2) note('emoji-icons', 2, `${emo.length} emoji standing in for icons.`, `One icon family at one stroke weight, or no icons.`, emo.map((u) => u.el), emo[0]);
  const stripe = all.filter((e) => {
    const s = cs(e), d = edge(e), w = Math.max(d.l, d.r), o = Math.min(d.l, d.r);
    return w >= 3 && o <= 1 && parseFloat(s.borderTopRightRadius) + parseFloat(s.borderTopLeftRadius) > 0 && box(e).h > 40 && e.tagName !== 'BLOCKQUOTE';
  });
  if (stripe.length) note('side-stripe', 1, `A rounded box with a thick coloured stripe down one side.`, `Drop the stripe. Say it with the heading, or with the ground.`, stripe);
  const body = units.filter((u) => u.text.length > 25 && !u.pinned), mid = body.filter((u) => u.s.textAlign === 'center');
  if (body.length >= 8 && mid.length / body.length > 0.75) note('all-centred', 2, `${mid.length} of ${body.length} texts are centred.`, `Centre the opening line if you must. Everything that is read starts on one edge.`, mid.map((u) => u.el), mid[0]);
  const fill = units.filter((u) => /lorem ipsum|dolor sit amet|john doe|jane doe|\[insert|your (company|tagline) here|acme (inc|corp)|placeholder text/i.test(u.text));
  if (fill.length) note('placeholder', 3, `Placeholder text: "${fill[0].text.slice(0, 40)}".`, `Write the real words.`, fill.map((u) => u.el), fill[0]);

  // ========== 8. nobody read it again ==========
  const dead = all.filter((e) => {
    if (e.tagName !== 'A' || !e.hasAttribute('href') || e.getAttribute('role') === 'button') return false;
    const h = e.getAttribute('href').trim();
    if (h === '' || h === '#' || /^javascript:\s*(void|;|$)/i.test(h)) return true;
    let id = h.slice(1);
    try { id = decodeURIComponent(id); } catch { /* used as written */ }
    return /^#[^/!]/.test(h) && id !== 'top' && !document.getElementById(id) && !document.getElementsByName(id).length;
  });
  if (dead.length) note('dead-link', 2, `${dead.length} link${dead.length > 1 ? 's' : ''} that lead${dead.length > 1 ? '' : 's'} nowhere: ${[...new Set(dead.map((e) => `"${words(e) || 'no text'}"`))].slice(0, 3).join(', ')}.`, `Give ${dead.length > 1 ? 'them' : 'it'} a real address, or make it a button if it does something here.`, dead);
  const now = new Date().getFullYear();
  const old = units.find((u) => /(©|\(c\)|copyright|כל הזכויות)/i.test(u.text) && /\b20\d\d\b/.test(u.text) && Math.max(...u.text.match(/\b20\d\d\b/g).map(Number)) < now);
  if (old) note('old-year', 1, `The copyright line says ${Math.max(...old.text.match(/\b20\d\d\b/g).map(Number))}. It is ${now}.`, `Print the current year, or take the year out.`, old.el, old);
  const straight = units.filter((u) => /[A-Za-z]'[a-z]|"[^"]{2,}"/.test(u.text)), curly = units.filter((u) => /[\u2018\u2019\u201C\u201D]/.test(u.text));
  if (straight.length && curly.length) {
    const few = straight.length <= curly.length ? straight : curly;
    note('mixed-quotes', 1, `Straight quotes in ${straight.length} text${straight.length > 1 ? 's' : ''} and curly ones in ${curly.length}.`, `Curly everywhere.`, few.map((u) => u.el), few[0]);
  }
  const twice = units.find((u) => /(?:^|\s)([\p{L}]{2,})\s+\1(?=[\s.,;:!?]|$)/iu.test(u.text) && !/\b(that that|had had|bye bye|לאט לאט|מאוד מאוד|יום יום|טוב טוב)\b|לאט לאט|מאוד מאוד|יום יום/i.test(u.text) && u.text.length > 20);
  if (twice) note('word-twice', 2, `The same word twice in a row: "${twice.text.match(/([\p{L}]{2,})\s+\1(?=[\s.,;:!?]|$)/iu)[0]}".`, `Take one out.`, twice.el, twice);

  // ---------- what every screen of one app should share ----------
  const profile = {};
  const keep = (k, v, el) => { const b = box(el); profile[k] = { v: r1(v), selector: selector(el), text: words(el), rect: { x: b.l, y: b.t, w: b.w, h: b.h } }; };
  const h1 = flat.find((u) => u.el.tagName === 'H1');
  if (h1) keep('main heading size', h1.fs, h1.el);
  // A line of news may stand above it, so it doesn't have to touch the top.
  const bar = all.find((e) => (e.tagName === 'HEADER' || e.getAttribute('role') === 'banner') && !e.closest('main,article,section') && box(e).t < 200 && box(e).w > W * 0.8);
  if (bar) keep('header height', box(bar).h, bar);
  // The small print around a page, or inside a card or a table, is not its body text, even when there is little else to read.
  const around = (el) => !!el.closest('nav,aside,a,button,label,figcaption,table,small,[role=navigation],[role=contentinfo]') || !!bar?.contains(el) || [...up(el)].some((e) => e.tagName === 'FOOTER' && !e.parentElement.closest('main,article,section'));
  const para = flat.filter((u) => !u.head && u.text.length > 60 && !around(u.el)), pm = para.length && mode(para.map((u) => u.fs), 0.1);
  if (pm) keep('body text size', pm.v, para.find((u) => u.fs === pm.v).el);
  const press = all.filter((e) => /^(A|BUTTON)$/.test(e.tagName) && edge(e).fill && box(e).h >= 28 && box(e).h <= 72 && box(e).w < 360 && !pinned(e) && !bar?.contains(e));
  if (press.length) {
    keep('button height', mode(press.map((e) => box(e).h), 0.6).v, press[0]);
    keep('button corner', parseFloat(cs(press[0]).borderTopLeftRadius), press[0]);
  }
  if (h1 && !/center/.test(h1.s.textAlign)) keep('side margin of the heading', h1.rtl ? W - h1.r : h1.l, h1.el);
  // Same site, by link, for --crawl. Nothing that signs out, deletes or downloads.
  const links = [...new Set([...document.querySelectorAll('a[href]')].filter((a) => !a.hasAttribute('download')).map((a) => a.href.split('#')[0]))]
    .filter((h) => !/log-?out|sign-?out|delete|remove|unsubscribe|cancel|\.(pdf|zip|png|jpe?g|svg|csv|xlsx?|docx?|mp4|xml|json)(\?|$)/i.test(h));

  // Words drawn as a picture: the letters are pixels, so nothing here measured them.
  const drawn = [];
  for (const m of media) {
    if (box(m).w <= 48 || box(m).h < 12 || m.closest('[aria-hidden=true]') && !m.alt) continue;
    const twin = [...m.parentElement.children].find((e) => e !== m && !visible(e) && e.checkVisibility?.({ visibilityProperty: true }) && /\p{L}/u.test(e.textContent));
    const holder = m.closest('h1,h2,h3,h4,h5,h6,a,button');
    const name = (m.alt || m.getAttribute('aria-label') || '').trim();
    const alone = holder && /\p{L}/u.test(name) && /^H/.test(holder.tagName) && !units.some((u) => holder.contains(u.el));
    if (twin || alone) drawn.push({ m, text: (twin ? twin.textContent : name).replace(/\s+/g, ' ').trim() });
  }

  return {
    profile, links, title: document.title, width: W, height: Math.max(doc.scrollHeight, innerHeight), lang: document.documentElement.lang, dir: cs(document.documentElement).direction,
    texts: units.length, notes: found, photo,
    // What she didn't get to measure: Claude has to look at these.
    look: [...(drawn.length ? [{ why: 'words drawn as a picture: not measured for size, gaps, contrast, line breaks or cut letters', selector: selector(drawn[0].m), text: drawn.map((d) => d.text).join(' / ').slice(0, 160), count: drawn.length }] : []), ...blind.slice(0, 12).map((u) => ({ why: 'text over a picture or a gradient', selector: selector(u.el), text: u.text.slice(0, 60) }))],
  };
}
