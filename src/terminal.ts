import { Channel, invoke } from "@tauri-apps/api/core";
import { Terminal } from "@xterm/xterm";
import { FitAddon } from "@xterm/addon-fit";
import "@xterm/xterm/css/xterm.css";

interface Session {
  number: number;
  host: HTMLDivElement;
  term: Terminal;
  fit: FitAddon;
  ready: Promise<number>;
  ended: boolean;
}

interface ProjectSessions {
  sessions: Session[];
  selected?: Session;
  nextNumber: number;
}

export function setupProjectTerminal() {
  const toggle = document.querySelector<HTMLButtonElement>("#btn-project-terminal")!;
  const panel = document.getElementById("project-terminal")!;
  const body = document.getElementById("terminal-body")!;
  const label = document.getElementById("terminal-project")!;
  const picker = document.querySelector<HTMLSelectElement>("#terminal-sessions")!;
  const projects = new Map<string, ProjectSessions>();
  let project: string | undefined;
  let group: ProjectSessions | undefined;

  function renderPicker() {
    picker.replaceChildren(...(group?.sessions ?? []).map(session =>
      new Option(`终端 ${session.number}${session.ended ? " · 已退出" : ""}`, String(session.number))));
    if (group?.selected) picker.value = String(group.selected.number);
  }

  function hide() {
    panel.hidden = true;
    toggle.setAttribute("aria-expanded", "false");
  }

  function dispose(session: Session) {
    if (!session.ended) {
      void session.ready.then(id => invoke("close_terminal", { id })).catch(console.error);
    }
    session.term.dispose();
    session.host.remove();
  }

  function start(root: string, number: number): Session {
    const term = new Terminal({
      fontFamily: '"Cascadia Mono", Consolas, monospace', fontSize: 13,
      cursorBlink: true, theme: { background: "#171a20", foreground: "#e3e8ee" },
    });
    const fit = new FitAddon();
    term.loadAddon(fit);
    const host = document.createElement("div");
    host.className = "terminal-session";
    body.append(host);
    term.open(host);
    fit.fit();
    const output = new Channel<ArrayBuffer>();
    const ready = invoke<number>("start_terminal", { root, cols: term.cols, rows: term.rows, output });
    const session = { number, host, term, fit, ready, ended: false };
    function end(message: string) {
      if (session.ended || !host.isConnected) return;
      session.ended = true;
      term.options.disableStdin = true;
      term.writeln(`\r\n${message}`);
      if (project === root) renderPicker();
    }
    output.onmessage = chunk => {
      if (!host.isConnected) return;
      const bytes = new Uint8Array(chunk);
      if (bytes.length) term.write(bytes);
      else end("终端已退出");
    };
    void ready.catch(error => end(`无法启动终端：${String(error)}`));
    let pending = Promise.resolve();
    term.onData(data => {
      pending = pending.then(async () => {
        const id = await ready;
        if (!session.ended && host.isConnected) await invoke("write_terminal", { id, data });
      }).catch(error => { if (!session.ended && host.isConnected) term.writeln(String(error)); });
    });
    term.onResize(({ cols, rows }) => {
      void ready.then(id => invoke("resize_terminal", { id, cols, rows })).catch(console.error);
    });
    return session;
  }

  function show(session: Session) {
    if (!group) return;
    if (group.selected) group.selected.host.hidden = true;
    group.selected = session;
    session.host.hidden = false;
    renderPicker();
    session.fit.fit();
    session.term.focus();
  }

  function create() {
    if (!project || !group) return;
    const session = start(project, group.nextNumber++);
    group.sessions.push(session);
    show(session);
  }

  toggle.addEventListener("click", () => {
    if (!group) return;
    if (!panel.hidden) { hide(); return; }
    panel.hidden = false;
    toggle.setAttribute("aria-expanded", "true");
    if (group.selected) show(group.selected);
    else create();
  });
  picker.addEventListener("change", () => {
    const session = group?.sessions.find(item => item.number === Number(picker.value));
    if (session) show(session);
  });
  document.getElementById("terminal-new")!.addEventListener("click", create);
  document.getElementById("terminal-close")!.addEventListener("click", () => {
    if (!group?.selected) return;
    const index = group.sessions.indexOf(group.selected);
    dispose(group.selected);
    group.sessions.splice(index, 1);
    group.selected = group.sessions[Math.min(index, group.sessions.length - 1)];
    if (group.selected) show(group.selected);
    else { renderPicker(); hide(); toggle.focus(); }
  });
  document.getElementById("terminal-hide")!.addEventListener("click", () => { hide(); toggle.focus(); });
  body.addEventListener("keydown", event => event.stopPropagation());
  new ResizeObserver(() => {
    if (!panel.hidden) group?.selected?.fit.fit();
  }).observe(body);

  return {
    select(root?: string) {
      if (group?.selected) group.selected.host.hidden = true;
      hide();
      project = root;
      group = root ? projects.get(root) ?? { sessions: [], nextNumber: 1 } : undefined;
      if (root && group) projects.set(root, group);
      toggle.disabled = !root;
      toggle.title = root ? `项目终端 · ${root}` : "先添加项目文件夹";
      label.textContent = label.title = root ?? "";
    },
    remove(root: string) {
      projects.get(root)?.sessions.forEach(dispose);
      projects.delete(root);
    },
  };
}
