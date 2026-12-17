import { invoke } from "@tauri-apps/api/core";
import { message, open } from "@tauri-apps/plugin-dialog";
import { setupProjectTerminal } from "./terminal";
import { pathKey, type WatchDirectory } from "./disk-changes";
import { setupExplorerSelection } from "./explorer-selection";
import { setupRemotePanel } from "./remote-panel";

interface Entry { name: string; path: string; directory: boolean }
interface Change { status: string; path: string; previous_path: string | null }
interface Commit { hash: string; date: string; author: string; subject: string }
interface Repository { root: string; git_dir: string; common_dir: string; branch: string; changes: Change[]; head: string | null }
interface HistoryPage { commits: Commit[]; has_more: boolean }
interface Directory { entries?: Entry[]; error?: string; reading?: boolean; pending?: boolean }
interface Project {
  root: string;
  open: boolean;
  directories: Map<string, Directory>;
  expanded: Set<string>;
  generation: number;
}
type View = "explorer" | "scm";

const PROJECTS_KEY = "dotdown.projects";
const basename = (path: string) => path.split(/[\\/]/).filter(Boolean).pop() ?? path;
const get = (id: string) => document.getElementById(id)!;

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, text = "") {
  const node = document.createElement(tag);
  node.className = className;
  node.textContent = text;
  return node;
}

function button(className: string, label: string, action: () => void) {
  const node = element("button", className, label);
  node.type = "button";
  node.addEventListener("click", action);
  return node;
}

export function fileMark(name: string): [string, string] {
  if (/\.(?:tsx?|jsx?|mjs|cjs)$/i.test(name)) return [/\.tsx?$/i.test(name) ? "TS" : "JS", "script"];
  if (/\.rs$/i.test(name)) return ["Rs", "rust"];
  if (/\.py$/i.test(name)) return ["Py", "script"];
  if (/\.(?:md|mdown|markdown)$/i.test(name)) return ["M↓", "script"];
  if (/\.(?:json|ya?ml|toml)$/i.test(name)) return ["{}", "config"];
  if (/\.(?:css|scss)$/i.test(name)) return ["#", "config"];
  if (/\.(?:html?|xml|svg)$/i.test(name)) return ["<>", "rust"];
  return ["≡", "plain"];
}

export function setupRepository(loadPath: (path: string) => Promise<void>, restoreEditorFocus: () => void) {
  const panel = get("repository");
  const terminal = setupProjectTerminal();
  const refresh = get("repository-refresh") as HTMLButtonElement;
  const list = get("repository-files");
  const selection = setupExplorerSelection(list);
  const menu = get("repository-menu");
  const remoteMenu = get("remote-menu");
  const remotes = setupRemotePanel(remoteMenu, showMenu);
  let menuTarget: { project: Project; parent: string } | undefined;
  const createDialog = get("create-entry-dialog") as HTMLDialogElement;
  const createName = get("create-entry-name") as HTMLInputElement;
  const createSubmit = get("create-entry-submit") as HTMLButtonElement;
  let createTarget: { project: Project; parent: string; directory: boolean } | undefined;
  const filter = get("repository-filter") as HTMLInputElement;
  const info = get("repository-info");
  const changes = get("repository-changes");
  const scm = get("repository-scm");
  const projectPicker = get("repository-project") as HTMLSelectElement;
  const history = get("repository-history");
  const historyGroup = get("repository-history-group") as HTMLDetailsElement;
  const historyStatus = get("repository-history-status");
  const historyMore = get("repository-history-more") as HTMLButtonElement;
  const diffEditor = get("git-editor");
  const diffTab = get("git-tab");
  const diffTabOpen = get("git-tab-open");
  const diffTitle = get("git-title");
  const commitActions = get("git-commit-actions");
  const diffContent = get("git-content");
  const gitBadge = get("git-badge");
  const rail = { explorer: get("btn-repository"), scm: get("btn-source-control") };
  const projects = new Map<string, Project>();
  let activeProject: Project | undefined;
  let choosingFolders = false;
  let activePath = "";
  let view: View | null = null;
  let gitSequence = 0;
  let historySequence = 0;
  let gitRefreshing = false;
  let gitPending = false;
  let diffSequence = 0;
  let activeChange = "";
  let diffText: string | undefined;
  let diffUntracked = false;
  let repoState: Repository | undefined;
  let historyOffset = 0;
  let historyLoading = false;
  let historyHasMore = false;
  let historyFailed = false;
  const historyObserver = new IntersectionObserver(([entry]) => {
    if (entry.isIntersecting && !historyFailed) void loadHistory();
  }, { root: scm, rootMargin: "0px 0px 100px 0px" });

  function setView(next: View | null) {
    view = next;
    panel.hidden = !view;
    for (const name of ["explorer", "scm"] as const) {
      rail[name].setAttribute("aria-expanded", String(view === name));
      get(name === "explorer" ? "repository-explorer" : "repository-scm").hidden = !activeProject || view !== name;
    }
    get("repository-empty").hidden = !!activeProject;
    get("repository-view-title").textContent = view === "scm" ? "源代码管理" : "资源管理器";
    refresh.disabled = !activeProject;
    menu.hidePopover();
    remoteMenu.hidePopover();
    if (view === "scm") {
      startHistory();
      if (repoState) remotes.update(repoState);
    }
  }

  function renderFiles() {
    const focused = (document.activeElement as HTMLElement | null)?.dataset;
    const rows = document.createDocumentFragment();
    const query = filter.value.trim().toLocaleLowerCase();
    const matching = (project: Project, entry: Entry): boolean =>
      entry.name.toLocaleLowerCase().includes(query) || (entry.directory && project.expanded.has(entry.path) &&
        !!project.directories.get(entry.path)?.entries?.some((child) => matching(project, child)));

    function add(project: Project, path: string, depth: number, showAll: boolean) {
      const { directories, expanded } = project;
      const dir = directories.get(path);
      const entries = dir?.entries;
      if (!entries || !entries.length) {
        const note = element("p", "repository-note", dir?.error ?? (entries ? "空文件夹" : "正在读取…"));
        note.dataset.projectRoot = project.root;
        note.dataset.createParent = path;
        note.style.paddingInlineStart = `${12 + depth * 14}px`;
        rows.append(note);
        return;
      }
      const visibleEntries = showAll ? entries : entries.filter((entry) => matching(project, entry));
      if (!visibleEntries.length && depth === 1) {
        const note = element("p", "repository-note", "此项目的已展开目录中没有匹配项");
        note.dataset.projectRoot = project.root;
        note.dataset.createParent = path;
        rows.append(note);
      }
      for (const entry of visibleEntries) {
        const isOpen = expanded.has(entry.path);
        const [symbol, tone] = entry.directory ? ["", "folder"] : fileMark(entry.name);
        const row = element("button", "repository-row tree-row");
        row.type = "button";
        const activateEntry = () => {
          selectProject(project);
          if (!entry.directory) {
            void loadPath(entry.path);
            return;
          }
          if (expanded.delete(entry.path)) renderFiles();
          else {
            expanded.add(entry.path);
            renderFiles();
            void readDirectory(project, entry.path);
          }
        };
        row.addEventListener("click", event => {
          // Keyboard activation opens the item. The disclosure arrow toggles on a single click.
          if (event.detail === 0 || (entry.directory && (event.target as Element).closest(".tree-arrow"))) activateEntry();
        });
        row.addEventListener("dblclick", event => {
          if (!event.ctrlKey && !event.metaKey && !event.shiftKey && !(event.target as Element).closest(".tree-arrow")) activateEntry();
        });
        row.dataset.treePath = entry.path;
        row.dataset.projectRoot = project.root;
        row.dataset.createParent = entry.directory ? entry.path : path;
        row.style.setProperty("--depth", String(depth));
        row.title = entry.path;
        if (entry.directory) {
          row.setAttribute("aria-expanded", String(isOpen));
        }
        else if (activePath && pathKey(activePath) === pathKey(entry.path)) row.setAttribute("aria-current", "true");
        const arrow = element("span", "tree-arrow");
        const icon = element("span", `file-mark mark-${tone}`, symbol);
        arrow.setAttribute("aria-hidden", "true");
        icon.setAttribute("aria-hidden", "true");
        row.append(arrow, icon, element("span", "row-name", entry.name));
        rows.append(row);
        if (entry.directory && isOpen) {
          add(project, entry.path, depth + 1, showAll || entry.name.toLocaleLowerCase().includes(query));
        }
      }
    }

    for (const project of projects.values()) {
      const name = basename(project.root);
      const header = element("div", "repository-project-heading");
      header.dataset.root = project.root;
      const toggle = button("repository-row project-toggle", "", () => {
        project.open = !project.open;
        selectProject(project);
        renderFiles();
        if (project.open) void readDirectory(project, project.root);
      });
      toggle.title = project.root;
      toggle.dataset.treePath = project.root;
      toggle.dataset.projectRoot = project.root;
      toggle.dataset.createParent = project.root;
      header.dataset.projectRoot = project.root;
      header.dataset.createParent = project.root;
      toggle.setAttribute("aria-expanded", String(project.open));
      if (activeProject === project) toggle.setAttribute("aria-current", "true");
      const arrow = element("span", "tree-arrow");
      arrow.setAttribute("aria-hidden", "true");
      toggle.append(arrow, element("span", "row-name", name));
      const grip = element("button", "project-grip");
      grip.type = "button";
      grip.title = "拖动排序，也可用上下方向键移动";
      grip.setAttribute("aria-label", `调整 ${name} 的顺序`);
      grip.disabled = projects.size < 2;
      const remove = button("project-remove", "×", () => removeProject(project));
      remove.title = "从工作区移除";
      remove.setAttribute("aria-label", `从工作区移除 ${name}`);
      header.append(toggle, grip, remove);
      rows.append(header);
      if (project.open) add(project, project.root, 1, !query || name.toLocaleLowerCase().includes(query));
    }
    list.replaceChildren(rows);
    selection.refresh();
    if (focused?.treePath) Array.from(list.querySelectorAll<HTMLButtonElement>("[data-tree-path]")).find((row) =>
      row.dataset.treePath === focused.treePath && row.dataset.projectRoot === focused.projectRoot)?.focus({ preventScroll: true });
  }

  async function readDirectory(project: Project, path: string) {
    const { directories, generation, root } = project;
    const dir = directories.get(path) ?? {};
    if (dir.reading) { dir.pending = true; return; }
    directories.set(path, dir);
    dir.reading = true;
    let changed = false;
    try {
      const entries = await invoke<Entry[]>("repository_entries", { root, path });
      changed = !dir.entries || entries.length !== dir.entries.length || entries.some((entry, i) =>
        entry.path !== dir.entries![i].path || entry.directory !== dir.entries![i].directory);
      dir.entries = entries;
      dir.error = undefined;
    } catch (error) {
      changed = dir.error !== String(error);
      dir.error = String(error);
      dir.entries = undefined;
    }
    dir.reading = false;
    if (generation !== project.generation) return;
    if (changed) renderFiles();
    if (dir.pending) {
      dir.pending = false;
      void readDirectory(project, path);
    }
  }

  function showDocument() {
    if (diffEditor.hidden) return false;
    diffEditor.hidden = true;
    diffTab.classList.remove("active");
    get("app").classList.remove("diff-reading");
    return true;
  }

  function focusDiff() {
    if (diffTab.hidden) return;
    diffEditor.hidden = false;
    diffTab.classList.add("active");
    get("app").classList.add("diff-reading");
    diffContent.focus();
  }

  function closeDiff(restoreFocus = true) {
    ++diffSequence;
    const wasShowing = showDocument();
    diffTab.hidden = true;
    diffContent.replaceChildren();
    commitActions.replaceChildren();
    commitActions.hidden = true;
    activeChange = "";
    if (repoState) renderGit(repoState);
    if (wasShowing && restoreFocus) restoreEditorFocus();
  }

  function setGitHeading(title: string, tabLabel: string) {
    diffTitle.textContent = title;
    diffTitle.title = title;
    diffTabOpen.textContent = tabLabel;
    diffTabOpen.title = title;
  }

  function openGitEditor(title: string, tabLabel: string) {
    setGitHeading(title, tabLabel);
    diffTab.hidden = false;
    diffContent.textContent = "正在读取…";
    diffContent.scrollTo(0, 0);
    focusDiff();
  }

  function renderDiff(text: string, untracked: boolean) {
    const fragment = document.createDocumentFragment();
    const lines = text ? text.split(/\r?\n/) : [];
    if (lines[lines.length - 1] === "") lines.pop();
    let oldLine = 0;
    let newLine = 0;
    let inHunk = false;
    let remainingOld = 0;
    let remainingNew = 0;
    for (const [index, line] of lines.slice(0, 12000).entries()) {
      const match = !untracked && /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
      let previous = "", next = "", tone = "";
      if (untracked) next = String(index + 1);
      else if (match) {
        oldLine = Number(match[1]);
        newLine = Number(match[3]);
        remainingOld = Number(match[2] ?? 1);
        remainingNew = Number(match[4] ?? 1);
        inHunk = true;
        tone = "diff-hunk";
      } else if (inHunk && (remainingOld || remainingNew) && /^[ +\-]/.test(line)) {
        if (line[0] !== "+") { previous = String(oldLine++); --remainingOld; }
        if (line[0] !== "-") { next = String(newLine++); --remainingNew; }
        tone = line[0] === "+" ? "diff-added" : line[0] === "-" ? "diff-removed" : "";
      } else tone = "diff-meta";
      const row = element("div", `diff-line ${tone}`);
      const gutters = untracked ? [next] : [previous, next];
      for (const number of gutters) {
        const gutter = element("span", "diff-number", number);
        gutter.setAttribute("aria-hidden", "true");
        row.append(gutter);
      }
      row.append(element("span", "diff-code", line));
      fragment.append(row);
    }
    if (!lines.length || lines.length > 12000) {
      fragment.append(element("p", "repository-note", lines.length
        ? "仅显示前 12,000 行。" : (untracked ? "空文件" : "没有可显示的文本差异")));
    }
    diffContent.replaceChildren(fragment);
  }

  async function showDiff(repo: Repository, change: Change, staged: boolean, background = false) {
    const seq = ++diffSequence;
    const untracked = change.status === "??";
    const scope = untracked ? "未跟踪文件" : staged ? "暂存的更改" : "工作区更改";
    const title = `${scope}  ›  ${change.path}`;
    const label = `${basename(change.path)} · ${scope}`;
    if (background) setGitHeading(title, label);
    else {
      diffText = undefined;
      activeChange = `${staged}:${change.path}`;
      commitActions.replaceChildren();
      commitActions.hidden = true;
      if (repoState) renderGit(repoState);
      openGitEditor(title, label);
    }
    try {
      const text = untracked
        ? await invoke<string>("repository_read", { root: repo.root, path: change.path })
        : await invoke<string>("repository_diff", {
            root: repo.root, path: change.path, staged,
            previousPath: staged ? change.previous_path : null,
          });
      if (seq === diffSequence && (text !== diffText || diffUntracked !== untracked)) {
        renderDiff(text, untracked);
        diffText = text;
        diffUntracked = untracked;
      }
    } catch (error) {
      if (seq === diffSequence) {
        diffText = undefined;
        diffContent.replaceChildren(element("p", "repository-note", String(error)));
      }
    }
  }

  async function toggleCommit(repo: Repository, commit: Commit, row: HTMLButtonElement) {
    const expanded = history.querySelector('.scm-commit[aria-expanded="true"]');
    if (expanded) {
      expanded.setAttribute("aria-expanded", "false");
      expanded.nextElementSibling?.remove();
      if (expanded === row) return;
    }

    row.setAttribute("aria-expanded", "true");
    const list = element("div", "commit-files");
    list.append(element("p", "repository-note", "正在读取改动文件…"));
    row.after(list);
    try {
      const files = await invoke<Change[]>("repository_commit_files", { root: repo.root, hash: commit.hash });
      if (!list.isConnected) return;
      const nameCounts = new Map<string, number>();
      for (const file of files) {
        const name = basename(file.path);
        nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
      }
      list.replaceChildren(...files.map((file) => changeRow(file, file.status[0],
        () => void showCommitFile(repo, commit, file, "diff"), nameCounts.get(basename(file.path)) !== 1)));
      if (!files.length) list.append(element("p", "repository-note", "此提交没有文件变更"));
    } catch (error) {
      if (list.isConnected) list.replaceChildren(element("p", "repository-note", `无法读取改动文件：${String(error)}`));
    }
  }

  async function showCommitFile(repo: Repository, commit: Commit, file: Change, mode: "diff" | "content" | "before") {
    const seq = ++diffSequence;
    if (activeChange) {
      activeChange = "";
      if (repoState) renderGit(repoState);
    }
    const snapshotMode = file.status === "D" ? "before" : "content";
    const diff = button("commit-action", "差异", () => void showCommitFile(repo, commit, file, "diff"));
    const snapshot = button("commit-action", snapshotMode === "before" ? "删除前的内容" : "提交时的内容",
      () => void showCommitFile(repo, commit, file, snapshotMode));
    diff.setAttribute("aria-pressed", String(mode === "diff"));
    snapshot.setAttribute("aria-pressed", String(mode !== "diff"));
    commitActions.replaceChildren(diff, snapshot);
    commitActions.hidden = false;
    const shortHash = commit.hash.slice(0, 8);
    openGitEditor(`提交 ${shortHash}  ›  ${file.path}`, `${basename(file.path)} · ${shortHash}`);
    try {
      const text = await invoke<string>("repository_commit_file", {
        root: repo.root, hash: commit.hash, path: file.path, previousPath: file.previous_path, mode,
      });
      if (seq === diffSequence) renderDiff(text, mode !== "diff");
    } catch (error) {
      if (seq === diffSequence) diffContent.replaceChildren(element("p", "repository-note", String(error)));
    }
  }

  function changeRow(change: Change, status: string, action: () => void, showParent = true) {
    const row = button("repository-row scm-row", "", action);
    row.title = change.previous_path ? `${change.previous_path} → ${change.path}` : change.path;
    const name = basename(change.path);
    const [symbol, tone] = fileMark(name);
    const icon = element("span", `file-mark mark-${tone}`, symbol);
    icon.setAttribute("aria-hidden", "true");
    row.append(icon, element("span", "row-name", name));
    const parent = change.path.slice(0, -(name.length + 1));
    if (showParent && parent) row.append(element("span", "scm-path", parent));
    row.append(element("span", `scm-status scm-status-${status}`, status));
    return row;
  }

  function renderGit(repo: Repository) {
    const groups = ([true, false] as const).map((staged) => {
      const group = element("details", "scm-group");
      const title = element("summary", "repository-section", staged ? "暂存的更改" : "工作区更改");
      const files = repo.changes.filter((change) => staged
        ? change.status !== "??" && change.status[0] !== " "
        : change.status === "??" || change.status[1] !== " ");
      title.append(element("span", "section-count", String(files.length)));
      group.open = changes.querySelectorAll("details")[staged ? 0 : 1]?.open ?? true;
      group.append(title);
      if (!files.length) group.append(element("p", "repository-note", "没有更改"));
      for (const change of files) {
        const status = change.status === "??" ? "U" : change.status[staged ? 0 : 1];
        const row = changeRow(change, status, () => void showDiff(repo, change, staged));
        if (activeChange === `${staged}:${change.path}`) row.setAttribute("aria-current", "true");
        group.append(row);
      }
      return group;
    });
    changes.replaceChildren(...groups);
  }

  function setHistoryStatus(message: string) {
    historyStatus.textContent = message;
    historyStatus.hidden = !message;
  }

  function resetHistory() {
    ++historySequence;
    historyObserver.unobserve(historyMore);
    history.replaceChildren();
    historyOffset = 0;
    historyHasMore = historyLoading = historyFailed = false;
    historyMore.hidden = true;
    historyMore.disabled = false;
    historyMore.textContent = "加载更早的提交";
    setHistoryStatus("");
  }

  function startHistory() {
    if (historyGroup.open && historyHasMore && historyOffset === 0 && !historyFailed) void loadHistory();
  }

  async function loadHistory() {
    const repo = repoState;
    if (!repo?.head || !historyHasMore || historyLoading || view !== "scm" || !historyGroup.open) return;
    const seq = historySequence;
    historyObserver.unobserve(historyMore);
    historyLoading = true;
    historyFailed = false;
    historyMore.disabled = true;
    historyMore.textContent = "加载更早的提交";
    setHistoryStatus("正在读取提交…");
    try {
      const page = await invoke<HistoryPage>("repository_history", { root: repo.root, head: repo.head, offset: historyOffset });
      if (seq !== historySequence) return;
      const rows = document.createDocumentFragment();
      for (const commit of page.commits) {
        const item = element("li", "");
        const shortHash = commit.hash.slice(0, 8);
        const row = button("scm-commit", "", () => void toggleCommit(repo, commit, row));
        row.setAttribute("aria-expanded", "false");
        row.title = `${commit.hash} · ${commit.author} · ${commit.date}\n${commit.subject}`;
        row.append(element("span", "commit-subject", commit.subject || "无提交说明"),
          element("span", "commit-meta", `${shortHash} · ${commit.date} · ${commit.author}`));
        item.append(row);
        rows.append(item);
      }
      history.append(rows);
      historyOffset += page.commits.length;
      historyHasMore = page.has_more;
      setHistoryStatus(historyHasMore ? "" : historyOffset ? "已显示全部提交" : "尚无提交");
    } catch (error) {
      if (seq !== historySequence) return;
      historyFailed = true;
      historyMore.textContent = "重试加载提交";
      setHistoryStatus(`无法读取提交历史：${String(error)}`);
    } finally {
      if (seq === historySequence) {
        historyLoading = false;
        historyMore.hidden = !historyHasMore;
        historyMore.disabled = false;
        if (historyHasMore && !historyFailed) historyObserver.observe(historyMore);
      }
    }
  }

  async function refreshGit() {
    const project = activeProject;
    if (!project) return;
    if (gitRefreshing) { gitPending = true; return; }
    gitRefreshing = true;
    const seq = gitSequence;
    if (!info.textContent) info.textContent = "正在读取 Git…";
    try {
      const repo = await invoke<Repository>("repository_git", { root: project.root });
      if (seq !== gitSequence) return;
      const previous = repoState;
      repoState = repo;
      info.textContent = `${repo.branch} · ${repo.changes.length} 个变更`;
      info.title = repo.root;
      if (view === "scm") remotes.update(repo);
      gitBadge.hidden = !repo.changes.length;
      gitBadge.textContent = repo.changes.length > 99 ? "99+" : String(repo.changes.length);
      if (previous?.root !== repo.root || JSON.stringify(previous.changes) !== JSON.stringify(repo.changes)) renderGit(repo);
      if (previous?.head !== repo.head || previous.root !== repo.root) {
        resetHistory();
        historyHasMore = !!repo.head;
        if (historyHasMore) startHistory();
        else setHistoryStatus("尚无提交");
      }
      if (activeChange) {
        const staged = activeChange.startsWith("true:");
        const path = activeChange.slice(activeChange.indexOf(":") + 1);
        const change = repo.changes.find(item => item.path === path);
        if (change && (staged ? change.status !== "??" && change.status[0] !== " " : change.status[1] !== " ")) {
          await showDiff(repo, change, staged, true);
        } else closeDiff(false);
      }
    } catch (error) {
      if (seq !== gitSequence) return;
      repoState = undefined;
      remotes.clear();
      resetHistory();
      if (activeChange) closeDiff(false);
      changes.replaceChildren();
      info.textContent = String(error).includes("not a git repository") ? "当前文件夹不是 Git 仓库" : `无法读取 Git：${String(error)}`;
      info.title = "";
      gitBadge.hidden = true;
    } finally {
      if (seq === gitSequence) {
        gitRefreshing = false;
        if (gitPending) {
          gitPending = false;
          void refreshGit();
        }
      }
    }
  }

  function addProject(root: string) {
    const key = pathKey(root);
    const existing = projects.get(key);
    if (existing) return existing;
    const project: Project = { root, open: false, directories: new Map(), expanded: new Set(), generation: 0 };
    projects.set(key, project);
    return project;
  }

  function saveProjects() {
    try {
      localStorage.setItem(PROJECTS_KEY, JSON.stringify({
        roots: Array.from(projects.values(), (project) => project.root),
        active: activeProject?.root,
      }));
    } catch { /* 存储不可用时，项目仍可在当前会话中使用。 */ }
  }

  function moveProject(root: string, before?: string) {
    const ordered = Array.from(projects.values());
    const from = ordered.findIndex(project => project.root === root);
    if (from < 0) return;
    const [project] = ordered.splice(from, 1);
    const to = before === undefined ? ordered.length : ordered.findIndex(item => item.root === before);
    if (to < 0 || from === to) return;
    ordered.splice(to, 0, project);
    projects.clear();
    for (const item of ordered) projects.set(pathKey(item.root), item);
    saveProjects();
    renderProjectPicker();
    renderFiles();
    list.querySelector<HTMLButtonElement>(`[data-root="${CSS.escape(root)}"] .project-grip`)?.focus({ preventScroll: true });
  }

  // 使用指针捕获，与窗口接收外部文件的原生拖放共存。
  let drag: { id: number; root: string; startY: number; x: number; y: number; moved: boolean } | undefined;
  let marker: HTMLElement | undefined;
  let scrollFrame = 0;
  function updateDropTarget(autoScroll = false) {
    cancelAnimationFrame(scrollFrame);
    marker?.removeAttribute("data-drop");
    marker = undefined;
    if (!drag?.moved) return;
    const bounds = list.getBoundingClientRect();
    if (drag.x < bounds.left || drag.x > bounds.right || drag.y < bounds.top || drag.y > bounds.bottom) return;
    if (autoScroll) {
      const top = list.scrollTop;
      const edge = 24;
      if (drag.y < bounds.top + edge) list.scrollTop -= 8;
      else if (drag.y > bounds.bottom - edge) list.scrollTop += 8;
      if (list.scrollTop !== top) scrollFrame = requestAnimationFrame(() => updateDropTarget(true));
    }
    const { root, y } = drag;
    const headers = Array.from(list.querySelectorAll<HTMLElement>(".repository-project-heading"))
      .filter(header => header.dataset.root !== root);
    const next = headers.find(header => {
      const rect = header.getBoundingClientRect();
      return y < rect.top + rect.height / 2;
    });
    marker = next ?? headers[headers.length - 1];
    marker?.setAttribute("data-drop", next ? "before" : "after");
  }
  list.addEventListener("pointerdown", event => {
    const grip = (event.target as Element).closest<HTMLButtonElement>(".project-grip");
    if (!grip || grip.disabled || event.button !== 0 || !event.isPrimary) return;
    const root = grip.parentElement!.dataset.root!;
    drag = { id: event.pointerId, root, startY: event.clientY, x: event.clientX, y: event.clientY, moved: false };
    list.setPointerCapture(event.pointerId);
  });
  list.addEventListener("pointermove", event => {
    if (drag?.id !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    if (!drag.moved && Math.abs(drag.y - drag.startY) >= 4) {
      drag.moved = true;
      list.classList.add("reordering");
    }
    if (drag.moved) updateDropTarget(true);
  });
  list.addEventListener("pointerup", event => {
    if (drag?.id !== event.pointerId) return;
    drag.x = event.clientX;
    drag.y = event.clientY;
    updateDropTarget();
    if (marker) moveProject(drag.root, marker.dataset.drop === "before" ? marker.dataset.root : undefined);
  });
  list.addEventListener("lostpointercapture", event => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    cancelAnimationFrame(scrollFrame);
    marker?.removeAttribute("data-drop");
    marker = undefined;
    list.classList.remove("reordering");
  });
  list.addEventListener("keydown", event => {
    const grip = (event.target as Element).closest(".project-grip");
    if (!grip || (event.key !== "ArrowUp" && event.key !== "ArrowDown")) return;
    event.preventDefault();
    const roots = Array.from(projects.values(), project => project.root);
    const root = grip.parentElement!.dataset.root!;
    const index = roots.indexOf(root);
    if (event.key === "ArrowUp" && index > 0) moveProject(root, roots[index - 1]);
    if (event.key === "ArrowDown" && index < roots.length - 1) moveProject(root, roots[index + 2]);
  });

  function renderProjectPicker() {
    const nameCounts = new Map<string, number>();
    for (const project of projects.values()) {
      const name = basename(project.root);
      nameCounts.set(name, (nameCounts.get(name) ?? 0) + 1);
    }
    projectPicker.replaceChildren(...Array.from(projects.values(), (project) => {
      const name = basename(project.root);
      const option = element("option", "", nameCounts.get(name) === 1 ? name : project.root);
      option.value = pathKey(project.root);
      option.title = project.root;
      return option;
    }));
    projectPicker.value = activeProject ? pathKey(activeProject.root) : "";
    projectPicker.title = activeProject?.root ?? "";
  }

  function selectProject(project: Project | undefined) {
    if (activeProject === project) return;
    activeProject = project;
    ++gitSequence;
    gitRefreshing = gitPending = false;
    resetHistory();
    terminal.select(project?.root);
    repoState = undefined;
    remotes.clear();
    closeDiff(false);
    changes.replaceChildren();
    info.textContent = "";
    info.title = "";
    gitBadge.hidden = true;
    scm.scrollTop = 0;
    renderProjectPicker();
    renderFiles();
    setView(view);
    saveProjects();
    if (project) void refreshGit();
  }

  function removeProject(project: Project) {
    terminal.remove(project.root);
    ++project.generation;
    projects.delete(pathKey(project.root));
    if (activeProject === project) selectProject(projects.values().next().value);
    else {
      renderProjectPicker();
      renderFiles();
      saveProjects();
    }
    const next = list.querySelector<HTMLButtonElement>('.project-toggle[aria-current="true"]');
    (next ?? get("repository-open-empty")).focus({ preventScroll: true });
  }

  function expandProject(project: Project) {
    project.open = true;
    if (!project.directories.has(project.root) || project.directories.get(project.root)?.error) {
      void readDirectory(project, project.root);
    }
  }

  async function openFolder() {
    if (choosingFolders) return;
    choosingFolders = true;
    try {
      const selected = await open({ directory: true, multiple: true, title: "添加文件夹到工作区" });
      const roots = Array.isArray(selected) ? selected : selected ? [selected] : [];
      if (!roots.length) return;
      const added = roots.map(addProject);
      selectProject(added[0]);
      setView(view ?? "explorer");
      for (const project of added) expandProject(project);
      renderProjectPicker();
      renderFiles();
      saveProjects();
    } catch (error) {
      await message(String(error), { title: "无法添加文件夹", kind: "error" });
    } finally {
      choosingFolders = false;
    }
  }

  function restoreProjects() {
    try {
      const saved = JSON.parse(localStorage.getItem(PROJECTS_KEY) ?? "null");
      if (!Array.isArray(saved?.roots)) return;
      for (const root of saved.roots) {
        if (typeof root === "string" && root) addProject(root);
      }
      const project = (typeof saved.active === "string" ? projects.get(pathKey(saved.active)) : undefined)
        ?? projects.values().next().value;
      if (project) {
        selectProject(project);
        setView("explorer");
        expandProject(project);
      }
    } catch { /* 无法恢复时显示空工作区。 */ }
  }

  function showExplorerMenu(target: HTMLElement, x: number, y: number) {
    const place = target.closest<HTMLElement>("[data-create-parent]")?.dataset;
    const project = place?.projectRoot ? projects.get(pathKey(place.projectRoot)) : activeProject;
    menuTarget = project ? { project, parent: place?.createParent ?? project.root } : undefined;
    const row = target.closest<HTMLButtonElement>("button[data-tree-path]");
    if (row) {
      selection.selectContext(row);
      row.focus({ preventScroll: true });
    }
    get("repository-new-file").hidden = get("repository-new-directory").hidden = !menuTarget;
    showMenu(menu, x, y);
  }
  function showMenu(menu: HTMLElement, x: number, y: number) {
    menu.showPopover();
    const bounds = menu.getBoundingClientRect();
    menu.style.left = `${Math.max(0, Math.min(x, innerWidth - bounds.width - 4))}px`;
    menu.style.top = `${Math.max(0, Math.min(y, innerHeight - bounds.height - 4))}px`;
    menu.querySelector<HTMLButtonElement>("button:enabled:not([hidden])")?.focus();
  }
  panel.addEventListener("contextmenu", event => {
    if (view !== "explorer" || (event.target as HTMLElement).closest("input")) return;
    event.preventDefault();
    const target = event.target as HTMLElement;
    const bounds = target.getBoundingClientRect();
    showExplorerMenu(target, event.clientX || bounds.left, event.clientY || bounds.bottom);
  });
  for (const popup of [menu, remoteMenu]) {
    popup.addEventListener("keydown", event => {
      if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
      event.preventDefault();
      const buttons = Array.from(popup.querySelectorAll<HTMLButtonElement>("button:enabled:not([hidden])"));
      const index = buttons.indexOf(document.activeElement as HTMLButtonElement);
      buttons[(index + (event.key === "ArrowDown" ? 1 : -1) + buttons.length) % buttons.length]?.focus();
    });
    window.addEventListener("blur", () => popup.hidePopover());
  }

  function startCreating(directory: boolean) {
    if (!menuTarget) return;
    menu.hidePopover();
    createTarget = { ...menuTarget, directory };
    selectProject(createTarget.project);
    get("create-entry-title").textContent = directory ? "新建文件夹" : "新建文件";
    get("create-entry-parent").textContent = createTarget.parent;
    get("create-entry-error").hidden = true;
    createName.value = "";
    createName.placeholder = directory ? "文件夹名称" : "文件名（含扩展名）";
    createDialog.showModal();
    createName.focus();
  }
  get("repository-new-file").addEventListener("click", () => startCreating(false));
  get("repository-new-directory").addEventListener("click", () => startCreating(true));
  get("create-entry-cancel").addEventListener("click", () => createDialog.close());
  createDialog.addEventListener("cancel", event => {
    if (createSubmit.disabled) event.preventDefault();
  });
  createDialog.addEventListener("keydown", event => event.stopPropagation());
  get("create-entry-form").addEventListener("submit", async event => {
    event.preventDefault();
    if (!createTarget || createSubmit.disabled) return;
    const { project, parent, directory } = createTarget;
    const cancel = get("create-entry-cancel") as HTMLButtonElement;
    createSubmit.disabled = cancel.disabled = createName.readOnly = true;
    const errorText = get("create-entry-error");
    errorText.hidden = true;
    try {
      const path = await invoke<string>("repository_create_entry", {
        root: project.root, parent, name: createName.value, directory,
      });
      project.open = true;
      filter.value = "";
      project.expanded.add(parent);
      if (directory) {
        project.expanded.add(path);
      }
      await readDirectory(project, parent);
      if (directory) await readDirectory(project, path);
      renderFiles();
      createDialog.close();
      if (directory) {
        const row = list.querySelector<HTMLButtonElement>(`[data-project-root="${CSS.escape(project.root)}"][data-tree-path="${CSS.escape(path)}"]`);
        if (row) { selection.select(row); row.focus(); }
      } else {
        await loadPath(path);
      }
      void refreshGit();
    } catch (error) {
      errorText.textContent = String(error);
      errorText.hidden = false;
      createName.focus();
    } finally {
      createSubmit.disabled = cancel.disabled = createName.readOnly = false;
    }
  });

  for (const id of ["btn-folder", "repository-open", "repository-open-empty"]) {
    get(id).addEventListener("click", () => { menu.hidePopover(); void openFolder(); });
  }
  for (const name of ["explorer", "scm"] as const) {
    rail[name].addEventListener("click", () => setView(view === name ? null : name));
  }
  projectPicker.addEventListener("change", () => selectProject(projects.get(projectPicker.value)));
  historyGroup.addEventListener("toggle", startHistory);
  historyMore.addEventListener("click", () => void loadHistory());
  function* expandedDirectories(project: Project, path = project.root): Generator<string> {
    yield path;
    for (const entry of project.directories.get(path)?.entries ?? []) {
      if (entry.directory && project.expanded.has(entry.path)) yield* expandedDirectories(project, entry.path);
    }
  }

  refresh.addEventListener("click", () => {
    if (!activeProject) return;
    for (const path of expandedDirectories(activeProject)) void readDirectory(activeProject, path);
    void refreshGit();
  });
  get("git-close").addEventListener("click", () => closeDiff());
  diffTabOpen.addEventListener("click", focusDiff);
  diffEditor.addEventListener("keydown", (event) => {
    if (event.key === "Escape") closeDiff();
  });
  filter.addEventListener("input", renderFiles);
  restoreProjects();
  return {
    showDocument,
    isDraggingFiles: selection.isDraggingFiles,
    watchDirectories(watch: WatchDirectory) {
      for (const project of projects.values()) {
        if (!project.open) continue;
        for (const path of expandedDirectories(project)) {
          watch(path, false, () => {
            if (projects.get(pathKey(project.root)) === project) void readDirectory(project, path);
          });
        }
      }
      const project = activeProject;
      if (!project) return;
      const updateGit = () => { if (project === activeProject) void refreshGit(); };
      const root = repoState?.root ?? project.root;
      watch(root, true, updateGit);
      // Linked worktrees can keep the index and shared refs outside the working tree.
      for (const dir of [repoState?.git_dir, repoState?.common_dir]) {
        if (dir && !pathKey(dir).startsWith(pathKey(root) + "/")) watch(dir, true, updateGit);
      }
    },
    selectFile(path: string | null) {
      activePath = path ?? "";
      if (projects.size) renderFiles();
    },
  };
}
