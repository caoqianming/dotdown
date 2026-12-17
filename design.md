# Dotdown 设计文档

> Markdown 预览/编辑桌面小工具（自用）。本文档记录架构、数据模型与关键设计决策，随功能演进持续更新。

## 1. 目标与范围

- 轻量、启动快的本地 Markdown 编辑/预览工具。
- 核心体验：源码编辑 + 实时预览，多文件并行（多标签页）。
- 平台：Windows 桌面优先（作者本机环境）。

## 2. 技术栈

| 层 | 选型 | 说明 |
| --- | --- | --- |
| 外壳 | Tauri 2.11 | Rust 后端 + 系统 WebView，包体小 |
| 后端 | Rust | 文件读写命令 + 原生对话框插件 |
| 前端 | Vanilla TS + Vite 6 | 自用工具，避免重框架 |
| 编辑器 | CodeMirror 6 | `@codemirror/lang-markdown` 语法高亮 |
| 渲染 | markdown-it | `markdown-it-task-lists` + highlight.js |

选型理由：CodeMirror 提供"真·Markdown 源码"输入输出与可控的编辑体验；markdown-it
渲染稳定、插件生态成熟。相比 Milkdown/Tiptap 等 WYSIWYG 方案，源码+预览分栏更贴合
"预览与编辑"的诉求，实现成本更低。

## 3. 进程与边界

```
┌─────────────────────────── Tauri App ───────────────────────────┐
│  WebView (前端)                     Rust 核心 (后端)              │
│  ┌────────────────────────┐         ┌──────────────────────────┐ │
│  │ index.html / main.ts   │  invoke │ lib.rs                   │ │
│  │  - 标签栏 / 工具栏      │ ──────▶ │  read_file(path)         │ │
│  │  - CodeMirror 编辑器    │ ◀────── │  write_file(path,content)│ │
│  │  - markdown-it 预览     │ events  │ plugin-dialog (open/save)│ │
│  └────────────────────────┘         └──────────────────────────┘ │
└──────────────────────────────────────────────────────────────────┘
```

- 文件读写走自定义 Rust 命令（`read_file`/`write_file`），而非 `plugin-fs`，
  以免去 fs 作用域配置，权限边界更清晰。
- 打开/保存路径选择走 `plugin-dialog`（原生对话框）。
- 权限在 `src-tauri/capabilities/default.json`：`core:default` / `opener:default` /
  `dialog:default`。

## 4. 前端架构

### 4.1 模块职责（`src/main.ts`）

- **Markdown 渲染器**：单例 `md`，负责将源码渲染为 HTML（GFM、代码高亮、任务列表）。
- **标签模型**：维护打开的文档集合与当前激活标签。
- **编辑器**：单个 CodeMirror `EditorView` 实例，按标签切换 `EditorState`。
- **文件操作**：新建 / 打开 / 保存 / 另存为 / 关闭。
- **视图与同步**：视图模式切换（编辑/分栏/预览）、编辑器→预览滚动同步。

### 4.2 多标签页设计（核心）

**数据模型**

```ts
interface Tab {
  id: number;            // 自增唯一 id
  path: string | null;   // 磁盘路径，null = 未保存的新文档
  lastSaved: string;     // 上次保存时的内容，用于判定 dirty
  state: EditorState;    // 该标签的 CodeMirror 状态（含文档/撤销历史/光标）
}
```

全局状态：`tabs: Tab[]`、`activeId: number`、自增计数 `tabSeq`。

**关键决策：单 View + 多 State**

只创建**一个** `EditorView`，每个标签各自持有一份 `EditorState`。切换标签时：

1. 把当前 `editor.state` 写回旧标签的 `tab.state`（保存撤销历史/光标）；
2. `editor.setState(目标.state)` 载入目标标签。

好处：撤销历史、光标、选区**按标签隔离**，且只挂一个 DOM 编辑器，省内存、滚动
同步逻辑只需绑定一次。

**dirty 判定**：比较前先用 `eol()` 把两边换行符规范化为 LF（CodeMirror 会把文档规范化为
LF，否则打开 CRLF 文件会被误判为已编辑），即 `eol(docOf(tab)) !== eol(tab.lastSaved)`。
激活标签的实时内容取自 `editor.state`（`tab.state` 可能滞后），非激活标签取 `tab.state`。
首次启动和关闭最后一个标签后，空工作区中央提供「打开文件」。顶栏和快捷键可新建 Markdown 文档，文件树右键菜单可新建任意类型的本地文件及文件夹。

**打开去重**：打开已在某标签中的文件时，直接切换到该标签，不重复打开。

重建标签栏时按文件名分组，同名文件在名称旁显示可区分的最短父目录后缀。目录提示独立于未保存标记，编辑时无需重新计算。

**关闭**：若该标签 dirty 则二次确认；关闭后激活相邻标签；关到 0 个时自动新建一个空白标签（始终保持 ≥1）。

### 4.3 视图模式

`#app` 的 class 在 `mode-editor` / `mode-split` / `mode-preview` 间切换，用 CSS
控制左右面板显隐，无需 JS 重排。默认 **预览** 模式，并记住上次选择（`localStorage`
key `dotdown.mode`）。

单行标题栏高 36px，左侧为文件操作，中间支持拖动和双击最大化，右侧为查找、更多和窗口控制。大纲开关与三个视图按钮位于文档页签右侧，空工作区、源码和 Git 差异视图会收起这些按钮。打开、新建和切换文档均沿用当前选择。

### 4.4 会话恢复

重启后自动还原上次打开的标签。持久化到 WebView 的 `localStorage`
（key `dotdown.session`，Tauri 数据目录会保留）。

持久化结构：

```ts
interface PersistedTab {
  path: string | null;
  content: string | null; // null = 干净的已存盘文件，重启时从磁盘重载
}
// { activeIndex: number, tabs: PersistedTab[] }
```

策略：

- **干净的已存盘文件**：只存路径（`content = null`），重启时从磁盘重载——能反映
  外部改动，也避免大文件占满 localStorage 配额。文件已删除则跳过该标签。
- **有未保存改动 / 未命名标签**：连内容一起存，重启后 `lastSaved` 取磁盘内容（若可读），
  故未保存差异仍标记为 dirty，编辑不丢失。

保存时机：结构性操作（新建/切换/关闭/保存）后立即保存；编辑时防抖 500ms 保存；
`beforeunload` 兜底刷新。

### 4.5 主题（深色模式）

三态：浅色 / 深色 / 跟随系统，「更多 → 主题」循环切换，选择存于 `localStorage`（key `dotdown.theme`）。

- **UI 换肤**：CSS 变量 + `:root[data-theme="dark"]` 覆盖；`index.html` 头部内联
  脚本在首屏前设好 `data-theme`，避免启动闪白。
- **编辑器换肤**：CodeMirror 用 `Compartment` 包裹主题（深色用 `oneDark`），运行时
  `reconfigure` 切换；切标签时按当前主题重配，保证各标签观感一致。
- Windows 窗口通过 `Window.setTheme` 同步主题。跟随系统时将原生主题设为 `null`，网页监听 `prefers-color-scheme` 变化。

### 4.6 大纲侧栏

从**渲染后的预览** DOM 中提取 `h1`–`h6`（而非另行解析 Markdown，保证与预览一致），
给每个标题分配 `id` 并生成可点击项，点击 `scrollIntoView` 平滑跳转预览；标题元素带
`data-line`（见 §4.7），点击**同时把编辑器光标定位到对应源码行**并滚到视口顶部——
期间 `suspendScrollSync` 暂停双向同步防两侧互拽。按标题层级缩进。
页签行的大纲按钮或 Ctrl+\ 开关，状态存于 `localStorage`（key `dotdown.outline`）。
**默认展开**：无记录时默认开，仅当用户上次显式关闭（`"0"`）才保持收起。

注意：视图模式切换用 `classList` 增删 `mode-*`，避免覆盖 `outline-open` 类。

**WebView2 局部不重绘修复（两层）**：

1. *DOM 层*：预览渲染后偶发局部空白（尤其下半部分），拖动/缩放窗口才刷新。
   `forceRepaint()` 在同一 JS 任务内切一次预览 `display` 触发同步重排+重绘（中间态不被
   绘制故无闪烁，并保留滚动位置），于 `renderPreview` / `setMode` / `setOutline` 后调用。

2. *窗口/画面层（扩展屏 DPI）*：扩展屏与主屏**缩放比例不同**时，窗口以非最大化尺寸
   在扩展屏首次出现，会按错误的栅格化比例渲染，右侧内容被裁掉，需手动双击标题栏/拖动才铺满。
   前端首屏渲染完成后 `invoke("fix_webview_paint")`，后端 `nudge_repaint()` 在**仅当窗口
   落在非主显示器**（`on_secondary_monitor`，按显示器位置判断）时，**把窗口最大化并保持**
   （等价于用户手动双击标题栏）——这一步是 Windows 驱动的重排，逼 WebView2 重新铺满。
   **关键：最终必须停在最大化状态**：1px 抖动太小无效、最大化窗口 `set_size` 被系统忽略、
   且切回非最大化又会复现裁切。仅在扩展屏触发，主屏正常打开不受影响、无多余闪烁。

### 4.7 滚动同步（行映射，双向，v0.3.4）

早期为纯比例映射（编辑器 → 预览单向）：KaTeX/Mermaid 引入后，5 行 mermaid 源码可渲染出
数百像素的图表，源码与预览的高度比例严重失真，比例同步越滚越偏。v0.3.4 改为**源码行 ↔
预览元素的行映射**，并补上反向同步：

- **锚点注入**：markdown-it `core.ruler` 追加 `source_line` 规则，给带 `map` 的块级 token
  （`nesting >= 0`、非 `hidden`、非 `inline`）注入 `data-line`（源码起始行，0 基）。
  mermaid 围栏走自定义渲染，在覆写的 `fence` 规则里手动带上。导出渲染（`exportRender`）
  时跳过注入，导出文件不含定位属性。
- **锚点缓存**：`lineAnchors()` 从预览 DOM 收集 `[data-line]` 元素，**只缓存元素引用**——
  位置随图片/图表异步加载会变，滚动时用 `getBoundingClientRect` 实时测量。预览重建
  （`renderPreview` 及导出 PDF 的临时重渲染）后置空缓存，下次滚动懒重建。
- **编辑器 → 预览**：`editorTopLine()` 用 `lineBlockAtHeight(scrollTop - documentPadding.top)`
  算出视口顶部的虚拟行（含块内小数偏移）；按 line 值二分找相邻两锚点，在其预览位置间
  线性插值得目标 `scrollTop`。
- **预览 → 编辑器**：对称逆运算——按视口坐标二分找预览顶部两侧锚点，反插值出虚拟行，
  `scrollEditorToLine()` 经 `lineBlockAt` 换算编辑器 `scrollTop`。
- **边界**：滚动到顶/底 1px 内强制对齐两端，消除插值累计误差；无锚点（空文档等）回退
  比例同步；仅分栏模式启用（单栏时对侧 `display:none`，测量无效）。
- **防回环**：程序化设 `scrollTop` 也会触发对侧 scroll 事件。`claimScroll()` 记录先滚的
  一侧为 owner（120ms 无新事件释放），存续期内对侧事件一律忽略；`suspendScrollSync(ms)`
  供大纲跳转等"两侧各自精确定位"的场景整体暂停同步。

监听绑定一次，跨标签复用同一 View 故无需重绑。

### 4.8 关于 / 帮助弹窗

「更多 → 关于 / 帮助」打开模态弹窗，展示软件信息、功能介绍、快捷键、技术栈；版本号经
`@tauri-apps/api/app` 的 `getVersion()` 动态读取。关闭：× / 点遮罩 / Esc。
弹窗用同一套 CSS 变量随主题换肤。

### 4.9 导出 PDF

Windows 上先选择保存路径，再通过 WebView2 的 `PrintToPdf` 按 A4 版式生成 PDF。清空
`FooterUri` 以隐藏内部地址，保留日期、文档标题和页码。生成成功后再替换目标文件。
其他平台通过 `window.print()` 打开打印面板。

`@media print` 只输出 `.markdown-body` 并强制浅色。代码块以
`print-color-adjust: exact` 保留深色高亮，代码块、表格、图片等使用
`break-inside: avoid` 尽量避免跨页截断。打印时临时使用文档名作为标题。

### 4.10 文件关联 / 双击打开

- `tauri.conf.json` 的 `bundle.fileAssociations` 注册 `.md/.markdown/.mdown`，安装包
  把应用登记为可打开这些类型（出现在「打开方式」）。
- **右键「用 Dotdown 打开」**：NSIS 安装钩子 `installer-hooks.nsh` 在
  `HKCU\...\SystemFileAssociations\.md\shell` 下写入菜单项，卸载时删除。
- **「新建」子菜单 Markdown 项**：同一钩子注册 `.md\ShellNew`（NullFile），资源管理器
  右键「新建」即可建空 `.md` 文件（原地改名，双击按默认程序打开）。曾考虑再加目录右键
  「新建 Markdown 并打开」（`Directory\shell` + `--new` 参数一步建档并启动），因 Win11
  精简菜单埋得深、与「新建→双击」习惯重复而放弃。
- **打开流程**：双击/右键经命令行把文件路径传给应用。后端 `initial_file` 命令读取本次
  启动参数；已运行时，`tauri-plugin-single-instance` 捕获二次启动并 `emit("open-file")`
  转发到现有窗口 + 聚焦。前端在启动时调 `initial_file`、并 `listen("open-file")`，
  统一交给 `loadPath`（按路径去重）。

### 4.11 更新检查与自动下载

- 启动、恢复联网、每小时定时检查以及点击「关于」里的「检查更新」时，前端调用 Rust 的 `download_update`。同一时间只执行一次检查，已有就绪版本时跳过后台检查。后端并行查询 Gitee 与 GitHub 的最新正式版，同版本优先 Gitee，下载失败时尝试 GitHub。
- 只选取与设备架构匹配的 Windows NSIS 安装包。后端流式写入应用缓存中的临时文件，校验文件大小和可用的 SHA-256 摘要，通过后才保存为安装包。同版本在两端使用同一安装包，GitHub 提供的摘要可用于校验 Gitee 下载。
- Tauri IPC 通道将进度送到顶部工具栏和关于弹窗。用户点击「更新并重启」后，前端保存文档会话，后端复核缓存文件的 SHA-256，启动 NSIS 更新并退出。安装结束后自动重新打开。

### 4.12 查找（编辑器 + 预览统一搜索条）

`Ctrl+F`（或工具栏「查找」按钮）唤起浮于面板右上角的搜索条。**搜索目标随当前视图模式分派**：

- **预览模式** → 搜渲染后的预览 DOM：用 `TreeWalker` 收集匹配的文本节点，把命中片段
  包成 `<mark class="search-hit">`（大小写不敏感），逐个高亮；当前项额外加
  `search-hit-current` 并 `scrollIntoView`。计数显示「当前/总数」。
- **编辑/分栏模式** → 驱动 CodeMirror 的 `@codemirror/search` 扩展：`setSearchQuery`
  设置查询（高亮全部匹配），`findNext`/`findPrevious` 跳转；计数用 `SearchQuery.getCursor`
  遍历得到总数。**不开 CM 自带面板**，统一用自定义搜索条。

**清理与重标**：关闭搜索条时还原所有 `<mark>`（用文本节点替换 + `normalize` 合并）并清空
编辑器查询。预览被重建（编辑、切标签）会清掉高亮，故 `renderPreview` 末尾若正在预览中搜索
则重新标注；`setMode` 切换会改变搜索目标，开着搜索条时重跑当前查询。

**交互**：输入即时搜索；`Enter`/`Shift+Enter` 下一个/上一个；`Esc` 关闭。打印时
`.search-bar` 一并隐藏。

### 4.13 图片（显示 + 粘贴/拖入，v0.2.6）

**本地图片显示**：WebView 出于安全不直接加载 `file://`，故覆写 markdown-it 的 `image`
渲染规则——对**本地**路径用 `convertFileSrc` 重写成 asset 协议 URL（Windows 上为
`http://asset.localhost/…`）。判定「外部来源」（`http(s):`/`data:`/`//` 等）原样保留，
不与 `C:/…` 盘符路径混淆。相对路径以**当前标签文件所在目录**为基准解析（`resolvePath`
归一 `.`/`..`，跟随原平台分隔符）；未保存的新文档无目录，相对路径无法定位故原样输出。
需在 `tauri.conf.json` 开 `app.security.assetProtocol`（`enable: true`、`scope: ["**"]`），
并给 `tauri` crate 加 `protocol-asset` feature，否则构建报「allowlist 不匹配」。

**粘贴**：编辑器 DOM 监听 `paste`，剪贴板项含 `image/*` 文件时 `preventDefault`，读
`arrayBuffer` 落盘到文档同级 `assets/image-<ts>-<seq>.<ext>`（扩展名由 MIME 映射），插入
`![](assets/…)`。**未保存文档没有同级目录可放 `assets/`**，故先提示并走「另存为」确定落点，
保存后再写入；用户取消保存则放弃插入——不退回内联 base64（会把图片整段塞进 `.md`、撑大文件）。

**拖入**：扩展 `onDragDropEvent`——`.md/.txt` 等仍新开标签，图片文件则复制到 `assets/`
并插入相对引用；无文档路径时引用原始绝对路径（可显示但不便携）。插入后沿用当前视图。

**Rust 侧**：新增 `write_bytes(path, Vec<u8>)`（粘贴字节落盘）与 `copy_file(src, dest)`
（拖入文件复制），与 `write_file` 共用 `ensure_parent` 递归建目录。

### 4.14 最近打开历史（v0.2.7）

「更多 → 最近打开」列出近期打开或保存过的**已存盘文件**，点击经 `loadPath` 一键重开。

- **存储**：`localStorage` 键 `dotdown.recent`,数组 `{ path, name, ts }`,去重置顶、限长
  `RECENT_MAX=15`。只存路径不存内容,与**会话恢复**正交——会话恢复的是「上次关窗时开着的标签」,
  历史是「所有近期碰过的文件」。
- **记录时机**：`loadPath` 成功(含已打开标签的切换)与 `writeTo` 保存成功时 `pushRecent`;
  `loadPath` 读取失败时 `removeRecent`,自动剔除已删除/失效的条目。
- **交互**：点按钮开合;点菜单外或按 `Esc` 关闭;底部「清空历史」清空。条目显示文件名(粗)
  + 完整路径(灰,过长省略,`title` 悬浮看全路径)。

### 4.15 查找替换（v0.3.0）

在 §4.12 查找的基础上补「替换」，**仅对编辑器有效**（预览是渲染结果，不可改）。

- **搜索条结构**：左侧一个三角 `▸/▾` 切换按钮，右侧两行——查找行（输入 + 计数 + 上/下/关）
  与替换行（替换输入 + 「替换」/「全部」）。替换行默认收起，`Ctrl+H` 或点三角展开。
- **驱动**：复用 `@codemirror/search` 的 `replaceNext`/`replaceAll`。这两个命令读 `SearchQuery`
  的 `replace` 字段，故每次替换前用 `setSearchQuery` 设置 `{ search, replace }` 再调用。
- **预览模式不可替换**：`searchTarget()==="preview"` 时 `updateReplaceAvailability()` 隐藏三角与
  替换行；`runSearch`/`openSearch`/`setMode` 切换时都会重判。替换行内 `Enter`=替换当前、
  `Shift+Enter`=全部替换、`Esc`=关闭。

### 4.16 字数统计（状态栏，v0.3.0）

底部新增状态栏，实时显示「字数 · 字符 · 行」，有选区时追加「已选 N 字」。

- **统计口径**：`countWords()` 把 CJK（中日韩/假名/谚文）字符按**字**计，连续的拉丁字母/数字串
  算**一个词**，二者相加——贴合中英混排的直觉。字符数去掉换行，行数取 CodeMirror 的 `doc.lines`。
- **刷新时机**：编辑器 `updateListener` 在 `docChanged || selectionSet` 时调 `updateWordCount()`
  （故选区变化也即时更新已选字数）；切标签经 `activate()` 也刷新。打印时状态栏隐藏。

### 4.17 导出（PDF / HTML / Word）

顶栏「更多」菜单收纳三项导出，复用最近文件菜单的位置与样式（`.recent-wrap` + `.recent-menu`，
紧凑单行项 `.menu-item`）；点项执行后收起，点菜单外或 `Esc` 关闭。`Ctrl+P` 仍直达 PDF。

- **导出 PDF**：见 §4.9。
- **导出 HTML**：把当前文档渲染为**自包含 `.html`**——内联一套浅色 markdown 样式（`EXPORT_CSS`，
  不随应用主题，换台机器/浏览器打开仍美观），`write_file` 落盘，默认存到源文件同级、同名 `.html`。
- **导出 Word**：在保存对话框打开前读取当前标签的内容和源路径，复用 Markdown 渲染器生成正文。
  `docx-export.ts` 将正文转换成可编辑的 Word 元素，嵌入可读取的图片，并复用 `write_bytes` 保存。
  本地图片以源文档目录解析，无法读取时显示替代文字。公式与 Mermaid 图表以源码保留。

- **HTML 图片路径**：导出时置 `exportRender=true`（v0.3.4 由 `rawImagePaths` 更名），图片渲染规则
  **跳过** `convertFileSrc` 重写、保留原始路径——asset:// URL 换环境打不开，而相对引用
  `assets/…` 在导出文件与源文件同级时仍可用；同时跳过 `data-line` 注入（见 §4.7）。
  （`try/finally` 确保渲染后复位标志，不污染预览。）

### 4.18 标签拖拽重排（v0.3.0）

标签设 `draggable`，用 HTML5 拖放重排：`dragstart` 记下被拖标签 id（半透明态），`dragover` 给落点
标签加左缘高亮 `drop-target`，`drop` 调 `reorderTab(src, dest)`——把源标签从数组移除后插到目标
标签**之前**，重渲染标签栏并 `saveSession()` 持久化新顺序（会话恢复按数组顺序还原）。

### 4.19 外部改动检测

可见窗口每 800 毫秒批量检查 Windows 目录变更通知。标签监视文件的父目录，资源管理器监视展开的目录，Git 递归监视当前工作树以及位于树外的 Git 元数据目录。目录有变动时才重读对应内容。切回窗口时补查，无法订阅通知的目录按间隔复查。

文件内容统一换行后与 `tab.lastSaved` 比较。发生变化时按标签状态处理。

- **干净标签**（无未保存修改）：`reloadTabFromDisk` 静默重载——换入磁盘内容的新 state，
  `lastSaved` 对齐磁盘。激活标签同时刷新预览与字数。
- **冲突标签**（有未保存修改且磁盘也变了）：弹 `ask` 让用户选「重载（放弃本地）」或
  「保留本地修改」。保留时把 `lastSaved` 记为当前磁盘内容，避免每次聚焦重复弹窗。

同一标签的待查事件合并处理，重读和冲突确认后会核对标签、路径及保存状态。文件被删除或占用时保留已打开的内容。

源码标签使用 CodeMirror gutter 和右侧 Canvas 缩略图显示同一组行标记。Git 以当前文件相对 HEAD 的零上下文差异定位改动，未跟踪的新文件按新增处理。标签监听文件所在目录和该仓库的 Git 元数据目录。缩略图按逻辑行采样绘制，滚动只移动视口框，点击或拖动时通过编辑器的行高映射定位。

### 4.20 分栏宽度可拖动（v0.3.1）

分栏模式下两栏宽度由 `.panes` 上的 `--ed` / `--pv` 两个 flex-grow 变量按比例分配（默认各 1，
即 50/50）。原先 `width:0` 的 `.divider` 改成 6px 可见手柄（`cursor: col-resize`，hover/拖动高亮），
仅 `.mode-split` 显示。拖动逻辑：`mousedown` 时记下编辑器左缘→预览右缘的固定区间，`mousemove`
按 `(clientX - left) / span` 算编辑器占比并 `applySplit`（夹在 0.15~0.85）；`mouseup` 把占比写
`localStorage`（`dotdown.split`）。拖动期间 `body.is-resizing` 全局禁选 + 统一光标，松手后
`forceRepaint()` 兜底 WebView2 偶发不重绘。双击中线恢复 50/50。启动时 `init` 读回上次比例。

### 4.21 数学公式 + 流程图（KaTeX / Mermaid，v0.3.2）

预览/导出支持 **数学公式**（KaTeX）与 **流程图**（Mermaid）。

**数学公式（KaTeX）**：接入 `@vscode/markdown-it-katex` 插件，`$...$` 行内、`$$...$$` 块级。
`math-delimiters.ts` 补充 `\(...\)` 行内和 `\[...\]` 块级解析，在 Markdown 转义前生成相同数学 token，
保留代码与转义文本；未闭合分隔符回退为普通 Markdown。预览与导出共用此解析器。
段落内及列表未缩进续行中的 `\[...\]` 也按块级公式渲染，保留列表编号与归属；
段落内使用 span 包装，避免嵌套 p 标签破坏正文结构。
KaTeX 在 `md.render` 阶段**同步**渲染为 HTML（spans + MathML），无需后处理。样式由
`import "katex/dist/katex.min.css"`（Vite 打包，字体随包）。`throwOnError:false` 让非法
公式原样显示红字而非抛错。块级公式 `.katex-display` 居中、长公式可横向滚动。

**流程图（Mermaid）**：Mermaid 渲染是**异步**的，与 markdown-it 同步管线不兼容，故两步走：

1. *占位*：覆写 `fence` 渲染规则——``` ```mermaid ``` 代码块输出 `<pre class="mermaid">源码</pre>`
   占位（源码 HTML 转义，其余语言仍走默认高亮）。
2. *渲染*：`renderPreview()` 末尾 `runMermaid()` 找出 `pre.mermaid:not([data-done])`，逐个
   `mermaid.render(id, code)` 取 SVG 回填、打 `data-done`。CSS 在 `data-done` 前 `visibility:hidden`
   避免源码闪现；失败标 `data-done="error"` 显示红字错误。

- **竞态防护**：`mermaidSeq` 计数，快速编辑触发多轮渲染时，旧轮 `seq !== mermaidSeq` 即丢弃结果。
- **主题**：`ensureMermaidTheme()` 按 `isDark()` 在 `default`/`dark` 间 `initialize`（记 `mermaidTheme`
  去重）；`applyTheme()` 切主题时若预览有图表则 `renderPreview()` 重渲染。
- **首屏不重绘**：`runMermaid` 完成后 `forceRepaint()` 兜底 WebView2 偶发空白（见 §4.6）。

**导出 HTML（自包含）**：`buildExportHtml` 改为 async——`inlineMermaidForExport()` 用 `DOMParser`
把每个 `pre.mermaid` 替换为内联 SVG（导出配浅色样式故图表用浅色主题，渲染后还原预览主题），
**无需 JS** 即可离线查看；含数学公式时在 `<head>` 加 KaTeX **CDN** 样式 `<link>`（字体多、内联会
撑大文件，故用 CDN——查看需联网，这是唯一的非自包含点）。

**导出 PDF**：使用 WebView 的打印渲染，预览 DOM 里已渲染的 SVG/公式直接进 PDF。打印强制浅色背景，
深色主题下，`exportPdf` 临时按浅色重渲染 Mermaid 图表再打印，
打印后还原。

### 4.22 统一设置面板（v0.3.3）

「更多 → 设置」打开**设置弹窗**，把原本散在各处（主题按钮、大纲按钮）的配置和新增的可调项
汇到一处，改动**即时生效并持久化**：

- **主题**：浅色 / 深色 / 跟随系统（radio），与「更多 → 主题」共用 `dotdown.theme`，改完即 `applyTheme()`。
- **编辑器字号**（11–24px）：CodeMirror 用 `fontCompartment` 包 `EditorView.theme({"&":{fontSize}})`，
  运行时 `reconfigure` 切换。存 `dotdown.editorFontSize`。
- **预览字号**（12–24px）：`.markdown-body` 的 `font-size: var(--preview-font)`，设根节点 CSS 变量即可。
  存 `dotdown.previewFontSize`。
- **编辑器自动换行**：原先恒为 `EditorView.lineWrapping`，改由 `wrapCompartment` 控制可关。
  存 `dotdown.editorWrap`。
- **默认展开大纲**：复用 `setOutline()`（写 `dotdown.outline`）。
- **恢复默认**：一键把上述全部重置回默认值。

**Compartment 与多标签**：编辑器字号/换行和主题一样，`makeState` 建 state 时按当前值 `of()`，
但每个标签的 state 是各自创建的——切到旧标签时其 Compartment 仍是创建时的值。故把原先
`activate()`/`reloadTabFromDisk()` 里「只重配主题」改为 `reconfigureEditor()`，一次对齐
主题/字号/换行三个 Compartment，保证各标签观感一致。

存储沿用「一项一个 `localStorage` key」的既有风格（未合并成单对象），只是 UI 收敛到一个弹窗。

### 4.23 标签右键菜单（v0.3.5）

标签 `contextmenu` 弹出自绘菜单（单例 `div.tab-menu`，`position: fixed`，每次打开重建菜单项）：

- **关闭 / 关闭其他 / 关闭右侧 / 关闭已保存 / 关闭全部**：先按当前 `tabs` 数组算出目标 id 列表，
  无目标的项渲染为 disabled；批量关闭 `closeTabs(ids)` 逐个 `await closeTab(id)` 复用其全部
  逻辑（dirty 二次确认、激活相邻、关到 0 自动补空白标签、saveSession）。
- **复制文件路径**：仅有 `path` 的标签显示（`navigator.clipboard`）。
- **定位**：贴鼠标 `clientX/Y`，先显示后测量 `getBoundingClientRect` 再钳制到窗口内防出界。
- **关闭时机**：点击菜单外（`mousedown`）、Esc、窗口失焦；选中任一项后先关菜单再执行。

### 4.24 代码库与 Git 阅读

- `src/repository.ts` 管理活动栏和资源管理器。项目手柄支持指针拖动或键盘排序，项目列表和 Git 选择器共用该顺序。每个根目录独立缓存目录树和展开状态。重启时从本地存储恢复项目顺序和当前项目。源代码管理显示当前项目的仓库，切换时丢弃旧项目的异步响应。文件复用现有标签、最近打开和会话恢复。
- `src-tauri/src/repository.rs` 提供目录、Git 状态和差异命令；目录路径 canonicalize 后校验边界，跳过符号链接和 `.git`。
- Markdown / TXT 支持编辑和预览。其他文本在 CodeMirror 中直接编辑，按文件名或扩展名加载语言包，支持保存、另存为和查找替换。另存为后按目标路径更新语言和缩略图。导出及图片插入仅用于 Markdown / TXT。
- Git 通过系统 `git` 查询分支和 porcelain v1 NUL 分隔状态。提交历史固定刷新时的 HEAD，按 30 条分页，滚动到列表末尾时加载下一页。
- `src-tauri/src/repository/remotes.rs` 读取远程地址和当前分支的上游配置。上游使用配置的跟踪引用，其他远程仓库使用同名分支。通过 `rev-list --left-right --count` 分别计算本地和远程独有的提交数。缺少引用时显示暂无记录，地址去除认证信息和查询串后再交给前端。
- `src/remote-panel.ts` 只在源代码管理中查询远程状态。普通刷新读取本地记录，点击「远程仓库」旁的刷新按钮才逐个 Fetch 对应分支。每个远程限时 30 秒，只更新远程跟踪引用，跳过标签、子模块和 `FETCH_HEAD`。当前会话按仓库记录上次检查时间和各远程的失败状态，切换项目时忽略旧响应。
- 源代码管理分别显示工作区和暂存区变更，点击变更在主编辑区查看带行号的差异或未跟踪文件原文。历史提交的变更相对于第一父提交展示，文件内容读取自提交对象。删除的文件可查看删除前的内容。
- 子进程不经 shell，使用 literal pathspec，禁用外部 diff、textconv、fsmonitor 和可选索引写入；查询超时 10 秒、输出上限 2 MiB。
- 文本文件限制为 UTF-8、2 MiB，拒绝含 NUL 的二进制内容；文件名和差异使用 `textContent` 展示，异步结果通过序号丢弃过期响应。

- 历史提交在侧栏原位展开，一次显示一条记录的文件列表。选中文件后在主编辑区打开差异。

### 4.25 项目终端

- `src/explorer-selection.ts` 按可见文件树顺序维护多选。拖出时合并重复路径和已选目录下的后代，`src-tauri/src/file_drag.rs` 在窗口线程上发起 Windows Shell 复制拖放。接收程序通过 `CF_HDROP` 获取本地路径，由接收端执行上传。
- `src/terminal.ts` 在编辑器下方用 xterm.js 显示终端。各项目独立维护按编号排序的会话列表和当前选中项，新建会话使用最小的空闲正整数。收起后保留标题栏，展开时恢复选中的会话。移除项目会结束其会话。
- `src-tauri/src/terminal.rs` 用 portable-pty 启动交互式 shell。Windows 使用 PowerShell，工作目录取自所选项目。每个会话独立接收输入和尺寸变更，通过 Tauri Channel 回传输出。应用关闭时结束其终端会话。

## 5. 快捷键

| 快捷键 | 功能 |
| --- | --- |
| Ctrl+N / Ctrl+T | 新建标签 |
| Ctrl+O | 打开 |
| Ctrl+S | 保存 |
| Ctrl+Shift+S | 另存为 |
| Ctrl+W | 关闭当前标签 |
| Ctrl+\ | 开关大纲侧栏 |
| Ctrl+F | 查找（编辑器 / 预览） |
| Ctrl+H | 替换（编辑器，展开替换行） |
| Ctrl+P | 导出 PDF |

## 6. 构建与工具链注意

- **MSVC 工具链**：`src-tauri/rust-toolchain.toml` 固定为 `stable-x86_64-pc-windows-msvc`。
  MSVC 会把 WebView2 loader 静态链接，生成自包含 exe；若用 GNU 构建则动态依赖
  `WebView2Loader.dll`，安装后会报缺 dll。需先装 VS C++ 生成工具。
- **crate-type**：保留 `["rlib"]`（桌面端足够，MSVC/GNU 均可）。早期用 GNU 时，Tauri 默认的
  `cdylib` 会触发 GNU `ld` 的 `export ordinal too large` 链接错误，故精简为 rlib；改用 MSVC
  后该限制已不存在，但 rlib 仍够用故保留。
- **打包目标**：仅 NSIS（见 §4.10）。WiX/MSI 在带文件关联时打包失败。

## 7. 后续路线（Roadmap）

> 已完成：多标签页、会话恢复、深色模式、大纲侧栏、关于弹窗、导出 PDF/HTML、
> 文件关联 / 双击打开 / 右键菜单、发布打包、更新检查（Gitee 优先）、查找替换、
> 字数统计、最近打开、图片、标签拖拽重排、数学公式 + 流程图、统一设置面板、
> 双向滚动同步（行映射）。

- [x] 后台检查并自动下载安装包（见 §4.11）
- [x] Gitee 镜像（国内用户下载提速，发行版优先 Gitee）
- [x] 查找（编辑器 + 预览统一搜索条，见 §4.12）
- [x] 图片：本地显示 + 粘贴/拖入落盘（见 §4.13）
- [x] 最近打开历史（见 §4.14）
- [x] 查找替换（见 §4.15）
- [x] 字数统计（状态栏，见 §4.16）
- [x] 导出 HTML（自包含单文件，见 §4.17）
- [x] 标签拖拽重排（见 §4.18）
- [x] 外部改动检测（见 §4.19）
- [x] 分栏宽度可拖动（拖中线调左右宽度，见 §4.20）
- [x] 数学公式 + 流程图（KaTeX / Mermaid，见 §4.21）
- [x] 统一设置面板（主题 / 字号 / 换行 / 大纲，见 §4.22）
- [x] 双向滚动同步 + 大纲定位编辑器（源码行 ↔ 预览行映射，见 §4.7）
- [x] 文件夹浏览、源码编辑与高亮、Git 状态 / 差异 / 最近提交（见 §4.24）
- [ ] Markdown 编辑增强（Ctrl+B/I 格式化、列表自动续行、Tab 缩进）
- [ ] 待定：大纲拖拽 / 多窗口 / 主题自定义 / 可展开文件树

## 8. 关键设计决策记录

1. **自定义 Rust 文件命令 vs plugin-fs**：选前者，权限边界清晰、无需配置 fs scope。
2. **源码+预览分栏 vs WYSIWYG**：选分栏，贴合诉求且实现成本低。
3. **单 View + 多 State 的标签实现**：隔离每标签历史/光标，省内存。
4. **固定 MSVC 工具链**：WebView2 loader 静态链接，exe 自包含；避免 GNU 动态依赖
   `WebView2Loader.dll` 导致安装缺 dll。`crate-type` 保留 `["rlib"]`。
