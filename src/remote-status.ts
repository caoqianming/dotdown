export interface Remote {
  name: string;
  url: string;
  push_url: string;
  branch: string | null;
  upstream: boolean;
  counts: [number, number] | null;
  fetch_error: string | null;
}

export function remoteStatus({ counts, branch, fetch_error }: Remote) {
  if (fetch_error) return { text: fetch_error, tone: "failed" };
  if (!branch) return { text: "无可比较分支", tone: "" };
  if (!counts) return { text: "暂无记录", tone: "" };
  const [ahead, behind] = counts;
  if (ahead && behind) return { text: `↑${ahead} ↓${behind} 已分叉`, tone: "diverged" };
  if (ahead) return { text: `↑${ahead} 待推送`, tone: "pending" };
  if (behind) return { text: `↓${behind} 待拉取`, tone: "pending" };
  return { text: "✓ 已同步", tone: "synced" };
}

// 只向系统浏览器传递 HTTP(S) 链接。本地路径和不识别的协议仍可复制。
export function remoteWebUrl(address: string): string | null {
  const scp = address.match(/^[^/@:\s]+@([^/:\s]+):(.+)$/);
  const candidate = scp ? `https://${scp[1]}/${scp[2]}` : address;
  if (!/^(?:https?|ssh|git):\/\//i.test(candidate)) return null;
  try {
    const url = new URL(candidate);
    if (!url.hostname) return null;
    const site = url.protocol === "http:" || url.protocol === "https:" ? url.origin : `https://${url.hostname}`;
    return new URL(site + url.pathname.replace(/\.git\/?$/, "")).href;
  } catch {
    return null;
  }
}
