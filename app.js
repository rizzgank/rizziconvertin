(function () {
'use strict';
const $ = id => document.getElementById(id);

document.querySelectorAll('input[type=range]').forEach(r => {
  const out = r.parentNode.querySelector('output');
  const show = () => { out.textContent = r.value; };
  r.addEventListener('input', show); show();
});

function status(n, msg, err) { $('status' + n).textContent = msg; $('status' + n).classList.toggle('err', !!err); }
function show(box, blob) {
  const img = new Image(), url = URL.createObjectURL(blob);
  img.alt = 'pratinjau'; img.src = url; box.replaceChildren(img);
  if (box.dataset.url) URL.revokeObjectURL(box.dataset.url);
  box.dataset.url = url;
}
const svgBlob = r => new Blob([AM.toSVG(r.shapes, r.w, r.h)], { type: 'image/svg+xml' });
const tooMany = n => n > 300 ? ' Terlalu banyak, Alight Motion bisa lag.' : '';

function download(text, name, ext, type) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = (name.replace(/[^\p{L}\p{N} _-]/gu, '').trim() || 'proyek') + '.' + ext;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 4000);
}

function setupDrop(n, load) {
  const drop = $('drop' + n);
  $('file' + n).addEventListener('change', e => { load(e.target.files[0]); e.target.value = ''; });
  ['dragenter', 'dragover'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.add('over'); }));
  ['dragleave', 'drop'].forEach(t => drop.addEventListener(t, e => { e.preventDefault(); drop.classList.remove('over'); }));
  drop.addEventListener('drop', e => load(e.dataTransfer.files[0]));
}
// cegah browser membuka file yang dijatuhkan di luar kotak
['dragover', 'drop'].forEach(t => window.addEventListener(t, e => e.preventDefault()));

[1, 2].forEach(n => $('tab' + n).addEventListener('click', () => {
  [1, 2].forEach(i => { $('page' + i).hidden = i !== n; $('tab' + i).classList.toggle('active', i === n); });
}));

/* ---- Menu 1: PNG/JPG -> SVG ---- */
let img = null, traced = null, name1 = 'gambar', timer = null, job1 = 0;

async function loadImage(file) {
  if (!file) return;
  const my = ++job1;
  clearTimeout(timer); img = traced = null; $('dlSvg').disabled = true;
  $('orig1').replaceChildren(); $('result1').replaceChildren();
  status(1, 'Membaca file...');
  try {
    if (!/^image\/(png|jpe?g)$/i.test(file.type) && !/\.(png|jpe?g)$/i.test(file.name))
      throw new Error('Menu ini hanya untuk PNG / JPG. File SVG masukkan di menu "SVG → XML".');
    const url = URL.createObjectURL(file), el = new Image();
    el.src = url;
    try { await el.decode(); } catch (e) { throw new Error('Gambar rusak / tidak bisa dibaca'); }
    finally { URL.revokeObjectURL(url); }
    if (my !== job1) return;
    img = el; name1 = file.name.replace(/\.[^.]+$/, '');
    show($('orig1'), file);
    applyPreset();
  } catch (e) { if (my === job1) status(1, 'Gagal: ' + e.message, true); }
}

const PRESET = {
  logo:      { colors: 6,  size: 600, speck: 24, eps: 1.0, max: 30 },
  kartun:    { colors: 12, size: 600, speck: 30, eps: 1.2, max: 60 },
  realistis: { colors: 24, size: 500, speck: 20, eps: 1.4, max: 150 }
};
let kind = 'logo';

function applyPreset() {
  if (!img) { if ($('mode').value !== 'auto') setSliders($('mode').value); return; }
  kind = $('mode').value;
  if (kind === 'auto') {
    const c = document.createElement('canvas');
    const k = Math.min(1, 200 / Math.max(img.naturalWidth, img.naturalHeight));
    c.width = Math.max(1, Math.round(img.naturalWidth * k)); c.height = Math.max(1, Math.round(img.naturalHeight * k));
    const ctx = c.getContext('2d', { willReadFrequently: true });
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(img, 0, 0, c.width, c.height);
    kind = Tracer.detect(ctx.getImageData(0, 0, c.width, c.height).data);
  }
  setSliders(kind);
  trace();
}
function setSliders(name) {
  Object.entries(PRESET[name]).forEach(([id, v]) => { $(id).value = v; $(id).dispatchEvent(new Event('input')); });
}

function trace() {
  if (!img) return;
  clearTimeout(timer); traced = null; $('dlSvg').disabled = true; status(1, 'Memproses...');
  timer = setTimeout(() => {
    try {
      const k = Math.min(1, +$('size').value / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.max(1, Math.round(img.naturalWidth * k)), h = Math.max(1, Math.round(img.naturalHeight * k));
      const c = document.createElement('canvas'); c.width = w; c.height = h;
      const ctx = c.getContext('2d', { willReadFrequently: true });
      ctx.drawImage(img, 0, 0, w, h);
      const shapes = Tracer.traceLimited(ctx.getImageData(0, 0, w, h).data, w, h, {
        colors: +$('colors').value, speck: +$('speck').value, eps: +$('eps').value,
        grow: +$('grow').value, smooth: $('smooth').checked, merge: $('merge').checked, max: +$('max').value
      });
      if (!shapes.length) throw new Error('Tidak ada bentuk yang bisa diambil (gambar transparan semua?)');
      traced = { shapes, w, h };
      show($('result1'), svgBlob(traced));
      status(1, 'Selesai (' + kind + '): ' + shapes.length + ' layer.' +
        (shapes.length > +$('max').value ? ' Tidak bisa ditekan di bawah batas, kurangi Jumlah warna.' : ''));
      $('dlSvg').disabled = false;
    } catch (e) { status(1, 'Gagal: ' + e.message, true); }
  }, 60);
}

setupDrop(1, loadImage);
$('mode').addEventListener('change', applyPreset);
['colors', 'size', 'speck', 'eps', 'grow', 'smooth', 'max', 'merge'].forEach(i => $(i).addEventListener('change', trace));
$('dlSvg').onclick = () => download(AM.toSVG(traced.shapes, traced.w, traced.h), name1, 'svg', 'image/svg+xml');

/* ---- Menu 2: SVG -> XML ---- */
let svg = null, raw = null, job2 = 0;
function applyMerge() {
  if (!raw) return;
  svg = { shapes: $('merge2').checked ? AM.mergeLayers(raw.shapes) : raw.shapes, w: raw.w, h: raw.h };
  show($('result2'), svgBlob(svg));
  const n = svg.shapes.length;
  status(2, 'Siap: ' + n + ' layer.' + tooMany(n) +
    (raw.skipped ? ' Catatan: stroke, gradasi, teks, atau gambar di SVG tidak ikut persis.' : ''));
}
const xmlButtons = on => { $('dlXml').disabled = $('copyXml').disabled = !on; };

async function loadSvg(file) {
  if (!file) return;
  const my = ++job2;
  svg = raw = null; xmlButtons(false);
  $('orig2').replaceChildren(); $('result2').replaceChildren();
  status(2, 'Membaca file...');
  try {
    if (!/svg/i.test(file.type) && !/\.svg$/i.test(file.name))
      throw new Error('Menu ini hanya untuk SVG. PNG / JPG ubah dulu di menu "PNG / JPG → SVG".');
    const text = await file.text();
    if (my !== job2) return;
    const r = AM.importSVG(text);
    if (!r.shapes.length) throw new Error('Tidak ada bentuk berwarna di SVG ini');
    raw = r;
    show($('orig2'), new Blob([text], { type: 'image/svg+xml' }));
    $('title').value = file.name.replace(/\.[^.]+$/, '') || 'Proyek SVG';
    applyMerge();
    xmlButtons(true);
  } catch (e) { if (my === job2) status(2, 'Gagal: ' + e.message, true); }
}

function xml() {
  const s = $('canvas').value;
  let width, height;
  if (s === 'image') {
    const k = 1080 / Math.max(svg.w, svg.h);
    width = Math.max(2, Math.round(svg.w * k / 2) * 2);
    height = Math.max(2, Math.round(svg.h * k / 2) * 2);
  } else [width, height] = s.split('x').map(Number);
  const sec = Math.min(600, Math.max(0.5, +$('dur').value || 2));
  return AM.toXML(svg.shapes, svg.w, svg.h, {
    width, height, fit: +$('fit').value / 100, duration: sec * 1000,
    bg: $('bg').value, title: $('title').value || 'Proyek SVG', reverse: $('reverse').checked
  });
}

setupDrop(2, loadSvg);
$('merge2').addEventListener('change', applyMerge);
$('dlXml').onclick = () => download(xml(), $('title').value, 'xml', 'application/xml');
$('copyXml').onclick = async () => {
  try { await navigator.clipboard.writeText(xml()); status(2, 'XML sudah disalin.'); }
  catch (e) { status(2, 'Browser menolak salin. Pakai tombol Download XML.', true); }
};
})();
