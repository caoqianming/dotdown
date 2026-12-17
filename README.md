<div align="center">

<img src="app-icon.svg" width="96" alt="Dotdown logo" />

# Dotdown

轻量的 Markdown 预览 / 编辑桌面小工具，用 [Tauri 2](https://v2.tauri.app/) 打造。

![Tauri](https://img.shields.io/badge/Tauri-2-24C8DB?logo=tauri&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-1.93-000000?logo=rust&logoColor=white)
![Platform](https://img.shields.io/badge/Platform-Windows-0078D6?logo=windows&logoColor=white)
![License](https://img.shields.io/badge/License-MIT-green)

</div>

## ✨ 功能

- **分栏编辑** — 左侧源码（CodeMirror 6）+ 右侧实时预览（markdown-it）
- **代码库阅读** — 在「更多」或资源管理器中添加项目文件夹。各项目可独立展开并筛选文件。拖动项目名右侧的六点手柄调整顺序，或聚焦手柄后按上下方向键。重启后恢复项目顺序，用项目右侧的 × 可将它从工作区移除。
- **项目文件编辑** — 在资源管理器中单击选择文件，双击或按 Enter 打开编辑。按 `Ctrl+S` 保存，`Ctrl+Shift+S` 另存为，`Ctrl+H` 查找替换。源码支持语法高亮，右侧缩略图可点击或拖动定位。行号旁和缩略图显示已保存内容相对 Git 最近一次提交的改动，绿色为新增，蓝色为修改，红色为删除位置。
- **Git 阅读** — 在源代码管理中切换项目、查看分支和暂存区、工作区的变更。点击历史提交即可在该记录下方展开文件列表，点击文件在编辑区查看差异或历史内容。需安装 Git 并加入 PATH。
- **远程仓库** — 在「源代码管理 → 远程仓库」查看各仓库的同步状态。↑ 表示待推送的提交数，↓ 表示待拉取的提交数。悬停查看地址，右键可复制地址或在浏览器中打开。点击分组右侧的 ↻ 执行 Fetch，查看检查时间和更新后的状态。
- **项目终端** — 点击左侧终端图标打开当前项目的 PowerShell。用加号新建会话，下拉框切换会话，垃圾桶结束当前会话。每个项目从「终端 1」开始编号，新建时优先补上空号。点击标题栏箭头可收起或展开当前会话，收起面板或切换项目时后台命令继续运行。
- **多标签页** — 再次打开同一路径会切回已有标签。同名文件在标签上显示目录以便区分，悬停可查看完整路径。● 表示有未保存的修改。
- **会话恢复** — 重启自动还原上次打开的标签
- **外部改动检测** — 在终端或其他编辑器保存文件后，已打开的源码、文档和展开的目录会自动更新。暂存、提交或切换分支后，Git 面板和打开的工作区差异也会同步。有未保存的文档修改时，可选择保留或重载。
- **最近打开** — 在「更多 → 最近打开」中选择文件，可重新打开最近访问的文件。
- **大纲侧栏** — 标题目录，点击同时跳转预览与编辑器对应位置
- **深色模式** — 浅色 / 深色 / 跟随系统三态切换
- **设置面板** — 在「更多 → 设置」中调整主题、编辑器/预览字号、自动换行、大纲默认展开，改动即时生效
- **视图切换** — 编辑 / 分栏 / 预览；编辑器 ↔ 预览**双向**滚动同步（按源码行精确映射，长图表/公式不跑偏）；大纲开关与三种视图位于文档页签右侧，打开、新建、切换文档和重启后沿用选择
- **分栏可调宽** — 分栏模式拖动中线调整左右宽度（双击中线恢复均分），比例记忆
- **标签拖拽** — 拖动标签即可重排顺序
- **标签右键菜单** — 关闭其他 / 关闭右侧 / 关闭已保存 / 关闭全部，另可复制文件路径
- **查找替换** — `Ctrl+F` 查找、`Ctrl+H` 替换，编辑器与预览均可逐个高亮跳转（按当前视图分派；替换仅编辑器）
- **字数统计** — 底部状态栏实时显示字数 / 字符 / 行，选区另计「已选 N 字」
- **GitHub 风格渲染** — 表格、任务列表、代码高亮（highlight.js）
- **数学公式** — `$...$` / `\(...\)` 行内、`$$...$$` / `\[...\]` 块级，KaTeX 渲染
- **流程图** — ` ```mermaid ` 代码块用 Mermaid 渲染为图表，随主题明暗切换
- **导出 PDF / HTML / Word** — 在工具栏「更多」中选择 PDF、自包含 HTML 或可编辑的 Word（.docx）。Windows 上可直接选择保存路径并按 A4 版式导出 PDF，页脚只显示页码。Word 导出保留标题、列表、表格、链接和代码，嵌入可读取的图片，公式与 Mermaid 图表保留源码。
- **文件关联** — 双击 `.md` 或右键「用 Dotdown 打开」，在现有窗口开新标签
- **右键新建** — 资源管理器右键「新建」子菜单直接新建 Markdown 文件，双击即可在 Dotdown 打开
- **文件操作** — 空白工作区可以直接打开文件。在左侧文件树中右键新建任意类型的文件或文件夹。右键文件时在其所在目录创建，右键文件夹时在该文件夹内创建。
- **拖出上传** — 在文件树里用 `Ctrl` 点击增减选项，用 `Shift` 点击连续选择。按住任一选中项，拖到已连接的 DotShell 右侧文件面板即可上传。文件和文件夹可混选，选中的目录会连同内容一起传递。
- **图片** — 本地图片自动显示（相对/绝对路径）；粘贴或拖入图片自动落盘到文档同级 `assets/` 并插入引用（未保存文档会先提示保存，避免内联 base64 撑大文件）
- **拖拽打开** — 把 `.md` 文件拖进窗口即可打开；拖入图片则插入到当前文档
- **应用内升级** — 自动检查并下载适配的 Windows 安装包，顶部工具栏显示进度。下载完成后，点击「更新并重启」即可安装。
- **关于 / 帮助** — 内置弹窗展示功能介绍与快捷键

## ⌨️ 快捷键

代码库阅读支持 UTF-8 文本，单个文件和 Git 查询输出上限为 2 MiB。二进制文件和非 UTF-8 文件会提示无法阅读；目录浏览跳过符号链接和 `.git`。

Git 状态默认使用本地记录。分支名旁的数字对应上游分支，其他远程仓库与本地同名分支比较。只有手动刷新「远程仓库」才会获取对应分支的更新，不会合并、推送或改动工作区文件。检查时间仅在当前会话内保留。

| 快捷键              | 功能         |
| ------------------- | ------------ |
| `Ctrl+N` / `Ctrl+T` | 新建标签     |
| `Ctrl+O`            | 打开         |
| `Ctrl+S`            | 保存         |
| `Ctrl+Shift+S`      | 另存为       |
| `Ctrl+W`            | 关闭当前标签 |
| `Ctrl+\`            | 开关大纲侧栏 |
| `Ctrl+F`            | 查找         |
| `Ctrl+H`            | 替换（编辑器）|
| `Ctrl+P`            | 导出 PDF     |

## 🧱 技术栈

| 层    | 选型                                                          |
| ----- | ------------------------------------------------------------- |
| 外壳  | Tauri 2（Rust 后端：原生对话框 + 文件读写命令）               |
| 前端  | Vanilla TypeScript + Vite 6                                   |
| 编辑器 | CodeMirror 6（`@codemirror/lang-markdown`）                  |
| 渲染  | markdown-it + `markdown-it-task-lists` + highlight.js + KaTeX + Mermaid |

## 🚀 开始

### 环境要求

- [Node.js](https://nodejs.org/)（18+）
- [Rust](https://www.rust-lang.org/tools/install) 工具链
- 平台依赖见 [Tauri 前置条件](https://v2.tauri.app/start/prerequisites/)（Windows 需 WebView2 + MSVC/GNU 构建工具）

### 开发

```bash
npm install
npm run tauri dev     # 开发模式（前端热重载）
```

### 打包

```bash
npm run tauri build   # 生成发布版
```

构建产物位于 `src-tauri/target/release/`：

- 免安装可执行文件：`dotdown.exe`
- 安装包（NSIS）：`bundle/nsis/Dotdown_<版本>_x64-setup.exe`

> 仅打 NSIS 安装包：它支持文件关联并承载右键菜单钩子；WiX/MSI 在带文件关联时打包失败，故移除。

## 📁 项目结构

```
dotdown/
├─ index.html          # 应用外壳
├─ src/
│  ├─ main.ts          # 标签 / 编辑器 / 预览 / 文件 / 主题 / 大纲 / 会话
│  └─ styles.css       # 样式（CSS 变量 + 明暗主题）
├─ src-tauri/
│  ├─ src/lib.rs       # Rust 命令：read_file / write_file
│  ├─ Cargo.toml       # crate-type = ["rlib"]（见下方说明）
│  └─ tauri.conf.json  # 应用配置 / 权限
├─ app-icon.svg        # 应用图标源文件（tauri icon 生成全套）
├─ design.md           # 设计文档
└─ process.md          # 进度记录
```

## ⚠️ Windows 工具链说明

项目用 `src-tauri/rust-toolchain.toml` 固定 **MSVC 工具链**
（`stable-x86_64-pc-windows-msvc`）：MSVC 会把 WebView2 loader 静态链接，生成自包含
exe；若用 GNU 构建则会**动态依赖 `WebView2Loader.dll`**，安装后可能报缺 dll。
构建前请先安装 [VS C++ 生成工具](https://visualstudio.microsoft.com/visual-cpp-build-tools/)。

> `Cargo.toml` 的 `crate-type` 保留为 `["rlib"]`（桌面端足够，MSVC/GNU 均可）。
> 仅打 NSIS 安装包（WiX/MSI 带文件关联时打包失败）。

## 📥 下载

发行版同时发布到 **Gitee**（国内更快）与 **GitHub**，二选一下载安装包即可：

- Gitee：<https://gitee.com/caoqianming/dotdown/releases>
- GitHub：<https://github.com/caoqianming/dotdown/releases>

应用在启动、恢复联网以及运行期间每小时检查更新，也可在「关于」里手动检查。同版本优先从 Gitee 下载，失败时尝试 GitHub。点击顶部「更新并重启」后，Dotdown 保存打开的文档及未保存的编辑，启动安装并重启。运行中的终端会话会随应用关闭。

## 🗺️ 路线图

- [x] 查找替换（编辑器 + 预览统一搜索条）
- [x] 图片：本地显示 + 粘贴/拖入落盘
- [x] 最近打开历史
- [x] 字数统计（状态栏）
- [x] 导出 HTML（自包含单文件）
- [x] 标签拖拽重排
- [x] 外部改动检测与 Git 自动刷新
- [x] 分栏宽度可拖动调整
- [x] 数学公式（KaTeX）+ 流程图（Mermaid）
- [x] 统一设置面板（主题 / 字号 / 换行 / 大纲）
- [x] 双向滚动同步 + 大纲定位编辑器（源码行 ↔ 预览行映射）
- [x] 标签右键菜单（关闭其他 / 右侧 / 已保存 / 全部）
- [ ] Markdown 编辑增强（加粗/斜体快捷键、列表自动续行）

## 📄 License

[MIT](LICENSE)
