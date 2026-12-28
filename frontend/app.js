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

const DEPTH_CLASSES = ["depth-0", "depth-1", "depth-2"];

const grid = document.getElementById("grid");
const pathBar = document.getElementById("path-bar");
const btnBack = document.getElementById("btn-back");
const btnForward = document.getElementById("btn-forward");
const btnUp = document.getElementById("btn-up");
const btnOpen = document.getElementById("btn-open");
const btnViewGrid = document.getElementById("btn-view-grid");
const btnViewDetail = document.getElementById("btn-view-detail");
const contextMenu = document.getElementById("context-menu");
const tabBar = document.getElementById("tab-bar");
const btnNewTab = document.getElementById("btn-new-tab");

let tabs = [];        // { id, path, history: [], forward: [], rootNodes: [], viewMode: "grid" }
let activeTabId = null;
let nextTabId = 1;
const thumbCache = new Map();
let clipboard = { path: null, mode: null }; // mode: "copy" | "cut"

const ICON_SIZE_MIN = 24;
const ICON_SIZE_MAX = 160;
const ICON_SIZE_STEP = 6;
let iconSize = 32; // 大アイコン表示でのアイコン/サムネイルの一辺(px)

function makeNode(entry) {
  return { ...entry, expanded: false, children: null };
}

function activeTab() {
  return tabs.find((t) => t.id === activeTabId) || null;
}

function tabLabel(tab) {
  if (!tab.path) return "新しいタブ";
  const parts = tab.path.split(/[\\/]/).filter(Boolean);
  return parts[parts.length - 1] || tab.path;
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
  const res = await window.pywebview.api.list_dir(tab.path);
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
  const tab = { id: nextTabId++, path: null, history: [], forward: [], rootNodes: [], viewMode: "grid" };
  tabs.push(tab);
  activeTabId = tab.id;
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

  if (tabs.length === 0) {
    addTab(null);
    return;
  }

  if (activeTabId === id) {
    const nextTab = tabs[Math.max(0, idx - 1)];
    activeTabId = nextTab.id;
  }
  renderTabBar();
  renderRoot();
  persistSession();
}

btnNewTab.addEventListener("click", () => addTab(null));

/* ---------- ノード検索 ---------- */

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

function showError(message) {
  grid.innerHTML = "";
  const err = document.createElement("div");
  err.id = "error-msg";
  err.textContent = message;
  grid.appendChild(err);
}

function showPlaceholder() {
  grid.innerHTML = "";
  const msg = document.createElement("div");
  msg.id = "empty-msg";
  msg.textContent = "「フォルダを開く」から表示するフォルダを選んでください";
  grid.appendChild(msg);
}

/* ---------- サムネイル ---------- */

function loadThumbnail(node, imgEl) {
  // 中身が変わったら作り直す。大きさは最大表示に合わせて1種類にする
  const key = `${node.path}|${node.modified}|${node.size}`;
  const cached = thumbCache.get(key);
  if (cached) {
    imgEl.src = cached;
    return;
  }
  window.pywebview.api.get_thumbnail(node.path, ICON_SIZE_MAX).then((res) => {
    if (res && res.ok) {
      thumbCache.set(key, res.data);
      imgEl.src = res.data;
    } else {
      // 生成に失敗した場合は絵文字アイコンにフォールバック
      imgEl.replaceWith(makeIconGlyph(node, imgEl.className.includes("small") ? "icon-inline" : "icon"));
    }
  });
}

function makeIconGlyph(node, className) {
  const div = document.createElement(className === "icon-inline" ? "span" : "div");
  div.className = className;
  div.textContent = ICONS[node.kind] || ICONS.file;
  return div;
}

function makeIcon(node) {
  if (THUMBNAIL_KINDS.has(node.kind)) {
    const img = document.createElement("img");
    img.className = "icon icon-thumb";
    img.alt = node.name;
    loadThumbnail(node, img);
    return img;
  }
  return makeIconGlyph(node, "icon");
}

function makeIconInline(node) {
  if (THUMBNAIL_KINDS.has(node.kind)) {
    const img = document.createElement("img");
    img.className = "icon-inline icon-thumb-small";
    img.alt = node.name;
    loadThumbnail(node, img);
    return img;
  }
  return makeIconGlyph(node, "icon-inline");
}

/* ---------- グリッド(大アイコン)表示 ---------- */

function createGridItem(node, depth) {
  const wrap = document.createElement("div");
  wrap.className = "item-slot" + (node.expanded && node.children ? " item-slot-full" : "");

  const icon = document.createElement("div");
  icon.className = "item" + (node.expanded ? " item-connected " + DEPTH_CLASSES[depth % DEPTH_CLASSES.length] : "");
  icon.title = node.name;
  icon.dataset.path = node.path;

  const iconGlyph = makeIcon(node);
  icon.appendChild(iconGlyph);

  const name = document.createElement("div");
  name.className = "name";
  name.textContent = node.name;
  icon.appendChild(name);

  icon.addEventListener("click", () => {
    document.querySelectorAll(".item.selected, .row.selected").forEach((n) => n.classList.remove("selected"));
    icon.classList.add("selected");
  });

  icon.addEventListener("dblclick", () => {
    if (node.is_dir) {
      openFolder(node.path);
    } else {
      window.pywebview.api.open_path(node.path);
    }
  });

  icon.addEventListener("contextmenu", (e) => {
    e.preventDefault();
    e.stopPropagation();
    showItemMenu(e.clientX, e.clientY, node);
  });

  wrap.appendChild(icon);

  if (node.expanded && node.children) {
    const box = document.createElement("div");
    box.className = "expand-box " + DEPTH_CLASSES[depth % DEPTH_CLASSES.length];
    const inner = document.createElement("div");
    inner.className = "grid-view expand-inner";
    inner.dataset.dir = node.path;
    box.appendChild(inner);
    renderNodesGrid(node.children, inner, depth + 1);
    wrap.appendChild(box);
  }

  return wrap;
}

function renderNodesGrid(nodes, container, depth) {
  for (const node of nodes) {
    container.appendChild(createGridItem(node, depth));
  }
}

/* ---------- 詳細表示 ---------- */

function renderDetail(nodes) {
  grid.className = "detail-view";

  const header = document.createElement("div");
  header.className = "row header";
  header.innerHTML = `
    <div class="col col-name">名前</div>
    <div class="col col-size">サイズ</div>
    <div class="col col-modified">更新日時</div>
  `;
  grid.appendChild(header);

  renderDetailRows(nodes, grid, 0);
}

// 展開中のフォルダは、行のすぐ下に色分けした囲いを出して中身を並べる
function renderDetailRows(nodes, container, depth) {
  const depthClass = DEPTH_CLASSES[depth % DEPTH_CLASSES.length];

  for (const node of nodes) {
    const expanded = node.expanded && node.children;
    const el = document.createElement("div");
    el.className = "row" + (expanded ? " row-connected " + depthClass : "");
    el.title = node.name;
    el.dataset.path = node.path;

    const name = document.createElement("div");
    name.className = "col col-name";
    const icon = makeIconInline(node);
    name.appendChild(icon);
    name.appendChild(document.createTextNode(node.name));

    const size = document.createElement("div");
    size.className = "col col-size";
    size.textContent = node.is_dir ? "" : formatSize(node.size);

    const modified = document.createElement("div");
    modified.className = "col col-modified";
    modified.textContent = node.modified || "";

    el.appendChild(name);
    el.appendChild(size);
    el.appendChild(modified);

    el.addEventListener("click", () => {
      document.querySelectorAll(".item.selected, .row.selected").forEach((n) => n.classList.remove("selected"));
      el.classList.add("selected");
    });

    el.addEventListener("dblclick", () => {
      if (node.is_dir) {
        openFolder(node.path);
      } else {
        window.pywebview.api.open_path(node.path);
      }
    });

    el.addEventListener("contextmenu", (e) => {
      e.preventDefault();
      e.stopPropagation();
      showItemMenu(e.clientX, e.clientY, node);
    });

    container.appendChild(el);

    if (expanded) {
      const box = document.createElement("div");
      box.className = "detail-box " + depthClass;
      box.dataset.dir = node.path;
      box.style.setProperty("--depth", depth + 1);
      if (node.children.length === 0) {
        const empty = document.createElement("div");
        empty.className = "detail-box-empty";
        empty.textContent = "このフォルダは空です";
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
  grid.innerHTML = "";
  updateNavButtons();

  if (!tab || !tab.path) {
    showPlaceholder();
    return;
  }

  pathBar.textContent = tab.path;
  btnViewGrid.classList.toggle("active", tab.viewMode === "grid");
  btnViewDetail.classList.toggle("active", tab.viewMode === "detail");

  if (tab.error) {
    showError(`${tab.error}(タブをクリックすると読み直します)`);
    return;
  }

  if (tab.rootNodes.length === 0) {
    const empty = document.createElement("div");
    empty.id = "empty-msg";
    empty.textContent = "このフォルダは空です";
    grid.appendChild(empty);
    return;
  }

  if (tab.viewMode === "grid") {
    grid.className = "grid-view";
    grid.dataset.dir = tab.path;
    renderNodesGrid(tab.rootNodes, grid, 0);
  } else {
    grid.className = "detail-view";
    delete grid.dataset.dir;
    renderDetail(tab.rootNodes);
  }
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

/* ---------- アイコンサイズ変更(Ctrl+ホイール) ---------- */

function applyIconSize() {
  document.documentElement.style.setProperty("--icon-size", `${iconSize}px`);
}

document.getElementById("content").addEventListener(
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

function addMenuItem(label, onClick, disabled = false) {
  const el = document.createElement("div");
  el.className = "menu-item" + (disabled ? " disabled" : "");
  el.textContent = label;
  if (!disabled) {
    el.addEventListener("click", () => {
      hideContextMenu();
      onClick();
    });
  }
  contextMenu.appendChild(el);
}

function placeMenu(x, y) {
  contextMenu.style.left = `${x}px`;
  contextMenu.style.top = `${y}px`;
  contextMenu.style.display = "block";
}

function showItemMenu(x, y, node) {
  contextMenu.innerHTML = "";

  if (node.is_dir) {
    addMenuItem("開く", () => openFolder(node.path));
    addMenuItem(node.expanded ? "折りたたむ" : "展開", () => toggleExpand(node));
  } else {
    addMenuItem("開く", () => window.pywebview.api.open_path(node.path));
  }

  addMenuItem("コピー", () => copyItem(node));
  addMenuItem("切り取り", () => cutItem(node));
  if (node.is_dir) {
    addMenuItem("貼り付け", () => pasteInto(node.path), !clipboard.path);
  }
  addMenuItem("名前の変更", () => renameItem(node));
  addMenuItem("削除", () => deleteItem(node));
  addMenuItem("プロパティ", () => window.pywebview.api.show_properties(node.path));

  placeMenu(x, y);
}

function showEmptyAreaMenu(x, y, destDir) {
  contextMenu.innerHTML = "";
  addMenuItem("新しいフォルダ", () => createFolderHere(destDir));
  addMenuItem("貼り付け", () => pasteInto(destDir), !clipboard.path);
  placeMenu(x, y);
}

document.addEventListener("click", hideContextMenu);
document.addEventListener("scroll", hideContextMenu, true);

document.getElementById("content").addEventListener("contextmenu", (e) => {
  if (e.target.closest(".item") || e.target.closest(".row")) return;
  // 囲いの余白を右クリックした場合は、そのフォルダが対象
  const container = e.target.closest(".grid-view, .detail-box");
  const destDir = container && container.dataset.dir ? container.dataset.dir : (activeTab() ? activeTab().path : null);
  if (!destDir) return;
  e.preventDefault();
  showEmptyAreaMenu(e.clientX, e.clientY, destDir);
});

/* ---------- ファイル操作 ---------- */

function copyItem(node) {
  clipboard = { path: node.path, mode: "copy" };
}

function cutItem(node) {
  clipboard = { path: node.path, mode: "cut" };
}

async function pasteInto(destDir) {
  if (!clipboard.path) return;
  const result = await window.pywebview.api.paste_item(clipboard.path, destDir, clipboard.mode);
  if (!result.ok) {
    alert(result.error || "貼り付けに失敗しました");
    return;
  }
  if (clipboard.mode === "cut") {
    clipboard = { path: null, mode: null };
  }
  refreshCurrent();
}

async function deleteItem(node) {
  if (!confirm(`「${node.name}」を削除しますか?(ゴミ箱に移動します)`)) return;
  const result = await window.pywebview.api.delete_path(node.path);
  if (!result.ok) {
    alert(result.error || "削除に失敗しました");
    return;
  }
  refreshCurrent();
}

async function renameItem(node) {
  const newName = prompt("新しい名前を入力してください", node.name);
  if (!newName || newName === node.name) return;
  const result = await window.pywebview.api.rename_path(node.path, newName);
  if (!result.ok) {
    alert(result.error || "名前の変更に失敗しました");
    return;
  }
  refreshCurrent({ from: node.path, to: result.path });
}

async function createFolderHere(destDir) {
  const name = prompt("新しいフォルダの名前を入力してください", "新しいフォルダ");
  if (!name) return;
  const result = await window.pywebview.api.create_folder(destDir, name);
  if (!result.ok) {
    alert(result.error || "フォルダの作成に失敗しました");
    return;
  }
  refreshCurrent();
}

// 展開状態を保ったまま読み直す。名前を変えた場合は renamed で新旧のパスを渡す
function refreshCurrent(renamed) {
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
  openFolder(tab.path, { pushHistory: false, clearForward: false, expanded });
}

async function toggleExpand(node) {
  if (node.expanded) {
    node.expanded = false;
    renderRoot();
    persistSession();
    return;
  }
  if (!node.children) {
    const result = await window.pywebview.api.list_dir(node.path);
    if (!result.ok) {
      showError(result.error || "読み込みに失敗しました");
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

  const result = await window.pywebview.api.list_dir(path);
  if (!result.ok) {
    showError(result.error || "読み込みに失敗しました");
    return;
  }
  if (pushHistory && tab.path) {
    tab.history.push(tab.path);
  }
  if (clearForward) {
    tab.forward = [];
  }
  const nodes = result.entries.map(makeNode);
  await restoreExpanded(nodes, new Set(expanded));
  tab.path = path;
  tab.error = null;
  tab.rootNodes = nodes;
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

btnBack.addEventListener("click", () => {
  const tab = activeTab();
  if (!tab || tab.history.length === 0) return;
  const prev = tab.history.pop();
  tab.forward.push(tab.path);
  openFolder(prev, { pushHistory: false, clearForward: false });
});

btnForward.addEventListener("click", () => {
  const tab = activeTab();
  if (!tab || tab.forward.length === 0) return;
  const next = tab.forward.pop();
  tab.history.push(tab.path);
  openFolder(next, { pushHistory: false, clearForward: false });
});

btnUp.addEventListener("click", async () => {
  const tab = activeTab();
  if (!tab || !tab.path) return;
  const result = await window.pywebview.api.get_parent(tab.path);
  if (result.ok) {
    openFolder(result.path);
  }
});

btnOpen.addEventListener("click", async () => {
  const result = await window.pywebview.api.pick_folder();
  if (result.ok) {
    const tab = activeTab();
    if (tab) {
      tab.history = [];
      tab.forward = [];
    }
    openFolder(result.path);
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
      return { id: t.id, path: t.path, view_mode: t.viewMode, expanded_paths: expanded };
    }),
  };
  window.pywebview.api.save_session(data);
}

async function restoreExpanded(nodes, expandedSet) {
  for (const node of nodes) {
    if (expandedSet.has(node.path)) {
      const result = await window.pywebview.api.list_dir(node.path);
      if (result.ok) {
        node.children = result.entries.map(makeNode);
        node.expanded = true;
        await restoreExpanded(node.children, expandedSet);
      }
    }
  }
}

async function restoreSession() {
  const result = await window.pywebview.api.load_session();

  if (result.ok && result.data && result.data.tabs && result.data.tabs.length > 0) {
    for (const saved of result.data.tabs) {
      const tab = { id: nextTabId++, path: null, history: [], forward: [], rootNodes: [], viewMode: saved.view_mode || "grid" };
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
  const startup = await window.pywebview.api.get_startup_path();
  if (startup && startup.path) {
    await addTab(startup.path);
  } else if (tabs.length === 0) {
    await addTab(null);
  }

  renderTabBar();
  renderRoot();
}

window.addEventListener("pywebviewready", () => {
  restoreSession();
});
