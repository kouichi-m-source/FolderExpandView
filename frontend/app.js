const ICONS = {
  folder: "\uD83D\uDCC1",
  image: "\uD83D\uDDBC\uFE0F",
  video: "\uD83C\uDFAC",
  doc: "\uD83D\uDCC4",
  sheet: "\uD83D\uDCCA",
  pdf: "\uD83D\uDCD5",
  file: "\uD83D\uDCC4",
};

const THUMBNAIL_KINDS = new Set(["image", "video"]);
// ファイルごとにアイコンが違う拡張子(それ以外は拡張子ごとに使い回す)
const OWN_ICON_EXTS = /\.(exe|lnk|ico|url|cur|ani|scr|msc)$/i;

const DEPTH_CLASSES = ["depth-0", "depth-1", "depth-2"];

const SORT_COLUMNS = [
  { key: "name", label: "名前", className: "col-name" },
  { key: "mtime", label: "更新日時", className: "col-modified" },
  { key: "type", label: "種類", className: "col-type" },
  { key: "size", label: "サイズ", className: "col-size" },
];

// ツールバーの線画アイコン(固定の文字列だけを使う)
const TOOL_ICONS = {
  back: "M11 4 5 10l6 6M5 10h11",
  forward: "M9 4l6 6-6 6M15 10H4",
  up: "M4 9l6-6 6 6M10 3v14",
  refresh: "M16 10a6 6 0 1 1-2-4.5M15 2v4h-4",
  open: "M3 5h5l2 2h7v9H3z",
  newfolder: "M3 5h5l2 2h7v9H3zM10 9v5M7.500 11.500h5",
  cut: "M6 3l7 11M14 3 7 14M5 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4zM15 17a2 2 0 1 0 0-4 2 2 0 0 0 0 4z",
  copy: "M7 7h9v10H7zM4 13V3h9",
  paste: "M5 4h10v13H5zM8 2h4v4H8z",
  rename: "M3 6h9M3 14h9M15 3v14M13 3h4M13 17h4",
  trash: "M4 5h12M8 5V3h4v2M6 5l1 12h6l1-12",
  sort: "M6 3v14M3 6l3-3 3 3M14 17V3M11 14l3 3 3-3",
  grid: "M3 3h6v6H3zM11 3h6v6h-6zM3 11h6v6H3zM11 11h6v6h-6z",
  list: "M3 5h14M3 10h14M3 15h14",
};

const grid = document.getElementById("grid");
const content = document.getElementById("content");
const sidebar = document.getElementById("sidebar");
const statusBar = document.getElementById("status-bar");
const pathBar = document.getElementById("path-bar");
const rubberBand = document.getElementById("rubber-band");
const btnBack = document.getElementById("btn-back");
const btnForward = document.getElementById("btn-forward");
const btnUp = document.getElementById("btn-up");
const btnViewGrid = document.getElementById("btn-view-grid");
const btnViewDetail = document.getElementById("btn-view-detail");
const contextMenu = document.getElementById("context-menu");
const tabBar = document.getElementById("tab-bar");
const btnNewTab = document.getElementById("btn-new-tab");

let tabs = [];        // { id, path, history: [], forward: [], rootNodes: [], viewMode, sortKey, sortAsc }
let activeTabId = null;
let nextTabId = 1;
const imageCache = new Map(); // キー -> 画像を返すPromise
let clipboard = { paths: [], mode: null }; // mode: "copy" | "cut"
const selection = new Set(); // 選択中のパス
let selectionAnchor = null;
let dragged = []; // ドラッグ中のパス
let canDragOut = false; // 外へのドラッグ(Windowsのドラッグ)が使えるか
let nativeDrag = false; // Windowsのドラッグの最中
let places = { folders: [], drives: [] };
const sideExpanded = new Map(); // サイドバーで開いているパス -> サブフォルダ

const ICON_SIZE_MIN = 24;
const ICON_SIZE_MAX = 160;
const ICON_SIZE_STEP = 6;
let iconSize = 32; // 大アイコン表示でのアイコン/サムネイルの一辺(px)

const api = () => window.pywebview.api;

document.querySelectorAll("[data-icon]").forEach((button) => {
  const label = button.textContent;
  button.innerHTML = `<svg viewBox="0 0 20 20"><path d="${TOOL_ICONS[button.dataset.icon]}"/></svg>`;
  if (label) button.appendChild(document.createTextNode(label));
});

function makeNode(entry) {
  return { ...entry, expanded: false, children: null };
}

function activeTab() {
  return tabs.find((t) => t.id === activeTabId) || null;
}

function newTab(viewMode = "grid", sortKey = "name", sortAsc = true) {
  return { id: nextTabId++, path: null, history: [], forward: [], rootNodes: [], viewMode, sortKey, sortAsc };
}

function baseName(path) {
  const parts = path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || path;
}

function tabLabel(tab) {
  return tab.path ? baseName(tab.path) : "新しいタブ";
}

// パスの比較用(Windowsは大文字小文字を区別しない)
function normalizePath(path) {
  const trimmed = path.replace(/[\\/]+$/, "") || "/";
  return /^([a-z]:|\\\\)/i.test(path) ? trimmed.toLowerCase() : trimmed;
}

function isSameOrInside(child, parent) {
  const c = normalizePath(child);
  const p = normalizePath(parent);
  return c === p || c.startsWith(p + "\\") || c.startsWith(p + "/") || p === "/";
}

// 選んだフォルダの中身も一緒に選ばれている場合は、親だけにする
function topLevel(paths) {
  return paths.filter((p) => !paths.some((q) => q !== p && isSameOrInside(p, q)));
}

/* ---------- タブバー ---------- */

function renderTabBar() {
  tabBar.querySelectorAll(".tab").forEach((el) => el.remove());

  for (const tab of tabs) {
    const el = document.createElement("div");
    el.className = "tab" + (tab.id === activeTabId ? " active" : "");
    el.title = tab.path || "";

    const label = document.createElement("span");
    label.className = "tab-label";
    label.textContent = tabLabel(tab);
    el.appendChild(label);

    const close = document.createElement("span");
    close.className = "tab-close";
    close.textContent = "×";
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      closeTab(tab.id);
    });
    el.appendChild(close);

    el.addEventListener("click", () => switchTab(tab.id));
    tabBar.insertBefore(el, btnNewTab);
  }
}

async function switchTab(id) {
  activeTabId = id;
  clearSelection();
  renderTabBar();
  renderRoot();
  persistSession();
  const tab = activeTab();
  if (tab && tab.error) {
    await loadTab(tab, tab.savedExpanded);
    renderRoot();
  }
}

// タブの中身を読み込む。読めない場合も、パスと展開状態は残しておく
async function loadTab(tab, expandedPaths) {
  const res = await api().list_dir(tab.path);
  if (!res.ok) {
    tab.error = res.error || "読み込みに失敗しました";
    tab.savedExpanded = expandedPaths;
    tab.rootNodes = [];
    return;
  }
  const nodes = res.entries.map(makeNode);
  await restoreExpanded(nodes, new Set(expandedPaths));
  tab.error = null;
  tab.rootNodes = nodes;
}

async function addTab(path) {
  const tab = newTab();
  tabs.push(tab);
  activeTabId = tab.id;
  clearSelection();
  if (path) {
    await openFolder(path, false);
  } else {
    renderTabBar();
    renderRoot();
  }
  persistSession();
}

function closeTab(id) {
  const idx = tabs.findIndex((t) => t.id === id);
  if (idx === -1) return;
  tabs.splice(idx, 1);
  if (tabs.length === 0) clearSelection();

  if (tabs.length === 0) {
    addTab(null);
    return;
  }

  if (activeTabId === id) {
    const nextTab = tabs[Math.max(0, idx - 1)];
    activeTabId = nextTab.id;
    clearSelection();
  }
  renderTabBar();
  renderRoot();
  persistSession();
}

btnNewTab.addEventListener("click", () => addTab(null));

/* ---------- ノード検索・書式 ---------- */

function findNode(path, nodes) {
  for (const node of nodes) {
    if (node.path === path) return node;
    if (node.children) {
      const found = findNode(path, node.children);
      if (found) return found;
    }
  }
  return null;
}

function nodeOf(path) {
  const tab = activeTab();
  return tab ? findNode(path, tab.rootNodes) : null;
}

function formatSize(bytes) {
  if (bytes === null || bytes === undefined) return "";
  if (bytes < 1024) return `${bytes} B`;
  const units = ["KB", "MB", "GB", "TB"];
  let value = bytes;
  let i = -1;
  do {
    value /= 1024;
    i++;
  } while (value >= 1024 && i < units.length - 1);
  return `${value.toFixed(1)} ${units[i]}`;
}

const collator = new Intl.Collator("ja", { numeric: true, sensitivity: "base" });

// エクスプローラーと同じく、昇順はフォルダが先、降順は後になる
function sortNodes(nodes) {
  const tab = activeTab();
  const key = tab.sortKey;
  const direction = tab.sortAsc ? 1 : -1;
  return [...nodes].sort((a, b) => {
    let result = Number(b.is_dir) - Number(a.is_dir);
    if (!result && key === "size") result = (a.size || 0) - (b.size || 0);
    if (!result && key === "mtime") result = a.mtime - b.mtime;
    if (!result && key === "type") result = collator.compare(a.type, b.type);
    if (!result) result = collator.compare(a.name, b.name);
    return result * direction;
  });
}

function setSort(key, asc) {
  const tab = activeTab();
  if (!tab) return;
  tab.sortAsc = asc !== undefined ? asc : tab.sortKey === key ? !tab.sortAsc : true;
  tab.sortKey = key;
  renderRoot();
  persistSession();
}

function showMessage(id, message) {
  grid.className = "";
  grid.innerHTML = "";
  const el = document.createElement("div");
  el.id = id;
  el.textContent = message;
  grid.appendChild(el);
}

function showError(message) {
  showMessage("error-msg", message);
}

/* ---------- アイコンとサムネイル ---------- */

// 取れるまでは絵文字を出しておき、取れたら画像に差し替える
function makeIcon(node, className) {
  const span = document.createElement("span");
  span.className = className;
  span.textContent = ICONS[node.kind] || ICONS.file;

  const isThumb = THUMBNAIL_KINDS.has(node.kind);
  let key;
  if (isThumb) key = `thumb|${node.path}|${node.mtime}|${node.size}`;
  else if (node.is_dir || OWN_ICON_EXTS.test(node.name)) key = `icon|${node.path}`;
  else key = `ext|${node.name.includes(".") ? node.name.split(".").pop().toLowerCase() : ""}`;

  loadImage(key, node.path, isThumb).then((data) => {
    if (!data) return;
    const img = document.createElement("img");
    img.src = data;
    img.alt = "";
    img.draggable = false;
    span.textContent = "";
    span.appendChild(img);
  });
  return span;
}

function loadImage(key, path, isThumb) {
  if (!imageCache.has(key)) {
    const load = async () => {
      if (isThumb) {
        const res = await api().get_thumbnail(path, ICON_SIZE_MAX);
        if (res && res.ok) return res.data;
      }
      const res = await api().get_icon(path, ICON_SIZE_MAX);
      return res && res.ok ? res.data : null;
    };
    imageCache.set(key, load());
  }
  return imageCache.get(key);
}

/* ---------- 一覧の項目に共通の操作 ---------- */

function openNode(node) {
  if (node.is_dir) openFolder(node.path);
  else api().open_path(node.path);
}

function setupItem(el, node) {
  el.dataset.path = node.path;
  el.draggable = true;
  el.title = `${node.name}\n種類: ${node.type}\n更新日時: ${node.modified}` + (node.is_dir ? "" : `\nサイズ: ${formatSize(node.size)}`);

  el.addEventListener("click", (e) => clickItem(node, e));
  el.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    if (!selection.has(node.path)) selectOnly(node.path);
    showItemMenu(e.clientX, e.clientY, node);
  });
  el.addEventListener("dragstart", (e) => {
    if (!selection.has(node.path)) selectOnly(node.path);
    if (canDragOut) {
      e.preventDefault(); // WebViewのドラッグは止めて、Windowsのドラッグに置き換える
      startNativeDrag(topLevel([...selection]));
      return;
    }
    dragged = topLevel([...selection]);
    e.dataTransfer.setData("text/plain", dragged.join("\n"));
    e.dataTransfer.effectAllowed = "copyMove";
  });
  el.addEventListener("dragend", () => (dragged = []));
  if (node.is_dir) setupDropTarget(el, node.path);
}

/* ---------- クリック ---------- */

const DOUBLE_CLICK_MS = 500;
let lastClick = null; // { node, time, x, y }

// ワンクリックで選択(フォルダはその場で展開・折りたたみ)。Ctrl・Shiftは選択だけ
function clickItem(node, e) {
  if (e.ctrlKey || e.shiftKey) {
    selectByClick(node.path, e);
    return;
  }
  selectOnly(node.path);
  lastClick = { node, time: e.timeStamp, x: e.clientX, y: e.clientY };
  if (node.is_dir) toggleExpand(node);
}

// 展開するとアイコンの位置が動くので、ダブルクリックは「押した場所と時間」で判定し、
// 2回目の下に何があっても、1回目に押した項目を開く
document.addEventListener(
  "click",
  (e) => {
    if (!lastClick) return;
    const { node, time, x, y } = lastClick;
    lastClick = null;
    const again = e.timeStamp - time <= DOUBLE_CLICK_MS && Math.abs(e.clientX - x) <= 4 && Math.abs(e.clientY - y) <= 4;
    if (!again || e.ctrlKey || e.shiftKey) return;
    e.stopPropagation();
    hideContextMenu();
    openNode(node);
  },
  true
);

// キー操作で一覧が変わったあとのクリックは、ダブルクリックとして数えない
document.addEventListener("keydown", () => (lastClick = null), true);

/* ---------- 選択 ---------- */

function visibleItems() {
  return [...grid.querySelectorAll("[data-path]")];
}

function clearSelection() {
  selection.clear();
  selectionAnchor = null;
}

function selectOnly(path) {
  selection.clear();
  selection.add(path);
  selectionAnchor = path;
  applySelection();
}

function selectByClick(path, e) {
  if (e.shiftKey && selectionAnchor) {
    const paths = visibleItems().map((el) => el.dataset.path);
    const from = paths.indexOf(selectionAnchor);
    const to = paths.indexOf(path);
    if (from >= 0 && to >= 0) {
      if (!e.ctrlKey) selection.clear();
      paths.slice(Math.min(from, to), Math.max(from, to) + 1).forEach((p) => selection.add(p));
      applySelection();
      return;
    }
  }
  if (e.ctrlKey) {
    if (selection.has(path)) selection.delete(path);
    else selection.add(path);
    selectionAnchor = path;
    applySelection();
  } else {
    selectOnly(path);
  }
}

// 画面の見た目とボタンの状態を、選択に合わせる
function applySelection() {
  for (const el of visibleItems()) {
    el.classList.toggle("selected", selection.has(el.dataset.path));
    el.classList.toggle("cut", clipboard.mode === "cut" && clipboard.paths.includes(el.dataset.path));
  }
  updateStatus();
}

function updateStatus() {
  const tab = activeTab();
  const ready = Boolean(tab && tab.path && !tab.error);
  const parts = [];
  if (ready) parts.push(`${tab.rootNodes.length} 個の項目`);
  if (selection.size) {
    const nodes = [...selection].map(nodeOf).filter(Boolean);
    let text = `${selection.size} 個の項目を選択`;
    if (nodes.length && nodes.every((n) => !n.is_dir)) text += `  ${formatSize(nodes.reduce((sum, n) => sum + n.size, 0))}`;
    parts.push(text);
  }
  statusBar.textContent = parts.join("　|　");

  for (const id of ["btn-cut", "btn-copy", "btn-delete"]) document.getElementById(id).disabled = !selection.size;
  document.getElementById("btn-rename").disabled = selection.size !== 1;
  document.getElementById("btn-paste").disabled = !ready || !clipboard.paths.length;
  document.getElementById("btn-new-folder").disabled = !ready;
  document.getElementById("btn-sort").disabled = !ready;
}

/* 余白からのドラッグで範囲選択 */
content.addEventListener("mousedown", (e) => {
  if (e.button !== 0 || e.target.closest("[data-path], .row.header, input")) return;
  const bounds = content.getBoundingClientRect();
  if (e.clientX - bounds.left >= content.clientWidth) return; // スクロールバー
  e.preventDefault();
  if (document.activeElement) document.activeElement.blur();

  const startX = e.clientX;
  const startY = e.clientY + content.scrollTop;
  const base = new Set(e.ctrlKey ? selection : []);
  if (!e.ctrlKey) {
    clearSelection();
    applySelection();
  }

  const move = (ev) => {
    const y = startY - content.scrollTop;
    const left = Math.min(startX, ev.clientX);
    const top = Math.min(y, ev.clientY);
    const right = Math.max(startX, ev.clientX);
    const bottom = Math.max(y, ev.clientY);
    if (right - left < 4 && bottom - top < 4) return;
    Object.assign(rubberBand.style, {
      display: "block", left: `${left}px`, top: `${top}px`,
      width: `${right - left}px`, height: `${bottom - top}px`,
    });
    selection.clear();
    base.forEach((p) => selection.add(p));
    for (const el of visibleItems()) {
      const r = el.getBoundingClientRect();
      if (r.left < right && r.right > left && r.top < bottom && r.bottom > top) selection.add(el.dataset.path);
    }
    applySelection();
  };
  const up = () => {
    rubberBand.style.display = "none";
    document.removeEventListener("mousemove", move);
    document.removeEventListener("mouseup", up);
  };
  document.addEventListener("mousemove", move);
  document.addEventListener("mouseup", up);
});

/* ---------- ドラッグ&ドロップ ---------- */

function driveOf(path) {
  const match = path.match(/^([a-z]:|\\\\[^\\]+\\[^\\]+)/i);
  return match ? match[0].toLowerCase() : "";
}

// エクスプローラーと同じく、同じドライブは移動、別のドライブはコピー。Ctrlでコピー、Shiftで移動
function dropMode(e, dest) {
  if (e.ctrlKey) return "copy";
  if (e.shiftKey) return "cut";
  return dragged.every((p) => driveOf(p) === driveOf(dest)) ? "cut" : "copy";
}

function setupDropTarget(el, dest) {
  el.dataset.dropDir = dest;
  const allowed = () => dragged.length && !dragged.some((p) => isSameOrInside(dest, p));
  el.addEventListener("dragover", (e) => {
    if (!dragged.length) return; // アプリの外からのドラッグは、document側で扱う
    e.stopPropagation();
    e.preventDefault();
    if (!allowed()) {
      e.dataTransfer.dropEffect = "none";
      return;
    }
    e.dataTransfer.dropEffect = dropMode(e, dest) === "copy" ? "copy" : "move";
    el.classList.add("drop-target");
  });
  el.addEventListener("dragleave", () => el.classList.remove("drop-target"));
  el.addEventListener("drop", async (e) => {
    if (!dragged.length) return;
    e.preventDefault();
    e.stopPropagation();
    el.classList.remove("drop-target");
    if (!allowed()) return;
    const mode = dropMode(e, dest);
    const paths = dragged;
    dragged = [];
    await transfer(paths, dest, mode);
  });
}

/* アプリの外(エクスプローラーやデスクトップ)からのドロップ */

let externalDrop = null; // { dest, ctrlKey, shiftKey } パスはPython側から届く
let externalTarget = null; // 行き先として色を付けている要素

function isExternalDrag(e) {
  // 自分で始めたドラッグは、行き先が自分の画面でも「アプリ内」として扱う
  return !nativeDrag && !dragged.length && e.dataTransfer.types.includes("Files");
}

// フォルダや囲いの上ならそのフォルダ、一覧の余白なら開いているフォルダ
function externalDest(target) {
  const el = target.closest("[data-drop-dir]");
  if (el) return { el, dest: el.dataset.dropDir };
  const tab = activeTab();
  return content.contains(target) && tab && tab.path && !tab.error ? { el: null, dest: tab.path } : null;
}

// カーソルの上に、実際に行う操作を出す(Windows側の表示は安全のため常に「コピー」になる)
const dragHint = document.createElement("div");
dragHint.id = "drag-hint";
dragHint.hidden = true;
document.body.appendChild(dragHint);

function showDragHint(e, text) {
  dragHint.textContent = text;
  dragHint.hidden = false;
  const left = Math.min(e.clientX + 8, window.innerWidth - dragHint.offsetWidth - 4);
  const above = e.clientY - dragHint.offsetHeight - 12;
  dragHint.style.left = `${Math.max(4, left)}px`;
  dragHint.style.top = `${above < 4 ? e.clientY + 48 : above}px`; // 上端では下に出す
}

function clearExternalHint() {
  dragHint.hidden = true;
  if (externalTarget) externalTarget.classList.remove("drop-target");
  externalTarget = null;
  updateStatus();
}

// 画面がファイルを開いてしまわないように、外からのドラッグはすべてここで止める
document.addEventListener("dragover", (e) => {
  const accepted = e.defaultPrevented; // 内側の行き先が受け付けたか
  e.preventDefault();
  if (nativeDrag && !accepted) e.dataTransfer.dropEffect = "none";
  if (!isExternalDrag(e)) return;
  const found = externalDest(e.target);
  clearExternalHint();
  // 「移動」を返すと、ドラッグ元がこちらの処理より先に元のファイルを消すことがある。
  // 常に「コピー」を返し、移動はこのアプリが行う
  e.dataTransfer.dropEffect = found ? "copy" : "none";
  if (!found) return;
  externalTarget = found.el;
  if (externalTarget) externalTarget.classList.add("drop-target");
  const how = e.ctrlKey ? "コピー" : e.shiftKey ? "移動" : "移動(別のドライブからはコピー)";
  showDragHint(e, `→「${baseName(found.dest)}」へ${how}`);
  statusBar.textContent = `「${baseName(found.dest)}」へ${how}　|　Ctrl: コピー　Shift: 移動`;
});

document.addEventListener("dragleave", (e) => {
  if (!e.relatedTarget && !dragged.length) clearExternalHint();
});

document.addEventListener("drop", (e) => {
  e.preventDefault();
  if (!isExternalDrag(e)) return;
  const found = externalDest(e.target);
  externalDrop = found && { dest: found.dest, ctrlKey: e.ctrlKey, shiftKey: e.shiftKey };
  clearExternalHint();
});

// Python(drop.py)から呼ばれる。pathsがnullなら、場所の分からないものが含まれていた
async function receiveDrop(paths) {
  const drop = externalDrop;
  externalDrop = null;
  if (!drop) return;
  if (!paths) {
    alert("ドロップされたものの場所が分からないため、何もしませんでした");
    return;
  }
  if (paths.some((p) => isSameOrInside(drop.dest, p))) {
    alert("フォルダを自分自身の中には入れられません");
    return;
  }
  const sameDrive = paths.every((p) => driveOf(p) === driveOf(drop.dest));
  const mode = drop.ctrlKey ? "copy" : drop.shiftKey || sameDrive ? "cut" : "copy";
  await transfer(paths, drop.dest, mode);
}

// 余白へのドロップは、今開いているフォルダが対象
content.addEventListener("dragover", (e) => {
  const tab = activeTab();
  if (!tab || !tab.path || !dragged.length || dragged.some((p) => isSameOrInside(tab.path, p))) return;
  e.preventDefault();
  e.dataTransfer.dropEffect = dropMode(e, tab.path) === "copy" ? "copy" : "move";
});
content.addEventListener("drop", async (e) => {
  const tab = activeTab();
  if (!tab || !tab.path || !dragged.length || dragged.some((p) => isSameOrInside(tab.path, p))) return;
  e.preventDefault();
  const mode = dropMode(e, tab.path);
  const paths = dragged;
  dragged = [];
  await transfer(paths, tab.path, mode);
});

/* ---------- 外へのドラッグ ---------- */

async function startNativeDrag(paths) {
  if (nativeDrag) return;
  nativeDrag = true;
  dragged = paths;
  let result;
  try {
    result = await api().start_drag(paths);
    // 自分の画面に落とした場合のdropイベントが、後から届くことがあるので少し待つ
    await new Promise((resolve) => setTimeout(resolve, 500));
  } finally {
    const droppedOutside = dragged.length > 0; // 画面内のdropは dragged を空にする
    dragged = [];
    nativeDrag = false;
    mouseIsDown = false; // Windowsのドラッグ中はmouseupが画面に届かない
    document.querySelectorAll(".drop-target").forEach((el) => el.classList.remove("drop-target"));
    if (droppedOutside && !isBusy()) await refreshCurrent(); // 移動された分を反映する
  }
  if (result && !result.ok) alert(result.error || "ドラッグできませんでした");
}

/* ---------- グリッド(大アイコン)表示 ---------- */

function makeName(node) {
  const name = document.createElement("div");
  name.className = "name";
  name.textContent = node.name;
  return name;
}

function createGridItem(node, depth) {
  const expanded = node.expanded && node.children;
  const depthClass = DEPTH_CLASSES[depth % DEPTH_CLASSES.length];

  const wrap = document.createElement("div");
  wrap.className = "item-slot" + (expanded ? " item-slot-full" : "");

  const item = document.createElement("div");
  item.className = "item" + (expanded ? " item-connected " + depthClass : "");
  item.appendChild(makeIcon(node, "icon"));
  item.appendChild(makeName(node));
  if (expanded) item.appendChild(makeTabRamp());
  setupItem(item, node);
  wrap.appendChild(item);

  if (expanded) {
    const box = document.createElement("div");
    box.className = "expand-box " + depthClass;
    box.dataset.dir = node.path;
    const inner = document.createElement("div");
    inner.className = "grid-view expand-inner";
    inner.dataset.dir = node.path;
    box.appendChild(inner);
    setupDropTarget(box, node.path);
    renderNodesGrid(node.children, inner, depth + 1);
    wrap.appendChild(box);
  }

  return wrap;
}

/* 展開中の親フォルダのタブから囲いの上辺へ下りる、S字のつなぎ */
function makeTabRamp() {
  const ns = "http://www.w3.org/2000/svg";
  const svg = document.createElementNS(ns, "svg");
  svg.setAttribute("class", "tab-ramp");
  svg.setAttribute("viewBox", "0 0 100 100");
  svg.setAttribute("preserveAspectRatio", "none");
  // 塗りは下に少しはみ出させて、ランプの下にある囲いの枠線を隠す
  const fill = document.createElementNS(ns, "path");
  fill.setAttribute("class", "tab-ramp-fill");
  fill.setAttribute("d", "M0,0 C50,0 50,100 100,100 L100,104 L0,104 Z");
  const line = document.createElementNS(ns, "path");
  line.setAttribute("class", "tab-ramp-line");
  line.setAttribute("d", "M0,0 C50,0 50,100 100,100");
  svg.append(fill, line);
  return svg;
}

function renderNodesGrid(nodes, container, depth) {
  for (const node of sortNodes(nodes)) {
    container.appendChild(createGridItem(node, depth));
  }
}

/* ---------- 詳細表示 ---------- */

function renderDetail(nodes) {
  const tab = activeTab();
  const header = document.createElement("div");
  header.className = "row header";
  for (const column of SORT_COLUMNS) {
    const col = document.createElement("div");
    col.className = `col ${column.className}`;
    col.textContent = column.label + (tab.sortKey === column.key ? (tab.sortAsc ? "  ▲" : "  ▼") : "");
    col.addEventListener("click", () => setSort(column.key));
    header.appendChild(col);
  }
  grid.appendChild(header);

  renderDetailRows(nodes, grid, 0);
}

// 展開中のフォルダは、行のすぐ下に色分けした囲いを出して中身を並べる
function renderDetailRows(nodes, container, depth) {
  const depthClass = DEPTH_CLASSES[depth % DEPTH_CLASSES.length];

  for (const node of sortNodes(nodes)) {
    const expanded = node.expanded && node.children;
    const el = document.createElement("div");
    el.className = "row" + (expanded ? " row-connected " + depthClass : "");

    const name = document.createElement("div");
    name.className = "col col-name";
    name.appendChild(makeIcon(node, "icon-inline"));
    name.appendChild(makeName(node));
    el.appendChild(name);

    for (const [className, text] of [
      ["col-modified", node.modified],
      ["col-type", node.type],
      ["col-size", node.is_dir ? "" : formatSize(node.size)],
    ]) {
      const col = document.createElement("div");
      col.className = `col ${className}`;
      col.textContent = text;
      el.appendChild(col);
    }

    setupItem(el, node);
    container.appendChild(el);

    if (expanded) {
      const box = document.createElement("div");
      box.className = "detail-box " + depthClass;
      box.dataset.dir = node.path;
      box.style.setProperty("--depth", depth + 1);
      setupDropTarget(box, node.path);
      if (node.children.length === 0) {
        const empty = document.createElement("div");
        empty.className = "detail-box-empty";
        empty.textContent = "このフォルダーは空です。";
        box.appendChild(empty);
      } else {
        renderDetailRows(node.children, box, depth + 1);
      }
      container.appendChild(box);
    }
  }
}

/* ---------- 共通描画 ---------- */

function renderRoot() {
  const tab = activeTab();
  const scroll = content.scrollTop;
  updateNavButtons();
  renderPathBar();
  renderSidebar();
  btnViewGrid.classList.toggle("active", Boolean(tab) && tab.viewMode === "grid");
  btnViewDetail.classList.toggle("active", Boolean(tab) && tab.viewMode === "detail");

  if (!tab || !tab.path) {
    showMessage("empty-msg", "左の一覧か「フォルダを開く」から、表示するフォルダを選んでください");
  } else if (tab.error) {
    showError(`${tab.error}(タブをクリックすると読み直します)`);
  } else if (tab.rootNodes.length === 0) {
    showMessage("empty-msg", "このフォルダーは空です。");
  } else {
    grid.innerHTML = "";
    if (tab.viewMode === "grid") {
      grid.className = "grid-view";
      renderNodesGrid(tab.rootNodes, grid, 0);
    } else {
      grid.className = "detail-view";
      renderDetail(tab.rootNodes);
    }
  }
  content.scrollTop = scroll;
  applySelection();
}

function setViewMode(mode) {
  const tab = activeTab();
  if (!tab) return;
  tab.viewMode = mode;
  renderRoot();
  persistSession();
}

btnViewGrid.addEventListener("click", () => setViewMode("grid"));
btnViewDetail.addEventListener("click", () => setViewMode("detail"));

/* ---------- アドレス欄 ---------- */

// パスを、クリックで移動できる区切りに分ける
function crumbsOf(path) {
  const sep = path.includes("\\") ? "\\" : "/";
  const unc = path.match(/^\\\\[^\\]+\\[^\\]+/);
  const root = unc ? unc[0] : path.startsWith("/") ? "/" : path.split(sep)[0];
  const crumbs = [{ name: root, path: /^[a-z]:$/i.test(root) ? root + "\\" : root }];
  let current = root.replace(/\/$/, "");
  for (const part of path.slice(root.length).split(sep).filter(Boolean)) {
    current += sep + part;
    crumbs.push({ name: part, path: current });
  }
  return crumbs;
}

function renderPathBar() {
  const tab = activeTab();
  pathBar.innerHTML = "";
  if (!tab || !tab.path) return;
  for (const crumb of crumbsOf(tab.path)) {
    const el = document.createElement("span");
    el.className = "crumb";
    el.textContent = crumb.name;
    el.addEventListener("click", (e) => {
      e.stopPropagation();
      openFolder(crumb.path);
    });
    setupDropTarget(el, crumb.path);
    pathBar.appendChild(el);
  }
  pathBar.scrollLeft = pathBar.scrollWidth;
}

pathBar.addEventListener("click", () => {
  const tab = activeTab();
  if (!tab || pathBar.querySelector("input")) return;
  const input = document.createElement("input");
  input.value = tab.path || "";
  pathBar.innerHTML = "";
  pathBar.appendChild(input);
  input.focus();
  input.select();
  input.addEventListener("keydown", (e) => {
    if (e.key === "Enter" && !e.isComposing) {
      const path = input.value.trim().replace(/^"|"$/g, "");
      input.blur();
      if (path) openFolder(path);
    } else if (e.key === "Escape") {
      input.blur();
    }
  });
  input.addEventListener("blur", renderPathBar);
});

/* ---------- サイドバー ---------- */

async function loadPlaces() {
  places = await api().list_places();
  sideExpanded.set("PC", null);
  renderSidebar();
}

function sideRow(name, path, depth, emoji, expandKey) {
  const tab = activeTab();
  const row = document.createElement("div");
  row.className = "side-row";
  row.style.paddingLeft = `${4 + depth * 14}px`;
  if (path && tab && tab.path && normalizePath(tab.path) === normalizePath(path)) row.classList.add("active");

  const chevron = document.createElement("span");
  chevron.className = "chevron" + (sideExpanded.has(expandKey) ? " open" : "");
  chevron.textContent = "›";
  chevron.addEventListener("click", async (e) => {
    e.stopPropagation();
    await toggleSide(expandKey, path);
  });
  row.appendChild(chevron);

  const icon = path
    ? makeIcon({ path, name, is_dir: true, kind: "folder" }, "icon-inline")
    : Object.assign(document.createElement("span"), { className: "icon-inline", textContent: emoji });
  row.appendChild(icon);

  const label = document.createElement("span");
  label.className = "side-label";
  label.textContent = name;
  row.appendChild(label);

  row.addEventListener("click", () => (path ? openFolder(path) : toggleSide(expandKey, path)));
  if (path) setupDropTarget(row, path);
  sidebar.appendChild(row);
}

async function toggleSide(key, path) {
  if (sideExpanded.has(key)) {
    sideExpanded.delete(key);
  } else if (!path) {
    sideExpanded.set(key, null);
  } else {
    const result = await api().list_subfolders(path);
    sideExpanded.set(key, result.ok ? result.folders : []);
  }
  renderSidebar();
}

function sideTree(name, path, depth, emoji, key) {
  sideRow(name, path, depth, emoji, key);
  for (const child of sideExpanded.get(key) || []) {
    sideTree(child.name, child.path, depth + 1, ICONS.folder, `${key}>${child.path}`);
  }
}

function renderSidebar() {
  const scroll = sidebar.scrollTop;
  sidebar.innerHTML = "";
  for (const folder of places.folders) {
    sideTree(folder.name, folder.path, 0, ICONS.folder, folder.path);
  }
  sidebar.appendChild(document.createElement("hr"));
  sideRow("PC", null, 0, "\uD83D\uDCBB", "PC");
  if (sideExpanded.has("PC")) {
    for (const drive of places.drives) sideTree(drive.name, drive.path, 1, "\uD83D\uDCBD", `PC>${drive.path}`);
  }
  sidebar.scrollTop = scroll;
}

/* ---------- アイコンサイズ変更(Ctrl+ホイール) ---------- */

function applyIconSize() {
  document.documentElement.style.setProperty("--icon-size", `${iconSize}px`);
}

content.addEventListener(
  "wheel",
  (e) => {
    if (!e.ctrlKey) return;
    const tab = activeTab();
    if (!tab || tab.viewMode !== "grid") return; // 大アイコン表示の時のみ有効(詳細表示は対象外)
    e.preventDefault();
    const direction = e.deltaY < 0 ? 1 : -1;
    iconSize = Math.min(ICON_SIZE_MAX, Math.max(ICON_SIZE_MIN, iconSize + direction * ICON_SIZE_STEP));
    applyIconSize();
  },
  { passive: false }
);

applyIconSize();

/* ---------- 右クリックメニュー ---------- */

function hideContextMenu() {
  contextMenu.style.display = "none";
  contextMenu.innerHTML = "";
}

function addMenuItem(label, onClick, { disabled = false, hint = "" } = {}) {
  const el = document.createElement("div");
  el.className = "menu-item" + (disabled ? " disabled" : "");
  el.textContent = label;
  if (hint) {
    const key = document.createElement("span");
    key.className = "menu-hint";
    key.textContent = hint;
    el.appendChild(key);
  }
  if (!disabled) {
    el.addEventListener("click", () => {
      hideContextMenu();
      onClick();
    });
  }
  contextMenu.appendChild(el);
}

function addMenuSeparator() {
  contextMenu.appendChild(document.createElement("hr"));
}

// 画面からはみ出さない位置に出す
function placeMenu(x, y) {
  contextMenu.style.display = "block";
  contextMenu.style.left = `${Math.max(0, Math.min(x, window.innerWidth - contextMenu.offsetWidth - 4))}px`;
  contextMenu.style.top = `${Math.max(0, Math.min(y, window.innerHeight - contextMenu.offsetHeight - 4))}px`;
}

// Windows 11と同じく、よく使う操作はメニューの上段にアイコンで並べる
function addMenuActions(actions) {
  const row = document.createElement("div");
  row.className = "menu-actions";
  for (const { icon, label, hint, onClick, disabled } of actions) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "menu-action";
    button.disabled = Boolean(disabled);
    button.title = `${label} (${hint})`;
    button.innerHTML = `<svg viewBox="0 0 20 20"><path d="${TOOL_ICONS[icon]}"/></svg>`;
    const text = document.createElement("span");
    text.textContent = label;
    button.appendChild(text);
    button.addEventListener("click", () => {
      hideContextMenu();
      onClick();
    });
    row.appendChild(button);
  }
  contextMenu.appendChild(row);
}

async function showItemMenu(x, y, node) {
  await syncClipboard();
  contextMenu.innerHTML = "";
  const single = selection.size === 1;

  addMenuActions([
    { icon: "cut", label: "切り取り", hint: "Ctrl+X", onClick: () => setClipboard("cut") },
    { icon: "copy", label: "コピー", hint: "Ctrl+C", onClick: () => setClipboard("copy") },
    {
      icon: "paste",
      label: "貼り付け",
      hint: "Ctrl+V",
      onClick: () => pasteInto(node.path),
      disabled: !(single && node.is_dir && clipboard.paths.length),
    },
    { icon: "rename", label: "名前の変更", hint: "F2", onClick: () => startRename(node.path), disabled: !single },
    { icon: "trash", label: "削除", hint: "Delete", onClick: deleteSelection },
  ]);

  if (single) {
    addMenuSeparator();
    addMenuItem("開く", () => openNode(node), { hint: "Enter" });
    if (node.is_dir) {
      addMenuItem("新しいタブで開く", () => addTab(node.path));
      addMenuItem(node.expanded ? "折りたたむ" : "展開", () => toggleExpand(node));
    }
    addMenuSeparator();
  }

  if (single) {
    addMenuItem("プロパティ", () => api().show_properties(node.path));
  }

  placeMenu(x, y);
}

function addSortItems() {
  const tab = activeTab();
  for (const column of SORT_COLUMNS) {
    addMenuItem(`${tab.sortKey === column.key ? "● " : "　 "}${column.label}`, () => setSort(column.key, tab.sortAsc));
  }
  addMenuSeparator();
  addMenuItem(`${tab.sortAsc ? "● " : "　 "}昇順`, () => setSort(tab.sortKey, true));
  addMenuItem(`${tab.sortAsc ? "　 " : "● "}降順`, () => setSort(tab.sortKey, false));
}

async function showEmptyAreaMenu(x, y, destDir) {
  await syncClipboard();
  contextMenu.innerHTML = "";
  addMenuItem("大アイコン", () => setViewMode("grid"));
  addMenuItem("詳細", () => setViewMode("detail"));
  addMenuSeparator();
  addSortItems();
  addMenuSeparator();
  addMenuItem("最新の情報に更新", () => refreshCurrent(), { hint: "F5" });
  addMenuItem("貼り付け", () => pasteInto(destDir), { disabled: !clipboard.paths.length, hint: "Ctrl+V" });
  addMenuItem("新しいフォルダー", () => createFolderHere(destDir), { hint: "Ctrl+Shift+N" });
  placeMenu(x, y);
}

document.addEventListener("click", hideContextMenu);
document.addEventListener("scroll", hideContextMenu, true);
document.addEventListener("contextmenu", (e) => {
  if (!e.target.closest("input")) e.preventDefault();
});

content.addEventListener("contextmenu", (e) => {
  if (e.target.closest("[data-path], .row.header, input")) return;
  const tab = activeTab();
  if (!tab || !tab.path) return;
  e.preventDefault();
  clearSelection();
  applySelection();
  // 囲いの余白を右クリックした場合は、そのフォルダが対象
  const box = e.target.closest("[data-dir]");
  showEmptyAreaMenu(e.clientX, e.clientY, box ? box.dataset.dir : tab.path);
});

/* ---------- ファイル操作 ---------- */

// クリップボードはWindows本体のものを使うので、エクスプローラーとの間でも貼り付けられる
async function setClipboard(mode) {
  if (!selection.size) return;
  const paths = topLevel([...selection]);
  const result = await api().set_clipboard(paths, mode);
  if (!result.ok) {
    alert(result.error || "コピーできませんでした");
    return;
  }
  clipboard = { paths, mode };
  applySelection();
}

// ほかのアプリでコピーされた内容を取り込む
async function syncClipboard() {
  const result = await api().get_clipboard();
  if (!result.ok) return;
  clipboard = { paths: result.paths, mode: result.mode };
  applySelection();
}

// エクスプローラーなどから戻ってきたら、外での変更を反映する。
// ウィンドウを選ぶためのクリックが消えないよう、少し待ち、操作中なら読み直さない
let mouseIsDown = false;
document.addEventListener("mousedown", () => (mouseIsDown = true), true);
document.addEventListener("mouseup", () => (mouseIsDown = false), true);
const isBusy = () =>
  mouseIsDown || dragged.length || contextMenu.style.display === "block" || grid.querySelector(".rename-input");

window.addEventListener("focus", async () => {
  if (!window.pywebview || !activeTab()) return;
  await new Promise((resolve) => setTimeout(resolve, 400));
  if (isBusy()) return;
  await syncClipboard();
  if (!isBusy()) await refreshCurrent();
});

// コピーまたは移動をまとめて行う。成功した件数があれば読み直す
async function transfer(paths, destDir, mode) {
  const errors = [];
  for (const path of paths) {
    const result = await api().paste_item(path, destDir, mode);
    if (!result.ok) errors.push(`${baseName(path)}: ${result.error || "失敗しました"}`);
  }
  if (errors.length) alert(errors.join("\n"));
  clearSelection();
  await refreshCurrent();
  return errors.length === 0;
}

async function pasteInto(destDir) {
  await syncClipboard();
  if (!clipboard.paths.length) return;
  const { paths, mode } = clipboard;
  const ok = await transfer(paths, destDir, mode);
  if (ok && mode === "cut") {
    await api().set_clipboard([], null);
    clipboard = { paths: [], mode: null };
    applySelection();
  }
}

async function deleteSelection() {
  const paths = topLevel([...selection]);
  if (!paths.length) return;
  const what = paths.length === 1 ? `「${baseName(paths[0])}」` : `${paths.length} 個の項目`;
  if (!confirm(`${what}をごみ箱に移動しますか?`)) return;
  const errors = [];
  for (const path of paths) {
    const result = await api().delete_path(path);
    if (!result.ok) errors.push(`${baseName(path)}: ${result.error || "削除に失敗しました"}`);
  }
  if (errors.length) alert(errors.join("\n"));
  clearSelection();
  await refreshCurrent();
}

// 名前の表示を入力欄に置き換えて、その場で変更する
function startRename(path) {
  const node = nodeOf(path);
  const el = visibleItems().find((item) => item.dataset.path === path);
  if (!node || !el) return;
  const label = el.querySelector(".name");
  const input = document.createElement("input");
  input.className = "rename-input";
  input.value = node.name;
  label.replaceWith(input);
  el.draggable = false;
  input.focus();
  const dot = node.name.lastIndexOf(".");
  input.setSelectionRange(0, !node.is_dir && dot > 0 ? dot : node.name.length);

  let finished = false;
  const finish = async (commit) => {
    if (finished) return;
    finished = true;
    const newName = input.value;
    input.replaceWith(label);
    el.draggable = true;
    if (!commit || !newName || newName === node.name) return;
    const result = await api().rename_path(path, newName);
    if (!result.ok) {
      alert(result.error || "名前の変更に失敗しました");
      return;
    }
    selection.delete(path);
    selection.add(result.path);
    await refreshCurrent({ from: path, to: result.path });
  };
  for (const type of ["click", "dblclick", "mousedown", "contextmenu"]) {
    input.addEventListener(type, (e) => e.stopPropagation());
  }
  input.addEventListener("keydown", (e) => {
    e.stopPropagation();
    if (e.key === "Enter" && !e.isComposing) finish(true);
    else if (e.key === "Escape") finish(false);
  });
  input.addEventListener("blur", () => finish(true));
}

// エクスプローラーと同じく、作ってからその場で名前を付ける
async function createFolderHere(destDir) {
  let result;
  for (let i = 1; i <= 100; i++) {
    result = await api().create_folder(destDir, i === 1 ? "新しいフォルダー" : `新しいフォルダー (${i})`);
    if (result.ok || !String(result.error).includes("既に存在")) break;
  }
  if (!result.ok) {
    alert(result.error || "フォルダの作成に失敗しました");
    return;
  }
  clearSelection();
  selection.add(result.path);
  await refreshCurrent();
  startRename(result.path);
}

// 展開状態を保ったまま読み直す。名前を変えた場合は renamed で新旧のパスを渡す
async function refreshCurrent(renamed) {
  const tab = activeTab();
  if (!tab || !tab.path) return;
  let expanded = [];
  collectExpandedPaths(tab.rootNodes, expanded);
  if (renamed) {
    const { from, to } = renamed;
    expanded = expanded.map((p) =>
      p === from || p.startsWith(from + "\\") || p.startsWith(from + "/") ? to + p.slice(from.length) : p
    );
  }
  await openFolder(tab.path, { pushHistory: false, clearForward: false, expanded });
}

async function toggleExpand(node) {
  if (node.expanded) {
    node.expanded = false;
    // 閉じた中の項目は、選択から外す
    [...selection].forEach((p) => p !== node.path && isSameOrInside(p, node.path) && selection.delete(p));
    renderRoot();
    persistSession();
    return;
  }
  if (!node.children) {
    const result = await api().list_dir(node.path);
    if (!result.ok) {
      alert(result.error || "読み込みに失敗しました");
      return;
    }
    node.children = result.entries.map(makeNode);
  }
  node.expanded = true;
  renderRoot();
  persistSession();
}

/* ---------- フォルダ移動 ---------- */

async function openFolder(path, options = {}) {
  const { pushHistory = true, clearForward = true, expanded = [] } = options;
  const tab = activeTab();
  if (!tab) return;

  const result = await api().list_dir(path);
  if (!result.ok) {
    showError(result.error || "読み込みに失敗しました");
    return;
  }
  const nodes = result.entries.map(makeNode);
  await restoreExpanded(nodes, new Set(expanded));
  if (pushHistory && tab.path && tab.path !== path) {
    tab.history.push(tab.path);
  }
  if (clearForward) {
    tab.forward = [];
  }
  if (tab.path !== path) {
    clearSelection();
    content.scrollTop = 0;
  }
  tab.path = path;
  tab.error = null;
  tab.rootNodes = nodes;
  // 無くなった項目は選択から外す
  [...selection].forEach((p) => !findNode(p, nodes) && selection.delete(p));
  renderTabBar();
  renderRoot();
  persistSession();
}

function updateNavButtons() {
  const tab = activeTab();
  btnBack.disabled = !tab || tab.history.length === 0;
  btnForward.disabled = !tab || tab.forward.length === 0;
  btnUp.disabled = !tab || !tab.path;
}

function goBack() {
  const tab = activeTab();
  if (!tab || tab.history.length === 0) return;
  const prev = tab.history.pop();
  tab.forward.push(tab.path);
  openFolder(prev, { pushHistory: false, clearForward: false });
}

function goForward() {
  const tab = activeTab();
  if (!tab || tab.forward.length === 0) return;
  const next = tab.forward.pop();
  tab.history.push(tab.path);
  openFolder(next, { pushHistory: false, clearForward: false });
}

async function goUp() {
  const tab = activeTab();
  if (!tab || !tab.path) return;
  const result = await api().get_parent(tab.path);
  if (result.ok) openFolder(result.path);
}

function on(id, handler) {
  document.getElementById(id).addEventListener("click", handler);
}

on("btn-back", goBack);
on("btn-forward", goForward);
on("btn-up", goUp);
on("btn-refresh", () => {
  imageCache.clear();
  refreshCurrent();
});
on("btn-open", async () => {
  const result = await api().pick_folder();
  if (result.ok) openFolder(result.path);
});
on("btn-new-folder", () => createFolderHere(activeTab().path));
on("btn-cut", () => setClipboard("cut"));
on("btn-copy", () => setClipboard("copy"));
on("btn-paste", () => pasteInto(activeTab().path));
on("btn-rename", () => startRename([...selection][0]));
on("btn-delete", deleteSelection);
on("btn-sort", (e) => {
  e.stopPropagation();
  contextMenu.innerHTML = "";
  addSortItems();
  const r = e.currentTarget.getBoundingClientRect();
  placeMenu(r.left, r.bottom + 2);
});

/* ---------- キー操作 ---------- */

document.addEventListener("keydown", (e) => {
  if (e.target.closest("input")) return;
  const tab = activeTab();
  const ready = Boolean(tab && tab.path && !tab.error);
  const key = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  let action = null;

  if (e.altKey) {
    action = { ArrowLeft: goBack, ArrowRight: goForward, ArrowUp: goUp }[key];
  } else if (e.ctrlKey) {
    if (key === "c") action = () => setClipboard("copy");
    else if (key === "x") action = () => setClipboard("cut");
    else if (key === "v" && ready) action = () => pasteInto(tab.path);
    else if (key === "a") {
      action = () => {
        visibleItems().forEach((el) => selection.add(el.dataset.path));
        applySelection();
      };
    } else if (key === "n" && e.shiftKey && ready) action = () => createFolderHere(tab.path);
  } else if (key === "F2" && selection.size === 1) action = () => startRename([...selection][0]);
  else if (key === "Delete") action = deleteSelection;
  else if (key === "Backspace") action = goBack;
  else if (key === "F5") action = () => refreshCurrent();
  else if (key === "Escape") {
    action = () => {
      hideContextMenu();
      clearSelection();
      applySelection();
    };
  } else if (key === "Enter" && selection.size) {
    action = () => {
      const nodes = [...selection].map(nodeOf).filter(Boolean);
      if (nodes.length === 1) openNode(nodes[0]);
      else nodes.filter((n) => !n.is_dir).forEach(openNode);
    };
  }

  if (action) {
    e.preventDefault();
    action();
  }
});

/* ---------- セッション保存・復元 ---------- */

function collectExpandedPaths(nodes, out) {
  for (const node of nodes) {
    if (node.expanded) {
      out.push(node.path);
      if (node.children) collectExpandedPaths(node.children, out);
    }
  }
}

function persistSession() {
  const data = {
    active_id: activeTabId,
    tabs: tabs.map((t) => {
      let expanded = [];
      if (t.error) {
        expanded = t.savedExpanded;
      } else {
        collectExpandedPaths(t.rootNodes, expanded);
      }
      return {
        id: t.id, path: t.path, view_mode: t.viewMode, expanded_paths: expanded,
        sort_key: t.sortKey, sort_asc: t.sortAsc,
      };
    }),
  };
  api().save_session(data);
}

async function restoreExpanded(nodes, expandedSet) {
  for (const node of nodes) {
    if (expandedSet.has(node.path)) {
      const result = await api().list_dir(node.path);
      if (result.ok) {
        node.children = result.entries.map(makeNode);
        node.expanded = true;
        await restoreExpanded(node.children, expandedSet);
      }
    }
  }
}

async function restoreSession() {
  const result = await api().load_session();

  if (result.ok && result.data && result.data.tabs && result.data.tabs.length > 0) {
    for (const saved of result.data.tabs) {
      const tab = newTab(saved.view_mode || "grid", saved.sort_key || "name", saved.sort_asc !== false);
      tabs.push(tab);
      if (saved.path) {
        tab.path = saved.path;
        await loadTab(tab, saved.expanded_paths || []);
      }
    }
    const savedIndex = result.data.tabs.findIndex((t) => t.id === result.data.active_id);
    activeTabId = tabs[savedIndex >= 0 ? savedIndex : 0].id;
  }

  // Explorerの右クリックメニュー(「このフォルダを展開ビューで開く」)経由で
  // 渡されたパスがあれば、新しいタブとして追加してアクティブにする
  const startup = await api().get_startup_path();
  if (startup && startup.path) {
    await addTab(startup.path);
  } else if (tabs.length === 0) {
    await addTab(null);
  }

  renderTabBar();
  renderRoot();
}

window.addEventListener("pywebviewready", async () => {
  canDragOut = (await api().can_drag_out()).ok;
  await restoreSession();
  loadPlaces();
});
