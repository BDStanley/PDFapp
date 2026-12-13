// PDFapp - renderer
import * as pdfjsLib from './vendor/pdf.min.mjs';
import {
  importAnnotations, buildPdf, copyPagesToNew, mergePdfs, HIGHLIGHT_COLORS, newId, wrapLines, TEXT_PAD, LINE_FACTOR, TEXT_FONTS, fontOf,
} from './pdfio.js';
import { loadOutline, flatten, setInitialOpen } from './outline.js';
import { rangeTextIn, textUnderQuads, colourName, notesMarkdown } from './notes.js';
import { ZoteroLink } from './zotero.js';

pdfjsLib.GlobalWorkerOptions.workerSrc = './vendor/pdf.worker.min.mjs';
const PDFJS_OPTS = {
  cMapUrl: './vendor/cmaps/',
  cMapPacked: true,
  standardFontDataUrl: './vendor/standard_fonts/',
  isEvalSupported: false,
};

const api = window.api;
// Write a file and return where it went: the same path on the desktop; on the iPad a new destination
// may be chosen in the export sheet (or null if it was cancelled).
async function writeTo(p, bytes) {
  const r = await api.writeFile(p, bytes);
  return typeof r === 'string' || r === null ? r : p;
}
const copyText = (t) => (api.copyText ? api.copyText(t) : navigator.clipboard.writeText(t));
// On macOS shortcuts use Cmd, so labels say ⌘ instead of Ctrl.
const IS_MAC = api.platform === 'darwin' || api.platform === 'ios';
const IS_TOUCH = api.platform === 'ios';
const kb = (t) =>
  IS_MAC ? t.replace(/Ctrl\+click/g, '⌘-click').replace(/Ctrl \+\)/g, '⌘+)').replace(/Ctrl \+ /g, '⌘ ').replace(/Ctrl\+F1/g, '⌘⇧R').replace(/Ctrl\+Y/g, '⌘⇧Z').replace(/Ctrl\+Shift\+/g, '⌘⇧').replace(/Ctrl\s?/g, '⌘').replace(/⌘\+/g, '⌘') : t;
if (IS_MAC) {
  document.querySelectorAll('[title]').forEach((el) => (el.title = kb(el.title)));
  document.querySelectorAll('.hint').forEach((el) => (el.innerHTML = kb(el.innerHTML)));
}
const $ = (s) => document.querySelector(s);
const $$ = (s) => [...document.querySelectorAll(s)];
const viewer = $('#viewer');
const pagesDiv = $('#pages');
const thumbsDiv = $('#thumbs');
const sidebar = $('#sidebar');

// ---------------------------------------------------------------- icons
const ICONS = {
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  open: '<path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v1"/><path d="M3 7v11a2 2 0 0 0 2 2h12.5a2 2 0 0 0 1.9-1.4L22 11H7.4a2 2 0 0 0-1.9 1.4L3 20"/>',
  save: '<path d="M5 3h11l5 5v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3"/><rect x="7" y="13" width="10" height="8"/>',
  saveAs: '<path d="M13 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h11l5 5v4"/><path d="M7 3v5h8V3"/><path d="M7 21v-6h5"/><path d="m16.5 21.5 5-5-2-2-5 5-.5 2.5z"/>',
  print: '<path d="M6 9V3h12v6"/><rect x="3" y="9" width="18" height="8" rx="2"/><path d="M6 14h12v7H6z"/>',
  recent: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>',
  close: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="m9.5 12.5 5 5m0-5-5 5"/>',
  first: '<path d="M6 5v14"/><path d="m18 6-7 6 7 6"/>',
  prev: '<path d="m15 6-6 6 6 6"/>',
  next: '<path d="m9 6 6 6-6 6"/>',
  last: '<path d="M18 5v14"/><path d="m6 6 7 6-7 6"/>',
  rotL: '<path d="M3 4v5h5"/><path d="M3.5 9A9 9 0 1 1 6 17.5"/><rect x="9" y="9" width="7" height="8" rx="1"/>',
  rotR: '<path d="M21 4v5h-5"/><path d="M20.5 9A9 9 0 1 0 18 17.5"/><rect x="8" y="9" width="7" height="8" rx="1"/>',
  trash: '<path d="M4 7h16"/><path d="M10 11v6m4-6v6"/><path d="M6 7l1 13a1 1 0 0 0 1 1h8a1 1 0 0 0 1-1l1-13"/><path d="M9 7V4h6v3"/>',
  cursor: '<path d="M5 3l14 8-6 2-3 6z"/>',
  highlight: '<path d="m9 11-5 5v4h4l5-5"/><path d="m13 7 4 4"/><path d="m9 11 6-6a2.8 2.8 0 0 1 4 4l-6 6z"/><path d="M14 21h7" stroke-width="3" stroke="#f5c400"/>',
  text: '<path d="M5 6V4h14v2"/><path d="M12 4v16"/><path d="M9 20h6"/>',
  note: '<path d="M4 4h16v12H9l-5 4z"/><path d="M8 8h8M8 12h5"/>',
  eraser: '<path d="m7 21-4-4a2 2 0 0 1 0-3L13 4a2 2 0 0 1 3 0l5 5a2 2 0 0 1 0 3l-9 9"/><path d="M7 21h14"/><path d="m9 10 6 6"/>',
  zoomIn: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m21 21-5.5-5.5M10.5 7.5v6m-3-3h6"/>',
  zoomOut: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m21 21-5.5-5.5M7.5 10.5h6"/>',
  actual: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="M8 10v5M7 10h1M15 10v5M14 10h1M11.5 11v.01M11.5 14v.01"/>',
  fitW: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="m7 12 3-3m-3 3 3 3m-3-3h10m0 0-3-3m3 3-3 3"/>',
  fitP: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h4"/>',
  search: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m21 21-5.5-5.5"/>',
  outline: '<path d="M4 6h2M4 12h2M4 18h2"/><path d="M9 6h11M12 12h8M12 18h8"/>',
  thumbs: '<rect x="3" y="3" width="7" height="8" rx="1"/><rect x="3" y="13" width="7" height="8" rx="1"/><path d="M14 5h7M14 9h5M14 15h7M14 19h5"/>',
  up: '<path d="m6 15 6-6 6 6"/>',
  down: '<path d="m6 9 6 6 6-6"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  chevUp: '<path d="m6 15 6-6 6 6"/>',
  expand: '<path d="M4 9V4h5"/><path d="M20 9V4h-5"/><path d="M4 15v5h5"/><path d="M20 15v5h-5"/>',
  shrink: '<path d="M9 4v5H4"/><path d="M15 4v5h5"/><path d="M9 20v-5H4"/><path d="M15 20v-5h5"/>',
  chevDown: '<path d="m6 9 6 6 6-6"/>',
  extract: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h5"/><path d="M14 3v6h6v3"/><rect x="14" y="14" width="7" height="7" rx="1"/><path d="M8 13h3M8 17h3"/>',
  merge: '<rect x="3" y="3" width="8" height="10" rx="1"/><rect x="13" y="3" width="8" height="10" rx="1"/><path d="M7 13v3a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2v-3"/><path d="M12 18v3"/>',
  copyNotes: '<rect x="8" y="8" width="13" height="13" rx="2"/><path d="M4 16V5a2 2 0 0 1 2-2h11"/><path d="M11.5 12.5h6M11.5 16.5h4"/>',
  saveNotes: '<path d="M14 3H6a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V9z"/><path d="M14 3v6h6"/><path d="M12 12v6m-3-3 3 3 3-3"/>',
  zotero: '<path d="M5 4h14v3L9 17h10v3H5v-3L15 7H5z"/>',
  settings: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
  grid: '<rect x="3" y="3" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="1"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="1"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="1"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6"/><path d="M12 7.5v.01" stroke-width="2.4"/>',
};
const svg = (name) =>
  `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round">${ICONS[name] || ''}</svg>`;
$$('[data-icon]').forEach((b) => b.insertAdjacentHTML('afterbegin', svg(b.dataset.icon)));
$$('#ribbon button[data-cmd]').forEach((b) => {
  if (!['open', 'recentMenu', 'about', 'mergePdfs', 'zotero', 'zoteroSettings'].includes(b.dataset.cmd)) b.dataset.needsDoc = '1';
});
$$('#ribbon button[data-tool]').forEach((b) => (b.dataset.needsDoc = '1'));

const NOTE_SVG = (rgb) => {
  const c = `rgb(${rgb.map((v) => Math.round(v * 255)).join(',')})`;
  return `<svg viewBox="0 0 20 20"><path d="M2 2h16v12H9l-4 4 1-4H2z" fill="${c}" stroke="rgba(0,0,0,.45)" stroke-width="1"/><path d="M5 6h10M5 8.5h10M5 11h7" stroke="rgba(0,0,0,.5)" stroke-width="1"/></svg>`;
};

// ---------------------------------------------------------------- state
const TEXT_COLORS = { black: [0, 0, 0], red: [0.8, 0.1, 0.1], blue: [0.1, 0.3, 0.85], green: [0.1, 0.5, 0.2] };
// Extra colors offered in the right-click menu of a text box.
const MENU_TEXT_COLORS = {
  black: [0, 0, 0], gray: [0.45, 0.45, 0.45], red: [0.8, 0.1, 0.1], orange: [0.9, 0.45, 0.05],
  green: [0.1, 0.5, 0.2], blue: [0.1, 0.3, 0.85], purple: [0.5, 0.2, 0.7],
};
const TEXT_SIZES = [6, 7, 8, 9, 10, 11, 12, 14, 16, 18, 20, 24, 28, 32, 36, 48, 60, 72];
const NOTE_COLOR = [1, 0.84, 0.2];

const S = {
  path: null,
  name: null,
  baseBytes: null,
  readOnly: false,
  pdf: null,
  pdfPages: [],
  model: { pages: [] },
  textCache: new Map(),
  undo: [],
  redo: [],
  savedSnap: null,
  scale: 1,
  fitMode: 'width',
  tool: 'select',
  hlColor: 'yellow',
  textColor: 'black',
  textSize: 12,
  textFont: 'helv',
  current: 0,
  selPages: new Set(),
  sel: null, // { page, id }
  editing: null, // { page, id, before, isNew }
  openNote: null, // { page, id, before, isNew }
  pe: [], // per page element refs
  visible: new Set(),
  search: { q: '', results: [], idx: -1, byPage: new Map() },
  author: api.username || 'PDFapp',
};

const rgbCss = (c, a = 1) => `rgba(${c.map((v) => Math.round(v * 255)).join(',')},${a})`;
const effRot = (i) => {
  const mp = S.model.pages[i];
  return (S.pdfPages[mp.src].rotate + mp.rot) % 360;
};
const viewportFor = (i, scale = S.scale) =>
  S.pdfPages[S.model.pages[i].src].getViewport({ scale, rotation: effRot(i) });
const findAnnot = (page, id) => S.model.pages[page]?.annots.find((a) => a.id === id);

// ---------------------------------------------------------------- ui helpers
let statusTimer;
function status(msg, ms = 3000) {
  $('#statusMsg').textContent = kb(msg);
  clearTimeout(statusTimer);
  if (ms) statusTimer = setTimeout(() => ($('#statusMsg').textContent = ''), ms);
}
function busy(msg) {
  $('#busy').hidden = !msg;
  $('#busyMsg').textContent = msg || '';
}
const snapshot = () => JSON.stringify(S.model.pages);
// What goes into the file: Zotero annotations live in Zotero, not in the PDF.
const fileModel = (m = S.model) => ({ ...m, pages: m.pages.map((p) => ({ ...p, annots: p.annots.filter((a) => !a.z) })) });
const fileSnap = () => JSON.stringify(fileModel().pages);
const isDirty = () => !!S.pdf && (fileSnap() !== S.savedSnap || !!S.zotero?.pending);
function updateDirty() {
  const d = isDirty();
  if (active >= 0 && tabs[active]) {
    const was = tabs[active].dirty;
    tabs[active].dirty = d;
    if (was !== d) renderTabs();
  }
  api.setDirty(tabs.some((t) => t.dirty));
  api.setTitle(S.name ? `${d ? '• ' : ''}${S.name} - PDFapp${S.readOnly ? ' (read-only)' : ''}` : 'PDFapp');
  $('[data-cmd=undo]').disabled = !S.undo.length;
  $('[data-cmd=redo]').disabled = !S.redo.length;
}
function pushUndo(snap = snapshot()) {
  S.undo.push(snap);
  if (S.undo.length > 300) S.undo.shift();
  S.redo = [];
}
function changed(pagesTouched) {
  S.zotero?.touch();
  updateDirty();
  for (const i of pagesTouched || []) markThumbStale(i);
}
function guardEdit() {
  if (!S.pdf) return false;
  if (S.readOnly) {
    status('This PDF is protected, so it can only be viewed and printed.', 5000);
    return false;
  }
  return true;
}

// ---------------------------------------------------------------- tabs
// Each open file is a tab. The active tab's document fields live in S; the others are
// stashed in their tab record together with their page and thumbnail DOM.
const DOC_KEYS = [
  'path', 'name', 'baseBytes', 'readOnly', 'pdf', 'pdfPages', 'model', 'textCache', 'undo', 'redo',
  'savedSnap', 'scale', 'fitMode', 'current', 'selPages', 'sel', 'pe', 'visible', 'search', 'zotero',
];
const blankDoc = () => ({
  path: null, name: null, baseBytes: null, readOnly: false, pdf: null, pdfPages: [], model: { pages: [] },
  textCache: new Map(), undo: [], redo: [], savedSnap: null, scale: 1, fitMode: 'width', current: 0,
  selPages: new Set(), sel: null, pe: [], visible: new Set(), search: { q: '', results: [], idx: -1, byPage: new Map() },
  zotero: null,
});
const tabs = []; // { id, doc, pagesFrag, thumbsFrag, scrollTop, scrollLeft, thumbScroll, dirty }
let active = -1;
let tabSeq = 0;
const tabbar = $('#tabbar');
const tabList = $('#tabList');

function stashActive() {
  if (active < 0) return;
  commitEdits();
  const t = tabs[active];
  t.dirty = isDirty();
  for (const k of DOC_KEYS) t.doc[k] = S[k];
  t.scrollTop = viewer.scrollTop;
  t.scrollLeft = viewer.scrollLeft;
  t.thumbScroll = sidebar.scrollTop;
  t.searchOpen = !searchbar.hidden;
  pageObserver.disconnect();
  thumbObserver.disconnect();
  thumbQueue.clear();
  searchSeq++;
  curTask?.cancel();
  t.pagesFrag = document.createDocumentFragment();
  t.pagesFrag.append(...pagesDiv.childNodes);
  t.thumbsFrag = document.createDocumentFragment();
  t.thumbsFrag.append(...thumbsDiv.childNodes);
}

function loadIntoS(doc) {
  for (const k of DOC_KEYS) S[k] = doc[k];
}

function activate(i) {
  if (i === active || !tabs[i]) return;
  stashActive();
  active = i;
  const t = tabs[i];
  loadIntoS(t.doc);
  S.visible = new Set();
  pagesDiv.append(t.pagesFrag);
  thumbsDiv.append(t.thumbsFrag);
  t.pagesFrag = t.thumbsFrag = null;
  S.pe.forEach((p) => pageObserver.observe(p.el));
  [...thumbsDiv.children].forEach((th) => thumbObserver.observe(th));
  viewer.scrollTop = t.scrollTop || 0;
  viewer.scrollLeft = t.scrollLeft || 0;
  sidebar.scrollTop = t.thumbScroll || 0;
  if (t.annotsStale) {
    t.annotsStale = false;
    renderAllAnnots();
    S.model.pages.forEach((_, k) => markThumbStale(k));
  }
  afterDocSwitch();
  if (t.searchOpen && S.search.q) {
    searchbar.hidden = false;
    searchInput.value = S.search.q;
    updateSearchCount();
  } else {
    searchbar.hidden = true;
    searchInput.value = '';
  }
  if (S.fitMode) applyFit();
  scheduleRender();
}

// ---------------------------------------------------------------- side panels & outline
const outlinePanel = $('#outlinePanel');
const outlineBody = $('#outlineBody');
const outlineCache = new WeakMap(); // pdf -> Promise<{ auto, items }>
let olRows = new Map(); // item -> row element
let olFlat = [];
let olCurrent = null;

function setPanel(which, show) {
  const el = which === 'thumbs' ? sidebar : outlinePanel;
  el.classList.toggle('hidden', !show);
  $$(`[data-cmd=${which === 'thumbs' ? 'toggleThumbs' : 'toggleOutline'}]`).forEach((b) => {
    if (b.classList.contains('big')) b.classList.toggle('active', show);
  });
  try {
    localStorage.setItem(`pdfapp.show.${which}`, show ? '1' : '0');
  } catch {}
  if (which === 'outline' && show) renderOutline();
  if (which === 'thumbs' && show) updateThumbClasses(true);
  if (S.pdf && S.fitMode) setTimeout(applyFit, 0);
}

async function renderOutline() {
  if (outlinePanel.classList.contains('hidden')) return;
  const pdf = S.pdf;
  olRows = new Map();
  olFlat = [];
  olCurrent = null;
  outlineBody.innerHTML = '';
  $('#outlineNote').textContent = '';
  if (!pdf) {
    outlineBody.innerHTML = '<div class="ol-empty">Open a PDF to see its outline.</div>';
    return;
  }
  if (!outlineCache.has(pdf)) {
    const pages = S.pdfPages;
    const textCache = S.textCache;
    const getText = (src) => {
      if (!textCache.has(src)) textCache.set(src, pages[src].getTextContent());
      return textCache.get(src);
    };
    const progress = (k, n) => {
      if (S.pdf === pdf) outlineBody.innerHTML = `<div class="ol-empty">Looking for headings… (page ${k + 1} of ${n})</div>`;
    };
    outlineCache.set(pdf, loadOutline(pdf, pages, getText, progress).then((o) => {
      setInitialOpen(o.items);
      return o;
    }));
    outlineBody.innerHTML = '<div class="ol-empty">Reading outline…</div>';
  }
  let ol;
  try {
    ol = await outlineCache.get(pdf);
  } catch (e) {
    console.error(e);
    ol = { auto: false, items: [] };
  }
  if (S.pdf !== pdf || outlinePanel.classList.contains('hidden')) return;
  outlineBody.innerHTML = '';
  if (!ol.items.length) {
    outlineBody.innerHTML = '<div class="ol-empty">This PDF has no built-in outline, and no headings could be detected.</div>';
    return;
  }
  if (ol.auto) $('#outlineNote').textContent = 'This PDF has no built-in outline. These headings were detected from the text size.';
  olFlat = flatten(ol.items);
  const build = (items, parentEl) => {
    for (const it of items) {
      const row = document.createElement('div');
      row.className = `ol-row lvl${it.level}` + (it.bold ? ' bold' : '') + (it.italic ? ' italic' : '') + (!it.target && !it.url ? ' nolink' : '');
      row.style.paddingLeft = `${4 + (it.level - 1) * 14}px`;
      row.title = it.title;
      row.innerHTML = '<span class="ol-tw"></span><span class="ol-title"></span>';
      row.querySelector('.ol-title').textContent = it.title;
      const tw = row.querySelector('.ol-tw');
      const kids = document.createElement('div');
      kids.className = 'ol-kids' + (it.open ? '' : ' closed');
      if (it.children.length) {
        tw.textContent = it.open ? '▾' : '▸';
        tw.onclick = (e) => {
          e.stopPropagation();
          it.open = !it.open;
          tw.textContent = it.open ? '▾' : '▸';
          kids.classList.toggle('closed', !it.open);
          highlightOutline(true);
        };
      }
      row.onclick = () => {
        if (it.target) goToTarget(it.target);
        else if (it.url) window.open(it.url);
      };
      olRows.set(it, row);
      parentEl.append(row, kids);
      build(it.children, kids);
    }
  };
  build(ol.items, outlineBody);
  highlightOutline(true);
}

function modelIndexForSrc(src) {
  let i = S.model.pages.findIndex((p) => p.src >= src);
  if (i < 0) i = S.model.pages.length - 1;
  return i;
}

/** Vertical position (in viewer scroll coordinates) of an outline target. */
function targetY(t) {
  const i = modelIndexForSrc(t.src);
  const pe = S.pe[i];
  if (!pe) return null;
  let y = 0;
  if (S.model.pages[i].src === t.src && t.top != null) {
    const [, yy] = viewportFor(i).convertToViewportPoint(t.left ?? 0, t.top);
    y = Math.max(0, Math.min(pe.el.offsetHeight, yy));
  }
  return { i, y: pe.el.offsetTop + y };
}

function goToTarget(t) {
  const r = targetY(t);
  if (!r) return;
  viewer.scrollTo({ top: Math.max(0, r.y - 12) });
  S.selPages = new Set([r.i]);
  updateCurrent();
  updateThumbClasses(true);
  highlightOutline(true);
}

let olTimer = null;
function highlightOutline(now = false) {
  if (outlinePanel.classList.contains('hidden') || !olFlat.length) return;
  if (!now) {
    if (olTimer) return;
    olTimer = setTimeout(() => {
      olTimer = null;
      highlightOutline(true);
    }, 120);
    return;
  }
  const pos = viewer.scrollTop + 40;
  let cur = null;
  let curY = -Infinity;
  for (const it of olFlat) {
    if (!it.target) continue;
    const r = targetY(it.target);
    if (r && r.y <= pos && r.y >= curY) {
      cur = it;
      curY = r.y;
    }
  }
  // If the item is inside a closed branch, mark its nearest visible ancestor.
  let show = cur;
  for (let p = cur?.parent; p; p = p.parent) if (!p.open) show = p;
  if (show === olCurrent) return;
  olRows.get(olCurrent)?.classList.remove('current');
  olCurrent = show;
  const row = olRows.get(show);
  if (row) {
    row.classList.add('current');
    const b = outlineBody.getBoundingClientRect();
    const rb = row.getBoundingClientRect();
    if (rb.top < b.top || rb.bottom > b.bottom) row.scrollIntoView({ block: 'nearest' });
  }
}

function afterDocSwitch() {
  renderOutline();
  const n = S.model.pages.length;
  document.body.classList.toggle('nodoc', !S.pdf);
  $('#welcome').hidden = !!S.pdf;
  tabbar.hidden = !tabs.length;
  $('#pageTotal').textContent = n;
  $('#gotoTotal').textContent = `/ ${n}`;
  $('#pageInput').value = n ? S.current + 1 : '';
  $('#fsPage').textContent = n ? `${S.current + 1} / ${n}` : '';
  $('#gotoInput').value = n ? S.current + 1 : '';
  updateZoomUI();
  updateThumbClasses(false);
  showZoteroState();
  if (gridOpen) {
    if (S.pdf) buildGrid();
    else closeGrid();
  }
  updateDirty();
}

function renderTabs() {
  tabList.innerHTML = '';
  tabs.forEach((t, i) => {
    const doc = i === active ? S : t.doc;
    const el = document.createElement('div');
    el.className = 'doctab' + (i === active ? ' active' : '') + (t.dirty ? ' dirty' : '');
    el.title = doc.path || doc.name;
    el.dataset.idx = i;
    el.innerHTML = '<span class="tdot">●</span><span class="tname"></span><button class="tclose" title="' + kb('Close (Ctrl+W)') + '">✕</button>';
    el.querySelector('.tname').textContent = doc.name;
    tabList.append(el);
  });
  tabbar.hidden = !tabs.length;
  tabList.querySelector('.doctab.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

tabList.addEventListener('mousedown', (e) => {
  const el = e.target.closest('.doctab');
  if (!el) return;
  const i = +el.dataset.idx;
  if (e.button === 1) {
    e.preventDefault();
    closeTab(i);
  } else if (e.button === 0 && !e.target.closest('.tclose')) {
    activate(i);
    renderTabs();
  }
});
tabList.addEventListener('click', (e) => {
  const b = e.target.closest('.tclose');
  if (b) closeTab(+b.closest('.doctab').dataset.idx);
});
tabList.addEventListener('wheel', (e) => {
  if (e.deltaY) {
    tabList.scrollLeft += e.deltaY;
    e.preventDefault();
  }
}, { passive: false });

function switchTab(delta) {
  if (tabs.length < 2) return;
  activate((active + delta + tabs.length) % tabs.length);
  renderTabs();
}

// ---------------------------------------------------------------- open / close
async function confirmDiscard() {
  commitEdits();
  if (!isDirty()) return true;
  const r = await api.confirm(`Save changes to ${S.name}?`, ['Save', "Don't save", 'Cancel']);
  if (r === 0) return save(false);
  return r === 1;
}

async function openDialog() {
  const list = await api.openDialog(true);
  for (const p of list || []) await openPath(p);
}

const samePath = (a, b) => a && b && a.toLowerCase().replace(/\//g, '\\') === b.toLowerCase().replace(/\//g, '\\');

async function openPath(p) {
  // Already open? Just switch to it.
  const existing = tabs.findIndex((t, i) => samePath(i === active ? S.path : t.doc.path, p));
  if (existing >= 0) {
    activate(existing);
    renderTabs();
    return true;
  }
  try {
    busy('Opening…');
    let bytes = await api.readFile(p);
    if (/\.(jpe?g|png)$/i.test(p)) {
      // An image opens as a one-page PDF that has not been saved yet: Save asks where to put it.
      const name = p.split(/[\\/]/).pop();
      bytes = await mergePdfs([{ name, bytes }]);
      await loadBytes(bytes, p);
      S.path = null;
      S.name = name.replace(/\.[^.]*$/, '') + '.pdf';
      S.savedSnap = null;
      updateDirty();
      renderTabs();
      busy(null);
      return true;
    }
    await loadBytes(bytes, p);
    busy(null);
    await autoLinkZotero(p);
    return true;
  } catch (e) {
    console.error(e);
    busy(null);
    const msg = /password/i.test(String(e?.name) + String(e?.message))
      ? 'This PDF is password protected. PDFapp cannot open password protected files yet.'
      : `Could not open this file.\n\n${e?.message || e}`;
    api.error(msg);
  } finally {
    busy(null);
    refreshRecent();
  }
}

async function loadBytes(bytes, p) {
  const imported = await importAnnotations(bytes.slice());
  const task = pdfjsLib.getDocument({ data: imported.baseBytes.slice(), ...PDFJS_OPTS });
  task.onPassword = () => {
    task.destroy();
  };
  const pdf = await task.promise;
  const pdfPages = await Promise.all(Array.from({ length: pdf.numPages }, (_, i) => pdf.getPage(i + 1)));

  // New tab
  stashActive();
  const doc = blankDoc();
  tabs.push({ id: ++tabSeq, doc, dirty: false });
  active = tabs.length - 1;
  loadIntoS(doc);
  S.pdf = pdf;
  S.pdfPages = pdfPages;
  S.baseBytes = imported.baseBytes;
  S.readOnly = imported.encrypted;
  S.path = p;
  S.name = p.split(/[\\/]/).pop();
  S.model = {
    pages: pdfPages.map((_, i) => ({ src: i, rot: 0, annots: imported.annotsBySrc[i] || [] })),
  };
  S.savedSnap = fileSnap();
  S.selPages = new Set([0]);
  searchbar.hidden = true;
  searchInput.value = '';
  buildPagesDOM();
  buildThumbs();
  S.fitMode = 'width';
  afterDocSwitch();
  applyFit();
  viewer.scrollTop = 0;
  sidebar.scrollTop = 0;
  updateCurrent();
  renderTabs();
  viewer.focus();
  if (S.readOnly) status('This PDF is protected: viewing and printing only.', 8000);
}

async function closeTab(i = active) {
  if (!tabs[i]) return;
  if (i !== active) {
    activate(i);
    renderTabs();
  }
  if (S.zotero?.pending) await S.zotero.push();
  if (!(await confirmDiscard())) return;
  if (S.zotero) S.zotero.closed = true;
  closeSearch();
  pageObserver.disconnect();
  thumbObserver.disconnect();
  thumbQueue.clear();
  curTask?.cancel();
  S.pdf?.destroy();
  pagesDiv.innerHTML = '';
  thumbsDiv.innerHTML = '';
  tabs.splice(active, 1);
  const next = Math.min(active, tabs.length - 1);
  active = -1;
  if (next >= 0) {
    activate(next);
  } else {
    loadIntoS(blankDoc());
    afterDocSwitch();
    refreshRecent();
  }
  renderTabs();
}

const closeCmd = () => closeTab(active);

// The iPad may close an app in the background at any time, so documents that can be saved where they
// came from are saved when it goes there; others (new, dropped or Zotero downloads) keep their changes open.
async function saveForBackground() {
  commitEdits();
  const start = active;
  for (let i = 0; i < tabs.length; i++) {
    const doc = i === active ? S : tabs[i].doc;
    const dirty = i === active ? isDirty() : tabs[i].dirty;
    if (!dirty) continue;
    if (doc.zotero) await doc.zotero.push();
    if (!/^ios:\/\//.test(doc.path || '') && !doc.zotero) continue;
    if (i !== active) activate(i);
    await save(false).catch(() => {});
  }
  if (active !== start && tabs[start]) activate(start);
  renderTabs();
}
api.onBackground?.(saveForBackground);

async function saveAllAndClose() {
  commitEdits();
  for (let i = 0; i < tabs.length; i++) {
    const dirty = i === active ? isDirty() : tabs[i].dirty;
    if (!dirty) continue;
    activate(i);
    renderTabs();
    if (!(await save(false))) return; // cancelled or failed: keep the app open
  }
  api.forceClose();
}

// ---------------------------------------------------------------- save / print
async function save(asNew) {
  if (!guardEdit()) return false;
  commitEdits();
  if (S.zotero && !asNew) return saveZotero();
  if (S.zotero && asNew) {
    const ok = await api.confirm(
      'Save As makes a copy outside Zotero, with all the annotations written into the PDF. This tab will then show the copy, and Zotero keeps the original with its annotations.',
      ['Make a copy', 'Cancel'],
    );
    if (ok !== 0) return false;
    await S.zotero.push();
  }
  let p = S.path;
  if (asNew || !p) {
    p = await api.saveDialog(S.path || S.name);
    if (!p) return false;
  }
  try {
    busy('Saving…');
    const bytes = await buildPdf(S.baseBytes, S.model, S.author);
    p = await writeTo(p, bytes);
    if (!p) return false;
    if (S.zotero) unlinkZotero();
    S.path = p;
    S.name = p.split(/[\\/]/).pop();
    S.savedSnap = fileSnap();
    updateDirty();
    renderTabs();
    status(`Saved ${S.name}`);
    return true;
  } catch (e) {
    console.error(e);
    api.error(`Could not save the file.\n\n${e?.message || e}`);
    return false;
  } finally {
    busy(null);
  }
}

async function print() {
  if (!S.pdf) return;
  commitEdits();
  if (api.printPdf) {
    try {
      busy('Preparing to print…');
      const bytes = S.readOnly ? S.baseBytes.slice() : await buildPdf(S.baseBytes, S.model, S.author);
      busy(null);
      await api.printPdf(bytes, S.name);
    } catch (e) {
      api.error(`Could not print.\n\n${e?.message || e}`);
    } finally {
      busy(null);
    }
    return;
  }
  try {
    busy('Preparing pages for printing…');
    const bytes = S.readOnly ? S.baseBytes.slice() : await buildPdf(S.baseBytes, S.model, S.author);
    const doc = await pdfjsLib.getDocument({ data: bytes, ...PDFJS_OPTS }).promise;
    const out = [];
    for (let n = 1; n <= doc.numPages; n++) {
      busy(`Preparing page ${n} of ${doc.numPages}…`);
      const page = await doc.getPage(n);
      const vp = page.getViewport({ scale: 200 / 72 });
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await page.render({ canvasContext: ctx, viewport: vp, intent: 'print', annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
      const blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      out.push({ png: new Uint8Array(await blob.arrayBuffer()), w: vp.width, h: vp.height });
      c.width = c.height = 0;
    }
    doc.destroy();
    busy(null);
    const r = await api.printPages(out);
    if (r && !r.ok && r.reason && !/cancel/i.test(r.reason)) status(`Printing failed: ${r.reason}`, 6000);
  } catch (e) {
    console.error(e);
    api.error(`Could not print.\n\n${e?.message || e}`);
  } finally {
    busy(null);
  }
}

// ---------------------------------------------------------------- page DOM & rendering
const pageObserver = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const i = +e.target.dataset.idx;
      if (e.isIntersecting) S.visible.add(i);
      else {
        S.visible.delete(i);
        releasePage(i);
      }
    }
    scheduleRender();
  },
  { root: viewer, rootMargin: '600px 200px' },
);

function buildPagesDOM() {
  pageObserver.disconnect();
  S.visible.clear();
  pagesDiv.innerHTML = '';
  S.pe = S.model.pages.map((_, i) => {
    const el = document.createElement('div');
    el.className = 'page';
    el.dataset.idx = i;
    const hl = document.createElement('div');
    hl.className = 'hlLayer';
    const ann = document.createElement('div');
    ann.className = 'annLayer';
    el.append(hl, ann);
    pagesDiv.append(el);
    return { el, hl, ann, canvas: null, tlDiv: null, tl: null, key: null };
  });
  S.pe.forEach((_, i) => layoutPage(i));
  S.pe.forEach((p) => pageObserver.observe(p.el));
  $('#pageTotal').textContent = S.model.pages.length;
  $('#gotoTotal').textContent = `/ ${S.model.pages.length}`;
}

function layoutPage(i) {
  const pe = S.pe[i];
  const vp = viewportFor(i);
  pe.el.style.width = `${Math.floor(vp.width)}px`;
  pe.el.style.height = `${Math.floor(vp.height)}px`;
  pe.el.style.setProperty('--scale-factor', S.scale);
  renderAnnots(i);
}

function releasePage(i) {
  const pe = S.pe[i];
  if (!pe || !pe.canvas) return;
  pe.canvas.width = pe.canvas.height = 0;
  pe.canvas.remove();
  pe.tlDiv?.remove();
  pe.canvas = pe.tlDiv = pe.tl = pe.key = null;
}

let renderTimer = null;
let pumping = false;
let pumpAgain = false;
let curTask = null;
function scheduleRender(delay = 20) {
  clearTimeout(renderTimer);
  renderTimer = setTimeout(pump, delay);
}
async function pump() {
  if (pumping) {
    pumpAgain = true;
    return;
  }
  pumping = true;
  do {
    pumpAgain = false;
    const order = [...S.visible].sort((a, b) => Math.abs(a - S.current) - Math.abs(b - S.current));
    for (const i of order) {
      if (!S.pe[i] || S.pe[i].key === pageKey(i)) continue;
      try {
        await renderPage(i);
      } catch (e) {
        if (e?.name !== 'RenderingCancelledException') console.error(e);
      }
      if (pumpAgain) break;
    }
  } while (pumpAgain);
  pumping = false;
}
const pageKey = (i) => `${S.scale}|${effRot(i)}`;

async function renderPage(i) {
  const pe = S.pe[i];
  const key = pageKey(i);
  const vp = viewportFor(i);
  const page = S.pdfPages[S.model.pages[i].src];
  const dpr = window.devicePixelRatio || 1;
  let out = dpr;
  const maxPixels = 16_000_000;
  if (vp.width * vp.height * out * out > maxPixels) out = Math.sqrt(maxPixels / (vp.width * vp.height));
  const canvas = document.createElement('canvas');
  canvas.className = 'pc';
  canvas.width = Math.floor(vp.width * out);
  canvas.height = Math.floor(vp.height * out);
  const ctx = canvas.getContext('2d', { alpha: false });
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  curTask = page.render({
    canvasContext: ctx,
    viewport: vp,
    transform: out !== 1 ? [out, 0, 0, out, 0, 0] : null,
    annotationMode: pdfjsLib.AnnotationMode.ENABLE,
  });
  await curTask.promise;
  curTask = null;
  if (!pe.el.isConnected || S.pe[i] !== pe || pageKey(i) !== key) return;
  if (pe.canvas) {
    pe.canvas.width = pe.canvas.height = 0;
    pe.canvas.replaceWith(canvas);
  } else pe.el.prepend(canvas);
  pe.canvas = canvas;

  // text layer (selection, copy, highlight, search)
  const tc = await getTextContent(S.model.pages[i].src);
  const div = document.createElement('div');
  div.className = 'textLayer';
  const tl = new pdfjsLib.TextLayer({ textContentSource: tc, container: div, viewport: vp });
  await tl.render();
  if (!pe.el.isConnected || pageKey(i) !== key) return;
  if (pe.tlDiv) pe.tlDiv.replaceWith(div);
  else pe.hl.after(div);
  pe.tlDiv = div;
  pe.tl = tl;
  pe.key = key;
  applySearchHighlights(i);
}

async function getTextContent(src) {
  if (!S.textCache.has(src)) S.textCache.set(src, S.pdfPages[src].getTextContent());
  return S.textCache.get(src);
}

async function ensureRendered(i) {
  if (S.pe[i]?.key === pageKey(i)) return;
  try {
    await renderPage(i);
  } catch {}
}

// ---------------------------------------------------------------- annotations display
function renderAnnots(i) {
  const pe = S.pe[i];
  if (!pe) return;
  const vp = viewportFor(i);
  const rot = effRot(i);
  pe.hl.innerHTML = '';
  pe.ann.innerHTML = '';
  for (const a of S.model.pages[i].annots) {
    const selected = S.sel && S.sel.page === i && S.sel.id === a.id;
    if (a.type === 'highlight') {
      for (const q of a.quads) {
        const r = quadToScreen(vp, q);
        const d = document.createElement('div');
        d.className = 'hl' + (selected ? ' selected' : '');
        d.dataset.id = a.id;
        Object.assign(d.style, {
          left: `${r.l}px`, top: `${r.t}px`, width: `${r.r - r.l}px`, height: `${r.b - r.t}px`,
          background: rgbCss(a.color),
        });
        pe.hl.append(d);
      }
    } else if (a.type === 'text') {
      pe.ann.append(makeTextEl(i, a, vp, rot, selected));
    } else if (a.type === 'note') {
      const [x, y] = vp.convertToViewportPoint(a.x, a.y);
      const d = document.createElement('div');
      d.className = 'ann-note' + (selected ? ' selected' : '');
      d.dataset.id = a.id;
      d.style.left = `${x}px`;
      d.style.top = `${y}px`;
      d.innerHTML = NOTE_SVG(a.color);
      d.title = a.contents ? a.contents : 'Empty comment (click to edit)';
      pe.ann.append(d);
    } else if (a.type === 'remark') {
      const [x, y] = vp.convertToViewportPoint(a.x, a.y);
      const d = document.createElement('div');
      d.className = 'ann-remark' + (selected ? ' selected' : '');
      d.dataset.id = a.id;
      d.style.left = `${x}px`;
      d.style.top = `${y}px`;
      d.innerHTML = NOTE_SVG(a.color);
      d.title = `${a.author ? a.author + ': ' : ''}${a.contents}`;
      pe.ann.append(d);
    }
  }
  if (S.openNote && S.openNote.page === i) showNotePopup(i);
  if (S.openRemark && S.openRemark.page === i) showRemarkPopup(i);
}

// ---------------------------------------------------------------- comments made in other apps (read-only)
function remarkHead(a) {
  const when = a.date ? new Date(a.date.replace(' ', 'T')) : null;
  const date = when && !isNaN(when) ? when.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
  return [a.author, date, a.kind].filter(Boolean).join(' · ');
}

async function remarkText(i, a) {
  if (a.text !== undefined) return a.text;
  if (!a.quads?.length) return (a.text = '');
  try {
    a.text = textUnderQuads(await getTextContent(S.model.pages[i].src), a.quads);
  } catch {
    a.text = '';
  }
  return a.text;
}

function showRemarkPopup(i) {
  const a = findAnnot(i, S.openRemark.id);
  if (!a) {
    S.openRemark = null;
    return;
  }
  const vp = viewportFor(i);
  const [x, y] = vp.convertToViewportPoint(a.x, a.y);
  const pop = document.createElement('div');
  pop.className = 'note-pop remark-pop';
  pop.style.left = `${Math.min(Math.max(4, x + 16), vp.width - 268)}px`;
  pop.style.top = `${Math.max(4, Math.min(y - 10, vp.height - 150))}px`;
  pop.innerHTML = `<div class="nh"><span></span><span><button class="cls" title="Close">✕</button></span></div><div class="rq" hidden></div><div class="rb"></div>`;
  pop.querySelector('.nh span').textContent = remarkHead(a);
  pop.querySelector('.rb').textContent = a.contents;
  pop.querySelector('.cls').onclick = () => closeRemarkPopup();
  pop.addEventListener('mousedown', (e) => e.stopPropagation());
  S.pe[i].ann.append(pop);
  remarkText(i, a).then((t) => {
    const q = pop.querySelector('.rq');
    if (!t || !pop.isConnected) return;
    q.textContent = `${a.kind === 'Replace' ? 'Struck out' : 'Marked'}: “${t}”`;
    q.hidden = false;
  });
}

function openRemarkPopup(i, id) {
  commitEdits();
  const prev = S.openRemark;
  S.openRemark = { page: i, id };
  S.sel = { page: i, id };
  if (prev && prev.page !== i) renderAnnots(prev.page);
  renderAnnots(i);
}

function closeRemarkPopup() {
  const or = S.openRemark;
  if (!or) return;
  S.openRemark = null;
  renderAnnots(or.page);
}

function quadToScreen(vp, q) {
  const pts = [
    vp.convertToViewportPoint(q[0], q[1]), vp.convertToViewportPoint(q[2], q[3]),
    vp.convertToViewportPoint(q[4], q[5]), vp.convertToViewportPoint(q[6], q[7]),
  ];
  const xs = pts.map((p) => p[0]);
  const ys = pts.map((p) => p[1]);
  return { l: Math.min(...xs), t: Math.min(...ys), r: Math.max(...xs), b: Math.max(...ys) };
}

function makeTextEl(i, a, vp, rot, selected) {
  const [x, y] = vp.convertToViewportPoint(a.x, a.y);
  const wrap = document.createElement('div');
  wrap.className = 'ann-text' + (selected ? ' selected' : '');
  wrap.dataset.id = a.id;
  wrap.style.left = `${x}px`;
  wrap.style.top = `${y}px`;
  const d = (rot - a.rot + 360) % 360;
  if (d) wrap.style.transform = `rotate(${d}deg)`;
  const tb = document.createElement('div');
  tb.className = 'tb';
  Object.assign(tb.style, {
    width: `${a.w * S.scale}px`,
    minHeight: `${a.h * S.scale}px`,
    fontSize: `${a.size * S.scale}px`,
    fontFamily: fontOf(a).css,
    padding: `${TEXT_PAD * S.scale}px`,
    color: rgbCss(a.color),
    lineHeight: LINE_FACTOR,
  });
  tb.textContent = a.text;
  const rs = document.createElement('div');
  rs.className = 'rs';
  rs.title = 'Drag to change width';
  wrap.append(tb, rs);
  return wrap;
}

function renderAllAnnots() {
  S.pe.forEach((_, i) => renderAnnots(i));
}

function select(page, id) {
  const prev = S.sel;
  S.sel = id ? { page, id } : null;
  if (prev) renderAnnots(prev.page);
  if (S.sel && (!prev || prev.page !== page)) renderAnnots(page);
}

// ---------------------------------------------------------------- text box editing
function startEdit(i, id, isNew = false) {
  commitEdits();
  S.sel = { page: i, id };
  renderAnnots(i);
  const wrap = S.pe[i].ann.querySelector(`.ann-text[data-id="${id}"]`);
  if (!wrap) return;
  const tb = wrap.querySelector('.tb');
  wrap.classList.add('editing');
  tb.contentEditable = 'plaintext-only';
  S.editing = { page: i, id, before: snapshot(), isNew, el: tb };
  tb.focus();
  const r = document.createRange();
  r.selectNodeContents(tb);
  r.collapse(false);
  const sel = window.getSelection();
  sel.removeAllRanges();
  sel.addRange(r);
  tb.addEventListener('blur', () => commitEdits(), { once: true });
}

function commitEdits() {
  commitTextEdit();
  closeNotePopup();
}

function commitTextEdit() {
  const ed = S.editing;
  if (!ed) return;
  S.editing = null;
  const a = findAnnot(ed.page, ed.id);
  if (!a) return;
  const text = ed.el.innerText.replace(/\n$/, '');
  const h = ed.el.offsetHeight / S.scale;
  if (!text.trim()) {
    const mp = S.model.pages[ed.page];
    mp.annots = mp.annots.filter((x) => x.id !== a.id);
    if (!ed.isNew) pushUndo(ed.before);
    S.sel = null;
  } else if (text !== a.text || ed.isNew || Math.abs(h - a.h) > 0.5) {
    pushUndo(ed.before);
    a.text = text;
    a.h = Math.max(h, a.size * LINE_FACTOR + 2 * TEXT_PAD);
  }
  renderAnnots(ed.page);
  changed([ed.page]);
}

// ---------------------------------------------------------------- notes
function showNotePopup(i) {
  const on = S.openNote;
  const a = findAnnot(i, on.id);
  if (!a) {
    S.openNote = null;
    return;
  }
  const pe = S.pe[i];
  const vp = viewportFor(i);
  const [x, y] = vp.convertToViewportPoint(a.x, a.y);
  const pop = document.createElement('div');
  pop.className = 'note-pop';
  const left = Math.min(Math.max(4, x + 16), vp.width - 248);
  pop.style.left = `${left}px`;
  pop.style.top = `${Math.max(4, Math.min(y - 10, vp.height - 150))}px`;
  pop.innerHTML = `<div class="nh"><span></span><span><button class="del" title="Delete comment">🗑</button><button class="cls" title="Close">✕</button></span></div><textarea placeholder="Type your comment…"></textarea>`;
  pop.querySelector('.nh span').textContent = S.author;
  const ta = pop.querySelector('textarea');
  ta.value = a.contents || '';
  pop.querySelector('.cls').onclick = () => closeNotePopup();
  pop.querySelector('.del').onclick = () => {
    S.openNote = null;
    deleteAnnot(i, a.id, on.isNew ? on.before : undefined);
  };
  pop.addEventListener('mousedown', (e) => e.stopPropagation());
  on.ta = ta;
  pe.ann.append(pop);
  setTimeout(() => ta.focus(), 0);
}

function openNotePopup(i, id, isNew = false) {
  commitEdits();
  S.openNote = { page: i, id, before: snapshot(), isNew };
  S.sel = { page: i, id };
  renderAnnots(i);
}

function closeNotePopup() {
  const on = S.openNote;
  if (!on) return;
  S.openNote = null;
  const a = findAnnot(on.page, on.id);
  if (a && on.ta) {
    const v = on.ta.value;
    if (v !== (a.contents || '') || on.isNew) {
      pushUndo(on.before);
      a.contents = v;
    }
  }
  renderAnnots(on.page);
  changed([on.page]);
}

// ---------------------------------------------------------------- annotation commands
function deleteAnnot(page = S.sel?.page, id = S.sel?.id, undoSnap) {
  if (page == null || !id || !guardEdit()) return;
  if (findAnnot(page, id)?.type === 'remark') return; // comments made in other apps are read-only
  if (S.editing?.id === id) {
    S.editing = null;
  }
  if (S.openNote?.id === id) S.openNote = null;
  pushUndo(undoSnap ?? snapshot());
  const mp = S.model.pages[page];
  mp.annots = mp.annots.filter((a) => a.id !== id);
  S.sel = null;
  renderAnnots(page);
  changed([page]);
}

function addAnnot(page, a) {
  if (S.zotero) a.z = true;
  S.model.pages[page].annots.push(a);
}

// Merge selection rectangles into one rectangle per line (works for rotated text too).
function mergeRects(rects) {
  let list = rects.map((r) => ({ ...r }));
  let merged = true;
  while (merged) {
    merged = false;
    outer: for (let a = 0; a < list.length; a++) {
      for (let b = a + 1; b < list.length; b++) {
        const A = list[a];
        const B = list[b];
        const ov = (a1, a2, b1, b2) => Math.min(a2, b2) - Math.max(a1, b1);
        const hA = A.b - A.t, hB = B.b - B.t, wA = A.r - A.l, wB = B.r - B.l;
        const vOv = ov(A.t, A.b, B.t, B.b);
        const hOv = ov(A.l, A.r, B.l, B.r);
        const sameRow = vOv > 0.5 * Math.min(hA, hB) && hOv > -0.6 * Math.min(hA, hB);
        const sameCol = hOv > 0.5 * Math.min(wA, wB) && vOv > -0.6 * Math.min(wA, wB) && Math.max(hA, hB) > 2 * Math.max(wA, wB);
        if (sameRow || sameCol) {
          list[a] = { l: Math.min(A.l, B.l), t: Math.min(A.t, B.t), r: Math.max(A.r, B.r), b: Math.max(A.b, B.b) };
          list.splice(b, 1);
          merged = true;
          break outer;
        }
      }
    }
  }
  return list;
}

function rectToQuad(vp, r) {
  const ul = vp.convertToPdfPoint(r.l, r.t);
  const ur = vp.convertToPdfPoint(r.r, r.t);
  const ll = vp.convertToPdfPoint(r.l, r.b);
  const lr = vp.convertToPdfPoint(r.r, r.b);
  return [...ul, ...ur, ...ll, ...lr].map((v) => Math.round(v * 100) / 100);
}

function highlightSelection() {
  if (!guardEdit()) return false;
  const sel = window.getSelection();
  if (!sel || sel.isCollapsed || !sel.rangeCount) return false;
  const rects = [...sel.getRangeAt(0).getClientRects()].filter((r) => r.width > 0.5 && r.height > 0.5);
  if (!rects.length) return false;
  const hs = rects.map((r) => r.height).sort((a, b) => a - b);
  const med = hs[Math.floor(hs.length / 2)];
  const ws = rects.map((r) => r.width).sort((a, b) => a - b);
  const medW = ws[Math.floor(ws.length / 2)];
  const byPage = new Map();
  for (const r of rects) {
    // Skip giant container boxes that sometimes appear when a selection spans elements.
    if (r.height > 3.5 * med && r.width > 3.5 * medW) continue;
    const cx = r.left + r.width / 2;
    const cy = r.top + r.height / 2;
    const i = S.pe.findIndex((pe) => {
      const b = pe.el.getBoundingClientRect();
      return cx >= b.left && cx <= b.right && cy >= b.top && cy <= b.bottom;
    });
    if (i < 0) continue;
    const b = S.pe[i].el.getBoundingClientRect();
    if (!byPage.has(i)) byPage.set(i, []);
    byPage.get(i).push({ l: r.left - b.left, t: r.top - b.top, r: r.right - b.left, b: r.bottom - b.top });
  }
  if (!byPage.size) return false;
  pushUndo();
  const color = HIGHLIGHT_COLORS[S.hlColor];
  const range = sel.getRangeAt(0);
  for (const [i, list] of byPage) {
    const vp = viewportFor(i);
    const quads = mergeRects(list).map((r) => rectToQuad(vp, r));
    const a = { id: newId(), type: 'highlight', quads, color: [...color], contents: '' };
    const text = rangeTextIn(range, S.pe[i].tlDiv);
    if (text) a.text = text;
    addAnnot(i, a);
    renderAnnots(i);
  }
  sel.removeAllRanges();
  changed([...byPage.keys()]);
  return true;
}

function hitHighlight(i, x, y) {
  const vp = viewportFor(i);
  const list = S.model.pages[i].annots;
  for (let k = list.length - 1; k >= 0; k--) {
    const a = list[k];
    if (a.type !== 'highlight') continue;
    for (const q of a.quads) {
      const r = quadToScreen(vp, q);
      if (x >= r.l - 1 && x <= r.r + 1 && y >= r.t - 1 && y <= r.b + 1) return a;
    }
  }
  return null;
}

// ---------------------------------------------------------------- page interaction
function pageFromEvent(e) {
  const el = e.target.closest?.('.page');
  if (!el) return null;
  const i = +el.dataset.idx;
  const b = el.getBoundingClientRect();
  return { i, el, x: e.clientX - b.left, y: e.clientY - b.top };
}

let down = null; // mouse down info for click / drag detection
let band = null;

pagesDiv.addEventListener('mousedown', (e) => {
  hideMenus();
  if (e.button !== 0) return;
  const hit = pageFromEvent(e);
  if (!hit) return;
  const { i, x, y } = hit;

  // Clicks on existing text boxes / notes.
  const textEl = e.target.closest('.ann-text');
  const noteEl = e.target.closest('.ann-note');
  const remarkEl = e.target.closest('.ann-remark');
  if (remarkEl) {
    e.preventDefault();
    const id = remarkEl.dataset.id;
    if (S.openRemark?.id === id) return closeRemarkPopup();
    return openRemarkPopup(i, id);
  }
  if (S.openRemark) closeRemarkPopup();
  if (textEl) {
    const id = textEl.dataset.id;
    if (S.editing?.id === id) return; // clicking inside the box being edited
    e.preventDefault();
    if (e.target.classList.contains('rs')) return startResize(e, i, id, textEl);
    if (S.tool === 'text') return startEdit(i, id);
    commitEdits();
    select(i, id);
    return startMove(e, i, id, textEl);
  }
  if (noteEl) {
    e.preventDefault();
    const id = noteEl.dataset.id;
    commitEdits();
    select(i, id);
    return startMove(e, i, id, noteEl, true);
  }

  const hadEdit = !!(S.editing || S.openNote);
  if (hadEdit) {
    e.preventDefault();
    commitEdits();
    if (S.tool === 'text' || S.tool === 'note') return;
  }

  if (S.tool === 'text') {
    if (!guardEdit()) return;
    e.preventDefault();
    const vp = viewportFor(i);
    const [px, py] = vp.convertToPdfPoint(x, y - (S.textSize * LINE_FACTOR * S.scale) / 2);
    const avail = (vp.width - x) / S.scale - 6;
    const w = Math.max(60, Math.min(220, avail));
    const a = {
      id: newId(), type: 'text', x: px, y: py, w, h: S.textSize * LINE_FACTOR + 2 * TEXT_PAD,
      rot: effRot(i), text: '', size: S.textSize, font: S.textFont, color: [...TEXT_COLORS[S.textColor]],
    };
    const before = snapshot();
    addAnnot(i, a);
    startEdit(i, a.id, true);
    S.editing.before = before;
    return;
  }
  if (S.tool === 'note') {
    if (!guardEdit()) return;
    e.preventDefault();
    const vp = viewportFor(i);
    const [px, py] = vp.convertToPdfPoint(x, y);
    const before = snapshot();
    const a = { id: newId(), type: 'note', x: px, y: py, contents: '', color: [...NOTE_COLOR] };
    addAnnot(i, a);
    openNotePopup(i, a.id, true);
    S.openNote.before = before;
    return;
  }

  down = { i, x, y, cx: e.clientX, cy: e.clientY, onText: !!e.target.closest('.textLayer span') };
  if (S.tool === 'highlight' && !down.onText) {
    // Area highlight (useful for scanned pages): drag a rectangle.
    e.preventDefault();
    band = document.createElement('div');
    band.className = 'hl';
    Object.assign(band.style, { background: rgbCss(HIGHLIGHT_COLORS[S.hlColor], 0.6), left: `${x}px`, top: `${y}px` });
    S.pe[i].hl.append(band);
  }
});

window.addEventListener('mousemove', (e) => {
  if (band && down) {
    const b = S.pe[down.i].el.getBoundingClientRect();
    const x = Math.max(0, Math.min(b.width, e.clientX - b.left));
    const y = Math.max(0, Math.min(b.height, e.clientY - b.top));
    Object.assign(band.style, {
      left: `${Math.min(x, down.x)}px`, top: `${Math.min(y, down.y)}px`,
      width: `${Math.abs(x - down.x)}px`, height: `${Math.abs(y - down.y)}px`,
    });
  }
});

window.addEventListener('mouseup', (e) => {
  if (!down) return;
  const d = down;
  down = null;
  const moved = Math.hypot(e.clientX - d.cx, e.clientY - d.cy) > 4;
  if (band) {
    const r = { l: band.offsetLeft, t: band.offsetTop, r: band.offsetLeft + band.offsetWidth, b: band.offsetTop + band.offsetHeight };
    band.remove();
    band = null;
    if (moved && r.r - r.l > 3 && r.b - r.t > 3 && guardEdit()) {
      pushUndo();
      addAnnot(d.i, { id: newId(), type: 'highlight', quads: [rectToQuad(viewportFor(d.i), r)], color: [...HIGHLIGHT_COLORS[S.hlColor]], contents: '' });
      renderAnnots(d.i);
      changed([d.i]);
      return;
    }
  }
  if (S.tool === 'highlight') {
    if (highlightSelection()) return;
  }
  if (!moved) {
    const sel = window.getSelection();
    if (sel && !sel.isCollapsed) return;
    const a = hitHighlight(d.i, d.x, d.y);
    select(d.i, a ? a.id : null);
  }
});

pagesDiv.addEventListener('dblclick', (e) => {
  const textEl = e.target.closest('.ann-text');
  if (textEl) {
    const hit = pageFromEvent(e);
    startEdit(hit.i, textEl.dataset.id);
  }
});

function startMove(e, i, id, el, isNote = false) {
  if (S.readOnly) return;
  const sx = e.clientX;
  const sy = e.clientY;
  const ox = parseFloat(el.style.left);
  const oy = parseFloat(el.style.top);
  let movedFar = false;
  const before = snapshot();
  const mm = (ev) => {
    const dx = ev.clientX - sx;
    const dy = ev.clientY - sy;
    if (!movedFar && Math.hypot(dx, dy) < 3) return;
    movedFar = true;
    el.style.left = `${ox + dx}px`;
    el.style.top = `${oy + dy}px`;
  };
  const mu = () => {
    window.removeEventListener('mousemove', mm);
    window.removeEventListener('mouseup', mu);
    if (!movedFar) {
      if (isNote) openNotePopup(i, id);
      return;
    }
    const a = findAnnot(i, id);
    const vp = viewportFor(i);
    const [px, py] = vp.convertToPdfPoint(parseFloat(el.style.left), parseFloat(el.style.top));
    pushUndo(before);
    a.x = px;
    a.y = py;
    renderAnnots(i);
    changed([i]);
  };
  window.addEventListener('mousemove', mm);
  window.addEventListener('mouseup', mu);
}

function startResize(e, i, id, wrap) {
  if (S.readOnly) return;
  const a = findAnnot(i, id);
  const tb = wrap.querySelector('.tb');
  const sx = e.clientX;
  const sy = e.clientY;
  const deg = (effRot(i) - a.rot + 360) % 360;
  const ux = Math.round(Math.cos((deg * Math.PI) / 180));
  const uy = Math.round(Math.sin((deg * Math.PI) / 180));
  const w0 = a.w;
  const before = S.editing ? S.editing.before : snapshot();
  const mm = (ev) => {
    const proj = (ev.clientX - sx) * ux + (ev.clientY - sy) * uy;
    const w = Math.max(30, w0 + proj / S.scale);
    tb.style.width = `${w * S.scale}px`;
  };
  const mu = () => {
    window.removeEventListener('mousemove', mm);
    window.removeEventListener('mouseup', mu);
    const w = parseFloat(tb.style.width) / S.scale;
    if (Math.abs(w - w0) < 0.5) return;
    if (S.editing?.id === id) {
      a.w = w;
      return; // committed with the edit
    }
    pushUndo(before);
    a.w = w;
    tb.style.minHeight = '0px';
    a.h = Math.max(tb.offsetHeight / S.scale, a.size * LINE_FACTOR + 2 * TEXT_PAD);
    renderAnnots(i);
    changed([i]);
  };
  window.addEventListener('mousemove', mm);
  window.addEventListener('mouseup', mu);
}

// ---------------------------------------------------------------- context menu
const ctxMenu = $('#ctxMenu');
function showMenu(x, y, items) {
  ctxMenu.innerHTML = '';
  for (const it of items) {
    if (it === '-') {
      ctxMenu.insertAdjacentHTML('beforeend', '<div class="sep"></div>');
      continue;
    }
    if (it.el) {
      ctxMenu.append(it.el);
      continue;
    }
    const b = document.createElement('button');
    b.className = 'mi' + (it.danger ? ' danger' : '');
    b.innerHTML = `<span></span><small>${it.key || ''}</small>`;
    b.firstChild.textContent = it.label;
    b.onclick = () => {
      hideMenus();
      it.run();
    };
    ctxMenu.append(b);
  }
  ctxMenu.hidden = false;
  const r = ctxMenu.getBoundingClientRect();
  ctxMenu.style.left = `${Math.min(x, innerWidth - r.width - 4)}px`;
  ctxMenu.style.top = `${Math.min(y, innerHeight - r.height - 4)}px`;
}
function hideMenus() {
  ctxMenu.hidden = true;
  $('#recentMenu').classList.remove('open');
}
document.addEventListener('mousedown', (e) => {
  if (!e.target.closest('.menu') && !e.target.closest('[data-cmd=recentMenu]')) hideMenus();
});

pagesDiv.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const hit = pageFromEvent(e);
  if (!hit) return;
  const { i, x, y } = hit;
  const items = [];
  const sel = window.getSelection();
  if (sel && !sel.isCollapsed && sel.toString().trim()) {
    const text = sel.toString();
    items.push({ label: 'Highlight selection', run: () => highlightSelection() });
    items.push({ label: 'Copy', key: kb('Ctrl+C'), run: () => copyText(text) });
    items.push('-');
  }
  const annEl = e.target.closest('.ann-text, .ann-note, .ann-remark');
  const hl = annEl ? null : hitHighlight(i, x, y);
  const id = annEl?.dataset.id || hl?.id;
  if (id && findAnnot(i, id)?.type === 'remark') {
    items.push({ label: 'Show comment', run: () => openRemarkPopup(i, id) });
    items.push({ label: 'Copy comment', run: () => copyText(findAnnot(i, id).contents) });
    items.push('-');
  } else if (id) {
    select(i, id);
    const a = findAnnot(i, id);
    if (a.type === 'text') {
      items.push({ label: 'Edit text', run: () => startEdit(i, id) });
      items.push({ el: textFormatPanel(i, id) });
    }
    if (a.type === 'note') items.push({ label: 'Open comment', run: () => openNotePopup(i, id) });
    if (a.type === 'highlight') {
      for (const [name, c] of Object.entries(HIGHLIGHT_COLORS)) {
        items.push({ label: `Color: ${name}`, run: () => recolor(i, id, c) });
      }
    }
    items.push({ label: 'Remove', key: 'Del', danger: true, run: () => deleteAnnot(i, id) });
    items.push('-');
  }
  items.push({ label: 'Rotate page left', run: () => rotatePages(-90, [i]) });
  items.push({ label: 'Rotate page right', run: () => rotatePages(90, [i]) });
  items.push({ label: 'Delete page', danger: true, run: () => deletePages([i]) });
  showMenu(e.clientX, e.clientY, items);
});

// Font, size and color controls shown in the right-click menu of a text box.
function textFormatPanel(i, id) {
  const a = findAnnot(i, id);
  const panel = document.createElement('div');
  panel.className = 'fmt-panel';
  panel.innerHTML = `
    <div class="fmt-row"><label>Font</label><select class="fmt-font"></select></div>
    <div class="fmt-row"><label>Size</label><select class="fmt-size"></select>
      <button class="fmt-step" data-d="-1" title="Smaller">A&#8722;</button><button class="fmt-step" data-d="1" title="Bigger">A+</button></div>
    <div class="fmt-row"><label>Color</label><div class="fmt-colors"></div></div>`;
  const fontSel = panel.querySelector('.fmt-font');
  for (const [key, f] of Object.entries(TEXT_FONTS)) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = f.label;
    o.style.fontFamily = f.css;
    fontSel.append(o);
  }
  const sizeSel = panel.querySelector('.fmt-size');
  const fillSizes = (cur) => {
    sizeSel.innerHTML = '';
    const sizes = [...new Set([...TEXT_SIZES, cur])].sort((x, y) => x - y);
    for (const n of sizes) sizeSel.add(new Option(String(n), String(n)));
    sizeSel.value = String(cur);
  };
  const colors = panel.querySelector('.fmt-colors');
  const same = (c1, c2) => c1.every((v, k) => Math.abs(v - c2[k]) < 0.01);
  const sync = () => {
    const cur = findAnnot(i, id);
    if (!cur) return;
    fontSel.value = cur.font in TEXT_FONTS ? cur.font : 'helv';
    fillSizes(cur.size);
    colors.querySelectorAll('.swatch').forEach((b) => b.classList.toggle('active', same(b._c, cur.color)));
  };
  for (const [name, c] of Object.entries(MENU_TEXT_COLORS)) {
    const b = document.createElement('button');
    b.className = 'swatch';
    b.title = name[0].toUpperCase() + name.slice(1);
    b.style.background = rgbCss(c);
    b._c = c;
    b.onclick = () => {
      setTextProps(i, id, { color: [...c] });
      sync();
    };
    colors.append(b);
  }
  const custom = document.createElement('input');
  custom.type = 'color';
  custom.title = 'More colors';
  custom.className = 'fmt-custom';
  const toHex = (c) => '#' + c.map((v) => Math.round(v * 255).toString(16).padStart(2, '0')).join('');
  custom.value = toHex(a.color);
  custom.onchange = () => {
    const h = custom.value;
    const c = [1, 3, 5].map((k) => Math.round((parseInt(h.slice(k, k + 2), 16) / 255) * 1000) / 1000);
    setTextProps(i, id, { color: c });
    sync();
  };
  colors.append(custom);
  fontSel.onchange = () => {
    setTextProps(i, id, { font: fontSel.value });
    sync();
  };
  sizeSel.onchange = () => {
    setTextProps(i, id, { size: +sizeSel.value });
    sync();
  };
  panel.querySelectorAll('.fmt-step').forEach((b) => {
    b.onclick = () => {
      const cur = findAnnot(i, id);
      const d = +b.dataset.d;
      const next = d > 0 ? TEXT_SIZES.find((n) => n > cur.size) ?? cur.size + 4 : [...TEXT_SIZES].reverse().find((n) => n < cur.size) ?? Math.max(4, cur.size - 1);
      setTextProps(i, id, { size: next });
      sync();
    };
  });
  panel.addEventListener('mousedown', (e) => e.stopPropagation());
  sync();
  return panel;
}

function recolor(i, id, c) {
  const a = findAnnot(i, id);
  if (!a || !guardEdit()) return;
  pushUndo();
  a.color = [...c];
  renderAnnots(i);
  changed([i]);
}

// ---------------------------------------------------------------- scrolling / current page
function updateCurrent() {
  if (!S.pe.length) return;
  const mid = viewer.scrollTop + viewer.clientHeight * 0.35;
  let cur = S.pe.length - 1;
  for (let i = 0; i < S.pe.length; i++) {
    const el = S.pe[i].el;
    if (el.offsetTop + el.offsetHeight + 7 > mid) {
      cur = i;
      break;
    }
  }
  if (cur !== S.current || $('#pageInput').value !== String(cur + 1)) {
    S.current = cur;
    if (document.activeElement !== $('#pageInput')) $('#pageInput').value = cur + 1;
    if (document.activeElement !== $('#gotoInput')) $('#gotoInput').value = cur + 1;
    $('#fsPage').textContent = `${cur + 1} / ${S.pe.length}`;
    if (S.selPages.size <= 1) S.selPages = new Set([cur]);
    updateThumbClasses(true);
  }
}
viewer.addEventListener('scroll', () => {
  updateCurrent();
  highlightOutline();
});

function goToPage(i, smooth = false) {
  if (!S.pe.length) return;
  i = Math.max(0, Math.min(S.pe.length - 1, i));
  viewer.scrollTo({ top: S.pe[i].el.offsetTop - 12, behavior: smooth ? 'smooth' : 'auto' });
  S.selPages = new Set([i]);
  updateCurrent();
  updateThumbClasses(true);
}

function bindGoto(input) {
  input.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const n = parseInt(input.value, 10);
      if (n >= 1 && n <= S.pe.length) {
        goToPage(n - 1);
        viewer.focus();
      } else {
        status(`Enter a page number between 1 and ${S.pe.length}`);
        input.select();
      }
    } else if (e.key === 'Escape') {
      input.value = S.current + 1;
      viewer.focus();
    }
  });
  input.addEventListener('focus', () => input.select());
}
bindGoto($('#pageInput'));
bindGoto($('#gotoInput'));

// ---------------------------------------------------------------- zoom
function updateZoomUI() {
  const pct = Math.round(S.scale * 100);
  $('#zoomLabel').textContent = `${pct}%`;
  $('#zoomSlider').value = pct;
}

function setScale(newScale, anchor) {
  if (!S.pe.length) return;
  newScale = Math.max(0.1, Math.min(5, newScale));
  if (Math.abs(newScale - S.scale) < 0.001) return;
  commitEdits();
  const vb = viewer.getBoundingClientRect();
  const ax = anchor ? anchor.x - vb.left : viewer.clientWidth / 2;
  const ay = anchor ? anchor.y - vb.top : viewer.clientHeight / 2;
  // Remember which point of which page sits under the anchor.
  const docY = viewer.scrollTop + ay;
  const docX = viewer.scrollLeft + ax;
  let pi = S.pe.findIndex((p) => p.el.offsetTop + p.el.offsetHeight + 7 > docY);
  if (pi < 0) pi = S.pe.length - 1;
  const el = S.pe[pi].el;
  const fy = (docY - el.offsetTop) / el.offsetHeight;
  const fx = (docX - el.offsetLeft) / el.offsetWidth;

  S.scale = newScale;
  curTask?.cancel();
  S.pe.forEach((_, i) => layoutPage(i));
  viewer.scrollTop = el.offsetTop + fy * el.offsetHeight - ay;
  viewer.scrollLeft = el.offsetLeft + fx * el.offsetWidth - ax;
  updateZoomUI();
  scheduleRender(120);
  updateCurrent();
}

function zoomStep(dir, anchor) {
  S.fitMode = null;
  const steps = [0.1, 0.25, 0.33, 0.5, 0.67, 0.75, 0.9, 1, 1.1, 1.25, 1.5, 1.75, 2, 2.5, 3, 4, 5];
  const cur = S.scale;
  const next = dir > 0 ? steps.find((s) => s > cur + 0.005) ?? 5 : [...steps].reverse().find((s) => s < cur - 0.005) ?? 0.1;
  setScale(next, anchor);
}

function applyFit() {
  if (!S.pe.length || !S.fitMode) return;
  // The room left by the padding around the pages (less on a phone and in full screen), and a little more.
  const pad = getComputedStyle(pagesDiv);
  const availW = viewer.clientWidth - parseFloat(pad.paddingLeft) - parseFloat(pad.paddingRight) - 8;
  const availH = viewer.clientHeight - parseFloat(pad.paddingTop) - 16;
  let s;
  if (S.fitMode === 'page') {
    const vp1 = viewportFor(S.current, 1);
    s = Math.min(availW / vp1.width, availH / vp1.height);
  } else {
    // Fit width uses the widest page so the zoom level stays steady while scrolling.
    const maxW = Math.max(...S.model.pages.map((_, i) => viewportFor(i, 1).width));
    s = availW / maxW;
  }
  const cur = S.current;
  setScale(s);
  updateZoomUI();
  if (S.fitMode === 'page') goToPage(cur);
}

viewer.addEventListener(
  'wheel',
  (e) => {
    if (!e.ctrlKey || !S.pdf) return;
    e.preventDefault();
    S.fitMode = null;
    const factor = Math.exp(-Math.max(-60, Math.min(60, e.deltaY)) * 0.004);
    setScale(S.scale * factor, { x: e.clientX, y: e.clientY });
  },
  { passive: false },
);

$('#zoomSlider').addEventListener('input', (e) => {
  S.fitMode = null;
  setScale(+e.target.value / 100);
});

let resizeTimer;
window.addEventListener('resize', () => {
  clearTimeout(resizeTimer);
  resizeTimer = setTimeout(() => {
    if (S.fitMode) applyFit();
  }, 150);
});

// ---------------------------------------------------------------- thumbnails
const thumbObserver = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const t = e.target;
      t._visible = e.isIntersecting;
      if (e.isIntersecting && t._stale) renderThumb(+t.dataset.idx);
    }
  },
  { root: sidebar, rootMargin: '300px 0px' },
);

function buildThumbs() {
  thumbObserver.disconnect();
  thumbsDiv.innerHTML = '';
  S.model.pages.forEach((_, i) => {
    const t = document.createElement('div');
    t.className = 'thumb';
    t.dataset.idx = i;
    const vp1 = viewportFor(i, 1);
    const ts = Math.min(140 / vp1.width, 180 / vp1.height);
    t.innerHTML = `<div class="tbox" style="width:${Math.round(vp1.width * ts)}px;height:${Math.round(vp1.height * ts)}px"></div><div class="tnum">${i + 1}</div>`;
    t._stale = true;
    t._ts = ts;
    thumbsDiv.append(t);
    thumbObserver.observe(t);
  });
  updateThumbClasses(false);
}

const thumbQueue = new Set();
let thumbBusy = false;
function renderThumb(i) {
  thumbQueue.add(i);
  if (!thumbBusy) drainThumbs();
}
async function drainThumbs() {
  thumbBusy = true;
  while (thumbQueue.size) {
    const i = thumbQueue.values().next().value;
    thumbQueue.delete(i);
    const t = thumbsDiv.children[i];
    if (!t || !t._visible || !S.model.pages[i]) continue;
    t._stale = false;
    try {
      const dpr = window.devicePixelRatio || 1;
      const vp = viewportFor(i, t._ts * dpr);
      const c = document.createElement('canvas');
      c.width = Math.floor(vp.width);
      c.height = Math.floor(vp.height);
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, c.width, c.height);
      await S.pdfPages[S.model.pages[i].src].render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
      drawAnnotsOnCanvas(ctx, vp, i);
      const box = t.querySelector('.tbox');
      box.innerHTML = '';
      box.append(c);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.error(e);
    }
  }
  thumbBusy = false;
}

function drawAnnotsOnCanvas(ctx, vp, i) {
  const rot = effRot(i);
  for (const a of S.model.pages[i].annots) {
    if (a.type === 'highlight') {
      ctx.save();
      ctx.globalCompositeOperation = 'multiply';
      ctx.fillStyle = rgbCss(a.color);
      for (const q of a.quads) {
        const r = quadToScreen(vp, q);
        ctx.fillRect(r.l, r.t, r.r - r.l, r.b - r.t);
      }
      ctx.restore();
    } else if (a.type === 'note') {
      const [x, y] = vp.convertToViewportPoint(a.x, a.y);
      const s = Math.max(4, 18 * vp.scale);
      ctx.fillStyle = rgbCss(a.color);
      ctx.fillRect(x - s / 2, y - s / 2, s, s);
    } else if (a.type === 'text') {
      const [x, y] = vp.convertToViewportPoint(a.x, a.y);
      ctx.save();
      ctx.translate(x, y);
      ctx.rotate((((rot - a.rot + 360) % 360) * Math.PI) / 180);
      const fs = a.size * vp.scale;
      ctx.font = `${fs}px ${fontOf(a).css}`;
      ctx.fillStyle = rgbCss(a.color);
      ctx.textBaseline = 'top';
      const lines = wrapLines(a.text, (a.w - 2 * TEXT_PAD) * vp.scale, (t) => ctx.measureText(t).width);
      lines.forEach((ln, k) => ctx.fillText(ln, TEXT_PAD * vp.scale, TEXT_PAD * vp.scale + k * fs * LINE_FACTOR));
      ctx.restore();
    }
  }
}

let staleTimer;
const staleSet = new Set();
function markThumbStale(i) {
  staleSet.add(i);
  clearTimeout(staleTimer);
  staleTimer = setTimeout(() => {
    for (const k of staleSet) {
      const g = gridOpen && gridCells.children[k];
      if (g) {
        g._stale = true;
        if (g._visible) renderGridCell(k);
      }
      const t = thumbsDiv.children[k];
      if (!t) continue;
      t._stale = true;
      if (t._visible) renderThumb(k);
    }
    staleSet.clear();
  }, 250);
}

function updateThumbClasses(scrollIntoView) {
  [...thumbsDiv.children].forEach((t, i) => {
    t.classList.toggle('current', i === S.current);
    t.classList.toggle('selected', S.selPages.has(i));
  });
  if (scrollIntoView && !sidebar.classList.contains('hidden')) {
    const t = thumbsDiv.children[S.current];
    if (t) {
      const sb = sidebar.getBoundingClientRect();
      const tb = t.getBoundingClientRect();
      if (tb.top < sb.top || tb.bottom > sb.bottom) t.scrollIntoView({ block: 'nearest' });
    }
  }
  const n = S.selPages.size;
  $('#pageSelInfo').textContent = n > 1 ? `${n} pages selected` : '';
  updateGridClasses();
}

let lastThumbClick = 0;
thumbsDiv.addEventListener('click', (e) => {
  const t = e.target.closest('.thumb');
  if (!t) return;
  const i = +t.dataset.idx;
  if (e.ctrlKey || e.metaKey) {
    if (S.selPages.has(i) && S.selPages.size > 1) S.selPages.delete(i);
    else S.selPages.add(i);
    updateThumbClasses(false);
  } else if (e.shiftKey) {
    const a = Math.min(lastThumbClick, i);
    const b = Math.max(lastThumbClick, i);
    S.selPages = new Set();
    for (let k = a; k <= b; k++) S.selPages.add(k);
    updateThumbClasses(false);
  } else {
    goToPage(i);
  }
  if (!e.shiftKey) lastThumbClick = i;
  sidebar.focus();
});

thumbsDiv.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const t = e.target.closest('.thumb');
  if (!t) return;
  pageMenu(e, +t.dataset.idx);
});

function pageMenu(e, i) {
  if (!S.selPages.has(i)) {
    S.selPages = new Set([i]);
    updateThumbClasses(false);
  }
  const n = S.selPages.size;
  const what = n > 1 ? `${n} pages` : 'page';
  showMenu(e.clientX, e.clientY, [
    { label: `Rotate ${what} left`, run: () => rotatePages(-90) },
    { label: `Rotate ${what} right`, run: () => rotatePages(90) },
    '-',
    { label: `Delete ${what}`, key: 'Del', danger: true, run: () => deletePages() },
    '-',
    { label: `Extract ${what} as a new PDF…`, run: () => extractPages() },
  ]);
}

// ---------------------------------------------------------------- page grid
// Every page as a thumbnail in the main view, for picking pages to extract, rotate or delete.
// The selection is the same as the side thumbnails' (S.selPages).
const grid = $('#grid');
const gridCells = $('#gridCells');
let gridOpen = false;
let gridAnchor = 0;
let gridSize = 180;
try {
  gridSize = Number(localStorage.getItem('pdfapp.gridSize')) || 180;
} catch {}
$('#gridSize').value = gridSize;

const gridObserver = new IntersectionObserver(
  (entries) => {
    for (const e of entries) {
      const c = e.target;
      c._visible = e.isIntersecting;
      if (e.isIntersecting && c._stale) renderGridCell(+c.dataset.idx);
    }
  },
  { root: grid, rootMargin: '500px 0px' },
);

function buildGrid() {
  gridObserver.disconnect();
  gridQueue.clear();
  gridCells.innerHTML = '';
  gridCells.style.setProperty('--cell', `${gridSize}px`);
  S.model.pages.forEach((_, i) => {
    const vp1 = viewportFor(i, 1);
    const ts = Math.min(gridSize / vp1.width, (gridSize * 1.42) / vp1.height);
    const c = document.createElement('div');
    c.className = 'gcell';
    c.dataset.idx = i;
    c.innerHTML = `<span class="gcheck" title="Select or unselect this page"></span><div class="gbox" style="width:${Math.round(vp1.width * ts)}px;height:${Math.round(vp1.height * ts)}px"></div><div class="gnum">${i + 1}</div>`;
    c._ts = ts;
    c._stale = true;
    gridCells.append(c);
    gridObserver.observe(c);
  });
  labelGrid();
  updateGridClasses();
}

// Journal page numbers beside the PDF's own, where the PDF has them.
async function labelGrid() {
  const pdf = S.pdf;
  const labels = await pdf?.getPageLabels().catch(() => null);
  if (!labels || S.pdf !== pdf) return;
  [...gridCells.children].forEach((c, i) => {
    const l = labels[S.model.pages[i]?.src];
    if (l && l !== String(i + 1)) c.querySelector('.gnum').textContent = `${i + 1} · p. ${l}`;
  });
}

const gridQueue = new Set();
let gridBusy = false;
function renderGridCell(i) {
  gridQueue.add(i);
  if (!gridBusy) drainGrid();
}
async function drainGrid() {
  gridBusy = true;
  while (gridQueue.size) {
    const i = gridQueue.values().next().value;
    gridQueue.delete(i);
    const c = gridCells.children[i];
    if (!c || !c._visible || !S.model.pages[i] || !gridOpen) continue;
    c._stale = false;
    try {
      const vp = viewportFor(i, c._ts * (window.devicePixelRatio || 1));
      const cv = document.createElement('canvas');
      cv.width = Math.floor(vp.width);
      cv.height = Math.floor(vp.height);
      const ctx = cv.getContext('2d');
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, cv.width, cv.height);
      await S.pdfPages[S.model.pages[i].src].render({ canvasContext: ctx, viewport: vp, annotationMode: pdfjsLib.AnnotationMode.ENABLE }).promise;
      drawAnnotsOnCanvas(ctx, vp, i);
      const box = c.querySelector('.gbox');
      box.innerHTML = '';
      box.append(cv);
    } catch (e) {
      if (e?.name !== 'RenderingCancelledException') console.error(e);
    }
  }
  gridBusy = false;
}

function updateGridClasses() {
  if (!gridOpen) return;
  [...gridCells.children].forEach((c, i) => {
    c.classList.toggle('selected', S.selPages.has(i));
    c.classList.toggle('current', i === S.current);
  });
  const n = S.selPages.size;
  grid.classList.toggle('picking', n > 1);
  $('#gridInfo').innerHTML = n
    ? `<b>${n} of ${S.model.pages.length} selected</b> · ${esc(pageRanges([...S.selPages].sort((a, b) => a - b)))}`
    : `${S.model.pages.length} pages. Click to select, ${kb('Ctrl+click')} or the circle to add, Shift-click for a range, or drag across pages. Double-click opens a page.`;
}
const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));

function openGrid() {
  if (!S.pdf) return;
  commitEdits();
  closeSearch();
  gridOpen = true;
  grid.hidden = false;
  gridAnchor = S.current;
  buildGrid();
  $$('[data-cmd=toggleGrid]').forEach((b) => b.classList.toggle('active', true));
  gridCells.children[S.current]?.scrollIntoView({ block: 'center' });
  grid.focus();
}
function closeGrid() {
  if (!gridOpen) return;
  gridOpen = false;
  grid.hidden = true;
  gridObserver.disconnect();
  gridQueue.clear();
  gridCells.innerHTML = '';
  $$('[data-cmd=toggleGrid]').forEach((b) => b.classList.toggle('active', false));
  viewer.focus();
}
const toggleGrid = () => (gridOpen ? closeGrid() : openGrid());

function gridPick(i, e) {
  const add = e.ctrlKey || e.metaKey || !!e.target.closest?.('.gcheck');
  if (e.shiftKey) {
    const a = Math.min(gridAnchor, i);
    const b = Math.max(gridAnchor, i);
    const sel = add ? new Set(S.selPages) : new Set();
    for (let k = a; k <= b; k++) sel.add(k);
    S.selPages = sel;
  } else if (add) {
    if (S.selPages.has(i)) S.selPages.delete(i);
    else S.selPages.add(i);
  } else S.selPages = new Set([i]);
  if (!e.shiftKey) gridAnchor = i;
  S.current = i;
  updateThumbClasses(false);
}

gridCells.addEventListener('click', (e) => {
  const c = e.target.closest('.gcell');
  if (c) gridPick(+c.dataset.idx, e);
});
gridCells.addEventListener('dblclick', (e) => {
  const c = e.target.closest('.gcell');
  if (!c || e.target.closest('.gcheck')) return;
  const i = +c.dataset.idx;
  closeGrid();
  goToPage(i);
});
gridCells.addEventListener('contextmenu', (e) => {
  e.preventDefault();
  const c = e.target.closest('.gcell');
  if (c) pageMenu(e, +c.dataset.idx);
});

// Drag across the gaps between pages to select a block of them.
grid.addEventListener('mousedown', (e) => {
  if (e.button !== 0 || e.target.closest('.gcell, .gbar')) return;
  e.preventDefault();
  grid.focus();
  const base = e.ctrlKey || e.metaKey || e.shiftKey ? new Set(S.selPages) : new Set();
  const b0 = gridCells.getBoundingClientRect();
  const sx = e.clientX - b0.left;
  const sy = e.clientY - b0.top;
  const band = document.createElement('div');
  band.className = 'gband';
  gridCells.append(band);
  let last = null;
  const pick = (cx, cy) => {
    const b = gridCells.getBoundingClientRect();
    const x = cx - b.left;
    const y = cy - b.top;
    const l = Math.min(sx, x);
    const t = Math.min(sy, y);
    const w = Math.abs(x - sx);
    const h = Math.abs(y - sy);
    Object.assign(band.style, { left: `${l}px`, top: `${t}px`, width: `${w}px`, height: `${h}px` });
    const sel = new Set(base);
    for (const c of gridCells.querySelectorAll('.gcell')) {
      const r = c.getBoundingClientRect();
      const cl = r.left - b.left;
      const ct = r.top - b.top;
      if (cl < l + w && cl + r.width > l && ct < t + h && ct + r.height > t) sel.add(+c.dataset.idx);
    }
    S.selPages = sel;
    updateThumbClasses(false);
  };
  const move = (ev) => {
    last = ev;
    pick(ev.clientX, ev.clientY);
  };
  // Keep scrolling while the pointer is held near the top or bottom edge.
  const scroller = setInterval(() => {
    if (!last) return;
    const gr = grid.getBoundingClientRect();
    const dy = last.clientY > gr.bottom - 40 ? 18 : last.clientY < gr.top + 70 ? -18 : 0;
    if (dy) {
      grid.scrollTop += dy;
      pick(last.clientX, last.clientY);
    }
  }, 30);
  const up = () => {
    clearInterval(scroller);
    band.remove();
    window.removeEventListener('mousemove', move);
    window.removeEventListener('mouseup', up);
  };
  window.addEventListener('mousemove', move);
  window.addEventListener('mouseup', up);
});

let gridSizeTimer;
$('#gridSize').addEventListener('input', (e) => {
  gridSize = +e.target.value;
  clearTimeout(gridSizeTimer);
  gridSizeTimer = setTimeout(() => {
    try {
      localStorage.setItem('pdfapp.gridSize', String(gridSize));
    } catch {}
    const keep = grid.scrollTop / Math.max(1, grid.scrollHeight);
    buildGrid();
    grid.scrollTop = keep * grid.scrollHeight;
  }, 120);
});

// ---------------------------------------------------------------- page commands
function targetPages() {
  if (S.selPages.size) return [...S.selPages].filter((i) => i < S.model.pages.length).sort((a, b) => a - b);
  return [S.current];
}

function rotatePages(delta, list = targetPages()) {
  if (!guardEdit()) return;
  commitEdits();
  pushUndo();
  const cur = S.current;
  for (const i of list) S.model.pages[i].rot = (S.model.pages[i].rot + delta + 360) % 360;
  rebuildAfterStructure(cur);
  status(`Rotated ${list.length > 1 ? `${list.length} pages` : `page ${list[0] + 1}`}`);
}

function deletePages(list = targetPages()) {
  if (!guardEdit()) return;
  if (S.zotero) {
    api.error('Pages cannot be deleted from a Zotero PDF, because Zotero places its annotations by page. Use Extract Pages to make a copy without them.');
    return;
  }
  commitEdits();
  if (list.length >= S.model.pages.length) {
    api.error('You cannot delete every page of the document.');
    return;
  }
  pushUndo();
  const del = new Set(list);
  S.model.pages = S.model.pages.filter((_, i) => !del.has(i));
  S.sel = null;
  S.selPages = new Set();
  rebuildAfterStructure(Math.min(list[0], S.model.pages.length - 1));
  status(`Deleted ${list.length > 1 ? `${list.length} pages` : `page ${list[0] + 1}`}. Ctrl+Z brings it back.`, 5000);
}

// "1-3, 5" for 0-based indices [0,1,2,4]
function pageRanges(list) {
  const out = [];
  for (let k = 0; k < list.length; k++) {
    let j = k;
    while (j + 1 < list.length && list[j + 1] === list[j] + 1) j++;
    out.push(j > k ? `${list[k] + 1}-${list[j] + 1}` : `${list[k] + 1}`);
    k = j;
  }
  return out.join(', ');
}

const baseName = (n) => (n || 'Document').replace(/\.pdf$/i, '');
const besideCurrent = (name) => (S.path ? S.path.replace(/[^\\/]*$/, '') : '') + name;
// The current document with all its unsaved edits, as PDF bytes.
const currentBytes = () => buildPdf(S.baseBytes, S.model, S.author);

async function extractPages(list = targetPages()) {
  if (!guardEdit()) return;
  commitEdits();
  const ranges = pageRanges(list);
  const label = list.length > 1 ? `pages ${ranges}` : `page ${ranges}`;
  const p = await api.saveDialog(besideCurrent(`${baseName(S.name)} (${label}).pdf`));
  if (!p) return;
  try {
    busy(`Extracting ${label}…`);
    // buildPdf keeps pages in document order, so model index k is output page k.
    const bytes = await copyPagesToNew(await currentBytes(), list);
    const at = await writeTo(p, bytes);
    busy(null);
    if (!at) return;
    await openPath(at);
    status(`Saved ${label} as ${at.split(/[\\/]/).pop()}`, 5000);
  } catch (e) {
    console.error(e);
    api.error(`Could not extract the pages.\n\n${e?.message || e}`);
  } finally {
    busy(null);
  }
}

// ---------------------------------------------------------------- merge
// Items: { name, path } for files on disk, or { name, current: true } for the open document.
let mergeItems = [];
const mergeDlg = $('#mergeDlg');

function renderMergeList() {
  const ol = $('#mergeList');
  ol.innerHTML = '';
  mergeItems.forEach((it, k) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="mname"></span>${it.current ? '<span class="mtag">open, with your edits</span>' : ''}
      <button data-m="up" title="Move up">${svg('up')}</button>
      <button data-m="down" title="Move down">${svg('down')}</button>
      <button data-m="remove" title="Remove from the list">${svg('x')}</button>`;
    li.querySelector('.mname').textContent = it.name;
    li.querySelector('.mname').title = it.path || it.name;
    li.querySelector('[data-m=up]').disabled = k === 0;
    li.querySelector('[data-m=down]').disabled = k === mergeItems.length - 1;
    li.dataset.k = k;
    ol.appendChild(li);
  });
  $('#mergeRun').disabled = mergeItems.length < 2;
}

$('#mergeList').addEventListener('click', (e) => {
  const b = e.target.closest('button[data-m]');
  if (!b || b.disabled) return;
  const k = +b.closest('li').dataset.k;
  if (b.dataset.m === 'remove') mergeItems.splice(k, 1);
  else {
    const j = b.dataset.m === 'up' ? k - 1 : k + 1;
    [mergeItems[k], mergeItems[j]] = [mergeItems[j], mergeItems[k]];
  }
  renderMergeList();
});

async function mergeAdd() {
  const list = await api.openDialog(true);
  for (const p of list || []) mergeItems.push({ name: p.split(/[\\/]/).pop(), path: p });
  renderMergeList();
}

async function openMerge() {
  commitEdits();
  mergeItems = S.pdf && !S.readOnly ? [{ name: S.name, current: true }] : [];
  renderMergeList();
  mergeDlg.hidden = false;
  if (mergeItems.length === 0) await mergeAdd();
  $('#mergeRun').focus();
}

const closeMerge = () => (mergeDlg.hidden = true);

async function mergeRun() {
  if (mergeItems.length < 2) return;
  const first = mergeItems[0];
  const suggested = first.path ? first.path.replace(/[^\\/]*$/, '') : besideCurrent('');
  const p = await api.saveDialog(`${suggested}${baseName(first.name)} (merged).pdf`);
  if (!p) return;
  try {
    const items = [];
    for (let k = 0; k < mergeItems.length; k++) {
      const it = mergeItems[k];
      busy(`Reading ${it.name} (${k + 1} of ${mergeItems.length})…`);
      items.push({ name: it.name, bytes: it.current ? await currentBytes() : await api.readBytes(it.path) });
    }
    busy('Merging…');
    const bytes = await mergePdfs(items);
    const at = await writeTo(p, bytes);
    busy(null);
    if (!at) return;
    closeMerge();
    await openPath(at);
    status(`Merged ${items.length} files into ${at.split(/[\\/]/).pop()}`, 5000);
  } catch (e) {
    console.error(e);
    api.error(`Could not merge the files.\n\n${e?.message || e}`);
  } finally {
    busy(null);
  }
}

mergeDlg.addEventListener('mousedown', (e) => {
  if (e.target === mergeDlg) closeMerge();
});

// ---------------------------------------------------------------- notes
// Where an annotation sits, for ordering a page's notes top to bottom (PDF y grows upwards).
function annotTop(a) {
  if (a.type === 'highlight') {
    const q = a.quads[0] || [];
    return { y: Math.max(q[1], q[3], q[5], q[7]), x: Math.min(q[0], q[2], q[4], q[6]) };
  }
  return { y: a.y, x: a.x };
}

async function collectNotes() {
  commitEdits();
  const labels = (await S.pdf.getPageLabels().catch(() => null)) || null;
  const pages = [];
  for (let i = 0; i < S.model.pages.length; i++) {
    const mp = S.model.pages[i];
    const annots = mp.annots
      .filter((a) => ['highlight', 'note', 'text', 'remark'].includes(a.type))
      .map((a) => ({ a, pos: annotTop(a) }))
      .sort((p, q) => q.pos.y - p.pos.y || p.pos.x - q.pos.x)
      .map((p) => p.a);
    const items = [];
    for (const a of annots) {
      if (a.type === 'highlight') {
        const text = a.text || textUnderQuads(await getTextContent(mp.src), a.quads);
        items.push({ kind: 'highlight', text, comment: a.contents || '', colour: colourName(a.color) });
      } else if (a.type === 'note' && a.contents?.trim()) {
        items.push({ kind: 'comment', comment: a.contents });
      } else if (a.type === 'text' && a.text?.trim()) {
        items.push({ kind: 'textbox', text: a.text });
      } else if (a.type === 'remark') {
        items.push({ kind: 'remark', comment: a.contents, author: a.author, markup: a.kind, text: await remarkText(i, a) });
      }
    }
    pages.push({ number: i + 1, label: labels?.[mp.src] || null, items });
  }
  if (!pages.some((p) => p.items.length)) return null;
  let title = '';
  try {
    title = ((await S.pdf.getMetadata())?.info?.Title || '').trim();
  } catch {}
  if (!title || /^(untitled|microsoft word|document\d*)/i.test(title) || /\.(docx?|pdf|tex)$/i.test(title)) title = baseName(S.name);
  const date = new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  return notesMarkdown({ title, fileName: S.name, date, pages });
}

async function copyNotes() {
  if (!S.pdf) return;
  try {
    const md = await collectNotes();
    if (!md) return status('This document has no highlights or comments yet.', 4000);
    await copyText(md);
    status('Notes copied. Paste them into any notes app or document.', 5000);
  } catch (e) {
    console.error(e);
    api.error(`Could not copy the notes.\n\n${e?.message || e}`);
  }
}

async function saveNotes() {
  if (!S.pdf) return;
  try {
    const md = await collectNotes();
    if (!md) return status('This document has no highlights or comments yet.', 4000);
    const p = await api.saveDialog(besideCurrent(`${baseName(S.name)} notes.md`), 'md');
    if (!p) return;
    const at = await writeTo(p, new TextEncoder().encode(md));
    if (at) status(`Saved notes as ${at.split(/[\\/]/).pop()}`, 5000);
  } catch (e) {
    console.error(e);
    api.error(`Could not save the notes.\n\n${e?.message || e}`);
  }
}

// ---------------------------------------------------------------- Zotero
const zState = $('#zoteroState');

function showZoteroState() {
  zState.hidden = !S.zotero;
  if (!S.zotero) return;
  zState.className = S.zotero.stateKind || '';
  zState.textContent = S.zotero.state || 'Zotero';
  zState.title = `${S.zotero.title || S.name}\nAnnotations are saved to Zotero as you work.${
    S.zotero.hidden ? `\nZotero also has ${S.zotero.hidden} drawing or image annotation(s), which PDFapp keeps but cannot show.` : ''
  }`;
}

const zHooks = {
  api: (method, p, opts) => api.zotero.api(method, p, opts),
  newId,
  state(link, text, kind) {
    link.stateKind = kind;
    if (S.zotero === link) {
      showZoteroState();
      updateDirty();
    } else {
      const t = tabs.find((x) => x.doc.zotero === link);
      if (t && t.dirty !== link.pending) {
        t.dirty = !!link.pending;
        renderTabs();
      }
    }
  },
  refresh(link, pages) {
    if (S.zotero === link) {
      for (const i of pages) {
        renderAnnots(i);
        markThumbStale(i);
      }
      updateDirty();
    } else {
      const t = tabs.find((x) => x.doc.zotero === link);
      if (t) t.annotsStale = true;
    }
  },
};

function linkZotero(info) {
  let link;
  const owner = () => (link.closed ? null : S.zotero === link ? S : tabs.find((t) => t.doc.zotero === link)?.doc);
  link = new ZoteroLink(info, owner, zHooks);
  link.local = !!info.local;
  S.zotero = link;
  // Annotations already in the file stay in the file; new ones go to Zotero.
  showZoteroState();
  return link.pull();
}

function unlinkZotero() {
  const link = S.zotero;
  if (!link) return;
  clearTimeout(link.timer);
  link.closed = true;
  for (const p of S.model.pages) for (const a of p.annots) delete a.z;
  S.zotero = null;
  showZoteroState();
}

async function saveZotero() {
  const ok = await S.zotero.push();
  if (!ok) {
    api.error(`The annotations could not be saved to Zotero.\n\n${S.zotero.state}\n\nThey stay in this tab; PDFapp will try again.`);
    return false;
  }
  if (fileSnap() !== S.savedSnap) {
    if (!S.zotero.local) {
      api.error('This PDF was downloaded from Zotero, so changes to the file itself (rotated pages, annotations made before it was linked) cannot be saved back. Use Save As to keep a copy.');
      return false;
    }
    try {
      busy('Saving…');
      await writeTo(S.path, await buildPdf(S.baseBytes, fileModel(), S.author));
      S.savedSnap = fileSnap();
    } catch (e) {
      api.error(`Could not save the file.\n\n${e?.message || e}`);
      return false;
    } finally {
      busy(null);
    }
  }
  updateDirty();
  renderTabs();
  status('Saved to Zotero');
  return true;
}

let zCfg = null;
const zotLibs = () => (zCfg ? [{ path: `/users/${zCfg.userID}`, name: 'My Library' }, ...zCfg.groups.map((g) => ({ path: `/groups/${g.id}`, name: g.name }))] : []);

async function findAttachment(attKey) {
  zCfg = await api.zotero.config();
  if (!zCfg.connected) return null;
  for (const lib of zotLibs()) {
    const r = await api.zotero.api('GET', `${lib.path}/items/${attKey}`).catch(() => null);
    if (r?.status === 200 && r.data?.data?.itemType === 'attachment') return { lib: lib.path, item: r.data };
  }
  return null;
}

async function itemTitle(lib, att) {
  const parent = att.data.parentItem;
  if (parent) {
    const r = await api.zotero.api('GET', `${lib}/items/${parent}`).catch(() => null);
    if (r?.status === 200) return { itemKey: parent, title: r.data.data.title || att.data.title };
  }
  return { itemKey: null, title: att.data.title };
}

// A PDF opened from Zotero's storage folder (for example with Zotero's "Open PDFs using") is linked to its
// Zotero item, so its annotations sync too.
async function autoLinkZotero(p) {
  if (S.zotero || S.path !== p) return;
  const key = await api.zotero.keyForPath(p).catch(() => null);
  if (!key) return;
  const found = await findAttachment(key);
  if (!found || S.path !== p || S.zotero) return;
  const t = await itemTitle(found.lib, found.item);
  await linkZotero({ lib: found.lib, attKey: key, ...t, local: true });
  status(`Linked to Zotero: ${S.zotero.title || S.name}`, 5000);
}

async function openZoteroAttachment(lib, att) {
  busy('Finding the PDF…');
  let file;
  try {
    file = await api.zotero.file(lib, att.key, att.data);
  } catch (e) {
    busy(null);
    api.error(String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, ''));
    return false;
  }
  busy(null);
  if (!(await openPath(file.path))) return false;
  if (!S.zotero) {
    const t = await itemTitle(lib, att);
    await linkZotero({ lib, attKey: att.key, ...t, local: file.local });
    status(`Opened from Zotero: ${S.zotero.title || S.name}`, 5000);
  }
  return true;
}

window.addEventListener('focus', () => {
  if (S.zotero && Date.now() - S.zotero.lastPull > 15000) S.zotero.pull();
});
setInterval(() => {
  if (S.zotero && document.hasFocus() && Date.now() - S.zotero.lastPull > 120000) S.zotero.pull();
}, 30000);

// ---- the library browser
const zDlg = $('#zoteroDlg');
const zb = { lib: null, coll: null, q: '', start: 0, items: [], sel: null, att: null, seq: 0 };

function zMsg(text, err) {
  const m = $('#zMsg');
  m.textContent = text || '';
  m.classList.toggle('err', !!err);
}

async function openZoteroBrowser() {
  zCfg = await api.zotero.config();
  if (!zCfg.connected) return openZoteroSettings(true);
  const sel = $('#zLib');
  sel.innerHTML = '';
  for (const l of zotLibs()) {
    const o = document.createElement('option');
    o.value = l.path;
    o.textContent = l.name;
    sel.append(o);
  }
  if (zb.lib && zotLibs().some((l) => l.path === zb.lib)) sel.value = zb.lib;
  zb.lib = sel.value;
  zDlg.hidden = false;
  $('#zSearch').focus();
  await loadCollections();
  await loadItems(true);
}
const closeZotero = () => (zDlg.hidden = true);

async function zGetAll(p, query) {
  const out = [];
  for (let start = 0; start < 5000; start += 100) {
    const r = await api.zotero.api('GET', p, { query: { ...query, limit: 100, start } });
    if (r.offline) throw new Error('Zotero cannot be reached. Check the internet connection.');
    if (r.status !== 200) throw new Error(`Zotero answered ${r.status}.`);
    out.push(...r.data);
    if (r.data.length < 100) break;
  }
  return out;
}

async function loadCollections() {
  const ul = $('#zColls');
  ul.innerHTML = '';
  let colls = [];
  try {
    colls = await zGetAll(`${zb.lib}/collections`, {});
  } catch (e) {
    zMsg(e.message, true);
  }
  const kids = new Map();
  for (const c of colls) {
    const parent = c.data.parentCollection || '';
    if (!kids.has(parent)) kids.set(parent, []);
    kids.get(parent).push(c);
  }
  const add = (key, name, depth) => {
    const li = document.createElement('li');
    li.textContent = name;
    li.style.paddingLeft = `${10 + depth * 14}px`;
    li.dataset.key = key;
    li.classList.toggle('on', (zb.coll || '') === key);
    ul.append(li);
  };
  add('', 'All items', 0);
  const walk = (parent, depth) => {
    for (const c of (kids.get(parent) || []).sort((a, b) => a.data.name.localeCompare(b.data.name))) {
      add(c.key, c.data.name, depth);
      walk(c.key, depth + 1);
    }
  };
  walk('', 0);
}

const zYear = (it) => (it.meta?.parsedDate || '').slice(0, 4);

async function loadItems(reset) {
  const seq = ++zb.seq;
  if (reset) {
    zb.start = 0;
    zb.items = [];
    zb.sel = zb.att = null;
    $('#zOpen').disabled = true;
  }
  zMsg('Loading…');
  const p = zb.coll ? `${zb.lib}/collections/${zb.coll}/items/top` : `${zb.lib}/items/top`;
  const r = await api.zotero.api('GET', p, {
    query: { q: zb.q, qmode: 'titleCreatorYear', itemType: '-note', sort: zb.q ? 'title' : 'dateModified', direction: zb.q ? 'asc' : 'desc', limit: 50, start: zb.start },
  });
  if (seq !== zb.seq) return;
  if (r.offline || r.status !== 200) {
    zMsg(r.offline ? 'Zotero cannot be reached. Check the internet connection.' : `Zotero answered ${r.status}.`, true);
    return;
  }
  zb.items.push(...r.data);
  zb.start += r.data.length;
  $('#zMore').hidden = !(r.total && zb.start < r.total);
  zMsg(r.total ? `${r.total} item${r.total === 1 ? '' : 's'}` : '');
  renderItems();
}

function renderItems() {
  const ul = $('#zItems');
  ul.innerHTML = '';
  if (!zb.items.length) {
    ul.innerHTML = `<li class="zempty">${zb.q ? 'Nothing matches that search.' : 'No items here.'}</li>`;
    return;
  }
  for (const it of zb.items) {
    const li = document.createElement('li');
    li.dataset.key = it.key;
    li.classList.toggle('on', zb.sel?.key === it.key);
    const t = document.createElement('div');
    t.className = 'zt';
    t.textContent = it.data.title || '(untitled)';
    const m = document.createElement('div');
    m.className = 'zm';
    m.textContent = [it.meta?.creatorSummary, zYear(it), it.data.publicationTitle].filter(Boolean).join(' · ');
    li.append(t, m);
    if (zb.sel?.key === it.key && zb.sel.pdfs) {
      const sub = document.createElement('ul');
      sub.className = 'zpdfs';
      if (!zb.sel.pdfs.length) sub.innerHTML = '<li class="znone">No PDF attached to this item.</li>';
      for (const a of zb.sel.pdfs) {
        const s = document.createElement('li');
        s.dataset.att = a.key;
        s.textContent = a.data.title || a.data.filename || 'PDF';
        s.classList.toggle('on', zb.att?.key === a.key);
        sub.append(s);
      }
      li.append(sub);
    }
    ul.append(li);
  }
}

async function selectItem(key) {
  const it = zb.items.find((x) => x.key === key);
  if (!it) return;
  zb.sel = { key, pdfs: null };
  zb.att = null;
  $('#zOpen').disabled = true;
  renderItems();
  let pdfs = [];
  if (it.data.itemType === 'attachment') pdfs = it.data.contentType === 'application/pdf' ? [it] : [];
  else {
    const r = await api.zotero.api('GET', `${zb.lib}/items/${key}/children`, { query: { itemType: 'attachment' } });
    if (r.status === 200) pdfs = r.data.filter((a) => a.data.contentType === 'application/pdf');
  }
  if (zb.sel?.key !== key) return;
  zb.sel.pdfs = pdfs;
  zb.att = pdfs[0] || null;
  $('#zOpen').disabled = !zb.att;
  renderItems();
}

async function zoteroOpen() {
  if (!zb.att) return;
  const att = zb.att;
  closeZotero();
  await openZoteroAttachment(zb.lib, att);
}

$('#zLib').addEventListener('change', async (e) => {
  zb.lib = e.target.value;
  zb.coll = null;
  await loadCollections();
  await loadItems(true);
});
let zSearchTimer;
$('#zSearch').addEventListener('input', (e) => {
  clearTimeout(zSearchTimer);
  zSearchTimer = setTimeout(() => {
    zb.q = e.target.value.trim();
    loadItems(true);
  }, 300);
});
$('#zSearch').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && zb.att) zoteroOpen();
});
$('#zColls').addEventListener('click', (e) => {
  const li = e.target.closest('li');
  if (!li) return;
  zb.coll = li.dataset.key || null;
  $$('#zColls li').forEach((x) => x.classList.toggle('on', x === li));
  loadItems(true);
});
$('#zItems').addEventListener('click', (e) => {
  const s = e.target.closest('[data-att]');
  if (s) {
    zb.att = zb.sel?.pdfs?.find((a) => a.key === s.dataset.att) || null;
    $('#zOpen').disabled = !zb.att;
    renderItems();
    return;
  }
  const li = e.target.closest('li[data-key]');
  if (li && li.dataset.key !== zb.sel?.key) selectItem(li.dataset.key);
});
$('#zItems').addEventListener('dblclick', (e) => {
  if (e.target.closest('li[data-key], [data-att]') && zb.att) zoteroOpen();
});
$('#zMore').addEventListener('click', () => loadItems(false));

// ---- settings
const zsDlg = $('#zoteroSetDlg');
let zsThenBrowse = false;

async function openZoteroSettings(thenBrowse = false) {
  zsThenBrowse = thenBrowse === true;
  zCfg = await api.zotero.config();
  $('#zsWho').textContent = zCfg.connected
    ? `Connected as ${zCfg.username || `user ${zCfg.userID}`}${zCfg.groups.length ? `, with ${zCfg.groups.length} group librar${zCfg.groups.length === 1 ? 'y' : 'ies'}` : ''}. Paste a new key only to change it.`
    : 'Connect PDFapp to your Zotero account to open your PDFs and save annotations to Zotero.';
  $('#zsKey').value = '';
  $('#zsData').value = zCfg.dataDir;
  $('#zsBase').value = zCfg.baseDir;
  $('#zsDisconnect').hidden = !zCfg.connected;
  $('#zsMsg').textContent = '';
  zsDlg.hidden = false;
  closeZotero();
  $('#zsKey').focus();
}
const closeZoteroSettings = () => (zsDlg.hidden = true);

async function zoteroSave() {
  const key = $('#zsKey').value.trim();
  const data = $('#zsData').value.trim();
  const base = $('#zsBase').value.trim();
  const msg = $('#zsMsg');
  msg.classList.remove('err');
  try {
    if (key) {
      msg.textContent = 'Checking the key with Zotero…';
      zCfg = await api.zotero.connect(key, data, base);
    } else if (zCfg?.connected) zCfg = await api.zotero.folders(data, base);
    else throw new Error('Paste your Zotero API key first.');
  } catch (e) {
    msg.textContent = String(e?.message || e).replace(/^Error invoking remote method '[^']+': (Error: )?/, '');
    msg.classList.add('err');
    return;
  }
  closeZoteroSettings();
  status(`Connected to Zotero as ${zCfg.username || zCfg.userID}`, 4000);
  if (zsThenBrowse) openZoteroBrowser();
}

async function zoteroDisconnect() {
  const r = await api.confirm('Disconnect PDFapp from Zotero? The key is removed from this computer. Open Zotero PDFs stop syncing.', ['Disconnect', 'Cancel']);
  if (r !== 0) return;
  zCfg = await api.zotero.disconnect();
  closeZoteroSettings();
  status('Disconnected from Zotero', 4000);
}

async function pickInto(sel, title) {
  const p = await api.pickFolder(title, $(sel).value || undefined);
  if (p) $(sel).value = p;
}

function rebuildAfterStructure(focusPage) {
  buildPagesDOM();
  buildThumbs();
  if (gridOpen) {
    const top = grid.scrollTop;
    buildGrid();
    grid.scrollTop = top;
  }
  if (S.fitMode) applyFit();
  goToPage(focusPage);
  if (S.search.q) runSearch(S.search.q, true);
  scheduleRender();
  updateDirty();
}

// ---------------------------------------------------------------- undo / redo
function restore(snap) {
  const old = S.model.pages;
  const next = JSON.parse(snap);
  S.model.pages = next;
  S.sel = null;
  S.zotero?.touch();
  const structural = old.length !== next.length || old.some((p, k) => p.src !== next[k].src || p.rot !== next[k].rot);
  if (structural) {
    rebuildAfterStructure(Math.min(S.current, next.length - 1));
  } else {
    renderAllAnnots();
    next.forEach((p, k) => {
      if (JSON.stringify(p.annots) !== JSON.stringify(old[k].annots)) markThumbStale(k);
    });
  }
  updateDirty();
}
function undo() {
  commitEdits();
  if (!S.undo.length) return;
  S.redo.push(snapshot());
  restore(S.undo.pop());
  status('Undone');
}
function redo() {
  commitEdits();
  if (!S.redo.length) return;
  S.undo.push(snapshot());
  restore(S.redo.pop());
  status('Redone');
}

// ---------------------------------------------------------------- search
const searchbar = $('#searchbar');
const searchInput = $('#searchInput');

function openSearch() {
  if (!S.pdf) return;
  searchbar.hidden = false;
  const sel = window.getSelection()?.toString().trim();
  if (sel && sel.length < 80 && !sel.includes('\n')) searchInput.value = sel;
  searchInput.focus();
  searchInput.select();
  if (searchInput.value) runSearch(searchInput.value);
}
function closeSearch() {
  searchbar.hidden = true;
  S.search = { q: '', results: [], idx: -1, byPage: new Map() };
  S.pe.forEach((_, i) => applySearchHighlights(i));
  $('#searchCount').textContent = '';
}

async function pageStrings(i) {
  const tc = await getTextContent(S.model.pages[i].src);
  return tc.items.filter((it) => it.str !== undefined).map((it) => it.str + (it.hasEOL ? '\n' : ''));
}

let searchSeq = 0;
async function runSearch(q, keepPosition = false) {
  const seq = ++searchSeq;
  const query = q.trim().toLowerCase();
  const results = [];
  const byPage = new Map();
  if (query) {
    for (let i = 0; i < S.model.pages.length; i++) {
      const strs = await pageStrings(i);
      if (seq !== searchSeq) return;
      const full = strs.join('').toLowerCase().replace(/\s/g, ' ');
      let from = 0;
      let k;
      while ((k = full.indexOf(query.replace(/\s+/g, ' '), from)) !== -1) {
        const r = { page: i, start: k, end: k + query.length };
        results.push(r);
        if (!byPage.has(i)) byPage.set(i, []);
        byPage.get(i).push(r);
        from = k + Math.max(1, query.length);
      }
    }
  }
  const prevPage = S.search.results[S.search.idx]?.page;
  S.search = { q, results, idx: -1, byPage };
  if (results.length) {
    let idx = results.findIndex((r) => r.page >= (keepPosition && prevPage != null ? prevPage : S.current));
    if (idx < 0) idx = 0;
    await showResult(idx);
  } else {
    S.pe.forEach((_, i) => applySearchHighlights(i));
  }
  updateSearchCount();
}

function updateSearchCount() {
  const { results, idx, q } = S.search;
  $('#searchCount').textContent = !q.trim() ? '' : results.length ? `${idx + 1} of ${results.length}` : 'No results';
}

async function showResult(idx) {
  const { results } = S.search;
  if (!results.length) return;
  S.search.idx = (idx + results.length) % results.length;
  const r = results[S.search.idx];
  const prev = [...S.pe.keys()].filter((i) => S.pe[i].tl);
  if (S.pe[r.page].el.offsetTop > viewer.scrollTop + viewer.clientHeight || S.pe[r.page].el.offsetTop + S.pe[r.page].el.offsetHeight < viewer.scrollTop) {
    goToPage(r.page);
  }
  await ensureRendered(r.page);
  await Promise.all(prev.map((i) => applySearchHighlights(i)));
  await applySearchHighlights(r.page);
  const cur = S.pe[r.page].tlDiv?.querySelector('.highlight.selected');
  cur?.scrollIntoView({ block: 'center', inline: 'nearest' });
  updateSearchCount();
}

async function applySearchHighlights(i) {
  const pe = S.pe[i];
  if (!pe?.tl) return;
  const tl = pe.tl;
  const divs = tl.textDivs;
  const strs = tl.textContentItemsStr;
  if (pe._touched) for (const k of pe._touched) if (divs[k]) divs[k].textContent = strs[k];
  pe._touched = new Set();
  const matches = S.search.byPage.get(i);
  if (!matches) return;
  // Offsets mirror pageStrings(): each item plus a newline when it ends a line.
  const tc = await getTextContent(S.model.pages[i].src);
  if (pe.tl !== tl) return;
  const items = tc.items.filter((it) => it.str !== undefined);
  const starts = [];
  let p = 0;
  items.forEach((it, k) => {
    starts[k] = p;
    p += it.str.length + (it.hasEOL ? 1 : 0);
  });
  const cur = S.search.results[S.search.idx];
  const perDiv = new Map();
  for (const m of matches) {
    for (let k = 0; k < items.length; k++) {
      const s = starts[k];
      const e = s + items[k].str.length;
      if (e <= m.start || s >= m.end) continue;
      if (!perDiv.has(k)) perDiv.set(k, []);
      perDiv.get(k).push({ a: Math.max(0, m.start - s), b: Math.min(items[k].str.length, m.end - s), selected: m === cur });
    }
  }
  for (const [k, ranges] of perDiv) {
    const div = divs[k];
    if (!div) continue;
    const str = strs[k];
    ranges.sort((x, y) => x.a - y.a);
    div.textContent = '';
    let last = 0;
    for (const r of ranges) {
      if (r.a < last) continue;
      if (r.a > last) div.append(document.createTextNode(str.slice(last, r.a)));
      const span = document.createElement('span');
      span.className = 'highlight' + (r.selected ? ' selected' : '');
      span.textContent = str.slice(r.a, r.b);
      div.append(span);
      last = r.b;
    }
    if (last < str.length) div.append(document.createTextNode(str.slice(last)));
    pe._touched.add(k);
  }
}

let searchTimer;
searchInput.addEventListener('input', () => {
  clearTimeout(searchTimer);
  searchTimer = setTimeout(() => runSearch(searchInput.value), 250);
});
searchInput.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') {
    e.preventDefault();
    if (searchInput.value !== S.search.q) runSearch(searchInput.value);
    else showResult(S.search.idx + (e.shiftKey ? -1 : 1));
  } else if (e.key === 'Escape') {
    closeSearch();
    viewer.focus();
  }
});

// ---------------------------------------------------------------- tools & swatches
function setTool(t) {
  commitEdits();
  S.tool = t;
  $$('[data-tool]').forEach((b) => b.classList.toggle('active', b.dataset.tool === t));
  document.body.classList.remove('tool-select', 'tool-highlight', 'tool-text', 'tool-note');
  document.body.classList.add(`tool-${t}`);
  const hints = {
    select: '',
    highlight: 'Highlight: drag over text, or drag a box on an empty area.',
    text: 'Text: click on the page where you want to type.',
    note: 'Comment: click on the page where the comment should go.',
  };
  if (hints[t]) status(hints[t], 5000);
}

function buildSwatches() {
  const hl = $('#hlSwatches');
  for (const [name, c] of Object.entries(HIGHLIGHT_COLORS)) {
    const b = document.createElement('button');
    b.className = 'swatch' + (name === S.hlColor ? ' active' : '');
    b.style.background = rgbCss(c);
    b.title = name[0].toUpperCase() + name.slice(1);
    b.dataset.needsDoc = '1';
    b.onclick = () => {
      S.hlColor = name;
      $$('#hlSwatches .swatch').forEach((x) => x.classList.toggle('active', x === b));
      const a = S.sel && findAnnot(S.sel.page, S.sel.id);
      if (a?.type === 'highlight') recolor(S.sel.page, a.id, c);
      else setTool('highlight');
    };
    hl.append(b);
  }
  const tx = $('#txtSwatches');
  for (const [name, c] of Object.entries(TEXT_COLORS)) {
    const b = document.createElement('button');
    b.className = 'swatch' + (name === S.textColor ? ' active' : '');
    b.style.background = rgbCss(c);
    b.title = name[0].toUpperCase() + name.slice(1);
    b.dataset.needsDoc = '1';
    b.onclick = () => {
      S.textColor = name;
      $$('#txtSwatches .swatch').forEach((x) => x.classList.toggle('active', x === b));
      applyTextStyle({ color: [...c] });
    };
    tx.append(b);
  }
  const fontSel = $('#textFont');
  for (const [key, f] of Object.entries(TEXT_FONTS)) {
    const o = document.createElement('option');
    o.value = key;
    o.textContent = f.label;
    o.style.fontFamily = f.css;
    fontSel.append(o);
  }
  fontSel.value = S.textFont;
  fontSel.addEventListener('change', (e) => {
    S.textFont = e.target.value;
    applyTextStyle({ font: S.textFont });
  });
  $('#textSize').addEventListener('change', (e) => {
    S.textSize = +e.target.value;
    applyTextStyle({ size: S.textSize });
  });
}

function applyTextStyle(props) {
  const target = S.editing || S.sel;
  if (!target) return;
  setTextProps(target.page, target.id, props);
}

function setTextProps(page, id, props) {
  commitEdits();
  const a = findAnnot(page, id);
  if (a?.type !== 'text' || !guardEdit()) return;
  pushUndo();
  Object.assign(a, props);
  renderAnnots(page);
  // re-measure height for the new size
  const tb = S.pe[page].ann.querySelector(`.ann-text[data-id="${id}"] .tb`);
  if (tb) {
    tb.style.minHeight = '0px';
    a.h = Math.max(tb.offsetHeight / S.scale, a.size * LINE_FACTOR + 2 * TEXT_PAD);
    renderAnnots(page);
  }
  changed([page]);
}

// ---------------------------------------------------------------- recent files
function formatWhen(t) {
  if (!t) return '';
  const d = new Date(t);
  const now = new Date();
  const time = d.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
  const startOf = (x) => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
  const days = Math.round((startOf(now) - startOf(d)) / 86400000);
  if (days === 0) return `Today, ${time}`;
  if (days === 1) return `Yesterday, ${time}`;
  if (days < 7) return `${d.toLocaleDateString(undefined, { weekday: 'long' })}, ${time}`;
  return d.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
}

async function refreshRecent() {
  const list = await api.getRecent();
  const split = (r) => {
    const p = r.path;
    const name = p.split(/[\\/]/).pop();
    return { name, dir: api.displayDir ? api.displayDir(r) : p.slice(0, Math.max(0, p.length - name.length - 1)) };
  };

  // File > Recent dropdown: the 15 most recent.
  const menu = $('#recentMenu');
  menu.innerHTML = '';
  if (!list.length) menu.innerHTML = '<div class="empty">No recent files</div>';
  for (const r of list.slice(0, 15)) {
    const { name, dir } = split(r);
    const b = document.createElement('button');
    b.className = 'mi';
    b.title = r.path;
    b.innerHTML = '<span></span><small></small>';
    b.children[0].textContent = name;
    b.children[1].textContent = dir;
    b.onclick = () => {
      hideMenus();
      openPath(r.path);
    };
    menu.append(b);
  }

  // Start screen table: up to 100 files.
  const tbody = $('#recentTable tbody');
  tbody.innerHTML = '';
  $('#recentEmpty').hidden = list.length > 0;
  $('#recentTable').style.display = list.length ? '' : 'none';
  $('#recentCount').textContent = list.length ? `${list.length} file${list.length > 1 ? 's' : ''}` : '';
  list.forEach((r, k) => {
    const { name, dir } = split(r);
    const tr = document.createElement('tr');
    tr.title = r.path;
    tr.innerHTML = '<td class="n"></td><td class="dir"></td><td class="file"></td><td class="time"></td>';
    tr.children[0].textContent = k + 1;
    // Left-to-right marks keep the path readable while it is cut off at the start.
    tr.children[1].textContent = `\u200E${dir}\u200E`;
    tr.children[2].textContent = name;
    tr.children[3].textContent = formatWhen(r.time);
    if (r.time) tr.children[3].title = new Date(r.time).toLocaleString();
    tr.onclick = () => openPath(r.path);
    tr.oncontextmenu = (e) => {
      e.preventDefault();
      showMenu(e.clientX, e.clientY, [
        { label: 'Open', run: () => openPath(r.path) },
        { label: 'Remove from list', run: async () => { await api.removeRecent(r.path); refreshRecent(); } },
      ]);
    };
    tbody.append(tr);
  });
}

// Highlight the drop box while a file is dragged over the start screen.
const dropBox = $('#dropBox');
['dragenter', 'dragover'].forEach((ev) => dropBox.addEventListener(ev, () => dropBox.classList.add('over')));
['dragleave', 'drop'].forEach((ev) => dropBox.addEventListener(ev, () => dropBox.classList.remove('over')));

// ---------------------------------------------------------------- commands & keys
const commands = {
  undo, redo,
  open: openDialog,
  save: () => save(false),
  saveAs: () => save(true),
  print,
  closeDoc: closeCmd,
  recentMenu: async () => {
    await refreshRecent();
    $('#recentMenu').classList.toggle('open');
  },
  firstPage: () => goToPage(0),
  prevPage: () => goToPage(S.current - 1),
  nextPage: () => goToPage(S.current + 1),
  lastPage: () => goToPage(S.pe.length - 1),
  rotateLeft: () => rotatePages(-90),
  rotateRight: () => rotatePages(90),
  deletePages: () => deletePages(),
  extractPages: () => extractPages(),
  toggleGrid,
  gridSelectAll: () => {
    S.selPages = new Set(S.model.pages.map((_, i) => i));
    updateThumbClasses(false);
  },
  gridClear: () => {
    S.selPages = new Set();
    updateThumbClasses(false);
  },
  zotero: () => openZoteroBrowser(),
  zoteroSettings: () => openZoteroSettings(),
  closeZotero,
  zoteroOpen,
  closeZoteroSettings,
  zoteroSave,
  zoteroDisconnect,
  zoteroPickData: () => pickInto('#zsData', 'Zotero data folder'),
  zoteroPickBase: () => pickInto('#zsBase', 'Linked attachment base folder'),
  copyNotes,
  saveNotes,
  mergePdfs: openMerge,
  mergeAdd,
  mergeRun,
  closeMerge,
  deleteAnnot: () => {
    if (S.sel) deleteAnnot();
    else status('Click a highlight, text box or comment first, then press Remove.');
  },
  zoomIn: () => zoomStep(1),
  zoomOut: () => zoomStep(-1),
  zoom100: () => {
    S.fitMode = null;
    setScale(1);
  },
  fitWidth: () => {
    S.fitMode = 'width';
    applyFit();
  },
  fitPage: () => {
    S.fitMode = 'page';
    applyFit();
  },
  about: () => {
    $('#aboutDlg').hidden = false;
    $('#aboutDlg .primary').focus();
  },
  closeAbout: () => {
    $('#aboutDlg').hidden = true;
  },
  find: openSearch,
  findNext: () => showResult(S.search.idx + 1),
  findPrev: () => showResult(S.search.idx - 1),
  findClose: closeSearch,
  toggleThumbs: () => setPanel('thumbs', sidebar.classList.contains('hidden')),
  toggleOutline: () => setPanel('outline', outlinePanel.classList.contains('hidden')),
  toggleFullscreen: () => setFullScreen(!fullScreen),
};

document.addEventListener('click', (e) => {
  const b = e.target.closest('[data-cmd]');
  if (b && commands[b.dataset.cmd] && !b.disabled) {
    if (b.dataset.needsDoc && !S.pdf) return;
    commands[b.dataset.cmd]();
  }
  const t = e.target.closest('[data-tool]');
  if (t && S.pdf) {
    setTool(t.dataset.tool);
    // Highlight clicked (or tapped) with text selected on a page: highlight that text.
    if (t.dataset.tool === 'highlight' && hlPending) {
      const sel = window.getSelection();
      sel.removeAllRanges();
      sel.addRange(hlPending);
      highlightSelection();
    }
  }
  hlPending = null;
});
// The selection as it was when the Highlight button was pressed, before the press can clear it.
let hlPending = null;
document.addEventListener('pointerdown', (e) => {
  hlPending = null;
  if (!e.target.closest('[data-tool=highlight]')) return;
  const sel = window.getSelection();
  if (!sel || !sel.rangeCount || sel.isCollapsed) return;
  const r = sel.getRangeAt(0);
  const node = r.commonAncestorContainer;
  const el = node.nodeType === 1 ? node : node.parentElement;
  if (el && el.closest('#pages')) hlPending = r.cloneRange();
}, true);

// ---------------------------------------------------------------- ribbon tabs & collapse
let ribbonCollapsed = false;
try {
  ribbonCollapsed = localStorage.getItem('pdfapp.ribbonCollapsed') === '1';
} catch {}

function showPanel(tab) {
  $$('.tab').forEach((x) => x.classList.toggle('active', x.dataset.tab === tab));
  $$('.panel').forEach((p) => p.classList.toggle('active', p.dataset.panel === tab));
}

function setPeek(on) {
  document.body.classList.toggle('ribbon-peek', on);
  $$('.tab').forEach((x) => x.classList.toggle('peeking', on && x.classList.contains('active')));
}

function setRibbonCollapsed(v) {
  ribbonCollapsed = v;
  document.body.classList.toggle('ribbon-collapsed', v);
  setPeek(false);
  const b = $('#ribbonToggle');
  b.innerHTML = svg(v ? 'chevDown' : 'chevUp');
  b.title = kb(v ? 'Show the ribbon (Ctrl+F1)' : 'Hide the ribbon (Ctrl+F1)');
  try {
    localStorage.setItem('pdfapp.ribbonCollapsed', v ? '1' : '0');
  } catch {}
  // The document area changed size.
  if (S.pdf && S.fitMode) setTimeout(applyFit, 0);
}

$$('.tab').forEach((t) => {
  t.addEventListener('click', () => {
    if (ribbonCollapsed) {
      // Collapsed: show the ribbon temporarily on top of the document.
      const same = t.classList.contains('active') && document.body.classList.contains('ribbon-peek');
      showPanel(t.dataset.tab);
      setPeek(!same);
    } else {
      showPanel(t.dataset.tab);
    }
  });
  t.addEventListener('dblclick', () => setRibbonCollapsed(!ribbonCollapsed));
});
$('#ribbonToggle').addEventListener('click', () => setRibbonCollapsed(!ribbonCollapsed));

// Hide the temporary ribbon when clicking elsewhere, or after using one of its buttons.
document.addEventListener('mousedown', (e) => {
  if (!document.body.classList.contains('ribbon-peek')) return;
  if (e.target.closest('#ribbon') || e.target.closest('#tabs') || e.target.closest('.menu')) return;
  setPeek(false);
});
$('#ribbon').addEventListener('click', (e) => {
  if (!document.body.classList.contains('ribbon-peek')) return;
  const b = e.target.closest('button[data-cmd], button[data-tool]');
  if (b && b.dataset.cmd !== 'recentMenu') setTimeout(() => setPeek(false), 0);
});
setRibbonCollapsed(ribbonCollapsed);

// ---------------------------------------------------------------- full screen
// Only the pages: the bars, side panels and status bar are hidden (and, on the iPad and iPhone, the system's
// status bar and home indicator). The button in the corner, Escape or Ctrl+Shift+F brings them back.
let fullScreen = false;
function setFullScreen(on) {
  if (on === fullScreen || (on && !S.pdf)) return;
  fullScreen = on;
  hideMenus();
  setPeek(false);
  document.body.classList.toggle('fullscreen', on);
  $$('[data-cmd=toggleFullscreen]').forEach((b) => b.classList.toggle('active', on));
  api.setFullScreen?.(on);
  // The document area changed size; iOS hides its status bar a moment later, so fit again then.
  if (S.fitMode) {
    setTimeout(applyFit, 0);
    setTimeout(applyFit, 400);
  }
}

const isEditable = (el) => el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));

window.addEventListener('keydown', (e) => {
  // Dialogs are modal: Escape closes them, their fields take typing, other shortcuts are off.
  const dlg = [zsDlg, zDlg, mergeDlg].find((d) => !d.hidden);
  if (dlg) {
    if (e.key === 'Escape') {
      e.preventDefault();
      ({ zoteroSetDlg: closeZoteroSettings, zoteroDlg: closeZotero, mergeDlg: closeMerge })[dlg.id]();
    } else if (!isEditable(document.activeElement) && !['Tab', 'Enter', ' ', 'ArrowUp', 'ArrowDown'].includes(e.key)) e.preventDefault();
    return;
  }
  const ctrl = e.ctrlKey || e.metaKey;
  const k = e.key.toLowerCase();
  const inEdit = isEditable(document.activeElement);

  if (ctrl && e.shiftKey && k === 'f' && S.pdf) {
    e.preventDefault();
    setFullScreen(!fullScreen);
    return;
  }
  if (ctrl && e.shiftKey && k === 'g' && S.pdf) {
    e.preventDefault();
    toggleGrid();
    return;
  }
  if (gridOpen && !inEdit) {
    if (ctrl && k === 'a') {
      e.preventDefault();
      commands.gridSelectAll();
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      closeGrid();
      return;
    }
    if (e.key === 'Delete' || e.key === 'Backspace') {
      e.preventDefault();
      deletePages();
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const i = S.current;
      closeGrid();
      goToPage(i);
      return;
    }
  }

  if ((e.key === 'F1' && ctrl) || (IS_MAC && e.metaKey && e.shiftKey && k === 'r')) {
    e.preventDefault();
    setRibbonCollapsed(!ribbonCollapsed);
    return;
  }
  if (ctrl && (e.key === 'Tab' || e.key === 'PageDown' || e.key === 'PageUp')) {
    e.preventDefault();
    switchTab(e.key === 'PageUp' || (e.key === 'Tab' && e.shiftKey) ? -1 : 1);
    return;
  }
  if (ctrl) {
    const map = {
      o: openDialog, p: print, f: openSearch, w: closeCmd,
      g: () => S.pdf && $('#pageInput').focus(),
      '=': () => zoomStep(1), '+': () => zoomStep(1), '-': () => zoomStep(-1),
      '0': () => commands.zoom100(),
    };
    if (k === 's') {
      e.preventDefault();
      save(e.shiftKey);
      return;
    }
    if (!inEdit && (k === 'z' || k === 'y')) {
      e.preventDefault();
      if (k === 'y' || (k === 'z' && e.shiftKey)) redo();
      else undo();
      return;
    }
    if (map[k]) {
      e.preventDefault();
      if (k === 'o' || S.pdf) map[k]();
      return;
    }
    if (k === 'c' && !inEdit) {
      const t = window.getSelection()?.toString();
      if (t) copyText(t);
    }
    return;
  }

  if (e.key === 'F1') {
    e.preventDefault();
    commands.about();
    return;
  }
  if (!$('#aboutDlg').hidden) {
    if (e.key === 'Escape' || e.key === 'Enter') {
      e.preventDefault();
      commands.closeAbout();
    }
    return;
  }
  if (e.key === 'Escape') {
    hideMenus();
    if (S.editing || S.openNote) {
      commitEdits();
      viewer.focus();
    } else if (S.openRemark) {
      closeRemarkPopup();
    } else if (!searchbar.hidden && document.activeElement === searchInput) {
      closeSearch();
    } else if (S.sel) {
      select(null, null);
    } else if (S.tool !== 'select') {
      setTool('select');
    } else if (fullScreen) {
      setFullScreen(false);
    }
    return;
  }
  if (e.key === 'F3' && S.pdf) {
    e.preventDefault();
    if (searchbar.hidden) openSearch();
    else showResult(S.search.idx + (e.shiftKey ? -1 : 1));
    return;
  }
  if (inEdit || !S.pdf) return;

  if (e.key === 'Delete' || e.key === 'Backspace') {
    if (S.sel) {
      e.preventDefault();
      deleteAnnot();
    } else if (document.activeElement === sidebar) {
      e.preventDefault();
      deletePages();
    }
    return;
  }
  const tools = { v: 'select', h: 'highlight', t: 'text', n: 'note' };
  if (tools[k] && !e.altKey) {
    setTool(tools[k]);
    return;
  }
  if (document.activeElement === sidebar && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
    e.preventDefault();
    goToPage(S.current + (e.key === 'ArrowDown' ? 1 : -1));
    return;
  }
  if (e.key === 'Home') goToPage(0);
  if (e.key === 'End') goToPage(S.pe.length - 1);
  if ((e.key === 'ArrowRight' || e.key === 'ArrowLeft') && viewer.scrollWidth <= viewer.clientWidth) {
    goToPage(S.current + (e.key === 'ArrowRight' ? 1 : -1));
  }
});

// ---------------------------------------------------------------- drag & drop
let dragDepth = 0;
window.addEventListener('dragenter', (e) => {
  if (![...(e.dataTransfer?.types || [])].includes('Files')) return;
  dragDepth++;
  if (S.pdf) $('#dropOverlay').hidden = false; // the start screen has its own drop box
});
window.addEventListener('dragleave', () => {
  dragDepth = Math.max(0, dragDepth - 1);
  if (!dragDepth) $('#dropOverlay').hidden = true;
});
window.addEventListener('dragover', (e) => e.preventDefault());
window.addEventListener('drop', (e) => {
  e.preventDefault();
  dragDepth = 0;
  $('#dropOverlay').hidden = true;
  const files = [...(e.dataTransfer?.files || [])].filter((x) => /\.(pdf|jpe?g|png)$/i.test(x.name));
  if (!files.length) {
    status('Only PDF, JPEG and PNG files can be opened.');
    return;
  }
  (async () => {
    for (const f of files) await openPath(api.pathForFile(f));
  })();
});

// ---------------------------------------------------------------- startup
api.onOpenPath((p) => openPath(p));
api.onSaveAndClose(saveAllAndClose);

$('#aboutDlg').addEventListener('mousedown', (e) => {
  if (e.target.id === 'aboutDlg') commands.closeAbout();
});
api.version().then((v) => ($('#aboutVersion').textContent = v));

for (const which of ['thumbs', 'outline']) {
  let v = null;
  try {
    v = localStorage.getItem(`pdfapp.show.${which}`);
  } catch {}
  if (v !== null) setPanel(which, v === '1');
  // On a phone the thumbnails would take half the screen, so they start hidden there.
  else if (which === 'thumbs' && IS_TOUCH && matchMedia('(max-width: 699px), (max-height: 500px)').matches) setPanel('thumbs', false);
}

document.body.classList.add('nodoc', 'tool-select');
buildSwatches();
updateDirty();
updateZoomUI();
refreshRecent();
api.startupPath().then((p) => p && openPath(p));

// test hook (used by automated tests only)
window.__pdfapp = { S, IS_TOUCH, setFullScreen, isFullScreen: () => fullScreen, copyText, toggleGrid, isGridOpen: () => gridOpen, collectNotes, openZoteroAttachment, openZoteroBrowser, tabs, getActive: () => active, activate, closeTab, openPath, save, setTool, highlightSelection, deletePages, rotatePages, undo, redo, runSearch, setScale, buildPdf };
