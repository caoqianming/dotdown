import DOMPurify from "dompurify";
import { Channel, invoke, convertFileSrc, isTauri } from "@tauri-apps/api/core";
import { open, save, message, ask } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { getVersion } from "@tauri-apps/api/app";
import { listen } from "@tauri-apps/api/event";

import { EditorView, keymap } from "@codemirror/view";
import { EditorState, Compartment, Prec } from "@codemirror/state";
import { basicSetup } from "codemirror";
import { markdown, markdownLanguage } from "@codemirror/lang-markdown";
import { languages } from "@codemirror/language-data";
import { oneDark } from "@codemirror/theme-one-dark";
import {
  search,
  setSearchQuery,
  SearchQuery,
  findNext,
  findPrevious,
  replaceNext,
  replaceAll,
} from "@codemirror/search";

import MarkdownIt from "markdown-it";
// @ts-expect-error: 该插件无类型声明
import taskLists from "markdown-it-task-lists";
import katexPlugin from "@vscode/markdown-it-katex";
import mathDelimiters from "./math-delimiters";
import { fileMark, setupRepository } from "./repository";
import { monitorDirectories, pathKey } from "./disk-changes";
import { sourceMinimap, watchMinimap } from "./source-minimap";
import hljs from "highlight.js";
import mermaid from "mermaid";
import "katex/dist/katex.min.css";

// 用于识别旧会话中自动创建的欢迎标签
const LEGACY_WELCOME = `# 欢迎使用 Dotdown

一个用 **Tauri** 打造的 Markdown 预览/编辑小工具。

## 试试这些功能

- 左侧编辑，右侧 **实时预览**
- 顶部切换 *编辑 / 分栏 / 预览* 视图
- 多标签页：Ctrl+T 新建，Ctrl+W 关闭
- 拖拽 \`.md\` 文件到窗口即可打开

### 代码高亮

\`\`\`js
function hello(name) {
  console.log(\`Hello, \${name}!\`);
}
\`\`\`

### 任务列表

- [x] 打开文件
- [x] 实时预览
- [ ] 写点东西

### 表格

| 快捷键 | 功能 |
| ------ | ---- |
| Ctrl+T | 新建标签 |
| Ctrl+O | 打开 |
| Ctrl+S | 保存 |

### 数学公式

行内公式 $E = mc^2$，块级公式：

$$
\\int_{a}^{b} f(x)\\,dx = F(b) - F(a)
$$

### 流程图（Mermaid）

\`\`\`mermaid
graph LR
  A[编辑] --> B[预览]
  B --> C{满意?}
  C -->|是| D[保存]
  C -->|否| A
\`\`\`

> 开始编辑左侧内容，预览会随之更新。
`;

// ---------- Markdown 渲染器 ----------
const md = new MarkdownIt({
  html: true,
  linkify: true,
  typographer: true,
  highlight(code: string, lang: string): string {
    if (lang && hljs.getLanguage(lang)) {
      try {
        return hljs.highlight(code, { language: lang }).value;
      } catch {
        /* 忽略，回退到转义 */
      }
    }
    return md.utils.escapeHtml(code);
  },
})
  .use(taskLists, { enabled: true, label: true })
  // 数学公式：$...$ / \(...\) 行内，$$...$$ / \[...\] 块级。
  .use(katexPlugin, { throwOnError: false })
  .use(mathDelimiters);

// ---------- Mermaid 图表 ----------
// 标记当前已初始化的 mermaid 主题，避免重复 initialize。
let mermaidTheme = "";
function ensureMermaidTheme(dark = isDark()) {
  const theme = dark ? "dark" : "default";
  if (theme === mermaidTheme) return;
  mermaidTheme = theme;
  mermaid.initialize({ startOnLoad: false, securityLevel: "strict", theme });
}

// 渲染计数：丢弃过期的异步渲染结果，避免快速编辑时的竞态。
let mermaidSeq = 0;

/** 把预览中 <pre class="mermaid"> 的代码异步渲染成 SVG。 */
async function runMermaid(dark = isDark()) {
  const nodes = Array.from(previewEl.querySelectorAll<HTMLElement>("pre.mermaid:not([data-done])"));
  if (!nodes.length) return;
  const seq = ++mermaidSeq;
  ensureMermaidTheme(dark);
  for (let i = 0; i < nodes.length; i++) {
    const el = nodes[i];
    const code = el.textContent ?? "";
    try {
      const { svg } = await mermaid.render(`mmd-${seq}-${i}`, code);
      if (seq !== mermaidSeq) return; // 已有更新的渲染，丢弃本轮
      el.innerHTML = svg;
      el.dataset.done = "1";
    } catch (e) {
      if (seq !== mermaidSeq) return;
      el.dataset.done = "error";
      el.textContent = `Mermaid 渲染失败：${e instanceof Error ? e.message : String(e)}`;
    }
  }
  forceRepaint();
}

// ---------- 图片路径解析 ----------
/** 网络/数据 URI 等外部来源：原样输出，不当作本地文件处理。 */
function isExternalSrc(src: string): boolean {
  return /^([a-z][a-z0-9+.-]*:|\/\/)/i.test(src) && !/^[a-z]:[\\/]/i.test(src);
}

/** Windows 盘符路径或 POSIX 绝对路径。 */
function isAbsolutePath(p: string): boolean {
  return /^[a-z]:[\\/]/i.test(p) || p.startsWith("\\\\") || p.startsWith("/");
}

/** 取路径所在目录（兼容 \\ 与 /）。 */
function dirOf(p: string): string {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return i >= 0 ? p.slice(0, i) : "";
}

/** 以 baseDir 为基准解析相对路径，归一 . 与 ..，保留原平台分隔符。 */
function resolvePath(baseDir: string, rel: string): string {
  const sep = baseDir.includes("\\") ? "\\" : "/";
  const prefix = baseDir.startsWith("\\\\") ? "\\\\" : baseDir.startsWith("/") ? "/" : "";
  const rootParts = prefix === "\\\\" ? 2 : /^[a-z]:/i.test(baseDir) ? 1 : 0;
  const parts = (baseDir + "/" + rel).split(/[\\/]+/);
  const out: string[] = [];
  for (const part of parts) {
    if (part === "" || part === ".") continue;
    if (part === "..") {
      if (out.length > rootParts) out.pop();
      continue;
    }
    out.push(part);
  }
  return prefix + out.join(sep);
}

/** 把 Markdown 里的本地图片 src 转成 WebView 可加载的 asset:// URL。 */
function resolveLocalImage(src: string, path?: string | null): string {
  let p = src;
  try {
    p = decodeURI(src);
  } catch {
    /* 非法转义就用原串 */
  }
  if (isAbsolutePath(p)) return convertFileSrc(p);
  const base = path ? dirOf(path) || (path.startsWith("/") ? "/" : "") : "";
  if (!base) return src; // 未保存的新文档无目录，无法定位相对路径
  return convertFileSrc(resolvePath(base, p));
}

// 导出 HTML 时置真：图片保留原始路径（asset:// URL 换台机器打不开，相对引用
// assets/… 在导出文件同级时仍可用），且不注入 data-line 定位属性（导出文件用不上）。
let exportRender = false;

// 给块级 token 注入 data-line（源码起始行，0 基），预览元素 ↔ 源码行的映射，
// 供双向滚动同步与大纲定位编辑器使用。inline 的 attrs 不会被渲染，跳过。
md.core.ruler.push("source_line", (state) => {
  if (exportRender) return true;
  for (const t of state.tokens) {
    if (t.map && t.nesting >= 0 && !t.hidden && t.type !== "inline") {
      t.attrSet("data-line", String(t.map[0]));
    }
  }
  return true;
});

// 覆写图片渲染：本地路径经 convertFileSrc 重写，外部链接原样保留
const defaultImageRender =
  md.renderer.rules.image ||
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.image = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  const i = token.attrIndex("src");
  if (i >= 0 && token.attrs) {
    const src = token.attrs[i][1];
    if (!exportRender && !isExternalSrc(src)) token.attrs[i][1] = resolveLocalImage(src, activeTab()?.path);
  }
  return defaultImageRender(tokens, idx, options, env, self);
};

// 覆写围栏代码块渲染：```mermaid 输出占位 <pre class="mermaid">，
// 渲染后由 runMermaid() 替换为 SVG；其余语言走默认（含高亮）。
const defaultFenceRender =
  md.renderer.rules.fence ||
  ((tokens, idx, options, _env, self) => self.renderToken(tokens, idx, options));
md.renderer.rules.fence = (tokens, idx, options, env, self) => {
  const token = tokens[idx];
  if (token.info.trim().toLowerCase() === "mermaid") {
    const line = !exportRender && token.map ? ` data-line="${token.map[0]}"` : "";
    return `<pre class="mermaid"${line}>${md.utils.escapeHtml(token.content)}</pre>`;
  }
  return defaultFenceRender(tokens, idx, options, env, self);
};

// ---------- 标签数据模型 ----------
interface Tab {
  id: number; // 自增唯一 id
  path: string | null; // 磁盘路径，null = 未保存的新文档
  lastSaved: string; // 上次保存时的内容，用于判定 dirty
  state: EditorState; // 该标签的 CodeMirror 状态（含撤销历史/光标）
  saving?: Promise<void>;
}

const tabs: Tab[] = [];
let activeId = -1;
let tabSeq = 0;

// ---------- DOM 引用 ----------
const previewEl = document.getElementById("preview") as HTMLElement;
const appEl = document.getElementById("app") as HTMLElement;
const tabbarEl = document.getElementById("tabbar") as HTMLElement;
const previewPane = document.querySelector(".pane-preview") as HTMLElement;

// ---------- 主题（浅色 / 深色 / 跟随系统）----------
type ThemeMode = "light" | "dark" | "system";
const THEME_KEY = "dotdown.theme";
const themeCompartment = new Compartment();
const darkQuery = matchMedia("(prefers-color-scheme: dark)");

let themeMode: ThemeMode = readThemeMode();

function readThemeMode(): ThemeMode {
  try {
    const v = localStorage.getItem(THEME_KEY);
    if (v === "light" || v === "dark" || v === "system") return v;
  } catch {
    /* ignore */
  }
  return "system";
}

/** 当前生效的明暗（解析 system）。 */
function isDark(): boolean {
  return themeMode === "dark" || (themeMode === "system" && darkQuery.matches);
}

function editorThemeExt() {
  return isDark() ? oneDark : [];
}

const themeNames: Record<ThemeMode, string> = { light: "浅色", dark: "深色", system: "跟随系统" };

/** 应用主题：设置根节点 data-theme、重配编辑器主题、刷新按钮。 */
function applyTheme() {
  void getCurrentWindow().setTheme(themeMode === "system" ? null : themeMode).catch(console.error);
  document.documentElement.dataset.theme = isDark() ? "dark" : "light";
  editor.dispatch({ effects: themeCompartment.reconfigure(editorThemeExt()) });
  // Mermaid 主题随明暗切换：若预览里有图表则按新主题重渲染
  ensureMermaidTheme();
  if (previewEl.querySelector("pre.mermaid")) renderPreview();
  document.getElementById("theme-mode")!.textContent = themeNames[themeMode];
}

function cycleTheme() {
  const order: ThemeMode[] = ["light", "dark", "system"];
  themeMode = order[(order.indexOf(themeMode) + 1) % order.length];
  try {
    localStorage.setItem(THEME_KEY, themeMode);
  } catch {
    /* ignore */
  }
  applyTheme();
}

// 跟随系统时，系统明暗变化即时生效
darkQuery.addEventListener("change", () => {
  if (themeMode === "system") applyTheme();
});

// ---------- 设置（编辑器/预览字号、自动换行；主题与大纲沿用各自的 key）----------
const EFONT_KEY = "dotdown.editorFontSize";
const PFONT_KEY = "dotdown.previewFontSize";
const WRAP_KEY = "dotdown.editorWrap";
const DEFAULT_EFONT = 14;
const DEFAULT_PFONT = 16;
const DEFAULT_WRAP = true;

const fontCompartment = new Compartment();
const wrapCompartment = new Compartment();

function readNumSetting(key: string, def: number, min: number, max: number): number {
  try {
    const v = parseInt(localStorage.getItem(key) ?? "", 10);
    if (Number.isFinite(v)) return Math.min(max, Math.max(min, v));
  } catch {
    /* ignore */
  }
  return def;
}

function readBoolSetting(key: string, def: boolean): boolean {
  try {
    const v = localStorage.getItem(key);
    if (v !== null) return v === "1";
  } catch {
    /* ignore */
  }
  return def;
}

let editorFont = readNumSetting(EFONT_KEY, DEFAULT_EFONT, 11, 24);
let previewFont = readNumSetting(PFONT_KEY, DEFAULT_PFONT, 12, 24);
let editorWrap = readBoolSetting(WRAP_KEY, DEFAULT_WRAP);

function editorFontExt() {
  // 字号设在 .cm-scroller（styles.css 也在此处定义字体），否则被其自身规则覆盖
  return EditorView.theme({ ".cm-scroller": { fontSize: `${editorFont}px` } });
}
function editorWrapExt() {
  return editorWrap ? EditorView.lineWrapping : [];
}

function applyEditorFont() {
  editor.dispatch({ effects: fontCompartment.reconfigure(editorFontExt()) });
}
function applyEditorWrap() {
  editor.dispatch({ effects: wrapCompartment.reconfigure(editorWrapExt()) });
}
function applyPreviewFont() {
  document.documentElement.style.setProperty("--preview-font", `${previewFont}px`);
}

/** 重配激活编辑器的全部 Compartment（主题/字号/换行）——切标签或外部重载后对齐。 */
function reconfigureEditor() {
  editor.dispatch({
    effects: [
      themeCompartment.reconfigure(editorThemeExt()),
      fontCompartment.reconfigure(editorFontExt()),
      wrapCompartment.reconfigure(editorWrapExt()),
    ],
  });
}

// ---------- CodeMirror 编辑器（单 View，按标签换 State）----------
const onChange = EditorView.updateListener.of((u) => {
  if (u.docChanged) {
    renderPreview();
    refreshActiveDirty();
    updateTitle();
    scheduleSave();
  }
  // 文档或选区变化都刷新字数（选区变化用于显示「已选 N 字」）
  if (u.docChanged || u.selectionSet) updateWordCount();
});

const languageCompartment = new Compartment();
const minimapCompartment = new Compartment();

function isSource(path: string | null | undefined): boolean {
  return !!path && !/\.(md|markdown|mdown|txt)$/i.test(path);
}

async function configureLanguage(t: Tab) {
  const path = t.path;
  if (!path || !isSource(path)) return;
  const filename = baseNameOf(path);
  const extension = filename.split(".").pop()!.toLowerCase();
  const language = languages.find((l) => l.filename?.test(filename) || l.extensions.includes(extension));
  if (!language) return;
  try {
    const support = await language.load();
    if (activeId === t.id && t.path === path) {
      editor.dispatch({ effects: languageCompartment.reconfigure(support) });
    }
  } catch { /* 未提供语法包时仍可编辑纯文本 */ }
}

function fileExtensions(path: string | null) {
  const source = path && isSource(path);
  return {
    minimap: source ? sourceMinimap(path) : [],
    language: source ? [] : markdown({ base: markdownLanguage, codeLanguages: languages }),
  };
}

function makeState(doc: string, path: string | null = null): EditorState {
  const { minimap, language } = fileExtensions(path);
  return EditorState.create({
    doc,
    extensions: [
      basicSetup,
      minimapCompartment.of(minimap),
      languageCompartment.of(language),
      themeCompartment.of(editorThemeExt()),
      fontCompartment.of(editorFontExt()),
      wrapCompartment.of(editorWrapExt()),
      // 搜索高亮（用自定义搜索条驱动，不开 CM 自带面板）
      search(),
      onChange,
      Prec.high(keymap.of([
        { key: "Mod-f", run: () => (openSearch(), true) },
        { key: "Mod-h", run: () => (openSearch(true), true) },
        { key: "Mod-s", run: () => (saveFile(), true) },
        { key: "Mod-Shift-s", run: () => (saveFileAs(), true) },
      ])),
    ],
  });
}

const editor = new EditorView({
  parent: document.getElementById("editor") as HTMLElement,
  state: makeState(""),
});

// ---------- 标签辅助 ----------
function activeTab(): Tab | undefined {
  return tabs.find((t) => t.id === activeId);
}

/** 取标签当前内容：激活标签以 editor 为准，其余以保存的 state 为准。 */
function docOf(t: Tab): string {
  return t.id === activeId ? editor.state.doc.toString() : t.state.doc.toString();
}

/** 统一换行符再比较：CodeMirror 会把文档规范化为 LF，避免 CRLF 文件被误判为已编辑。 */
function eol(s: string): string {
  return s.replace(/\r\n?/g, "\n");
}

function isDirty(t: Tab): boolean {
  return eol(docOf(t)) !== eol(t.lastSaved);
}

function nameOf(t: Tab): string {
  if (!t.path) return "未命名";
  return t.path.split(/[\\/]/).pop() ?? t.path;
}

/** 把激活标签的实时 state 写回其 tab 对象（切换/关闭前调用）。 */
function syncActive() {
  const cur = activeTab();
  if (cur) cur.state = editor.state;
}

// ---------- 标签栏渲染 ----------
const tabNameEls = new Map<number, HTMLElement>();
let dragTabId = -1;

/** 把标签 srcId 移到标签 destId 之前，重排并持久化。 */
function reorderTab(srcId: number, destId: number) {
  if (srcId < 0 || srcId === destId) return;
  const from = tabs.findIndex((t) => t.id === srcId);
  if (from < 0) return;
  const [moved] = tabs.splice(from, 1);
  const to = tabs.findIndex((t) => t.id === destId);
  tabs.splice(to < 0 ? tabs.length : to, 0, moved);
  renderTabs();
  saveSession();
}

/** 对同名文件，取能区分它的最短父目录后缀。 */
function tabDirectories() {
  const groups = new Map<string, { id: number; dirs: string[]; keys: string[] }[]>();
  for (const { id, path } of tabs) {
    if (!path) continue;
    const keys = pathKey(path).split("/");
    const filename = keys.pop()!;
    const group = groups.get(filename) ?? [];
    group.push({ id, dirs: path.split(/[\\/]/).slice(0, -1), keys });
    groups.set(filename, group);
  }

  const labels = new Map<number, string>();
  for (const group of groups.values()) {
    if (group.length < 2) continue;
    for (const file of group) {
      let depth = 1;
      while (depth < file.keys.length) {
        const suffix = file.keys.slice(-depth).join("/");
        if (!group.some(other => other !== file && other.keys.slice(-depth).join("/") === suffix)) break;
        depth++;
      }
      labels.set(file.id, file.dirs.slice(-depth).join("/") || "/");
    }
  }
  return labels;
}

function renderTabs() {
  tabbarEl.innerHTML = "";
  tabNameEls.clear();
  const directories = tabDirectories();
  for (const t of tabs) {
    const el = document.createElement("div");
    el.className = "tab" + (t.id === activeId ? " active" : "");
    el.title = t.path ?? "未命名";
    el.tabIndex = 0;
    el.addEventListener("click", () => switchTo(t.id));
    el.addEventListener("keydown", (event) => {
      if (event.target === el && (event.key === "Enter" || event.key === " ")) {
        event.preventDefault();
        switchTo(t.id);
      }
    });

    // 拖拽重排标签
    el.draggable = true;
    el.addEventListener("dragstart", (e) => {
      dragTabId = t.id;
      el.classList.add("dragging");
      if (e.dataTransfer) e.dataTransfer.effectAllowed = "move";
    });
    el.addEventListener("dragend", () => {
      dragTabId = -1;
      el.classList.remove("dragging");
      tabbarEl.querySelectorAll(".tab.drop-target").forEach((x) => x.classList.remove("drop-target"));
    });
    el.addEventListener("dragover", (e) => {
      if (dragTabId < 0 || dragTabId === t.id) return;
      e.preventDefault();
      el.classList.add("drop-target");
    });
    el.addEventListener("dragleave", () => el.classList.remove("drop-target"));
    el.addEventListener("drop", (e) => {
      e.preventDefault();
      el.classList.remove("drop-target");
      reorderTab(dragTabId, t.id);
    });

    el.addEventListener("contextmenu", (e) => showTabMenu(e, t.id));

    const [symbol, tone] = fileMark(nameOf(t));
    const icon = document.createElement("span");
    icon.className = `file-mark mark-${tone}`;
    icon.textContent = t.path ? symbol : "M↓";
    icon.setAttribute("aria-hidden", "true");
    el.appendChild(icon);
    const name = document.createElement("span");
    name.className = "tab-name";
    name.textContent = (isDirty(t) ? "● " : "") + nameOf(t);
    el.appendChild(name);
    tabNameEls.set(t.id, name);

    const directory = directories.get(t.id);
    if (directory) {
      const context = document.createElement("span");
      context.className = "tab-directory";
      context.textContent = directory;
      el.classList.add("has-directory");
      el.appendChild(context);
    }

    const close = document.createElement("button");
    close.className = "tab-close";
    close.textContent = "×";
    close.title = "关闭 (Ctrl+W)";
    close.addEventListener("click", (e) => {
      e.stopPropagation();
      void closeTab(t.id);
    });
    el.appendChild(close);

    tabbarEl.appendChild(el);
  }

  const add = document.createElement("button");
  add.className = "tab-add";
  add.textContent = "+";
  add.title = "新建标签 (Ctrl+T)";
  add.addEventListener("click", () => newTab());
  tabbarEl.appendChild(add);
}

/** 仅刷新激活标签的 dirty 标记（编辑时高频调用，避免整栏重建）。 */
function refreshActiveDirty() {
  const t = activeTab();
  if (!t) return;
  const span = tabNameEls.get(t.id);
  if (span) span.textContent = (isDirty(t) ? "● " : "") + nameOf(t);
}

// ---------- 预览渲染 ----------
function renderPreview() {
  if (isSource(activeTab()?.path)) {
    previewEl.replaceChildren();
    outlineEl.replaceChildren();
    lineAnchorsCache = null;
    return;
  }
  previewEl.innerHTML = DOMPurify.sanitize(md.render(editor.state.doc.toString()));
  lineAnchorsCache = null; // 预览重建，行映射锚点失效
  buildOutline();
  forceRepaint();
  // 预览被重建会清掉高亮，若正在预览中搜索则重新标注
  if (!searchBar.hidden && searchTarget() === "preview") highlightPreview(searchInput.value);
  void runMermaid();
}

/**
 * 修复 WebView2 偶发的局部不重绘：预览（尤其下半部分）有时渲染后仍空白，
 * 拖动/缩放窗口才刷新。在同一个 JS 任务内切一次 display 触发同步重排+重绘，
 * 中间态不会被绘制（无闪烁），并保留滚动位置。
 */
function forceRepaint() {
  const top = previewPane.scrollTop;
  previewEl.style.display = "none";
  void previewEl.offsetHeight; // 触发同步重排
  previewEl.style.display = "";
  previewPane.scrollTop = top;
}

// ---------- 标题栏 ----------
function bindWindowControls() {
  if (!isTauri()) return;
  const appWindow = getCurrentWindow();
  const maximize = document.getElementById("window-maximize")!;
  const syncMaximized = async () => {
    const maximized = await appWindow.isMaximized();
    maximize.classList.toggle("is-maximized", maximized);
    maximize.title = maximized ? "还原" : "最大化";
    maximize.setAttribute("aria-label", maximize.title);
  };
  document.getElementById("window-minimize")!.addEventListener("click", () => void appWindow.minimize());
  maximize.addEventListener("click", () => void appWindow.toggleMaximize());
  document.getElementById("window-close")!.addEventListener("click", async () => {
    if (tabs.some(isDirty) && !saveSession()) {
      await message("无法保存当前会话，请先保存文档后再关闭窗口。", { title: "无法关闭窗口", kind: "error" });
      return;
    }
    await appWindow.close();
  });
  document.getElementById("window-controls")!.hidden = false;
  void appWindow.onResized(syncMaximized);
  void syncMaximized();
}

function updateTitle() {
  const t = activeTab();
  const dirty = t ? isDirty(t) : false;
  const dot = dirty ? "● " : "";
  void getCurrentWindow()
    .setTitle(t ? `${dot}${nameOf(t)} — Dotdown` : "Dotdown")
    .catch(() => {});
}

// ---------- 标签操作 ----------
/** 仅创建并加入标签，不激活（供新建与会话恢复复用）。 */
function createTab(path: string | null, content: string, lastSaved: string): Tab {
  const t: Tab = { id: ++tabSeq, path, lastSaved, state: makeState(content, path) };
  tabs.push(t);
  return t;
}

/** 激活指定标签：换入其 state 并刷新界面。 */
function activate(id: number) {
  workspace.showDocument();
  activeId = id;
  const t = activeTab();
  if (t) {
    editor.setState(t.state);
    // 该标签的 state 可能在不同主题/字号下创建，换入后对齐当前设置
    reconfigureEditor();
    void configureLanguage(t);
  }
  if (!t) {
    editor.setState(makeState(""));
    searchBar.hidden = true;
  }
  appEl.classList.toggle("empty-workspace", !t);
  const source = isSource(t?.path);
  appEl.classList.toggle("source-reading", source);
  const breadcrumb = document.getElementById("source-breadcrumb")!;
  breadcrumb.hidden = !source;
  breadcrumb.textContent = source ? t!.path!.split(/[\\/]/).filter(Boolean).slice(-4).join("  ›  ") : "";
  breadcrumb.title = t?.path ?? "";
  workspace.selectFile(t?.path ?? null);
  for (const id of ["btn-save", "btn-saveas"]) {
    (document.getElementById(id) as HTMLButtonElement).disabled = !t;
  }
  for (const id of ["document-file-actions", "mode-editor", "mode-split", "mode-preview", "btn-outline"]) {
    (document.getElementById(id) as HTMLButtonElement | HTMLFieldSetElement).disabled = !t || source;
  }
  renderTabs();
  tabbarEl.querySelector<HTMLElement>(".tab.active")?.scrollIntoView({ block: "nearest", inline: "nearest" });
  renderPreview();
  updateTitle();
  updateWordCount();
  if (!searchBar.hidden) runSearch();
  if (t) editor.focus();
  else document.getElementById("empty-open")!.focus();
}

function newTab(path: string | null = null, content = ""): Tab {
  syncActive();
  const t = createTab(path, content, content);
  activate(t.id);
  saveSession();
  return t;
}

function switchTo(id: number) {
  if (id === activeId) {
    if (workspace.showDocument()) editor.focus();
    return;
  }
  syncActive();
  activate(id);
  saveSession();
}

async function closeTab(id: number) {
  const t = tabs.find((x) => x.id === id);
  if (!t) return;
  if (isDirty(t)) {
    const discard = await ask(`「${nameOf(t)}」有未保存的修改，确定要关闭吗？`, {
      title: "未保存的修改",
      kind: "warning",
    });
    if (!discard) return;
  }
  const idx = tabs.indexOf(t);
  tabs.splice(idx, 1);

  if (tabs.length === 0) {
    activate(-1);
  } else if (id === activeId) {
    const neighbor = tabs[Math.max(0, idx - 1)];
    activate(neighbor.id);
  } else {
    renderTabs();
  }
  saveSession();
}

// ---------- 标签右键菜单 ----------
const tabMenuEl = document.createElement("div");
tabMenuEl.className = "tab-menu";
tabMenuEl.hidden = true;
document.body.appendChild(tabMenuEl);

function closeTabMenu() {
  tabMenuEl.hidden = true;
}

/** 依次关闭多个标签（未保存的逐个确认）。 */
async function closeTabs(ids: number[]) {
  for (const id of ids) await closeTab(id);
}

// 禁用 WebView 的页面菜单，标签仍可显示工作区自己的菜单。
document.addEventListener("contextmenu", event => event.preventDefault(), { capture: true });

function showTabMenu(e: MouseEvent, id: number) {
  e.preventDefault();
  const t = tabs.find((x) => x.id === id);
  if (!t) return;
  const idx = tabs.indexOf(t);
  const others = tabs.filter((x) => x.id !== id).map((x) => x.id);
  const right = tabs.slice(idx + 1).map((x) => x.id);
  const saved = tabs.filter((x) => !isDirty(x)).map((x) => x.id);

  tabMenuEl.innerHTML = "";
  const item = (label: string, run: (() => void) | null) => {
    const btn = document.createElement("button");
    btn.textContent = label;
    if (run) {
      btn.addEventListener("click", () => {
        closeTabMenu();
        run();
      });
    } else {
      btn.disabled = true;
    }
    tabMenuEl.appendChild(btn);
  };

  item("关闭", () => void closeTab(id));
  item("关闭其他标签", others.length ? () => void closeTabs(others) : null);
  item("关闭右侧标签", right.length ? () => void closeTabs(right) : null);
  item("关闭已保存标签", saved.length ? () => void closeTabs(saved) : null);
  item("关闭全部标签", () => void closeTabs(tabs.map((x) => x.id)));
  if (t.path) {
    tabMenuEl.appendChild(document.createElement("hr"));
    const path = t.path;
    item("复制文件路径", () => void navigator.clipboard.writeText(path).catch(() => {}));
  }

  // 先显示再测量，贴着鼠标定位并防止超出窗口
  tabMenuEl.style.left = "0px";
  tabMenuEl.style.top = "0px";
  tabMenuEl.hidden = false;
  const r = tabMenuEl.getBoundingClientRect();
  tabMenuEl.style.left = Math.max(0, Math.min(e.clientX, window.innerWidth - r.width - 4)) + "px";
  tabMenuEl.style.top = Math.max(0, Math.min(e.clientY, window.innerHeight - r.height - 4)) + "px";
}

document.addEventListener("mousedown", (e) => {
  if (!tabMenuEl.hidden && !tabMenuEl.contains(e.target as Node)) closeTabMenu();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !tabMenuEl.hidden) closeTabMenu();
});
window.addEventListener("blur", closeTabMenu);

// ---------- 文件操作 ----------
async function openFile() {
  const selected = await open({
    multiple: false,
    filters: [{ name: "Markdown", extensions: ["md", "markdown", "mdown", "txt"] }, { name: "所有文件", extensions: ["*"] }],
  });
  if (typeof selected === "string") {
    await loadPath(selected);
  }
}

async function loadPath(path: string) {
  // 已打开则切换到对应标签，不重复打开
  const existing = tabs.find((t) => t.path && pathKey(t.path) === pathKey(path));
  if (existing) {
    switchTo(existing.id);
    pushRecent(path);
    return;
  }
  try {
    const content = await invoke<string>("read_file", { path });
    newTab(path, content);
    pushRecent(path);
  } catch (e) {
    removeRecent(path); // 文件已不存在/打不开，从历史移除
    await message(String(e), { title: "打开失败", kind: "error" });
  }
}

async function saveFile() {
  const t = activeTab();
  if (!t || appEl.classList.contains("diff-reading")) return;
  if (!t.path) return saveFileAs();
  await writeTo(t);
}

async function saveFileAs() {
  const t = activeTab();
  if (!t || appEl.classList.contains("diff-reading")) return;
  const path = await save({
    defaultPath: t.path ?? "未命名.md",
    filters: isSource(t.path) ? [{ name: "所有文件", extensions: ["*"] }]
      : [{ name: "Markdown", extensions: ["md", "markdown"] }, { name: "所有文件", extensions: ["*"] }],
  });
  if (!path || !tabs.includes(t)) return;
  if (tabs.some(other => other !== t && other.path && pathKey(other.path) === pathKey(path))) {
    await message("目标文件已在另一个标签中打开，请选择其他路径。", { title: "另存为", kind: "warning" });
    return;
  }
  await writeTo(t, path);
}

async function writeTo(t: Tab, destination?: string) {
  while (t.saving) await t.saving;
  const path = destination ?? t.path;
  if (!path || !tabs.includes(t)) return;
  t.saving = writeTab(t, path);
  try {
    await t.saving;
  } finally {
    t.saving = undefined;
    void checkExternalChanges(t);
  }
}

async function writeTab(t: Tab, path: string) {
  const doc = docOf(t);
  // CodeMirror 使用 LF。保存项目文件时沿用磁盘上的换行风格。
  const newline = t.lastSaved.match(/\r\n|\r|\n/)?.[0] ?? "\n";
  const content = doc === eol(t.lastSaved) ? t.lastSaved : doc.replace(/\n/g, newline);
  try {
    await invoke("write_file", { path, content });
    const renamed = path !== t.path;
    t.path = path;
    t.lastSaved = content;
    if (renamed) {
      if (activeId === t.id) syncActive();
      const { minimap, language } = fileExtensions(path);
      t.state = t.state.update({ effects: [
        minimapCompartment.reconfigure(minimap), languageCompartment.reconfigure(language),
      ] }).state;
      if (activeId === t.id) activate(t.id);
    }
    pushRecent(path);
    renderTabs();
    updateTitle();
    saveSession();
  } catch (e) {
    await message(String(e), { title: "保存失败", kind: "error" });
  }
}

// ---------- 图片插入（粘贴 / 拖入）----------
const IMG_MIME_EXT: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/gif": "gif",
  "image/webp": "webp",
  "image/bmp": "bmp",
  "image/svg+xml": "svg",
};
const IMG_EXT_RE = /\.(png|jpe?g|gif|webp|bmp|svg)$/i;
let imgSeq = 0;

/** 在光标处插入文本，并把光标移到插入内容之后。 */
function insertAtCursor(text: string) {
  const { from, to } = editor.state.selection.main;
  editor.dispatch({
    changes: { from, to, insert: text },
    selection: { anchor: from + text.length },
  });
  editor.focus();
}

function baseNameOf(p: string): string {
  const i = Math.max(p.lastIndexOf("/"), p.lastIndexOf("\\"));
  return i >= 0 ? p.slice(i + 1) : p;
}

/**
 * 把粘贴的图片字节落到文档同级 assets/ 并插入相对引用。
 * 文档尚未保存（无路径）时退回内联 base64，保证仍能显示。
 */
async function insertPastedImage(bytes: Uint8Array, mime: string) {
  if (isSource(activeTab()?.path)) return;
  // 未保存文档没有同级目录可放 assets/——先让用户保存，避免退回臃肿的内联 base64
  if (!activeTab()?.path) {
    await message("粘贴图片前请先保存文档：图片会存到文档同级 assets/ 目录。", {
      title: "请先保存文档",
      kind: "info",
    });
    await saveFileAs();
  }
  const path = activeTab()?.path;
  if (!path) return; // 用户取消保存，放弃插入（不再吐 base64）
  const dir = dirOf(path);
  const sep = dir.includes("\\") ? "\\" : "/";
  const ext = IMG_MIME_EXT[mime] ?? "png";
  const name = `image-${Date.now()}-${++imgSeq}.${ext}`;
  try {
    await invoke("write_bytes", { path: `${dir}${sep}assets${sep}${name}`, bytes: Array.from(bytes) });
    insertAtCursor(`![](assets/${name})`);
  } catch (e) {
    await message(String(e), { title: "图片保存失败", kind: "error" });
  }
}

/** 把拖入的图片文件复制到文档同级 assets/ 并插入相对引用；无文档路径则引用原始绝对路径。 */
async function insertDroppedImage(srcPath: string) {
  if (isSource(activeTab()?.path)) return;
  const t = activeTab();
  const name = baseNameOf(srcPath);
  if (!t) return;
  if (t?.path) {
    const dir = dirOf(t.path);
    const sep = dir.includes("\\") ? "\\" : "/";
    try {
      await invoke("copy_file", { src: srcPath, dest: `${dir}${sep}assets${sep}${name}` });
      insertAtCursor(`![](assets/${name})`);
    } catch (e) {
      await message(String(e), { title: "图片导入失败", kind: "error" });
    }
  } else {
    insertAtCursor(`![](${srcPath.replace(/\\/g, "/")})`);
  }
}

// 粘贴图片：拦截剪贴板里的图片，落盘并插入引用
editor.dom.addEventListener("paste", (e) => {
  const items = e.clipboardData?.items;
  if (!items) return;
  for (let i = 0; i < items.length; i++) {
    const it = items[i];
    if (it.kind === "file" && it.type.startsWith("image/")) {
      const file = it.getAsFile();
      if (!file) continue;
      e.preventDefault();
      void (async () => {
        await insertPastedImage(new Uint8Array(await file.arrayBuffer()), file.type);
      })();
      return;
    }
  }
});

// ---------- 视图模式 ----------
type ViewMode = "editor" | "split" | "preview";
const MODE_KEY = "dotdown.mode";

function setMode(mode: ViewMode) {
  appEl.classList.remove("mode-editor", "mode-split", "mode-preview");
  appEl.classList.add(`mode-${mode}`);
  document
    .querySelectorAll(".view-modes [data-mode]")
    .forEach((b) => {
      const selected = (b as HTMLElement).dataset.mode === mode;
      b.classList.toggle("active", selected);
      b.setAttribute("aria-pressed", String(selected));
    });
  try {
    localStorage.setItem(MODE_KEY, mode);
  } catch {
    /* ignore */
  }
  forceRepaint();
  // 切换视图会改变搜索目标（编辑器/预览），重跑当前查询
  if (!searchBar.hidden) runSearch();
}

// ---------- 分栏宽度可拖动调整 ----------
// 分栏模式下拖动中线，按比例分配编辑器/预览宽度。比例存 localStorage，重启沿用。
const SPLIT_KEY = "dotdown.split";
const dividerEl = document.querySelector(".divider") as HTMLElement;
const panesEl = document.querySelector(".panes") as HTMLElement;

/** 应用编辑器占比 f（0~1，夹在 0.15~0.85）：设 --ed / --pv 两个 flex-grow 变量。 */
function applySplit(f: number) {
  const ed = Math.min(0.85, Math.max(0.15, f));
  panesEl.style.setProperty("--ed", String(ed));
  panesEl.style.setProperty("--pv", String(1 - ed));
}

function readSplit(): number {
  try {
    const v = parseFloat(localStorage.getItem(SPLIT_KEY) ?? "");
    if (Number.isFinite(v)) return v;
  } catch {
    /* ignore */
  }
  return 0.5;
}

dividerEl.addEventListener("mousedown", (e) => {
  if (!appEl.classList.contains("mode-split")) return; // 仅分栏模式可拖
  e.preventDefault();
  const editorRect = (document.querySelector(".pane-editor") as HTMLElement).getBoundingClientRect();
  const previewRect = (document.querySelector(".pane-preview") as HTMLElement).getBoundingClientRect();
  // 拖动区间：编辑器左缘 → 预览右缘（两端固定，仅中线移动）
  const left = editorRect.left;
  const span = previewRect.right - left;
  if (span <= 0) return;
  dividerEl.classList.add("dragging");
  document.body.classList.add("is-resizing");

  const onMove = (ev: MouseEvent) => applySplit((ev.clientX - left) / span);
  const onUp = () => {
    window.removeEventListener("mousemove", onMove);
    window.removeEventListener("mouseup", onUp);
    dividerEl.classList.remove("dragging");
    document.body.classList.remove("is-resizing");
    try {
      localStorage.setItem(SPLIT_KEY, panesEl.style.getPropertyValue("--ed") || "0.5");
    } catch {
      /* ignore */
    }
    forceRepaint(); // WebView2 偶发不重绘：拖动后强制刷一次预览
  };
  window.addEventListener("mousemove", onMove);
  window.addEventListener("mouseup", onUp);
});

// 双击中线：恢复 50/50
dividerEl.addEventListener("dblclick", () => {
  applySplit(0.5);
  try {
    localStorage.setItem(SPLIT_KEY, "0.5");
  } catch {
    /* ignore */
  }
  forceRepaint();
});

// ---------- 大纲侧栏 ----------
const outlineEl = document.getElementById("outline") as HTMLElement;
const OUTLINE_KEY = "dotdown.outline";

/** 从已渲染的预览中提取标题，生成可点击跳转的大纲。 */
function buildOutline() {
  const heads = previewEl.querySelectorAll<HTMLElement>("h1,h2,h3,h4,h5,h6");
  outlineEl.innerHTML = "";
  if (heads.length === 0) {
    const empty = document.createElement("div");
    empty.className = "outline-empty";
    empty.textContent = "（无标题）";
    outlineEl.appendChild(empty);
    return;
  }
  heads.forEach((h, i) => {
    h.id = `mdh-${i}`;
    const level = Number(h.tagName[1]);
    const item = document.createElement("button");
    item.className = "outline-item";
    item.textContent = h.textContent ?? "";
    item.title = item.textContent;
    item.style.paddingLeft = `${12 + (level - 1) * 14}px`;
    item.addEventListener("click", () => {
      // 两侧各自精确定位，暂停同步防互拽（覆盖平滑滚动时长）
      suspendScrollSync(700);
      h.scrollIntoView({ behavior: "smooth", block: "start" });
      const line = Number(h.dataset.line);
      if (Number.isFinite(line)) {
        const doc = editor.state.doc;
        const pos = doc.line(Math.min(doc.lines, line + 1)).from;
        editor.dispatch({
          selection: { anchor: pos },
          effects: EditorView.scrollIntoView(pos, { y: "start" }),
        });
      }
    });
    outlineEl.appendChild(item);
  });
}

function setOutline(open: boolean) {
  appEl.classList.toggle("outline-open", open);
  document.getElementById("btn-outline")!.setAttribute("aria-pressed", String(open));
  try {
    localStorage.setItem(OUTLINE_KEY, open ? "1" : "0");
  } catch {
    /* ignore */
  }
  forceRepaint();
}

function toggleOutline() {
  if (appEl.classList.contains("diff-reading")) return;
  setOutline(!appEl.classList.contains("outline-open"));
}

// ---------- 搜索（编辑器 + 预览统一搜索条）----------
// 预览模式搜渲染后的 DOM（高亮 mark 并逐个跳转）；编辑/分栏模式驱动 CodeMirror
// 的 search 扩展（高亮全部匹配，findNext/findPrevious 跳转）。
const searchBar = document.getElementById("search-bar") as HTMLElement;
const searchInput = document.getElementById("search-input") as HTMLInputElement;
const searchCount = document.getElementById("search-count") as HTMLElement;
const replaceRow = document.getElementById("replace-row") as HTMLElement;
const replaceInput = document.getElementById("replace-input") as HTMLInputElement;
const replaceToggle = document.getElementById("search-toggle-replace") as HTMLButtonElement;

let previewHits: HTMLElement[] = [];
let previewIdx = -1;

/** 当前搜索目标：预览模式搜预览，否则（编辑/分栏）搜编辑器。 */
function searchTarget(): "editor" | "preview" {
  if (isSource(activeTab()?.path)) return "editor";
  return appEl.classList.contains("mode-preview") ? "preview" : "editor";
}

/** 当前查询：附带替换串，供 replaceNext/replaceAll 使用。 */
function searchQuery(): SearchQuery {
  return new SearchQuery({ search: searchInput.value, replace: replaceInput.value });
}

/** 展开/收起替换行；替换仅对编辑器有效，预览模式下隐藏整块。 */
function setReplaceOpen(open: boolean) {
  replaceRow.hidden = !open;
  replaceToggle.textContent = open ? "▾" : "▸";
  replaceToggle.classList.toggle("open", open);
}

/** 预览模式无法替换：隐藏替换切换与替换行。 */
function updateReplaceAvailability() {
  const preview = searchTarget() === "preview";
  replaceToggle.hidden = preview;
  if (preview) setReplaceOpen(false);
}

function openSearch(withReplace = false) {
  if (!activeTab() || appEl.classList.contains("diff-reading")) return;
  searchBar.hidden = false;
  updateReplaceAvailability();
  if (withReplace && searchTarget() === "editor") setReplaceOpen(true);
  searchInput.focus();
  searchInput.select();
  runSearch();
}

function closeSearch() {
  searchBar.hidden = true;
  clearPreviewHighlights();
  editor.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "" })) });
  editor.focus();
}

/** 输入变化时执行：按当前目标分派到编辑器或预览。 */
function runSearch() {
  if (searchBar.hidden) return;
  updateReplaceAvailability();
  const q = searchInput.value;
  if (searchTarget() === "preview") {
    editor.dispatch({ effects: setSearchQuery.of(new SearchQuery({ search: "" })) });
    highlightPreview(q);
  } else {
    clearPreviewHighlights();
    editor.dispatch({ effects: setSearchQuery.of(searchQuery()) });
    if (q) findNext(editor);
    updateCount();
  }
}

/** 替换当前匹配（仅编辑器）。 */
function replaceOne() {
  if (searchTarget() !== "editor" || !searchInput.value) return;
  editor.dispatch({ effects: setSearchQuery.of(searchQuery()) });
  replaceNext(editor);
  updateCount();
}

/** 替换全部匹配（仅编辑器）。 */
function replaceAllMatches() {
  if (searchTarget() !== "editor" || !searchInput.value) return;
  editor.dispatch({ effects: setSearchQuery.of(searchQuery()) });
  replaceAll(editor);
  updateCount();
}

function searchNext() {
  if (searchTarget() === "preview") {
    if (!previewHits.length) return;
    previewIdx = (previewIdx + 1) % previewHits.length;
    setCurrentHit();
    updateCount();
  } else {
    findNext(editor);
  }
}

function searchPrev() {
  if (searchTarget() === "preview") {
    if (!previewHits.length) return;
    previewIdx = (previewIdx - 1 + previewHits.length) % previewHits.length;
    setCurrentHit();
    updateCount();
  } else {
    findPrevious(editor);
  }
}

// ----- 预览（DOM）搜索 -----
/** 还原所有 <mark> 高亮：用其文本节点替换，并合并相邻文本节点。 */
function clearPreviewHighlights() {
  previewEl.querySelectorAll("mark.search-hit").forEach((m) => {
    const parent = m.parentNode;
    if (!parent) return;
    parent.replaceChild(document.createTextNode(m.textContent ?? ""), m);
    parent.normalize();
  });
  previewHits = [];
  previewIdx = -1;
}

/** 在预览 DOM 中大小写不敏感地高亮所有匹配，定位到第一个。 */
function highlightPreview(query: string) {
  clearPreviewHighlights();
  if (!query) {
    updateCount();
    return;
  }
  const needle = query.toLowerCase();
  const targets: Text[] = [];
  const walker = document.createTreeWalker(previewEl, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const v = node.nodeValue;
      if (!v) return NodeFilter.FILTER_REJECT;
      const tag = node.parentElement?.tagName;
      if (tag === "SCRIPT" || tag === "STYLE") return NodeFilter.FILTER_REJECT;
      return v.toLowerCase().includes(needle)
        ? NodeFilter.FILTER_ACCEPT
        : NodeFilter.FILTER_REJECT;
    },
  });
  let n: Node | null;
  while ((n = walker.nextNode())) targets.push(n as Text);

  for (const node of targets) {
    const text = node.nodeValue ?? "";
    const lower = text.toLowerCase();
    const frag = document.createDocumentFragment();
    let i = 0;
    let pos = lower.indexOf(needle, i);
    while (pos !== -1) {
      if (pos > i) frag.appendChild(document.createTextNode(text.slice(i, pos)));
      const mark = document.createElement("mark");
      mark.className = "search-hit";
      mark.textContent = text.slice(pos, pos + query.length);
      frag.appendChild(mark);
      previewHits.push(mark);
      i = pos + query.length;
      pos = lower.indexOf(needle, i);
    }
    if (i < text.length) frag.appendChild(document.createTextNode(text.slice(i)));
    node.parentNode?.replaceChild(frag, node);
  }

  previewIdx = previewHits.length ? 0 : -1;
  setCurrentHit();
  updateCount();
}

function setCurrentHit() {
  previewHits.forEach((m, i) => m.classList.toggle("search-hit-current", i === previewIdx));
  if (previewIdx >= 0)
    previewHits[previewIdx].scrollIntoView({ behavior: "smooth", block: "center" });
}

/** 更新匹配计数：预览显示「当前/总数」，编辑器显示总数。 */
function updateCount() {
  const q = searchInput.value;
  if (searchTarget() === "preview") {
    searchCount.textContent = previewHits.length
      ? `${previewIdx + 1}/${previewHits.length}`
      : q
        ? "无结果"
        : "";
    return;
  }
  if (!q) {
    searchCount.textContent = "";
    return;
  }
  const sq = new SearchQuery({ search: q });
  let count = 0;
  if (sq.valid) {
    const cursor = sq.getCursor(editor.state.doc);
    while (!cursor.next().done) count++;
  }
  searchCount.textContent = count ? `${count} 处` : "无结果";
}

// ---------- 字数统计（状态栏）----------
const statusWordsEl = document.getElementById("status-words") as HTMLElement;

/** 统计字数：CJK 字符按字计，连续的字母/数字串算一个词。 */
function countWords(text: string): number {
  const cjk = (text.match(/[㐀-鿿぀-ヿ가-힯]/g) ?? []).length;
  const words = (text.match(/[A-Za-z0-9À-ɏ]+/g) ?? []).length;
  return cjk + words;
}

/** 刷新底部状态栏：字数 / 字符 / 行；有选区时额外显示已选字数。 */
function updateWordCount() {
  const doc = editor.state.doc;
  const text = doc.toString();
  const chars = text.replace(/\r?\n/g, "").length;
  let s = `字数 ${countWords(text)} · 字符 ${chars} · 行 ${doc.lines}`;
  const sel = editor.state.selection.main;
  if (!sel.empty) {
    const picked = editor.state.sliceDoc(sel.from, sel.to);
    s += ` · 已选 ${countWords(picked)} 字`;
  }
  statusWordsEl.textContent = s;
}

// ---------- 导出 HTML（自包含单文件）----------
// 内联一套浅色 markdown 样式（不随应用主题），换台机器/浏览器打开也好看。
const EXPORT_CSS = `
*{box-sizing:border-box}
body{margin:0;background:#fff;color:#24292f;font-family:-apple-system,"Segoe UI","Microsoft YaHei",Roboto,sans-serif;font-size:16px;line-height:1.7}
.markdown-body{max-width:860px;margin:0 auto;padding:40px 24px}
.markdown-body h1,.markdown-body h2{border-bottom:1px solid #e2e4e8;padding-bottom:.3em}
.markdown-body h1,.markdown-body h2,.markdown-body h3,.markdown-body h4{margin-top:1.4em;margin-bottom:.6em;font-weight:600;line-height:1.3}
.markdown-body h1{font-size:1.9em}.markdown-body h2{font-size:1.5em}.markdown-body h3{font-size:1.25em}
.markdown-body p,.markdown-body ul,.markdown-body ol{margin:.6em 0}
.markdown-body a{color:#1a56db;text-decoration:none}.markdown-body a:hover{text-decoration:underline}
.markdown-body code{background:#f3f4f6;padding:.15em .4em;border-radius:4px;font-family:"Cascadia Code",Consolas,monospace;font-size:.88em}
.markdown-body pre{background:#0d1117;color:#e6edf3;padding:14px 16px;border-radius:8px;overflow:auto}
.markdown-body pre code{background:none;padding:0;color:inherit;font-size:.85em}
.markdown-body blockquote{margin:.8em 0;padding:.2em 1em;color:#6b7280;border-left:4px solid #e2e4e8;background:#f6f7f9}
.markdown-body table{border-collapse:collapse;margin:.8em 0}
.markdown-body th,.markdown-body td{border:1px solid #e2e4e8;padding:6px 13px}
.markdown-body th{background:#f6f7f9}
.markdown-body img{max-width:100%;border-radius:6px}
.markdown-body hr{border:none;border-top:1px solid #e2e4e8;margin:1.5em 0}
.markdown-body ul.contains-task-list{list-style:none;padding-left:1.2em}
.markdown-body .task-list-item-checkbox{margin-right:.5em}
.hljs-comment,.hljs-quote{color:#8b949e}
.hljs-keyword,.hljs-selector-tag{color:#ff7b72}
.hljs-string,.hljs-attr{color:#a5d6ff}
.hljs-number,.hljs-literal{color:#79c0ff}
.hljs-title,.hljs-section{color:#d2a8ff}
.hljs-built_in,.hljs-type{color:#ffa657}
.markdown-body .mermaid{margin:1em 0;text-align:center}
.markdown-body .mermaid svg{max-width:100%;height:auto}
.markdown-body .katex-display{margin:1em 0;overflow-x:auto;overflow-y:hidden}
`;

// KaTeX 样式（导出文件用，含数学公式时引入；CDN 版以保持导出文件小巧）。
const KATEX_CDN_CSS =
  '<link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/katex@0.16.11/dist/katex.min.css">';

/** 把导出 HTML 里的 <pre class="mermaid">代码</pre> 替换为内联 SVG（自包含、无需 JS）。 */
async function inlineMermaidForExport(html: string): Promise<string> {
  if (!html.includes('class="mermaid"')) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  const nodes = Array.from(doc.querySelectorAll<HTMLElement>("pre.mermaid"));
  ensureMermaidTheme(false); // 导出文件配浅色样式，图表也用浅色主题
  for (let i = 0; i < nodes.length; i++) {
    const code = nodes[i].textContent ?? "";
    try {
      const { svg } = await mermaid.render(`mmd-exp-${i}`, code);
      const wrap = doc.createElement("div");
      wrap.className = "mermaid";
      wrap.innerHTML = svg;
      nodes[i].replaceWith(wrap);
    } catch {
      /* 渲染失败则保留原始代码块 */
    }
  }
  ensureMermaidTheme(); // 还原预览所用主题
  return doc.body.innerHTML;
}

/** 导出时渲染文档正文，保留原始图片路径。 */
function renderExportBody(source: string): string {
  exportRender = true;
  try {
    return md.render(source);
  } finally {
    exportRender = false;
  }
}

/** 渲染当前文档为自包含 HTML 文档字符串（图片保留原始路径）。 */
async function buildExportHtml(title: string): Promise<string> {
  const body = await inlineMermaidForExport(renderExportBody(editor.state.doc.toString()));
  const mathCss = body.includes('class="katex') ? KATEX_CDN_CSS : "";
  const safeTitle = md.utils.escapeHtml(title);
  return `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${safeTitle}</title>
${mathCss}
<style>${EXPORT_CSS}</style>
</head>
<body>
<article class="markdown-body">
${body}</article>
</body>
</html>
`;
}

async function exportHtml() {
  if (isSource(activeTab()?.path)) return;
  const t = activeTab();
  const stem = t && t.path ? nameOf(t).replace(/\.[^.]+$/, "") : "未命名";
  const path = await save({
    defaultPath: t?.path ? `${dirOf(t.path)}${t.path.includes("\\") ? "\\" : "/"}${stem}.html` : `${stem}.html`,
    filters: [{ name: "HTML", extensions: ["html", "htm"] }],
  });
  if (!path) return;
  try {
    await invoke("write_file", { path, content: await buildExportHtml(stem) });
  } catch (e) {
    await message(String(e), { title: "导出 HTML 失败", kind: "error" });
  }
}

async function exportDocx() {
  const tab = activeTab();
  if (!tab || isSource(tab.path)) return;
  const source = docOf(tab);
  const sourcePath = tab.path;
  const name = nameOf(tab);
  const stem = name.replace(/\.[^.]+$/, "") || "未命名";
  try {
    const path = await save({
      defaultPath: sourcePath ? `${sourcePath.slice(0, -name.length)}${stem}.docx` : `${stem}.docx`,
      filters: [{ name: "Word 文档", extensions: ["docx"] }],
    });
    if (!path) return;
    const { buildDocx } = await import("./docx-export");
    const buffer = await buildDocx(renderExportBody(source), stem, (src) =>
      src && !isExternalSrc(src) ? resolveLocalImage(src, sourcePath) : src);
    await invoke("write_bytes", { path, bytes: Array.from(new Uint8Array(buffer)) });
  } catch (e) {
    await message(String(e), { title: "导出 DOCX 失败", kind: "error" });
  }
}

// ---------- 关于 / 帮助 弹窗 ----------
const aboutOverlay = document.getElementById("about-overlay") as HTMLElement;

function openAbout() {
  aboutOverlay.hidden = false;
  document.getElementById("about-close")!.focus();
}

function closeAbout() {
  aboutOverlay.hidden = true;
  fileActionsBtn.focus();
}

// ---------- 设置弹窗（汇集主题 / 字号 / 换行 / 大纲）----------
const settingsOverlay = document.getElementById("settings-overlay") as HTMLElement;
const setEditorFont = document.getElementById("set-editor-font") as HTMLInputElement;
const setEditorFontVal = document.getElementById("set-editor-font-val") as HTMLElement;
const setPreviewFont = document.getElementById("set-preview-font") as HTMLInputElement;
const setPreviewFontVal = document.getElementById("set-preview-font-val") as HTMLElement;
const setWrap = document.getElementById("set-wrap") as HTMLInputElement;
const setOutlineChk = document.getElementById("set-outline") as HTMLInputElement;

/** 用当前生效值回填弹窗控件。 */
function syncSettingsUI() {
  const themeRadio = document.querySelector<HTMLInputElement>(
    `input[name="set-theme"][value="${themeMode}"]`,
  );
  if (themeRadio) themeRadio.checked = true;
  setEditorFont.value = String(editorFont);
  setEditorFontVal.textContent = `${editorFont}px`;
  setPreviewFont.value = String(previewFont);
  setPreviewFontVal.textContent = `${previewFont}px`;
  setWrap.checked = editorWrap;
  setOutlineChk.checked = appEl.classList.contains("outline-open");
}

function openSettings() {
  syncSettingsUI();
  settingsOverlay.hidden = false;
  document.getElementById("settings-close")!.focus();
}
function closeSettings() {
  settingsOverlay.hidden = true;
  fileActionsBtn.focus();
}

function saveSetting(key: string, value: string) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* ignore */
  }
}

/** 绑定设置弹窗各控件：改动即时生效并持久化。 */
function bindSettings() {
  document.querySelectorAll<HTMLInputElement>('input[name="set-theme"]').forEach((r) =>
    r.addEventListener("change", () => {
      if (!r.checked) return;
      themeMode = r.value as ThemeMode;
      saveSetting(THEME_KEY, themeMode);
      applyTheme();
    }),
  );
  setEditorFont.addEventListener("input", () => {
    editorFont = parseInt(setEditorFont.value, 10) || DEFAULT_EFONT;
    setEditorFontVal.textContent = `${editorFont}px`;
    saveSetting(EFONT_KEY, String(editorFont));
    applyEditorFont();
  });
  setPreviewFont.addEventListener("input", () => {
    previewFont = parseInt(setPreviewFont.value, 10) || DEFAULT_PFONT;
    setPreviewFontVal.textContent = `${previewFont}px`;
    saveSetting(PFONT_KEY, String(previewFont));
    applyPreviewFont();
  });
  setWrap.addEventListener("change", () => {
    editorWrap = setWrap.checked;
    saveSetting(WRAP_KEY, editorWrap ? "1" : "0");
    applyEditorWrap();
  });
  setOutlineChk.addEventListener("change", () => setOutline(setOutlineChk.checked));
  document.getElementById("settings-reset")!.addEventListener("click", () => {
    themeMode = "system";
    editorFont = DEFAULT_EFONT;
    previewFont = DEFAULT_PFONT;
    editorWrap = DEFAULT_WRAP;
    saveSetting(THEME_KEY, themeMode);
    saveSetting(EFONT_KEY, String(editorFont));
    saveSetting(PFONT_KEY, String(previewFont));
    saveSetting(WRAP_KEY, editorWrap ? "1" : "0");
    applyTheme();
    applyEditorFont();
    applyEditorWrap();
    applyPreviewFont();
    setOutline(true);
    syncSettingsUI();
  });
}

// ---------- 检查并下载更新 ----------
type UpdateProgress = { version: string; source: string; received: number; total: number | null };
type UpdateOutcome =
  | { status: "current" }
  | { status: "downloaded"; version: string }
  | { status: "unavailable"; version: string };

const updateStatus = document.getElementById("update-status")!;
const toolbarUpdate = document.getElementById("toolbar-update") as HTMLButtonElement;
const btnCheckUpdate = document.getElementById("btn-check-update") as HTMLButtonElement;
const installUpdate = document.getElementById("update-install") as HTMLButtonElement;
let readyVersion = "";

function setUpdateStatus(message: string, buttonLabel = "", actionable = false) {
  updateStatus.textContent = message;
  toolbarUpdate.hidden = !buttonLabel;
  toolbarUpdate.textContent = buttonLabel;
  toolbarUpdate.title = message;
  toolbarUpdate.disabled = !actionable;
}

async function checkUpdate(silent = false) {
  if (btnCheckUpdate.disabled || (silent && readyVersion)) return;
  btnCheckUpdate.disabled = true;
  installUpdate.hidden = true;
  readyVersion = "";
  let foundUpdate = false;
  let checking = true;
  setUpdateStatus("正在检查更新…");
  const onProgress = new Channel<UpdateProgress>(({ version, source, received, total }) => {
    if (!checking) return;
    foundUpdate = true;
    const amount = total ? Math.floor(100 * received / total) + "%" : (received / 1048576).toFixed(1) + " MiB";
    setUpdateStatus(`正在从 ${source} 下载 ${version} · ${amount}`, `下载更新 ${amount}`);
  });
  try {
    const result = await invoke<UpdateOutcome>("download_update", { onProgress });
    if (result.status === "downloaded") {
      readyVersion = result.version;
      installUpdate.hidden = false;
      setUpdateStatus(`${result.version} 已就绪。点击后保存文档会话并重启，正在运行的终端将结束。`, `更新并重启 ${result.version}`, true);
    } else if (result.status === "unavailable") {
      setUpdateStatus(`发现 ${result.version}，但没有适合此设备的安装包`);
    } else {
      setUpdateStatus("已是最新版本");
    }
  } catch (error) {
    setUpdateStatus(foundUpdate ? "下载失败，可重新检查更新" : "检查更新失败，可重试", foundUpdate ? "重试下载" : "", foundUpdate);
    if (!silent || foundUpdate) console.warn("更新失败", error);
  } finally {
    checking = false;
    btnCheckUpdate.disabled = false;
  }
}

async function installReadyUpdate() {
  if (!readyVersion || btnCheckUpdate.disabled) return;
  installUpdate.disabled = true;
  btnCheckUpdate.disabled = true;
  try {
    if (!saveSession()) {
      await message("无法保存当前会话，请先保存并关闭文档后重试。", { title: "更新失败", kind: "error" });
    } else {
      setUpdateStatus("正在安装更新，Dotdown 即将重启", "正在更新…");
      await invoke("install_update");
      return;
    }
  } catch (error) {
    readyVersion = "";
    installUpdate.hidden = true;
    setUpdateStatus("安装失败，点击重新检查并下载安装包", "重试更新", true);
    await message(String(error), { title: "更新失败", kind: "error" });
  }
  installUpdate.disabled = false;
  btnCheckUpdate.disabled = false;
}

toolbarUpdate.addEventListener("click", () => void (readyVersion ? installReadyUpdate() : checkUpdate()));
installUpdate.addEventListener("click", () => void installReadyUpdate());

// ---------- 导出 PDF ----------
let titleBeforePrint = "";
let exportingPdf = false;

window.addEventListener("afterprint", () => {
  if (titleBeforePrint) {
    document.title = titleBeforePrint;
    titleBeforePrint = "";
  }
});

async function exportPdf() {
  const t = activeTab();
  if (!t || isSource(t.path) || exportingPdf) return;
  const name = nameOf(t);
  const title = t.path ? name.replace(/\.[^.]+$/, "") || name : "Dotdown";
  const directSave = /\bWindows\b/.test(navigator.userAgent);
  const previousTitle = document.title;
  let restorePreview = false;
  exportingPdf = true;
  try {
    const path = directSave ? await save({
      defaultPath: `${t.path ? t.path.slice(0, -name.length) : ""}${title}.pdf`,
      filters: [{ name: "PDF", extensions: ["pdf"] }],
    }) : null;
    if (directSave && !path) return;

    // 打印使用浅色背景。重绘深色图表，并等待尚在渲染的图表。
    const diagrams = previewEl.querySelectorAll("pre.mermaid");
    restorePreview = diagrams.length > 0 && (isDark() ||
      Array.from(diagrams).some((diagram) => !diagram.hasAttribute("data-done")));
    if (restorePreview) {
      previewEl.innerHTML = DOMPurify.sanitize(md.render(editor.state.doc.toString()));
      lineAnchorsCache = null;
      await runMermaid(false);
    }
    if (t !== activeTab()) throw new Error("当前文档已切换，请重新导出");

    document.title = title;
    if (path) {
      await invoke("export_pdf", { path, title });
    } else {
      titleBeforePrint = previousTitle;
      await window.print();
    }
  } catch (error) {
    document.title = previousTitle;
    titleBeforePrint = "";
    await message(String(error), { title: "导出 PDF 失败", kind: "error" });
  } finally {
    if (directSave) document.title = previousTitle;
    if (restorePreview) renderPreview();
    exportingPdf = false;
  }
}

// ---------- 滚动同步（行映射，双向）----------
// 预览块级元素带 data-line（源码起始行），按「编辑器视口顶行 ↔ 锚点位置」在相邻
// 锚点间线性插值，两个方向共用同一套映射；无锚点时回退比例同步。

// 锚点缓存：只缓存元素引用（位置随图片/图表加载会变，滚动时实时测量），
// 预览重建后置空、下次滚动懒重建。
let lineAnchorsCache: { line: number; el: HTMLElement }[] | null = null;

function lineAnchors(): { line: number; el: HTMLElement }[] {
  if (!lineAnchorsCache) {
    lineAnchorsCache = Array.from(previewEl.querySelectorAll<HTMLElement>("[data-line]"))
      .map((el) => ({ line: Number(el.dataset.line), el }))
      .filter((a) => Number.isFinite(a.line));
  }
  return lineAnchorsCache;
}

/** 锚点元素在预览滚动内容中的纵向偏移。 */
function anchorTop(el: HTMLElement): number {
  return el.getBoundingClientRect().top - previewPane.getBoundingClientRect().top + previewPane.scrollTop;
}

/** 编辑器视口顶部对应的源码行（0 基，含块内小数偏移）。 */
function editorTopLine(): number {
  const doc = editor.state.doc;
  const y = Math.max(0, editor.scrollDOM.scrollTop - editor.documentPadding.top);
  const block = editor.lineBlockAtHeight(y);
  const start = doc.lineAt(block.from).number - 1;
  const count = doc.lineAt(block.to).number - doc.lineAt(block.from).number + 1;
  const frac = block.height > 0 ? Math.min(1, Math.max(0, (y - block.top) / block.height)) : 0;
  return start + frac * count;
}

/** 把编辑器滚动到虚拟行（0 基，含小数）。 */
function scrollEditorToLine(vline: number) {
  const doc = editor.state.doc;
  const n = Math.min(doc.lines, Math.max(1, Math.floor(vline) + 1));
  const block = editor.lineBlockAt(doc.line(n).from);
  editor.scrollDOM.scrollTop = editor.documentPadding.top + block.top + (vline - Math.floor(vline)) * block.height;
}

// 防回环：程序化 scrollTop 也会触发对侧 scroll 事件。谁先滚谁是 owner，
// 对侧事件在 owner 存续期（120ms 内无新事件则释放）一律忽略。
let scrollOwner: "editor" | "preview" | "lock" | null = null;
let scrollOwnerTimer = 0;

function claimScroll(who: "editor" | "preview"): boolean {
  if (scrollOwner && scrollOwner !== who) return false;
  scrollOwner = who;
  clearTimeout(scrollOwnerTimer);
  scrollOwnerTimer = window.setTimeout(() => (scrollOwner = null), 120);
  return true;
}

/** 暂停双向同步一段时间（大纲跳转等两侧各自定位的场景，防互拽）。 */
function suspendScrollSync(ms: number) {
  scrollOwner = "lock";
  clearTimeout(scrollOwnerTimer);
  scrollOwnerTimer = window.setTimeout(() => (scrollOwner = null), ms);
}

function syncPreviewFromEditor() {
  const se = editor.scrollDOM;
  const edMax = se.scrollHeight - se.clientHeight;
  const pvMax = previewPane.scrollHeight - previewPane.clientHeight;
  if (edMax <= 0 || pvMax <= 0) return;
  // 两端强制对齐，避免插值误差让顶/底差半屏
  if (se.scrollTop <= 1) return void (previewPane.scrollTop = 0);
  if (se.scrollTop >= edMax - 1) return void (previewPane.scrollTop = pvMax);
  const anchors = lineAnchors();
  if (!anchors.length) return void (previewPane.scrollTop = (se.scrollTop / edMax) * pvMax);

  const vline = editorTopLine();
  // 二分找最后一个 line <= vline 的锚点（line 随文档流非降序）
  let lo = 0,
    hi = anchors.length - 1,
    idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].line <= vline) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const prev = idx >= 0 ? anchors[idx] : null;
  const next = idx + 1 < anchors.length ? anchors[idx + 1] : null;
  const prevLine = prev ? prev.line : 0;
  const prevTop = prev ? anchorTop(prev.el) : 0;
  const nextLine = next ? next.line : editor.state.doc.lines;
  const nextTop = next ? anchorTop(next.el) : previewPane.scrollHeight;
  const t = nextLine > prevLine ? (vline - prevLine) / (nextLine - prevLine) : 0;
  previewPane.scrollTop = Math.min(pvMax, Math.max(0, prevTop + t * (nextTop - prevTop)));
}

function syncEditorFromPreview() {
  const se = editor.scrollDOM;
  const edMax = se.scrollHeight - se.clientHeight;
  const pvMax = previewPane.scrollHeight - previewPane.clientHeight;
  if (edMax <= 0 || pvMax <= 0) return;
  const sTop = previewPane.scrollTop;
  if (sTop <= 1) return void (se.scrollTop = 0);
  if (sTop >= pvMax - 1) return void (se.scrollTop = edMax);
  const anchors = lineAnchors();
  if (!anchors.length) return void (se.scrollTop = (sTop / pvMax) * edMax);

  // 二分找视口顶部之上最近的锚点（元素随文档流位置非降序，直接比视口坐标）
  const paneTop = previewPane.getBoundingClientRect().top;
  let lo = 0,
    hi = anchors.length - 1,
    idx = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (anchors[mid].el.getBoundingClientRect().top - paneTop <= 0.5) {
      idx = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  const prev = idx >= 0 ? anchors[idx] : null;
  const next = idx + 1 < anchors.length ? anchors[idx + 1] : null;
  const prevLine = prev ? prev.line : 0;
  const prevTop = prev ? anchorTop(prev.el) : 0;
  const nextLine = next ? next.line : editor.state.doc.lines;
  const nextTop = next ? anchorTop(next.el) : previewPane.scrollHeight;
  const t = nextTop > prevTop ? (sTop - prevTop) / (nextTop - prevTop) : 0;
  scrollEditorToLine(prevLine + t * (nextLine - prevLine));
}

editor.scrollDOM.addEventListener("scroll", () => {
  if (!appEl.classList.contains("mode-split")) return; // 单栏时对侧隐藏，测量无效
  if (!claimScroll("editor")) return;
  syncPreviewFromEditor();
});

previewPane.addEventListener("scroll", () => {
  if (!appEl.classList.contains("mode-split")) return;
  if (!claimScroll("preview")) return;
  syncEditorFromPreview();
});

// ---------- 会话持久化（重启恢复）----------
// 存于 WebView 的 localStorage（Tauri 数据目录持久化）。干净的已存盘文件只记录
// 路径、重启时从磁盘重载（能反映外部改动）；有未保存改动或未命名的标签则连内容
// 一起保存，避免丢失。
const SESSION_KEY = "dotdown.session";

interface PersistedTab {
  path: string | null;
  content: string | null; // null = 干净的已存盘文件，重启时从磁盘重载
}

let saveTimer = 0;

function scheduleSave() {
  clearTimeout(saveTimer);
  saveTimer = window.setTimeout(saveSession, 500);
}

function saveSession() {
  syncActive();
  const data = {
    version: 2,
    activeIndex: Math.max(
      0,
      tabs.findIndex((t) => t.id === activeId),
    ),
    tabs: tabs.map<PersistedTab>((t) => ({
      path: t.path,
      content: t.path && !isDirty(t) ? null : docOf(t),
    })),
  };
  try {
    localStorage.setItem(SESSION_KEY, JSON.stringify(data));
    return true;
  } catch {
    return false;
  }
}

async function restoreSession(): Promise<boolean> {
  let raw: string | null = null;
  try {
    raw = localStorage.getItem(SESSION_KEY);
  } catch {
    return false;
  }
  if (!raw) return false;

  let data: { version?: number; activeIndex?: number; tabs?: PersistedTab[] };
  try {
    data = JSON.parse(raw);
  } catch {
    return false;
  }
  if (!data || !Array.isArray(data.tabs) || data.tabs.length === 0) return false;

  let restoredActive = -1;
  for (const [index, pt] of data.tabs.entries()) {
    if (!pt || (data.version !== 2 && !pt.path && (pt.content === "" || pt.content === LEGACY_WELCOME))) continue;
    const path = typeof pt.path === "string" ? pt.path : null;
    let disk: string | null = null;
    if (path) {
      try {
        disk = await invoke<string>("read_file", { path });
      } catch {
        disk = null;
      }
    }

    let content: string;
    let lastSaved: string;
    if (pt.content == null) {
      // 干净文件：用磁盘最新内容；文件已不存在则跳过该标签
      if (disk == null) continue;
      content = disk;
      lastSaved = disk;
    } else {
      content = pt.content;
      lastSaved = path ? (disk ?? pt.content) : "";
    }
    const tab = createTab(path, content, lastSaved);
    if (index === data.activeIndex) restoredActive = tab.id;
  }

  if (tabs.length === 0) return false;
  activate(restoredActive === -1 ? tabs[0].id : restoredActive);
  saveSession();
  return true;
}

// ---------- 最近打开历史 ----------
// 记录已存盘文件的路径，供「最近」下拉一键重开。仅存路径（不存内容），
// 与会话恢复正交：会话恢复上次的标签，历史是所有近期打开过的文件。
const RECENT_KEY = "dotdown.recent";
const RECENT_MAX = 15;

interface RecentItem {
  path: string;
  name: string;
  ts: number;
}

function loadRecent(): RecentItem[] {
  try {
    const arr = JSON.parse(localStorage.getItem(RECENT_KEY) ?? "[]");
    return Array.isArray(arr) ? arr.filter((x) => x && typeof x.path === "string") : [];
  } catch {
    return [];
  }
}

function saveRecent(items: RecentItem[]) {
  try {
    localStorage.setItem(RECENT_KEY, JSON.stringify(items));
  } catch {
    /* 配额/隐私模式失败时忽略 */
  }
}

/** 记录一次打开/保存：去重置顶、限长。 */
function pushRecent(path: string) {
  const items = loadRecent().filter((x) => x.path !== path);
  items.unshift({ path, name: baseNameOf(path), ts: Date.now() });
  saveRecent(items.slice(0, RECENT_MAX));
}

function removeRecent(path: string) {
  saveRecent(loadRecent().filter((x) => x.path !== path));
}

const recentBtn = document.getElementById("btn-recent") as HTMLButtonElement;
const recentMenu = document.getElementById("recent-menu") as HTMLElement;

function renderRecentMenu() {
  recentMenu.innerHTML = "";
  const items = loadRecent();
  if (items.length === 0) {
    const empty = document.createElement("div");
    empty.className = "recent-empty";
    empty.textContent = "暂无最近打开的文件";
    recentMenu.appendChild(empty);
    return;
  }
  for (const it of items) {
    const row = document.createElement("button");
    row.className = "recent-item";
    row.title = it.path;
    const name = document.createElement("span");
    name.className = "recent-name";
    name.textContent = it.name;
    const path = document.createElement("span");
    path.className = "recent-path";
    path.textContent = it.path;
    row.append(name, path);
    row.addEventListener("click", () => {
      setFileMenuOpen(false);
      void loadPath(it.path);
    });
    recentMenu.appendChild(row);
  }
  const foot = document.createElement("div");
  foot.className = "recent-foot";
  const clear = document.createElement("button");
  clear.textContent = "清空历史";
  clear.addEventListener("click", () => {
    saveRecent([]);
    renderRecentMenu();
  });
  foot.appendChild(clear);
  recentMenu.appendChild(foot);
}

function openRecent() {
  renderRecentMenu();
  recentMenu.hidden = false;
  recentBtn.setAttribute("aria-expanded", "true");
}
function closeRecent() {
  recentMenu.hidden = true;
  recentBtn.setAttribute("aria-expanded", "false");
}

recentBtn.addEventListener("click", () => {
  if (recentMenu.hidden) openRecent();
  else closeRecent();
});

const fileActionsBtn = document.getElementById("btn-file-actions") as HTMLButtonElement;
const fileMenu = document.getElementById("file-menu") as HTMLElement;

function setFileMenuOpen(open: boolean) {
  if (!open) closeRecent();
  fileMenu.hidden = !open;
  fileActionsBtn.setAttribute("aria-expanded", String(open));
}
fileActionsBtn.addEventListener("click", () => setFileMenuOpen(fileMenu.hidden));
fileMenu.addEventListener("click", (event) => {
  const action = (event.target as Element).closest("button");
  if (action && action !== recentBtn && !recentMenu.contains(action)) {
    setFileMenuOpen(false);
    if (document.activeElement === document.body) fileActionsBtn.focus();
  }
});

// 点击菜单外、或按 Esc 关闭下拉菜单。
document.addEventListener("click", (e) => {
  const target = e.target as Node;
  if (!fileMenu.hidden && !fileMenu.contains(target) && !fileActionsBtn.contains(target))
    setFileMenuOpen(false);
});
document.addEventListener("keydown", (e) => {
  if (e.key !== "Escape") return;
  if (!recentMenu.hidden) { closeRecent(); recentBtn.focus(); }
  else if (!fileMenu.hidden) { setFileMenuOpen(false); fileActionsBtn.focus(); }
});

// ---------- 事件绑定 ----------
document.getElementById("btn-new")!.addEventListener("click", () => newTab());
document.getElementById("empty-new")!.addEventListener("click", () => newTab());
document.getElementById("empty-open")!.addEventListener("click", openFile);
document.getElementById("btn-open")!.addEventListener("click", openFile);
document.getElementById("btn-save")!.addEventListener("click", saveFile);
document.getElementById("btn-saveas")!.addEventListener("click", saveFileAs);
document.getElementById("btn-pdf")!.addEventListener("click", () => void exportPdf());
document.getElementById("btn-html")!.addEventListener("click", () => void exportHtml());
const docxBtn = document.getElementById("btn-docx") as HTMLButtonElement;
docxBtn.addEventListener("click", async () => {
  docxBtn.disabled = true;
  try {
    await exportDocx();
  } finally {
    docxBtn.disabled = false;
  }
});
document.getElementById("btn-search")!.addEventListener("click", () => openSearch());
document.getElementById("btn-theme")!.addEventListener("click", cycleTheme);
document.getElementById("btn-outline")!.addEventListener("click", toggleOutline);
document.getElementById("btn-about")!.addEventListener("click", openAbout);
document.getElementById("about-close")!.addEventListener("click", closeAbout);
btnCheckUpdate.addEventListener("click", () => void checkUpdate(false));
aboutOverlay.addEventListener("click", (e) => {
  if (e.target === aboutOverlay) closeAbout();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !aboutOverlay.hidden) closeAbout();
});

// 设置弹窗
document.getElementById("btn-settings")!.addEventListener("click", openSettings);
document.getElementById("settings-close")!.addEventListener("click", closeSettings);
settingsOverlay.addEventListener("click", (e) => {
  if (e.target === settingsOverlay) closeSettings();
});
document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !settingsOverlay.hidden) closeSettings();
});
bindSettings();

// 搜索条事件
document.getElementById("search-next")!.addEventListener("click", searchNext);
document.getElementById("search-prev")!.addEventListener("click", searchPrev);
document.getElementById("search-close")!.addEventListener("click", closeSearch);
document.getElementById("replace-one")!.addEventListener("click", replaceOne);
document.getElementById("replace-all")!.addEventListener("click", replaceAllMatches);
replaceToggle.addEventListener("click", () => setReplaceOpen(replaceRow.hidden));
replaceInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (e.shiftKey) replaceAllMatches();
    else replaceOne();
  } else if (e.key === "Escape") {
    e.preventDefault();
    closeSearch();
  }
});
searchInput.addEventListener("input", runSearch);
searchInput.addEventListener("keydown", (e) => {
  if (e.key === "Enter") {
    e.preventDefault();
    if (e.shiftKey) searchPrev();
    else searchNext();
  } else if (e.key === "Escape") {
    e.preventDefault();
    closeSearch();
  }
});
const documentShortcuts: Record<string, () => void> = {
  n: () => newTab(),
  t: () => newTab(),
  o: openFile,
  w: () => closeTab(activeId),
  "\\": () => document.getElementById("btn-outline")!.click(),
};

document.addEventListener("keydown", (e) => {
  if (e.defaultPrevented || !settingsOverlay.hidden || !aboutOverlay.hidden) return;
  if ((e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey) {
    const action = documentShortcuts[e.key.toLowerCase()];
    if (action) {
      e.preventDefault();
      action();
      return;
    }
  }
  if ((e.ctrlKey || e.metaKey) && (e.key === "f" || e.key === "F")) {
    e.preventDefault();
    openSearch();
  } else if ((e.ctrlKey || e.metaKey) && (e.key === "h" || e.key === "H")) {
    e.preventDefault();
    openSearch(true);
  } else if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key.toLowerCase() === "p") {
    e.preventDefault();
    setFileMenuOpen(false);
    void exportPdf();
  }
});
document
  .querySelectorAll(".view-modes [data-mode]")
  .forEach((b) =>
    b.addEventListener("click", () =>
      setMode((b as HTMLElement).dataset.mode as "editor" | "split" | "preview"),
    ),
  );

// 拖拽到窗口：.md 文件新开标签；图片文件插入当前文档
getCurrentWebview().onDragDropEvent(async (event) => {
  if (event.payload.type !== "drop") return;
  for (const p of event.payload.paths) {
    if (/\.(md|markdown|mdown|txt)$/i.test(p)) await loadPath(p);
    else if (IMG_EXT_RE.test(p)) await insertDroppedImage(p);
  }
});

// 关闭前刷新会话并提醒未保存
window.addEventListener("beforeunload", (e) => {
  saveSession();
  if (tabs.some(isDirty)) e.preventDefault();
});

// ---------- 外部改动检测 ----------
const pendingExternal = new Set<Tab>();
let checkingExternal = false;

/** 用磁盘内容重载某标签：换入新 state 并把 lastSaved 对齐磁盘（变干净）。 */
function reloadTabFromDisk(t: Tab, disk: string) {
  const active = t.id === activeId;
  const selection = (active ? editor.state : t.state).selection.main;
  const scroll = active ? editor.scrollSnapshot() : undefined;
  t.lastSaved = disk;
  const state = makeState(disk, t.path);
  t.state = state.update({ selection: {
    anchor: Math.min(selection.anchor, state.doc.length), head: Math.min(selection.head, state.doc.length),
  } }).state;
  if (active) {
    editor.setState(t.state);
    if (scroll) editor.dispatch({ effects: scroll });
    reconfigureEditor();
    void configureLanguage(t);
    renderPreview();
    updateWordCount();
  }
}

async function checkExternalChanges(tab: Tab) {
  pendingExternal.add(tab);
  if (checkingExternal) return;
  checkingExternal = true;
  try {
    let changed = false;
    for (const t of pendingExternal) {
      pendingExternal.delete(t);
      const { path, lastSaved } = t;
      if (!path || t.saving || !tabs.includes(t)) continue;
      const stillCurrent = () => tabs.includes(t) && t.path === path && t.lastSaved === lastSaved && !t.saving;
      let disk: string;
      try {
        disk = await invoke<string>("read_file", { path });
      } catch {
        continue; // 文件被删/暂时读不到，忽略，不打扰
      }
      if (!stillCurrent() || eol(disk) === eol(lastSaved)) continue;

      if (eol(disk) === eol(docOf(t))) {
        t.lastSaved = disk;
      } else if (!isDirty(t)) {
        reloadTabFromDisk(t, disk); // 干净标签：静默重载
      } else {
        if (!document.hasFocus()) continue; // 切回窗口后再询问
        const reload = await ask(
          `「${nameOf(t)}」在外部被修改了，磁盘内容与你未保存的修改不一致。\n\n重载会放弃你的本地修改。`,
          {
            title: "文件已被外部修改",
            kind: "warning",
            okLabel: "重载（放弃本地）",
            cancelLabel: "保留本地修改",
          },
        );
        if (!stillCurrent()) continue;
        if (reload) reloadTabFromDisk(t, disk);
        else t.lastSaved = disk; // 记下已知磁盘状态，避免每次聚焦重复弹窗
      }
      changed = true;
    }
    if (changed) {
      renderTabs();
      updateTitle();
      saveSession();
    }
  } finally {
    checkingExternal = false;
  }
}

const workspace = setupRepository(loadPath, () => {
  if (getComputedStyle(document.querySelector(".pane-editor")!).display !== "none") editor.focus();
  else tabbarEl.querySelector<HTMLElement>(".tab.active")?.focus();
});

// ---------- 初始化 ----------
async function init() {
  bindWindowControls();
  applyTheme();
  applyPreviewFont(); // 恢复预览字号（编辑器字号/换行已在建 state 时生效）
  applySplit(readSplit()); // 恢复上次的分栏宽度比例
  try {
    // 默认展开大纲；仅当用户上次显式关闭（"0"）才保持收起
    setOutline(localStorage.getItem(OUTLINE_KEY) !== "0");
  } catch {
    setOutline(true);
  }
  try {
    // 默认预览模式；记住上次选择
    const m = localStorage.getItem(MODE_KEY);
    setMode(m === "editor" || m === "split" || m === "preview" ? m : "preview");
  } catch {
    setMode("preview");
  }
  try {
    document.getElementById("about-version")!.textContent = "v" + (await getVersion());
  } catch {
    /* ignore */
  }
  const restored = await restoreSession();
  if (!restored) activate(-1);

  // 文件关联：监听二次实例转发的文件
  void listen<string>("open-file", (e) => {
    if (e.payload) void loadPath(e.payload);
  });
  const reconcile = monitorDirectories(watch => {
    workspace.watchDirectories(watch);
    watchMinimap(editor, watch);
    for (const tab of tabs) {
      if (!tab.path) continue;
      const parent = tab.path.slice(0, Math.max(tab.path.lastIndexOf("/"), tab.path.lastIndexOf("\\")) + 1);
      watch(parent || ".", false, () => void checkExternalChanges(tab));
    }
  });
  void getCurrentWindow().onFocusChanged(({ payload: focused }) => {
    if (focused) reconcile();
  });
  // 本次启动若由双击/右键“用 Dotdown 打开”带入文件，打开它
  try {
    const f = await invoke<string | null>("initial_file");
    if (f) await loadPath(f);
  } catch {
    /* ignore */
  }
  // 长时间打开的工作区也能收到新版本，恢复联网后及时重试。
  void checkUpdate(true);
  window.setInterval(() => void checkUpdate(true), 60 * 60 * 1000);
  window.addEventListener("online", () => void checkUpdate(true));

  // 首屏渲染完成后，让后端抖一下窗口尺寸，逼 WebView2 按当前显示器/DPI 重新铺设画面。
  // 修复在扩展屏上首次打开时右侧内容被裁掉、需手动拖动才正常的问题。
  requestAnimationFrame(() => void invoke("fix_webview_paint").catch(() => {}));
}
void init();
