import { invoke } from "@tauri-apps/api/core";
import { message } from "@tauri-apps/plugin-dialog";
import { pathKey } from "./disk-changes";

type Row = HTMLButtonElement;
const selector = "button[data-tree-path]";
const key = (row: Row) => JSON.stringify([row.dataset.projectRoot, row.dataset.treePath]);
const rowOf = (event: Event) => (event.target as Element).closest<Row>(selector);

export function setupExplorerSelection(list: HTMLElement) {
  const selected = new Set<string>();
  let anchor = "";
  let pointer: { id: number; x: number; y: number; row: Row } | undefined;
  let dragging = false;
  let suppressClick = false;
  const rows = () => Array.from(list.querySelectorAll<Row>(selector));

  function refresh() {
    const visible = new Set<string>();
    for (const row of rows()) {
      const id = key(row);
      visible.add(id);
      row.setAttribute("aria-pressed", String(selected.has(id)));
    }
    for (const id of selected) if (!visible.has(id)) selected.delete(id);
    if (!visible.has(anchor)) anchor = "";
  }

  function select(row: Row, extend = false, toggle = false) {
    const id = key(row);
    const wasSelected = selected.has(id);
    if (!toggle) selected.clear();
    if (extend && anchor) {
      const visible = rows();
      const start = visible.findIndex(item => key(item) === anchor);
      const end = visible.indexOf(row);
      for (const item of visible.slice(Math.min(start, end), Math.max(start, end) + 1)) {
        // Project headings between two items are not part of the file range.
        if (item.classList.contains("tree-row") || item === row || key(item) === anchor) selected.add(key(item));
      }
    } else {
      anchor = id;
      if (toggle && wasSelected) selected.delete(id);
      else selected.add(id);
    }
    refresh();
  }

  function dragPaths() {
    const paths = new Map<string, string>();
    for (const row of rows()) {
      if (selected.has(key(row))) {
        const path = row.dataset.treePath!;
        paths.set(pathKey(path), path);
      }
    }
    // A selected folder already includes all its descendants in the upload.
    return Array.from(paths).filter(([path]) => {
      for (let i = path.lastIndexOf("/"); i > 0; i = path.lastIndexOf("/", i - 1)) {
        if (paths.has(path.slice(0, i))) return false;
      }
      return true;
    }).map(([, path]) => path);
  }

  list.addEventListener("click", event => {
    const row = rowOf(event);
    if (suppressClick && event.detail) {
      event.stopImmediatePropagation();
      return;
    }
    if (!row) {
      if (!(event.target as Element).closest("button")) {
        selected.clear();
        anchor = "";
        refresh();
      }
      return;
    }
    select(row, event.shiftKey, event.ctrlKey || event.metaKey);
    if (event.ctrlKey || event.metaKey || event.shiftKey) {
      event.stopImmediatePropagation();
      row.focus({ preventScroll: true });
    }
  }, true);

  list.addEventListener("keydown", event => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "a" && rowOf(event)) {
      event.preventDefault();
      selected.clear();
      for (const row of rows()) if (row.classList.contains("tree-row")) selected.add(key(row));
      refresh();
    }
  });

  list.addEventListener("pointerdown", event => {
    suppressClick = false;
    const row = rowOf(event);
    if (!row || event.button !== 0 || !event.isPrimary || event.pointerType !== "mouse") return;
    if (row.hasAttribute("aria-expanded") && (event.target as Element).closest(".tree-arrow")) return;
    pointer = { id: event.pointerId, x: event.clientX, y: event.clientY, row };
    row.setPointerCapture(event.pointerId);
  });
  list.addEventListener("pointermove", async event => {
    if (!pointer || pointer.id !== event.pointerId || !(event.buttons & 1) || dragging) return;
    if (Math.hypot(event.clientX - pointer.x, event.clientY - pointer.y) < 5) return;
    const { row } = pointer;
    pointer = undefined;
    if (!selected.has(key(row))) select(row, event.shiftKey, event.ctrlKey || event.metaKey);
    const paths = dragPaths();
    suppressClick = dragging = true;
    row.releasePointerCapture(event.pointerId);
    try {
      await invoke("drag_files", { paths });
    } catch (error) {
      await message(String(error), { title: "无法拖出文件", kind: "error" });
    } finally {
      dragging = false;
    }
  });
  const clearPointer = () => { pointer = undefined; };
  list.addEventListener("pointerup", clearPointer);
  list.addEventListener("pointercancel", clearPointer);
  list.addEventListener("lostpointercapture", clearPointer);

  return {
    refresh, select,
    isDraggingFiles: () => dragging,
    selectContext(row: Row) { if (!selected.has(key(row))) select(row); },
  };
}
