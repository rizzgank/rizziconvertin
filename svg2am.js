/* Parser SVG + penulis SVG & XML Alight Motion. */
(function (root) {
'use strict';
const num = v => String(Math.round(v * 100) / 100);
const hex = v => Math.max(0, Math.min(255, Math.round(v))).toString(16).padStart(2, '0').toUpperCase();
const esc = s => String(s).replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '')
  .replace(/[&<>"]/g, c => ({ '&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;' }[c]));

function pathData(segs, f) {
  const pt = p => { const q = f(p); return num(q[0]) + ' ' + num(q[1]); };
  let d = 'M ' + pt(segs[0][0]);
  for (const s of segs) d += s.length === 2 ? 'L ' + pt(s[1]) : 'C ' + pt(s[1]) + ' ' + pt(s[2]) + ' ' + pt(s[3]);
  return d;
}

function toSVG(shapes, w, h) {
  const body = shapes.map(s => '  <path fill="#' + s.color.map(hex).join('') + '"' +
    (s.alpha < 1 ? ' fill-opacity="' + num(s.alpha) + '"' : '') +
    ' d="' + pathData(s.segs, p => p) + 'Z"/>').join('\n');
  return '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h +
    '" viewBox="0 0 ' + w + ' ' + h + '">\n' + body + '\n</svg>\n';
}

function toXML(shapes, w, h, o) {
  const k = Math.min(o.width / w, o.height / h) * o.fit;
  const ox = (o.width - w * k) / 2, oy = (o.height - h * k) / 2;
  const list = o.reverse ? shapes.slice().reverse() : shapes;
  const end = Math.max(1, Math.round(o.duration));
  const body = list.map((s, i) => {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const g of s.segs) for (const p of g) {
      x0 = Math.min(x0, p[0]); y0 = Math.min(y0, p[1]); x1 = Math.max(x1, p[0]); y1 = Math.max(y1, p[1]);
    }
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
    const loc = [ox + cx*k, oy + cy*k, 0].map(v => v.toFixed(6)).join(',');
    return '  <shape id="' + (i+2) + '" label="Bentuk ' + (i+1) + '" startTime="0" endTime="' + end + '" fillType="color">\n' +
      '    <transform>\n      <location value="' + loc + '"/>\n    </transform>\n' +
      '    <fillColor value="#' + hex(s.alpha*255) + s.color.map(hex).join('') + '"/>\n' +
      '    <path d="' + pathData(s.segs, p => [(p[0]-cx)*k, (p[1]-cy)*k]) + '"/>\n  </shape>';
  }).join('\n');
  return "<?xml version='1.0' encoding='UTF-8' ?>\n" +
    '<scene title="' + esc(o.title) + '" width="' + o.width + '" height="' + o.height +
    '" exportWidth="' + o.width + '" exportHeight="' + o.height + '" bgcolor="' + o.bg +
    '" totalTime="' + end + '" fps="60" modifiedTime="' + Date.now() +
    '" amver="869" ffver="107" am="com.alightcreative.motion/6.2.60" amplatform="ios" precompose="dynamicResolution" retime="freeze">\n' +
    body + '\n</scene>\n';
}

/* ---- path "d" -> subpath berisi segmen ---- */
function arcToCubic(p0, rx, ry, rot, large, sweep, p1) {
  rx = Math.abs(rx); ry = Math.abs(ry);
  if (!rx || !ry) return [[p0, p1]];
  const phi = rot * Math.PI / 180, c = Math.cos(phi), s = Math.sin(phi);
  const dx = (p0[0]-p1[0])/2, dy = (p0[1]-p1[1])/2, x = c*dx + s*dy, y = -s*dx + c*dy;
  const l = x*x/(rx*rx) + y*y/(ry*ry);
  if (l > 1) { rx *= Math.sqrt(l); ry *= Math.sqrt(l); }
  const den = rx*rx*y*y + ry*ry*x*x;
  const f = (large === sweep ? -1 : 1) * Math.sqrt(Math.max(0, (rx*rx*ry*ry - den) / (den || 1)));
  const cxp = f*rx*y/ry, cyp = -f*ry*x/rx;
  const cx = c*cxp - s*cyp + (p0[0]+p1[0])/2, cy = s*cxp + c*cyp + (p0[1]+p1[1])/2;
  const a0 = Math.atan2((y-cyp)/ry, (x-cxp)/rx);
  let da = Math.atan2((-y-cyp)/ry, (-x-cxp)/rx) - a0;
  if (sweep && da < 0) da += 2*Math.PI;
  if (!sweep && da > 0) da -= 2*Math.PI;
  const n = Math.max(1, Math.ceil(Math.abs(da) / (Math.PI/2) - 1e-9)), step = da/n, t = 4/3*Math.tan(step/4);
  const map = (u, v) => [cx + c*rx*u - s*ry*v, cy + s*rx*u + c*ry*v];
  const out = []; let prev = p0;
  for (let i = 0; i < n; i++) {
    const a = a0 + i*step, b = a + step, end = i === n-1 ? p1 : map(Math.cos(b), Math.sin(b));
    out.push([prev, map(Math.cos(a)-t*Math.sin(a), Math.sin(a)+t*Math.cos(a)),
      map(Math.cos(b)+t*Math.sin(b), Math.sin(b)-t*Math.cos(b)), end]);
    prev = end;
  }
  return out;
}

function parsePath(d) {
  let i = 0;
  const skip = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  const re = /[+-]?(\d+\.?\d*|\.\d+)([eE][+-]?\d+)?/y;
  const read = () => {
    skip(); re.lastIndex = i;
    const m = re.exec(d);
    if (!m) throw new Error('Path SVG rusak');
    i = re.lastIndex; return +m[0];
  };
  const flag = () => { skip(); const f = d[i++]; if (f !== '0' && f !== '1') throw new Error('Path SVG rusak'); return +f; };
  const subs = []; let segs = [], cur = [0, 0], start = [0, 0], cmd = '', lastC = null, lastQ = null;
  const flush = () => {
    if (segs.length) {
      if (Math.hypot(cur[0]-start[0], cur[1]-start[1]) > 1e-6) segs.push([cur, start]);
      subs.push(segs);
    }
    segs = [];
  };
  const quad = (q, p) => segs.push([cur, [cur[0]+2/3*(q[0]-cur[0]), cur[1]+2/3*(q[1]-cur[1])],
    [p[0]+2/3*(q[0]-p[0]), p[1]+2/3*(q[1]-p[1])], p]);
  for (;;) {
    skip(); if (i >= d.length) break;
    if (/[a-z]/i.test(d[i])) cmd = d[i++];
    else if (!cmd || cmd === 'Z' || cmd === 'z') throw new Error('Path SVG rusak');
    const C = cmd.toUpperCase(), rel = cmd !== C;
    const pt = () => { const x = read(), y = read(); return rel ? [cur[0]+x, cur[1]+y] : [x, y]; };
    let c2 = null, q = null, p;
    if (C === 'Z') { flush(); cur = start; lastC = lastQ = null; continue; }
    if (C === 'M') { p = pt(); flush(); cur = start = p; cmd = rel ? 'l' : 'L'; lastC = lastQ = null; continue; }
    if (C === 'L') { p = pt(); segs.push([cur, p]); }
    else if (C === 'H') { const x = read(); p = [rel ? cur[0]+x : x, cur[1]]; segs.push([cur, p]); }
    else if (C === 'V') { const y = read(); p = [cur[0], rel ? cur[1]+y : y]; segs.push([cur, p]); }
    else if (C === 'C') { const c1 = pt(); c2 = pt(); p = pt(); segs.push([cur, c1, c2, p]); }
    else if (C === 'S') { const c1 = lastC ? [2*cur[0]-lastC[0], 2*cur[1]-lastC[1]] : cur; c2 = pt(); p = pt(); segs.push([cur, c1, c2, p]); }
    else if (C === 'Q') { q = pt(); p = pt(); quad(q, p); }
    else if (C === 'T') { q = lastQ ? [2*cur[0]-lastQ[0], 2*cur[1]-lastQ[1]] : cur; p = pt(); quad(q, p); }
    else if (C === 'A') { const rx = read(), ry = read(), r = read(), l = flag(), s = flag(); p = pt(); segs.push(...arcToCubic(cur, rx, ry, r, l, s, p)); }
    else throw new Error('Perintah path tidak dikenal: ' + cmd);
    cur = p; lastC = c2; lastQ = q;
  }
  flush();
  return subs;
}

// Subpath -> bentuk. Lubang dijadikan satu path dengan induknya.
function compound(subs, evenodd) {
  const T = root.Tracer;
  const items = subs.map(segs => {
    const poly = [];
    for (const s of segs) for (let t = 0; t < 8; t++) {
      const u = t/8, v = 1-u;
      poly.push(s.length === 2 ? [s[0][0]*v + s[1][0]*u, s[0][1]*v + s[1][1]*u]
        : [0, 1].map(k => v*v*v*s[0][k] + 3*v*v*u*s[1][k] + 3*v*u*u*s[2][k] + u*u*u*s[3][k]));
    }
    return { segs, poly, a: T.area(poly) };
  }).sort((x, y) => Math.abs(y.a) - Math.abs(x.a));
  const inside = (p, poly) => {
    let c = false;
    for (let i = 0, j = poly.length-1; i < poly.length; j = i++) {
      const a = poly[i], b = poly[j];
      if ((a[1] > p[1]) !== (b[1] > p[1]) && p[0] < (b[0]-a[0])*(p[1]-a[1])/(b[1]-a[1]) + a[0]) c = !c;
    }
    return c;
  };
  const reverse = segs => segs.slice().reverse().map(s => s.slice().reverse());
  const out = [];
  items.forEach((it, n) => {
    let parent = null;
    for (let m = n-1; m >= 0; m--) if (inside(it.poly[0], items[m].poly)) { parent = items[m]; break; }
    const wind = (parent ? parent.wind : 0) + Math.sign(it.a);
    const depth = parent ? parent.depth + 1 : 0;
    const filled = evenodd ? depth % 2 === 0 : wind !== 0;
    const wasFilled = parent ? parent.filled : false;
    it.wind = wind; it.depth = depth; it.filled = filled;
    it.shape = parent ? parent.shape : null;
    if (filled && !wasFilled) {
      it.shape = { segs: it.segs, area: Math.abs(it.a), sign: Math.sign(it.a) };
      out.push(it.shape);
    } else if (!filled && wasFilled) {
      const h = Math.sign(it.a) === it.shape.sign ? reverse(it.segs) : it.segs;
      it.shape.segs = T.bridge(it.shape.segs, h);
    }
  });
  return out;
}

/* ---- file SVG dari luar (hanya di browser) ---- */
function importSVG(text) {
  const doc = new DOMParser().parseFromString(text, 'image/svg+xml');
  if (doc.querySelector('parsererror') || doc.documentElement.localName !== 'svg') throw new Error('File SVG tidak valid');
  doc.querySelectorAll('script,foreignObject').forEach(e => e.remove());
  doc.querySelectorAll('*').forEach(e => [...e.attributes].forEach(a => { if (/^on/i.test(a.name)) e.removeAttribute(a.name); }));
  const svg = document.importNode(doc.documentElement, true);
  const vb = (svg.getAttribute('viewBox') || '').trim().split(/[\s,]+/).map(Number);
  const len = a => { const v = svg.getAttribute(a) || ''; return /%/.test(v) ? 0 : parseFloat(v) || 0; };
  const hasVB = vb.length === 4 && vb[2] > 0 && vb[3] > 0;
  const w = hasVB ? vb[2] : len('width') || 512, h = hasVB ? vb[3] : len('height') || 512;
  const host = document.createElement('div');
  host.style.cssText = 'position:absolute;left:-99999px;top:0;visibility:hidden';
  svg.setAttribute('width', w); svg.setAttribute('height', h);
  host.appendChild(svg); document.body.appendChild(host);
  const cv = document.createElement('canvas'); cv.width = cv.height = 1;
  const ctx = cv.getContext('2d', { willReadFrequently: true });
  const rgba = c => {
    ctx.clearRect(0, 0, 1, 1); ctx.fillStyle = '#000'; ctx.fillStyle = c; ctx.fillRect(0, 0, 1, 1);
    const p = ctx.getImageData(0, 0, 1, 1).data; return [p[0], p[1], p[2], p[3]/255];
  };
  const shapes = []; let skipped = 0;
  try {
    const rootM = svg.getScreenCTM().inverse();
    svg.querySelectorAll('path,rect,circle,ellipse,polygon,polyline,line,text,image,use').forEach(el => {
      if (el.closest('defs,clipPath,mask,pattern,symbol,marker')) return;
      const tag = el.localName, st = getComputedStyle(el);
      if (st.display === 'none') return;
      if (tag === 'text' || tag === 'image' || tag === 'use' || tag === 'line') { skipped++; return; }
      if (st.stroke && st.stroke !== 'none') skipped++;
      let fill = st.fill;
      if (!fill || fill === 'none') return;
      const ref = fill.match(/url\(["']?#([^"')]+)/);
      if (ref) {
        let g = svg.querySelector('[id="' + CSS.escape(ref[1]) + '"]');
        if (g && !g.querySelector('stop')) g = svg.querySelector('[id="' + CSS.escape((g.getAttribute('href') || g.getAttribute('xlink:href') || '#').slice(1)) + '"]');
        const stop = g && g.querySelector('stop');
        fill = stop ? getComputedStyle(stop).stopColor : '#808080';
        skipped++;
      }
      const col = rgba(fill);
      let alpha = col[3] * parseFloat(st.fillOpacity || 1);
      for (let e = el; e && e !== host; e = e.parentNode) alpha *= parseFloat(getComputedStyle(e).opacity || 1);
      if (alpha <= 0) return;
      const v = a => el[a].baseVal.value;
      let d = '';
      if (tag === 'path') d = el.getAttribute('d') || '';
      else if (tag === 'polygon' || tag === 'polyline') {
        const p = [...el.points].map(q => q.x + ' ' + q.y);
        if (p.length > 2) d = 'M' + p.join('L') + 'Z';
      } else if (tag === 'rect') {
        const x = v('x'), y = v('y'), W = v('width'), H = v('height');
        let rx = el.hasAttribute('rx') ? v('rx') : null, ry = el.hasAttribute('ry') ? v('ry') : null;
        rx = Math.min(rx !== null ? rx : ry || 0, W/2); ry = Math.min(ry !== null ? ry : rx, H/2);
        if (W > 0 && H > 0) d = rx && ry
          ? `M${x+rx} ${y}h${W-2*rx}a${rx} ${ry} 0 0 1 ${rx} ${ry}v${H-2*ry}a${rx} ${ry} 0 0 1 ${-rx} ${ry}h${2*rx-W}a${rx} ${ry} 0 0 1 ${-rx} ${-ry}v${2*ry-H}a${rx} ${ry} 0 0 1 ${rx} ${-ry}z`
          : `M${x} ${y}h${W}v${H}h${-W}z`;
      } else {
        const cx = v('cx'), cy = v('cy'), rx = tag === 'circle' ? v('r') : v('rx'), ry = tag === 'circle' ? v('r') : v('ry');
        if (rx > 0 && ry > 0) d = `M${cx-rx} ${cy}a${rx} ${ry} 0 1 0 ${2*rx} 0a${rx} ${ry} 0 1 0 ${-2*rx} 0z`;
      }
      if (!d) return;
      // matriks ke koordinat viewBox (0..w, 0..h sesuai viewBox)
      const m = rootM.multiply(el.getScreenCTM());
      const ox = hasVB ? vb[0] : 0, oy = hasVB ? vb[1] : 0;
      const f = p => [m.a*p[0] + m.c*p[1] + m.e - ox, m.b*p[0] + m.d*p[1] + m.f - oy];
      const subs = parsePath(d).map(s => s.map(g => g.map(f)));
      for (const s of compound(subs, st.fillRule === 'evenodd'))
        shapes.push({ color: col.slice(0, 3), alpha: Math.min(1, alpha), segs: s.segs, area: s.area });
    });
  } finally { host.remove(); }
  return { shapes, w, h, skipped };
}

// Untuk SVG dari luar: gabung ke layer sewarna bila tidak ada layer di atasnya yang bersinggungan.
function mergeLayers(shapes) {
  const box = segs => {
    const b = [Infinity, Infinity, -Infinity, -Infinity];
    for (const g of segs) for (const p of g) {
      b[0] = Math.min(b[0], p[0]); b[1] = Math.min(b[1], p[1]); b[2] = Math.max(b[2], p[0]); b[3] = Math.max(b[3], p[1]);
    }
    return b;
  };
  const hit = (a, b) => a[0] <= b[2] && b[0] <= a[2] && a[1] <= b[3] && b[1] <= a[3];
  const layers = [];
  for (const s of shapes) {
    const key = s.color.join(',') + '/' + s.alpha, bb = box(s.segs);
    const sign = Math.sign(root.Tracer.area(s.segs.map(g => g[0]))) || 1;
    let target = null;
    for (let i = layers.length - 1; i >= 0; i--) {
      const l = layers[i];
      const touching = l.boxes.some(b => hit(b, bb));
      if (l.key === key && (s.alpha >= 1 || !touching)) { target = l; break; }
      if (touching) break;
    }
    if (!target) layers.push(target = { key, color: s.color, alpha: s.alpha, parts: [], boxes: [], sign });
    // samakan arah putaran supaya tidak saling melubangi
    target.parts.push(sign === target.sign ? s.segs : s.segs.slice().reverse().map(g => g.slice().reverse()));
    target.boxes.push(bb);
  }
  return layers.map(l => ({ color: l.color, alpha: l.alpha, segs: root.Tracer.chain(l.parts) }));
}

root.AM = { mergeLayers, toSVG, toXML, parsePath, compound, importSVG };
})(typeof window !== 'undefined' ? window : globalThis);
