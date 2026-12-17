import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";
import { openUrl } from "@tauri-apps/plugin-opener";
import { remoteStatus, remoteWebUrl, type Remote } from "./remote-status";

interface Repository { root: string; branch: string; head: string | null }
interface Check { signature: string; time: string; errors: (string | null)[] }

export function setupRemotePanel(menu: HTMLElement, showMenu: (menu: HTMLElement, x: number, y: number) => void) {
  const group = document.getElementById("repository-remotes")!;
  const list = document.getElementById("remote-list")!;
  const sync = document.getElementById("repository-sync")!;
  const note = document.getElementById("remote-check")!;
  const refresh = document.getElementById("remote-fetch") as HTMLButtonElement;
  const copy = document.getElementById("remote-copy") as HTMLButtonElement;
  const copyPush = document.getElementById("remote-copy-push") as HTMLButtonElement;
  const open = document.getElementById("remote-open") as HTMLButtonElement;
  const checks = new Map<string, Check>();
  const fetching = new Set<string>();
  let current: Repository | undefined;
  let sequence = 0;

  function actions(remote: Remote, x: number, y: number) {
    const web = remoteWebUrl(remote.url);
    copyPush.hidden = !remote.push_url || remote.push_url === remote.url;
    copy.textContent = copyPush.hidden ? "复制远程地址" : "复制拉取地址";
    copy.disabled = !remote.url;
    open.disabled = !web;
    async function run(action: () => Promise<void>, error: string) {
      menu.hidePopover();
      try { await action(); }
      catch { await message(error, { title: "远程仓库", kind: "error" }); }
    }
    copy.onclick = () => run(() => navigator.clipboard.writeText(remote.url), "无法复制远程地址");
    copyPush.onclick = () => run(() => navigator.clipboard.writeText(remote.push_url), "无法复制推送地址");
    open.onclick = web ? () => run(() => openUrl(web), "无法在浏览器中打开远程仓库") : null;
    showMenu(menu, x, y);
  }

  function remoteRow(remote: Remote, checked: string) {
    const row = document.createElement("button");
    row.className = "repository-row remote-row";
    row.setAttribute("aria-haspopup", "menu");
    const name = document.createElement("span");
    name.className = "row-name";
    name.textContent = remote.name;
    const { text, tone } = remoteStatus(remote);
    const status = document.createElement("span");
    status.className = `remote-status ${tone}`;
    status.textContent = text;
    row.append(name, status);
    row.title = [
      remote.branch ? `${remote.name}/${remote.branch}${remote.upstream ? "（上游）" : ""}` : remote.name,
      remote.push_url && remote.push_url !== remote.url
        ? `拉取（用于比较）：${remote.url}\n推送：${remote.push_url}` : remote.url,
      text, checked,
    ].join("\n");
    row.onclick = row.oncontextmenu = (event: MouseEvent) => {
      event.preventDefault();
      row.focus({ preventScroll: true });
      const rect = row.getBoundingClientRect();
      if (event.type === "contextmenu" && event.clientX) actions(remote, event.clientX, event.clientY);
      else actions(remote, rect.left, rect.bottom);
    };
    return row;
  }

  function busy(value: boolean) {
    refresh.setAttribute("aria-busy", String(value));
    if (value) {
      refresh.disabled = true;
      note.textContent = "正在获取远程更新…";
    }
  }

  function clear() {
    ++sequence;
    current = undefined;
    menu.hidePopover();
    group.hidden = true;
    refresh.disabled = true;
    list.replaceChildren();
    sync.textContent = sync.title = note.textContent = "";
  }

  async function load(repo: Repository, fetch: boolean) {
    const { root } = repo;
    const seq = ++sequence;
    if (fetching.has(root)) return;
    if (fetch) {
      fetching.add(root);
      busy(true);
    }
    try {
      const rows = await invoke<Remote[]>("repository_remotes", { root, fetch });
      // 只保留本次会话的手动检查结果。磁盘监听会重新读取引用，但不会清除连接失败提示。
      const signature = JSON.stringify(rows.map(r => [r.name, r.url, r.branch]));
      if (fetch) {
        checks.set(root, {
          signature, time: new Date().toLocaleString("zh-CN", { hour12: false }),
          errors: rows.map(r => r.fetch_error),
        });
      }
      if (seq !== sequence) return;
      const check = checks.get(root);
      const checked = check?.signature === signature;
      if (checked) rows.forEach((row, i) => row.fetch_error = check.errors[i]);
      const label = checked ? `上次检查 ${check.time}` : "本地缓存 · 本次未检查";
      const upstream = rows.find(r => r.upstream);
      sync.textContent = upstream?.counts && !upstream.fetch_error ? `↑${upstream.counts[0]} ↓${upstream.counts[1]}` : "";
      sync.title = upstream ? `${upstream.name}/${upstream.branch} · ${label}` : "";
      const focus = list.querySelector(".remote-row:focus .row-name")?.textContent;
      list.replaceChildren(...rows.map(remote => remoteRow(remote, label)));
      if (focus) {
        const index = rows.findIndex(remote => remote.name === focus);
        list.querySelectorAll<HTMLButtonElement>("button")[index]?.focus({ preventScroll: true });
      }
      note.textContent = !rows.length ? "未配置远程仓库" : !repo.head ? "尚无提交" :
        repo.branch === "HEAD" ? "当前未检出分支" : label;
      refresh.disabled = !rows.some(r => r.branch);
      group.hidden = false;
    } catch {
      if (seq !== sequence) return;
      sync.textContent = "";
      list.replaceChildren();
      note.textContent = "无法读取远程仓库，请刷新项目";
      refresh.disabled = true;
      group.hidden = false;
    } finally {
      if (fetch) {
        fetching.delete(root);
        if (current?.root === root) {
          busy(false);
          // Fetch 期间发生了写入或分支切换，按最新的 HEAD 重新读取本地记录。
          if (seq !== sequence) void load(current, false);
        }
      }
    }
  }

  refresh.onclick = () => {
    if (!current || refresh.disabled) return;
    group.querySelector("details")!.open = true;
    void load(current, true);
  };
  return {
    clear,
    update(repo: Repository) {
      if (current?.root !== repo.root || current.branch !== repo.branch) clear();
      current = repo;
      busy(fetching.has(repo.root));
      void load(repo, false);
    },
  };
}
