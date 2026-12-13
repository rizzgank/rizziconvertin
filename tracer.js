/* Tracer: piksel RGBA -> daftar bentuk (kontur luar + lubang transparan). */
(function (root) {
'use strict';

function quantize(data, n, k) {
  const hist = new Map(); // histogram 5-bit per kanal
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (data[p + 3] < 128) continue;
    const key = ((data[p] >> 3) << 10) | ((data[p + 1] >> 3) << 5) | (data[p + 2] >> 3);
    let h = hist.get(key);
    if (!h) hist.set(key, h = [0, 0, 0, 0]);
    h[0] += data[p]; h[1] += data[p + 1]; h[2] += data[p + 2]; h[3]++;
  }
  const pts = [...hist.values()].map(h => ({ c: [h[0] / h[3], h[1] / h[3], h[2] / h[3]], w: h[3] }));
  if (!pts.length) return [];
  const d2 = (a, b) => (a[0]-b[0])**2 + (a[1]-b[1])**2 + (a[2]-b[2])**2;
  const centers = [pts.reduce((a, b) => b.w > a.w ? b : a).c.slice()];
  const near = pts.map(p => d2(p.c, centers[0]));
  while (centers.length < Math.min(k, pts.length)) {
    let best = -1, score = 0;
    pts.forEach((p, i) => { const s = near[i] * Math.sqrt(p.w); if (s > score) { score = s; best = i; } });
    if (best < 0) break;
    const c = pts[best].c.slice(); centers.push(c);
    pts.forEach((p, i) => { near[i] = Math.min(near[i], d2(p.c, c)); });
  }
  for (let it = 0; it < 10; it++) {
    const sum = centers.map(() => [0, 0, 0, 0]);
    for (const p of pts) {
      let b = 0, bd = Infinity;
      centers.forEach((c, i) => { const d = d2(p.c, c); if (d < bd) { bd = d; b = i; } });
      const s = sum[b]; s[0] += p.c[0]*p.w; s[1] += p.c[1]*p.w; s[2] += p.c[2]*p.w; s[3] += p.w;
    }
    sum.forEach((s, i) => { if (s[3]) centers[i] = [s[0]/s[3], s[1]/s[3], s[2]/s[3]]; });
  }
  // satukan warna yang nyaris sama (noise JPG) supaya layer tidak membludak
  const weight = centers.map(() => 0);
  for (const p of pts) {
    let b = 0;
    centers.forEach((c, i) => { if (d2(p.c, c) < d2(p.c, centers[b])) b = i; });
    weight[b] += p.w;
  }
  const merged = [];
  centers.map((c, i) => [c, weight[i]]).sort((a, b) => b[1] - a[1])
    .forEach(([c, wt]) => {
      if (merged.some(m => d2(m, c) < 28 * 28)) return;
      // warna langka hasil campuran tepi (anti-alias) dari dua warna utama: buang
      const total = pts.reduce((t, p) => t + p.w, 0);
      const blend = wt < total * 0.03 && merged.some((a, i) => merged.some((b, j) => {
        if (j <= i) return false;
        const v = [0, 1, 2].map(k => b[k] - a[k]);
        const t = [0, 1, 2].reduce((q, k) => q + (c[k] - a[k]) * v[k], 0) / (d2(a, b) || 1);
        return t > 0.1 && t < 0.9 && d2(c, [0, 1, 2].map(k => a[k] + t * v[k])) < 24 * 24;
      }));
      if (!blend) merged.push(c);
    });
  return merged.map(c => c.map(Math.round));
}

function assign(data, n, pal) {
  const lab = new Int16Array(n).fill(-1);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    if (data[p + 3] < 128) continue;
    let bd = Infinity;
    for (let j = 0; j < pal.length; j++) {
      const c = pal[j];
      const d = (data[p]-c[0])**2 + (data[p+1]-c[1])**2 + (data[p+2]-c[2])**2;
      if (d < bd) { bd = d; lab[i] = j; }
    }
  }
  return lab;
}

// filter mayoritas 3x3: merapikan tepi bergerigi tanpa menghapus garis tipis
function cleanEdges(lab, w, h) {
  const src = lab.slice();
  for (let y = 1; y < h - 1; y++) for (let x = 1; x < w - 1; x++) {
    const i = y*w + x, me = src[i];
    if (me < 0) continue;
    const near = [i-w-1, i-w, i-w+1, i-1, i+1, i+w-1, i+w, i+w+1].map(j => src[j]);
    if (near.filter(v => v === me).length > 2) continue;
    for (const v of near) if (v >= 0 && near.filter(u => u === v).length >= 5) { lab[i] = v; break; }
  }
}

function components(lab, w, h) {
  const comp = new Int32Array(w * h).fill(-1), list = [], stack = [];
  for (let s = 0; s < w * h; s++) {
    if (comp[s] >= 0) continue;
    const id = list.length, label = lab[s], px = [];
    comp[s] = id; stack.push(s);
    while (stack.length) {
      const i = stack.pop(); px.push(i);
      const x = i % w;
      for (const j of [x > 0 ? i-1 : -1, x < w-1 ? i+1 : -1, i-w, i+w]) {
        if (j >= 0 && j < w*h && comp[j] < 0 && lab[j] === label) { comp[j] = id; stack.push(j); }
      }
    }
    list.push({ label, px });
  }
  return { comp, list };
}

function despeckle(lab, w, h, min) {
  for (let pass = 0; pass < 4 && min > 1; pass++) {
    const { list } = components(lab, w, h);
    let changed = false;
    list.sort((a, b) => a.px.length - b.px.length);
    for (const c of list) {
      if (c.px.length >= min) break;
      if (lab[c.px[0]] < 0) continue; // lubang transparan kecil dibiarkan
      const count = new Map();
      for (const i of c.px) {
        const x = i % w;
        for (const j of [x > 0 ? i-1 : -1, x < w-1 ? i+1 : -1, i-w, i+w]) {
          if (j >= 0 && j < w*h && lab[j] !== lab[i]) count.set(lab[j], (count.get(lab[j]) || 0) + 1);
        }
      }
      let best = null, n = 0;
      count.forEach((v, k) => { if (v > n) { n = v; best = k; } });
      if (best !== null) { for (const i of c.px) lab[i] = best; changed = true; }
    }
    if (!changed) break;
  }
}

// Loop di tepi piksel; bagian dalam selalu di sisi kanan arah jalan.
function contours(c, id, comp, w, h) {
  const W = w + 1, out = new Map(), edges = [];
  const add = (x1, y1, x2, y2, dir) => {
    const e = { a: y1*W + x1, b: y2*W + x2, dir, used: false };
    edges.push(e);
    const l = out.get(e.a); if (l) l.push(e); else out.set(e.a, [e]);
  };
  const same = (x, y) => x >= 0 && y >= 0 && x < w && y < h && comp[y*w + x] === id;
  for (const i of c.px) {
    const x = i % w, y = (i / w) | 0;
    if (!same(x, y-1)) add(x, y, x+1, y, 0);
    if (!same(x+1, y)) add(x+1, y, x+1, y+1, 1);
    if (!same(x, y+1)) add(x+1, y+1, x, y+1, 2);
    if (!same(x-1, y)) add(x, y+1, x, y, 3);
  }
  const loops = [];
  for (const start of edges) {
    if (start.used) continue;
    const pts = [];
    let e = start;
    while (e && !e.used) {
      e.used = true;
      const ax = e.a % W, ay = (e.a / W) | 0, bx = e.b % W, by = (e.b / W) | 0;
      pts.push([(ax + bx) / 2, (ay + by) / 2]);
      const next = out.get(e.b) || [];
      let chosen = null;
      for (const turn of [1, 0, 3]) {
        chosen = next.find(n => n.dir === (e.dir + turn) % 4 && (!n.used || n === start));
        if (chosen) break;
      }
      e = chosen;
    }
    loops.push(pts);
  }
  return loops;
}

const area = p => {
  let s = 0;
  for (let i = 0; i < p.length; i++) { const a = p[i], b = p[(i+1) % p.length]; s += a[0]*b[1] - b[0]*a[1]; }
  return s / 2;
};

function distSeg(p, a, b) {
  const dx = b[0]-a[0], dy = b[1]-a[1], l = dx*dx + dy*dy;
  const t = l ? Math.max(0, Math.min(1, ((p[0]-a[0])*dx + (p[1]-a[1])*dy) / l)) : 0;
  return Math.hypot(p[0]-a[0]-t*dx, p[1]-a[1]-t*dy);
}

function simplify(pts, eps) {
  if (pts.length <= 4) return pts;
  let far = 0, fd = -1;
  pts.forEach((p, i) => { const d = (p[0]-pts[0][0])**2 + (p[1]-pts[0][1])**2; if (d > fd) { fd = d; far = i; } });
  const all = pts.concat([pts[0]]), keep = new Uint8Array(all.length);
  keep[0] = keep[far] = keep[all.length-1] = 1;
  const st = [[0, far], [far, all.length-1]];
  while (st.length) {
    const [a, b] = st.pop();
    let m = -1, md = eps;
    for (let i = a+1; i < b; i++) { const d = distSeg(all[i], all[a], all[b]); if (d > md) { md = d; m = i; } }
    if (m >= 0) { keep[m] = 1; st.push([a, m], [m, b]); }
  }
  const r = pts.filter((_, i) => keep[i]);
  return r.length >= 3 ? r : [pts[0], pts[(pts.length/3)|0], pts[(2*pts.length/3)|0]];
}

function grow(pts, amt) {
  if (!amt) return pts;
  const n = pts.length;
  const normal = (a, b) => { const dx = b[0]-a[0], dy = b[1]-a[1], l = Math.hypot(dx, dy) || 1; return [dy/l, -dx/l]; };
  return pts.map((p, i) => {
    const a = normal(pts[(i+n-1) % n], p), b = normal(p, pts[(i+1) % n]);
    const k = amt / Math.max(0.5, 1 + a[0]*b[0] + a[1]*b[1]);
    return [p[0] + (a[0]+b[0])*k, p[1] + (a[1]+b[1])*k];
  });
}

// titik -> segmen: [p0,p1] garis, atau [p0,c1,c2,p1] kurva
function toSegments(p, smooth) {
  const n = p.length;
  const corner = p.map((q, i) => {
    const a = p[(i+n-1) % n], b = p[(i+1) % n];
    const t = Math.atan2(b[1]-q[1], b[0]-q[0]) - Math.atan2(q[1]-a[1], q[0]-a[0]);
    return !smooth || Math.abs(Math.atan2(Math.sin(t), Math.cos(t))) > 1.05;
  });
  const handle = (from, vx, vy, max) => {
    const l = Math.hypot(vx, vy), k = l > max && l ? max / l : 1;
    return [from[0] + vx*k, from[1] + vy*k];
  };
  return p.map((a, i) => {
    const j = (i+1) % n, b = p[j];
    if (corner[i] && corner[j]) return [a, b];
    const max = Math.hypot(b[0]-a[0], b[1]-a[1]) / 2;
    const prev = p[(i+n-1) % n], next = p[(j+1) % n];
    const c1 = corner[i] ? a : handle(a, (b[0]-prev[0])/6, (b[1]-prev[1])/6, max);
    const c2 = corner[j] ? b : handle(b, -(next[0]-a[0])/6, -(next[1]-a[1])/6, max);
    return [a, c1, c2, b];
  });
}

// Gabungkan lubang ke kontur luar lewat "jembatan" bolak-balik (tetap 1 path).
function bridge(outer, hole) {
  let bi = 0, bj = 0, bd = Infinity;
  for (let i = 0; i < outer.length; i++) for (let j = 0; j < hole.length; j++) {
    const a = outer[i][0], b = hole[j][0], d = (a[0]-b[0])**2 + (a[1]-b[1])**2;
    if (d < bd) { bd = d; bi = i; bj = j; }
  }
  const a = outer[bi][0], b = hole[bj][0];
  return outer.slice(0, bi).concat([[a, b]], hole.slice(bj), hole.slice(0, bj), [[b, a]], outer.slice(bi));
}

// scanline: adakah piksel transparan di dalam loop lubang?
function hasTransparent(p, lab, w, h) {
  let y0 = Infinity, y1 = -Infinity;
  for (const q of p) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  for (let y = Math.floor(y0); y < y1; y++) {
    const cy = y + 0.5, xs = [];
    for (let i = 0; i < p.length; i++) {
      const a = p[i], b = p[(i+1) % p.length];
      if ((a[1] > cy) !== (b[1] > cy)) xs.push(a[0] + (cy-a[1]) * (b[0]-a[0]) / (b[1]-a[1]));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.ceil(xs[k] - 0.5); x + 0.5 < xs[k+1]; x++)
        if (x >= 0 && x < w && y >= 0 && y < h && lab[y*w + x] < 0) return true;
  }
  return false;
}

// isi loop ke buffer kedalaman
function paint(p, buf, w, h, val) {
  let y0 = Infinity, y1 = -Infinity;
  for (const q of p) { y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]); }
  const rows = [];
  for (let i = 0; i < p.length; i++) {
    const a = p[i], b = p[(i+1) % p.length];
    if (a[1] === b[1]) continue;
    const lo = Math.min(a[1], b[1]), hi = Math.max(a[1], b[1]);
    for (let y = Math.max(0, Math.ceil(lo - 0.5)); y < h && y + 0.5 < hi; y++)
      (rows[y] || (rows[y] = [])).push(a[0] + (y+0.5-a[1]) * (b[0]-a[0]) / (b[1]-a[1]));
  }
  rows.forEach((xs, y) => {
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2)
      for (let x = Math.max(0, Math.ceil(xs[k] - 0.5)); x < w && x + 0.5 < xs[k+1]; x++) buf[y*w + x] = val;
  });
}

// Banyak bentuk -> satu path: dirantai lewat garis jembatan bolak-balik (luasnya nol).
function chain(list) {
  const rest = list.slice(1), back = [];
  let out = list[0].slice(), at = list[0][0][0];
  while (rest.length) {
    let bi = 0, bd = Infinity;
    rest.forEach((s, i) => { const d = (s[0][0][0]-at[0])**2 + (s[0][0][1]-at[1])**2; if (d < bd) { bd = d; bi = i; } });
    const s = rest.splice(bi, 1)[0], to = s[0][0];
    out.push([at, to]);
    for (const g of s) out.push(g);
    back.push([to, at]);
    at = to;
  }
  return out.concat(back.reverse());
}

// Bentuk sewarna pada kedalaman yang sama tidak saling tumpang tindih -> aman digabung.
function mergeByColor(shapes, w, h) {
  const buf = new Int32Array(w * h), groups = new Map();
  for (const s of shapes) {
    const depth = buf[s.pixel];
    paint(s.loop, buf, w, h, depth + 1);
    const key = depth + ':' + s.color.join(',');
    let g = groups.get(key);
    if (!g) groups.set(key, g = { color: s.color, alpha: 1, depth, area: 0, parts: [] });
    g.parts.push(s.segs); g.area += s.area;
  }
  return [...groups.values()].sort((a, b) => a.depth - b.depth || b.area - a.area)
    .map(g => ({ color: g.color, alpha: 1, area: g.area, segs: chain(g.parts) }));
}

// Tebak jenis gambar dari banyaknya warna yang menutupi 90% piksel.
function detect(data) {
  const hist = new Map(); let total = 0;
  for (let p = 0; p < data.length; p += 4) {
    if (data[p+3] < 128) continue;
    const key = ((data[p] >> 4) << 8) | ((data[p+1] >> 4) << 4) | (data[p+2] >> 4);
    hist.set(key, (hist.get(key) || 0) + 1); total++;
  }
  let sum = 0, n = 0;
  for (const v of [...hist.values()].sort((a, b) => b - a)) { sum += v; n++; if (sum >= total * 0.9) break; }
  return n <= 8 ? 'logo' : n <= 48 ? 'kartun' : 'realistis';
}

// Kasarkan bertahap sampai jumlah layer di bawah batas.
function traceLimited(data, w, h, o) {
  const opt = Object.assign({}, o);
  let shapes = trace(data, w, h, opt);
  for (let i = 0; i < 16 && o.max && shapes.length > o.max; i++) {
    opt.speck = Math.ceil(Math.max(2, opt.speck) * 1.7);
    if (i % 2) opt.colors = Math.max(2, Math.floor(opt.colors * 0.8));
    shapes = trace(data, w, h, opt);
  }
  return shapes;
}

function trace(data, w, h, o) {
  const n = w * h;
  const pal = quantize(data, n, o.colors);
  const lab = assign(data, n, pal);
  cleanEdges(lab, w, h);
  despeckle(lab, w, h, o.speck);
  const { comp, list } = components(lab, w, h);
  const shapes = [];
  list.forEach((c, id) => {
    if (c.label < 0) return;
    const loops = contours(c, id, comp, w, h).map(p => ({ p, a: area(p) }));
    const outer = loops.reduce((x, y) => y.a > x.a ? y : x);
    let segs = toSegments(grow(simplify(outer.p, o.eps), o.grow), o.smooth);
    for (const l of loops) {
      if (l === outer || l.a >= 0 || !hasTransparent(l.p, lab, w, h)) continue;
      segs = bridge(segs, toSegments(grow(simplify(l.p, o.eps), Math.min(o.grow, 0.4)), o.smooth));
    }
    shapes.push({ color: pal[c.label], alpha: 1, segs, area: outer.a, loop: outer.p, pixel: c.px[0] });
  });
  shapes.sort((a, b) => b.area - a.area);
  return o.merge ? mergeByColor(shapes, w, h) : shapes;
}

root.Tracer = { trace, traceLimited, detect, chain, bridge, area };
})(typeof window !== 'undefined' ? window : globalThis);
