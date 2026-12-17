# Dotdown 进度记录

> 开发进度与变更日志。新进展追加到顶部。
>
> 注：项目原名 mdview，2026-06-11 更名为 **Dotdown**；下方旧记录中的 `mdview*` 为更名前内容。

## 2026-12-17

### v0.16.0 源代码管理中的远程仓库

- 新增可折叠的远程仓库列表和上游提交计数。悬停可查看地址，右键可复制地址或在浏览器中打开。
- 默认读取本地记录，手动 Fetch 后显示检查时间。各远程独立显示同步、待推送、待拉取、分叉或连接失败等状态。

## 2026-12-11

### v0.15.0 文件树右键新建与多选拖出

- 移除空白工作区的「新建文件」和资源管理器标题栏的添加按钮。文件树右键可新建文件、文件夹或添加已有项目。
- 支持 Ctrl 点选、Shift 连选及混合拖出文件和目录，可投放到 DotShell 的远程文件面板。

### v0.14.0 单行顶栏与工作区文件创建

- 将标题栏和全局操作合并为 36px 的单行顶栏，文档视图切换移至页签右侧。
- 空工作区支持打开文件和新建文档。资源管理器可在选中的目录新建文件或文件夹，同名时保留原内容。

### 已发布：v0.13.0（GitHub + Gitee，项目文件编辑与同名标签提示）

- 点击资源管理器中的源码或配置文件即可编辑，支持保存、另存为和查找替换。
- 同名文件的标签显示目录后缀，打开、关闭或另存为后自动更新。
- 9 项前端测试和 9 项 Rust 测试通过。两端均已发布 Windows x64 安装包和免安装版。[GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.13.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.13.0)

### 已发布：v0.12.0（GitHub + Gitee，源码缩略图与工作区自动刷新）

- 源码阅读区新增可点击、拖动的缩略图。行号旁和缩略图均标出当前文件相对 HEAD 的新增、修改及删除位置。
- 修复工作区只在切回窗口或手动刷新时显示外部改动的问题。已打开的文件、展开的目录、当前 Git 状态和差异随磁盘变化自动更新，HEAD 变化时重新加载提交历史。
- 9 项前端测试、9 项 Rust 测试和两项界面验证通过。两端最新版接口均返回 `v0.12.0`，分别下载的 Windows x64 安装包和免安装版均与本地构建的 SHA-256 一致。[GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.12.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.12.0)

## 2026-12-07

### 已发布：v0.11.0（GitHub + Gitee，项目排序与工作区工具栏）

- 项目和目录使用统一的展开箭头。项目手柄支持拖动与键盘排序，重启后恢复顺序。
- 顶部保留常用文件操作，将另存为、添加项目文件夹和导出集中到更多菜单。页面右键不再显示 WebView 默认菜单，文档标签保留自身的右键操作。
- 切换主题时同步更新 Windows 原生标题栏。
- 9 项前端测试和 7 项 Rust 测试通过。两端最新版接口均返回 v0.11.0，公开下载的 Windows x64 安装包和免安装版均与本地构建的 SHA-256 一致。[GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.11.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.11.0)

### 已发布：v0.10.0（GitHub + Gitee，终端会话与顶部更新按钮）

- 新会话优先复用当前项目的空号。终端标题栏使用统一的线条图标，收起后可通过向上箭头恢复当前会话。
- 自动检查覆盖启动、恢复联网和应用持续运行的场景。顶部工具栏显示下载进度，安装包就绪后可直接点击「更新并重启」。
- 9 项前端测试和 7 项 Rust 测试通过。两端最新版接口均返回 v0.10.0，公开下载的 Windows x64 安装包与免安装版均已通过 SHA-256 校验。[GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.10.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.10.0)

### 已发布：v0.9.0（GitHub + Gitee，多会话项目终端）

- 编辑器底部提供项目终端。在同一项目中可新建、切换和结束 PowerShell 会话，收起面板或切换项目时保留后台命令。
- 源代码管理支持在提交记录下方展开文件列表，选择文件后在编辑区查看差异。分支信息集中显示在源代码管理面板。
- 9 项前端测试和 7 项 Rust 测试通过。两端最新版接口均返回 v0.9.0，公开下载的 Windows x64 安装包和便携版均已与本地产物逐一核对 SHA-256。[GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.9.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.9.0)

### 已发布：v0.8.0（GitHub + Gitee，视图偏好与应用内升级）

- 首次启动和关闭最后一个标签后显示空工作区，旧会话中的空白占位标签和原始欢迎文档自动清理。
- 大纲与视图按钮集中排列，打开文件沿用上次选择。
- Windows 更新下载完成后可在应用内确认安装并重启，安装前保存会话并复核文件摘要。

- GitHub 和 Gitee 均已将 v0.8.0 列为最新版。两个平台公开下载的 Windows x64 安装包与免安装版均已通过 SHA-256 校验。
  [GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.8.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.8.0)

## 里程碑总览

- [x] **M1 项目骨架**：Tauri 2 + Vanilla TS 脚手架、命名、工具链打通
- [x] **M2 核心编辑/预览**：CodeMirror 编辑 + markdown-it 预览、文件读写、视图切换、滚动同步
- [x] **M3 多标签页**：多文档并行、标签栏、切换/关闭/去重
- [x] **M4 体验增强**：会话恢复 ✅ / 深色模式 ✅ / 大纲侧栏 ✅
- [x] **M5 发布**：`tauri build` 打包 + GitHub Release v0.1.0（含 exe/msi/setup）

---

## 2026-11-18

### 已发布：v0.7.1（GitHub + Gitee，修复 Windows PDF 页脚）

- Windows 导出 PDF 可直接选路径，按 A4 版式保存。页眉显示日期和标题，页脚只显示页码。
- 9 项前端测试和 6 项 Rust 测试通过。实际导出的 5 页 A4 样稿均已移除内部地址。
- 源码及 `v0.7.1` 标签已同步。两端均将此版本列为最新版，公开下载的 Windows x64 安装包和免安装版均通过 SHA-256 校验。
  [GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.7.1) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.7.1)

## 2026-11-12

### 已发布：v0.7.0（GitHub + Gitee，多项目工作区与 Git 历史）

- 同一工作区可添加多个文件夹，目录树可分别展开，重启后恢复项目列表和当前项目。
- 源代码管理支持切换项目。提交历史滚动分页，打开提交可查看变更文件、差异和历史原文。
- 9 项前端测试、6 项 Rust 测试及多项目与 Git 历史的浏览器验证通过，已构建 Windows x64 安装包与免安装版。
- 源码及 `v0.7.0` 标签已同步，两端均将此版本列为最新版，公开下载的附件通过 SHA-256 校验。
  [GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.7.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.7.0)

### 已发布：v0.6.0（GitHub + Gitee，代码工作区与自动下载）

- 左侧活动栏切换资源管理器和 Git，目录树可展开与筛选，源码标签显示路径、行号与高亮。
- Git 按暂存区与工作区分组，当前分支显示在底栏，差异在主编辑区按行展示。
- 启动后检查并下载后续 Windows 更新，可从底栏查看进度，下载完成后定位安装包并手动安装。
- 9 项前端测试、5 项 Rust 测试和工作区浏览器验证通过，已构建 Windows x64 安装包及免安装版。
- 源码及 `v0.6.0` 标签已同步，两端均将此版本列为最新版，公开下载的两份附件均通过 SHA-256 校验。
  [GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.6.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.6.0)

## 2026-11-09

### 已发布：v0.5.0（GitHub + Gitee，Word 文档导出）

- 在「导出」菜单新增「导出 Word（.docx）」，支持当前 Markdown 内容及尚未保存的修改。
- 将标题、列表、表格、链接和代码转换为可编辑内容，嵌入可读取的图片，保留公式和 Mermaid 源码。
- 9 项前端测试和 3 项 Rust 测试通过，已构建 Windows x64 安装包及免安装版。
- 源码及 `v0.5.0` 标签已同步。两端下载的安装包和免安装版均通过 SHA-256 校验。
  [GitHub](https://github.com/caoqianming/dotdown/releases/tag/v0.5.0) · [Gitee](https://gitee.com/caoqianming/dotdown/releases/tag/v0.5.0)

## 2026-11-05

### 已发布：v0.4.0（GitHub + Gitee，代码库与 Git 阅读）
- 新增文件夹侧栏，支持按目录浏览、返回上级和筛选当前目录。
- 源码以只读标签显示行号、语言高亮和查找，复用多标签、最近打开与会话恢复。
- 新增本地 Git 分支、变更、暂存区 / 工作区差异、未跟踪文件内容及最近 30 条提交。
- 增加目录边界、二进制 / 编码 / 大文件检查，以及 Git 超时、输出限制和安全参数。
- Rust 3 项测试与原有公式渲染 9 项测试通过，前端构建通过。
- 同步应用版本、npm / Cargo 锁文件至 0.4.0；`npm run tauri build` 通过，生成 Windows x64 安装包及免安装版。
- 源码与 `v0.4.0` 标签已同步 GitHub / Gitee，两端安装包与免安装版下载后均通过 SHA-256 校验：
  <https://github.com/caoqianming/dotdown/releases/tag/v0.4.0>、
  <https://gitee.com/caoqianming/dotdown/releases/tag/v0.4.0>。

## 2026-09-18

### 已发布：v0.3.7（GitHub + Gitee）
- 修复编号列表未缩进续行及段落内的 `\[...\]` 显示为原始文本的问题，保留列表编号与归属。
- 使用 span 包装段落内公式，避免嵌套 p 标签；预览和 HTML 导出共用修复。
- 按截图增加多公式列表、段落内公式、代码、转义及段落边界测试，全部 9 项通过。
- 同步应用版本及 npm/Cargo 锁文件至 0.3.7。
- `npm run tauri build` 通过，生成 Windows x64 安装包与免安装版。
- 源码及标签已同步 GitHub 和 Gitee，两端发布资产均通过 SHA-256 校验：
  <https://github.com/caoqianming/dotdown/releases/tag/v0.3.7>、
  <https://gitee.com/caoqianming/dotdown/releases/tag/v0.3.7>。

### 已发布：v0.3.6（GitHub + Gitee）
- 再次双击 Markdown 文件时，现有窗口先显示并解除最小化，再聚焦到前台。
- 支持 `\(...\)` 行内与 `\[...\]` 块级公式，预览与 HTML 导出共用；保留代码、转义和原有美元分隔符行为。
- 新增 6 项公式解析回归测试，`node --test tests/math-delimiters.test.mjs` 通过；前端构建与 Rust 编译检查通过。
- 同步应用版本及 npm/Cargo 锁文件至 0.3.6。
- `npm run tauri build` 通过，生成 `Dotdown_0.3.6_x64-setup.exe` 与免安装 `dotdown.exe`。
- 源码与 tag 已推送 GitHub，Release 两项资产均核对大小及 SHA-256 后发布：
  <https://github.com/caoqianming/dotdown/releases/tag/v0.3.6>。
- Gitee 源码、tag 与两项发布资产已同步：
  <https://gitee.com/caoqianming/dotdown/releases/tag/v0.3.6>。
- 根据用户确认更新网络约定：北京时间上午 9 点后即可推送 Gitee，无需等下午。

## 2026-07-23

### 已发布：v0.3.5（GitHub；Gitee 待下午补）
- 版本号三处同步升至 0.3.5（package.json / tauri.conf.json / Cargo.toml），
  `tauri build` 出 `Dotdown_0.3.5_x64-setup.exe`（NSIS 4.54MB）与免安装 `dotdown.exe`（11.56MB）。
- tag `v0.3.5` 推 GitHub，REST API 建 Release 并上传两资产：
  <https://github.com/caoqianming/dotdown/releases/tag/v0.3.5>。
- 坑：PowerShell `Invoke-RestMethod` 不认会话内设置的 `HTTP_PROXY` 环境变量（.NET 代理
  在进程启动时定型），须显式传 `-Proxy "http://127.0.0.1:7897"`。
- 上午 Gitee 照例连不上：源码推送、tag 与 Release **待下午补**。

### 新功能：标签右键菜单
- 标签上右键弹出自绘菜单：关闭 / 关闭其他 / 关闭右侧 / 关闭已保存 / 关闭全部，
  有路径的标签另有「复制文件路径」；无可关对象的项置灰。
- 批量关闭逐个复用 `closeTab`（未保存的逐个弹确认，全关后自动留一个空白标签）。
- 菜单贴鼠标定位并防出界，点击外部 / Esc / 窗口失焦即关闭；样式沿用下拉菜单变量，
  深浅主题通用。

## 2026-07-10

### 新功能：右键「新建」子菜单出现 Markdown 项
- `installer-hooks.nsh` 注册 `.md\ShellNew`（NullFile）：资源管理器右键 → 新建 →
  Markdown，建空文件原地改名，双击按默认程序打开。卸载钩子同步清理。
- 首版还做了目录右键「新建 Markdown 并打开」（`Directory\shell` + 后端 `--new <目录>`
  参数一步建档并启动），经讨论**砍掉**：Win11 精简菜单埋得深，且与「新建→双击」的
  系统习惯重复；Rust 侧相应逻辑一并回退，零残留。
- 注：ShellNew 随安装包写注册表，需**安装新包后生效**；未出现可重启资源管理器。

## 2026-07-09

### 已发布：v0.3.4 双平台
- 源码 + tag `v0.3.4` 推 GitHub 与 Gitee（下午网络正常，Gitee 顺带补上缺失的 `v0.2.4` tag）；
  `tauri build` 出 `Dotdown_0.3.4_x64-setup.exe`（NSIS 4.54MB）与免安装 `dotdown.exe`（11.56MB）。
- 两端 Release 均经 PowerShell `Invoke-RestMethod` 创建并上传两资产（GitHub token 取自
  git credential、Gitee 读 `GITEE_TOKEN` 且 access_token 放 URL 查询串），一次成功。

### 新功能：双向滚动同步 + 大纲定位编辑器（行映射，v0.3.4）
- **行映射基础设施**：markdown-it `core.ruler` 注入 `data-line`（块级 token 的源码起始行），
  预览元素与源码行从此可互相定位——这是本次的架构重点，后续"点预览跳编辑"类交互都建其上。
- **滚动同步重写**：原纯比例映射在 KaTeX/Mermaid 引入后严重失真（5 行源码渲染出几百像素图表）。
  改为相邻锚点间线性插值，并补上**预览 → 编辑器反向同步**；顶/底强制对齐、无锚点回退比例、
  仅分栏模式启用。`claimScroll` owner 锁防两侧回环互拽。
- **大纲点击**：除滚动预览外，同时把编辑器光标定位到对应源码行（`suspendScrollSync` 防互拽）。
- `rawImagePaths` 更名 `exportRender`：导出渲染统一跳过图片重写与 `data-line` 注入。
- 详见 `design.md §4.7`。`tsc` ✅、`vite build` ✅。版本 → v0.3.4。

## 2026-06-29（续）

### 已发布：v0.3.3 双平台
- 源码 + tag `v0.3.3` 推 GitHub 与 Gitee；`tauri build` 出 `Dotdown_0.3.3_x64-setup.exe`（NSIS 4.53MB）
  与免安装 `dotdown.exe`（11.56MB）——两者较前明显增大，因引入 Mermaid/KaTeX。
- 两端 Release 均经 REST API 创建并上传两资产；本次用 **PowerShell `Invoke-RestMethod`**
  （GitHub token 取自 git credential、Gitee 读 `GITEE_TOKEN`），JSON body 直接成功、中文不乱码，
  比以往 curl/Python 绕法干净。
- 发行说明合并记录 v0.3.2（KaTeX/Mermaid，未单独发版）与 v0.3.3（设置面板）。

### 新功能：统一设置面板（v0.3.3）
- 工具栏加齿轮按钮，开**设置弹窗**汇集配置，改动即时生效 + 持久化：主题（浅/深/系统）、
  编辑器字号（11–24px）、预览字号（12–24px）、编辑器自动换行、默认展开大纲，外加「恢复默认」。
- 字号/换行经 CodeMirror `Compartment`（`fontCompartment`/`wrapCompartment`）运行时 reconfigure；
  预览字号走 `.markdown-body` 的 `--preview-font` CSS 变量。原 `EditorView.lineWrapping` 改为可关。
- 多标签一致性：`activate`/`reloadTabFromDisk` 里「只重配主题」改成 `reconfigureEditor()`，
  一次对齐主题/字号/换行三个 Compartment。存储沿用一项一个 localStorage key，仅 UI 收敛。
- 详见 `design.md §4.22`。`tsc` ✅、`vite build` ✅。版本 → v0.3.3。

## 2026-06-29

### 新功能：数学公式 + 流程图（v0.3.2）
- **KaTeX 数学公式**：接 `@vscode/markdown-it-katex`，`$...$` 行内、`$$...$$` 块级，
  `md.render` 阶段同步渲染；`import "katex/dist/katex.min.css"` 带样式与字体。`throwOnError:false`
  非法公式显红字不崩。详见 `design.md §4.21`。
- **Mermaid 流程图**：覆写 `fence` 把 ```` ```mermaid ```` 出成 `<pre class="mermaid">` 占位，
  `renderPreview` 末尾 `runMermaid()` 异步 `mermaid.render` 取 SVG 回填。`mermaidSeq` 防快速编辑
  竞态，`data-done` 控制渲染前隐藏/错误红字，主题随明暗切换重渲染。
- **导出适配**：HTML 导出把 Mermaid 内联成 SVG（自包含离线可看）、含公式时加 KaTeX CDN 样式；
  PDF 导出在深色+有图表时临时转浅色重渲染再打印。欢迎文档加了公式/流程图示例。
- 依赖 +3：`katex` / `@vscode/markdown-it-katex` / `mermaid`（Mermaid 各图表类型按需懒加载分块）。
- `tsc` ✅、`vite build` ✅。版本 → v0.3.2。

## 2026-06-17

### 已发布：v0.3.1 双平台
- 打 tag `v0.3.1`，源码 + tag 推 GitHub 与 Gitee；`tauri build` 出 `Dotdown_0.3.1_x64-setup.exe`（NSIS 2.8MB）
  与免安装 `dotdown.exe`（9.8MB），两边各建 Release 并上传两资产。
- Gitee 经 API v5 上传成功（access_token 放 URL 查询串；本次网络上午即恢复）。

## 2026-06-16（再续）

### 新功能：分栏宽度可拖动（v0.3.1）
- 分栏模式下拖动中线即可调左右宽度：`.divider` 由隐形改成 6px 可见手柄（`col-resize`、hover/拖动高亮，仅分栏显示）。
- 两栏宽度改由 `.panes` 的 `--ed` / `--pv`（flex-grow）按比例分配；拖动算占比（夹 0.15~0.85）、存 `localStorage`（`dotdown.split`），重启沿用；双击中线恢复 50/50。
- 拖动期 `body.is-resizing` 全局禁选，松手 `forceRepaint` 兜底重绘。详见 `design.md §4.20`。

### 新功能：外部改动检测（v0.3.1）
- 运行期间别的编辑器改了已打开文件，Dotdown 现在能感知了：监听窗口 `onFocusChanged`，
  **重新聚焦时** `checkExternalChanges()` 逐个比对已打开文件的磁盘内容。
- 干净标签静默重载（换入磁盘内容、`lastSaved` 对齐）；有未保存修改的冲突标签弹窗让用户选
  「重载（放弃本地）」或「保留本地修改」（保留时记下磁盘状态避免重复弹窗）。
- `checkingExternal` 防重入、标签数组快照防 await 期间变动、文件读不到则忽略。详见 `design.md §4.19`。
- `tsc` ✅。版本 → v0.3.1。

## 2026-06-16（续）

### 已发布：v0.3.0 双平台
- 打 tag `v0.3.0`，源码 + tag 推 GitHub 与 Gitee；两边各建 Release 并上传
  `Dotdown_0.3.0_x64-setup.exe`（NSIS 2.8MB）与免安装 `dotdown.exe`（9.8MB）。
- 下午 Gitee 网络正常，二进制经 API v5 上传成功（token 放 URL 查询串）。

### 新功能：查找替换 + 字数统计 + 导出 HTML + 标签拖拽重排（v0.3.0）
- **查找替换**：搜索条加三角切换 + 替换行（替换输入 + 「替换」/「全部」），`Ctrl+H` 展开。
  复用 `@codemirror/search` 的 `replaceNext`/`replaceAll`（设置含 `replace` 字段的 `SearchQuery`）。
  仅编辑器有效，预览模式隐藏替换。详见 `design.md §4.15`。
- **字数统计**：底部状态栏实时显示「字数 · 字符 · 行」，有选区追加「已选 N 字」。CJK 按字、
  拉丁字母/数字串按词。编辑器 `updateListener`（docChanged/selectionSet）+ 切标签刷新。详见 §4.16。
- **导出 HTML**：渲染自包含单文件（内联浅色 `EXPORT_CSS`），默认存源文件同级同名。
  导出时 `rawImagePaths=true` 跳过 `convertFileSrc`、保留相对 `assets/…` 路径。详见 §4.17。
- **导出菜单**：PDF / HTML 合并到工具栏「导出 ▾」下拉（复用「最近」下拉样式），`Ctrl+P` 仍直达 PDF。
- **标签拖拽重排**：标签 `draggable`，HTML5 拖放调 `reorderTab` 重排数组并持久化。详见 §4.18。
- 路线图 §7 余项全部完成。`tsc` ✅、`vite build` ✅。

## 2026-06-16

### 新功能：最近打开历史（v0.2.7）
- 工具栏新增「最近 ▾」下拉,列出近期打开/保存过的已存盘文件,点击经 `loadPath` 一键重开。
- 存于 `localStorage`（`dotdown.recent`,仅路径,去重置顶限长 15）;`loadPath`/`writeTo`
  成功时记录,打开失败时自动剔除失效条目。与会话恢复正交。
- 详见 `design.md §4.14`。

### 新功能：图片支持（显示 + 粘贴/拖入）（v0.2.6）
- **本地图片显示**：覆写 markdown-it 的 `image` 渲染规则，本地路径（相对/绝对/`C:/…`）经
  `convertFileSrc` 重写为 asset 协议；外部链接（`http(s)`/`data:`/`//`）原样保留。相对路径以
  当前标签文件所在目录为基准解析（含 `.`/`..` 归一）。需开启 `assetProtocol`（scope `**`）并为
  `tauri` crate 加 `protocol-asset` feature。
- **粘贴图片**：监听编辑器 `paste`，剪贴板含图片时落盘到文档同级 `assets/image-<ts>-<n>.<ext>`
  并插入 `![](assets/…)`；未保存文档先提示并走「另存为」确定 `assets/` 落点，取消则放弃插入
  （不退回内联 base64——会把图片整段塞进 `.md`、撑大文件）。
- **拖入图片**：扩展 `onDragDropEvent`——`.md` 仍新开标签，图片文件则复制到 `assets/` 并插入引用；
  无文档路径时引用原始绝对路径。预览模式下插入自动切到分栏以便确认。
- 新增 Rust 命令 `write_bytes`（粘贴字节落盘）与 `copy_file`（拖入文件复制），共用 `ensure_parent`。
- 详见 `design.md`。

---

## 2026-06-15

### 体验：打开/新建文档自动切分栏
- 默认预览模式下编辑器不可见——打开文件只能看不能改、新建空白文档无处下笔。
- 打开文件（`loadPath`：对话框/拖拽/双击关联）与用户主动新建（Ctrl+N/T、「新建」按钮，
  新增 `newBlankDoc`）后切到 `split`；会话恢复与关到最后一个标签的占位空白不强切，尊重记住的模式。
- 详见 `design.md §4.3`。

### 新功能：查找（编辑器 + 预览统一搜索条）
- `Ctrl+F`（或工具栏「查找」）唤起浮于面板右上角的搜索条，**搜索目标随视图模式分派**：
  - 预览模式：`TreeWalker` 遍历预览 DOM，命中片段包 `<mark>` 高亮，逐个跳转，计数「当前/总数」。
  - 编辑/分栏：驱动 `@codemirror/search`（`setSearchQuery` + `findNext/findPrevious`），
    用 `SearchQuery.getCursor` 统计总数；不开 CM 自带面板，统一自定义搜索条。
- 交互：输入即时搜索；`Enter`/`Shift+Enter` 下/上一个；`Esc` 关闭。打印时隐藏搜索条。
- 细节：关闭/切目标时还原 `<mark>` 并清空编辑器查询；`renderPreview`/`setMode` 会重跑当前查询，
  避免预览重建丢高亮。新增直接依赖 `@codemirror/search`（原为 codemirror 元包的传递依赖）。
- 替换暂未做（路线图保留「查找替换」）。详见 `design.md §4.12`。

## 2026-06-11（续 2）

### 已发布：v0.2.3（体验修复）
- 打 tag `v0.2.3`：GitHub 建 Release 并上传 NSIS 安装包 + 免安装 exe；源码+tag 也推了 Gitee
  （Gitee Release 二进制因上午 gitee 不可用未传，留作手动补）。

## 2026-06-12

### 修复：扩展屏（双屏 DPI 不同）下预览右侧被裁掉（v0.2.4）
- 现象：双击 md 在扩展屏打开，窗口右侧大片不显示；**手动双击标题栏（最大化）就好了**。
- 根因：扩展屏与主屏**缩放比例不同**，窗口以非最大化尺寸在扩展屏首次出现时按错误的
  栅格化比例渲染 → 右侧裁掉。这是窗口/画面层问题，`forceRepaint` 的 DOM 重绘治不了。
- 踩坑（两次没中）：① 1px `set_size` 抖动——太小无效，且最大化窗口 set_size 被系统忽略；
  ② 最大化状态切换但**切回了非最大化**——非最大化正是坏状态，等于又坏回去（用户："抖了一下还是不全"）。
- 最终修法：前端首屏渲染后 `invoke("fix_webview_paint")`，后端 `nudge_repaint()` 仅当窗口落在
  **非主显示器**（`on_secondary_monitor`）时**把窗口最大化并保持**（复刻用户手动双击标题栏）。
  **关键：最终停在最大化状态**。仅扩展屏触发，主屏不受影响。详见 `design.md §4.6`。
- 经验：定位前先问用户两点——"修好后窗口是最大化还是还原" + "两屏缩放是否相同"，直接锁定根因，
  少打两次没用的包。

### 体验修复：大纲默认展开 + 预览不重绘
- **大纲默认展开**：启动时 `OUTLINE_KEY` 无记录则默认展开（仅当用户上次显式关闭 `"0"`
  才保持收起）。
- **WebView2 局部不重绘**：预览（尤其下半部分）渲染后偶发空白，拖动/缩放窗口才刷新。
  新增 `forceRepaint()`——同一 JS 任务内切一次预览 `display` 触发同步重排+重绘（中间态不被
  绘制，无闪烁，保留滚动位置）；在 `renderPreview` / `setMode` / `setOutline` 后调用。

## 2026-06-11（续）

### 已发布：v0.2.2 双平台
- 打 tag `v0.2.2` 推 GitHub + Gitee；两边各建 Release，上传 `Dotdown_0.2.2_x64-setup.exe`
  （NSIS 2.8MB）与免安装 `dotdown.exe`（9.8MB）。
- 两仓库补充简介描述（GitHub 经 stored credential、Gitee 经 API v5）；Gitee 描述含中文，
  注意 `--data-urlencode` 直传命令行会被外层 shell 二次编码成乱码，**改用 `description@文件`
  从 UTF-8 文件读取**才正确。
- 打包踩坑：旧的 `target/` 缓存里残留更名前路径 `D:\projects\mdview\...` 导致首次
  `tauri build` 读取插件权限失败；`cargo clean` 后全量重编通过。

### 已完成：更新检查（轻量方案，v0.2.2）
- 关于弹窗加「检查更新」按钮 + 状态文案；启动时静默检查一次（仅有新版时弹关于窗提示）。
- 取版本：当前 `getVersion()`，远端取发行版 `tag_name`——**优先 Gitee**
  （`gitee.com/api/v5/...releases/latest`，国内快），失败回退 GitHub。
- `compareVersion()` 语义化逐段比较；有新版显示 `发现新版本 vX · 去下载`，
  用 `openUrl()`（`tauri-plugin-opener`）打开对应发行版页面（Gitee 命中开 Gitee）。
- 网络走 webview `fetch`（CSP=null 放行）；`opener:default` 含 `allow-default-urls`，
  无需改 capabilities。详见 `design.md §4.11`。
- **Gitee 镜像上线**：`https://gitee.com/caoqianming/dotdown.git`（国内下载提速）。

## 2026-06-11

### 修复（v0.2.1）
- **CRLF 文件被误判为已编辑**：CodeMirror 把文档规范化为 LF，而基准 `lastSaved` 仍是
  CRLF，导致 `isDirty` 恒为真（显示 ● + 关闭误报）。`isDirty` 改为按 `eol()` 规范化后比较。
- **关掉最后一个标签会重现欢迎文档**（显得未命名关不掉）：改为留一个空白未命名。
- **默认视图改为预览模式**，并记住上次选择（`localStorage` key `dotdown.mode`）。

### 已完成：导出 PDF + 文件关联（v0.2.0）
- **导出 PDF**：`window.print()` + `@media print`（只输出预览、强制浅色、代码块保留高亮、
  避免跨页截断）；工具栏「导出PDF」按钮 / Ctrl+P；PDF 默认文件名取自文件名。
- **文件关联 / 双击打开**：`bundle.fileAssociations` 注册 `.md/.markdown/.mdown`；
  `tauri-plugin-single-instance` 转发二次启动的文件到现有窗口；后端 `initial_file`
  读取启动参数，前端 `listen("open-file")` + 启动时打开。
- **右键「用 Dotdown 打开」**：NSIS 钩子 `installer-hooks.nsh` 写 `SystemFileAssociations`
  注册表项（卸载删除）。
- 版本号升至 **0.2.0**。
- 打包目标改为**仅 NSIS**：WiX/MSI 带文件关联时 `light.exe` 打包失败，且右键钩子本就只用于 NSIS。
- **修复安装后“缺 web dll”**：GNU 构建动态依赖 `WebView2Loader.dll`，安装包未带 → 启动报错。
  改用 `rust-toolchain.toml` 固定 **MSVC** 工具链，WebView2 loader 静态链接，exe 自包含
  （10MB，安装包 2.9MB）；dumpbin 确认依赖里已无 `WebView2Loader.dll`。
- 注：文件关联/右键菜单需**安装新包后生效**。

### 更名：mdview → Dotdown
- 全量替换：productName / 包名 / crate 名（`dotdown_lib`）/ identifier
  (`com.caoqi.dotdown`) / 窗口标题 / 关于弹窗 / localStorage key（`dotdown.*`）/ 文档。
- 更新应用图标（`tauri icon` 重新生成）。
- GitHub 仓库 `mdview` 重命名为 `dotdown`。

### 已完成：M5 发布
- `npm run tauri build` 生成 release 产物：`mdview.exe`、`mdview_0.1.0_x64_en-US.msi`、
  `mdview_0.1.0_x64-setup.exe`。
- 源码推送到 GitHub（`caoqianming/mdview`，HTTPS）。
- 经 REST API 创建 Release `v0.1.0`，上传 exe / msi / setup 三个资产。
- 新增「关于/帮助」弹窗、面向 GitHub 的 README、MIT LICENSE。

### 已完成：扁平化图标 + 大纲侧栏
- **图标**：新增 `app-icon.svg`（扁平蓝底圆角方 + 白色 Markdown 标志），`tauri icon`
  生成全套；主题按钮改用 Lucide 扁平 SVG（sun/moon/monitor）。移除移动端图标目录。
- **大纲侧栏**：从渲染后的预览提取 h1–h6 生成可点击跳转的 TOC，按层级缩进；
  工具栏按钮 / Ctrl+\ 开关，开关状态持久化。`setMode` 改用 classList 避免清掉
  `outline-open`。
- 验证：`tsc` ✅、`tauri dev` 启动成功 ✅。

### 已完成：深色模式
- 三态切换：浅色 / 深色 / 跟随系统，工具栏按钮循环切换（☀️/🌙/🖥️），选择持久化。
  - [x] CSS 变量 + `:root[data-theme="dark"]` 覆盖；编辑器用 oneDark（Compartment 运行时切换）
  - [x] `index.html` 内联脚本首屏前定主题，避免启动闪白
  - [x] 跟随系统时监听 `prefers-color-scheme` 变化即时生效
  - [x] 切换标签时按当前主题重配编辑器 state
  - [x] 验证：`tsc` ✅、`tauri dev` 启动成功 ✅

### 已完成：M4 会话恢复（重启还原标签）
- localStorage 持久化（key `mdview.session`），详见 design.md §4.4。
  - [x] 干净已存盘文件只存路径、重启从磁盘重载；脏/未命名标签连内容一起存
  - [x] 保存时机：结构性操作即时 + 编辑防抖 500ms + beforeunload 兜底
  - [x] 文件被外部删除则跳过；恢复后还原 activeIndex
  - [x] 抽出 `createTab`/`activate`，新建与恢复复用
  - [x] 验证：`tsc` ✅、`tauri dev` 启动成功 ✅

### 已完成：M3 多标签页
- 实现：单 `EditorView` + 每标签独立 `EditorState`（详见 design.md §4.2）。
  - [x] 标签数据模型与全局状态（`tabs` / `activeId` / `tabSeq`）
  - [x] 标签栏 UI（名称 + dirty 点 + 关闭按钮 + `+` 新建按钮）
  - [x] 新建 / 打开（按路径去重）/ 切换 / 关闭 标签；关到 0 个自动新建空白
  - [x] dirty 判定改为按标签计算（`docOf` / `isDirty`）
  - [x] 快捷键 Ctrl+T / Ctrl+N 新建、Ctrl+W 关闭
  - [x] 拖拽多文件 → 每个文件一个标签
  - [x] 验证：`tsc` ✅、`tauri dev` 启动成功 ✅
- 下一步候选：M4（深色模式 / 大纲侧栏 / 会话恢复）。

### 文档
- 新增 `design.md`（架构/数据模型/决策）与 `process.md`（本文件）。

### 已完成：M1 + M2（初始提交 `6bd1eb8`）
- Tauri 2.11 + Vanilla TS + Vite 脚手架，统一命名为 `mdview`。
- Rust 命令 `read_file` / `write_file` + `plugin-dialog`。
- CodeMirror 6 编辑 + markdown-it 渲染（GFM / 任务列表 / highlight.js）。
- 新建/打开/保存/另存为、视图切换、滚动同步、拖拽打开、未保存提醒。
- 工具链坑：GNU `ld` 导出上限 → `crate-type=["rlib"]` 绕过。
- 验证：`tsc` ✅、`cargo build` ✅、`tauri dev` 启动成功 ✅。
