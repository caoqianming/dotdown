import { Facet, StateEffect, StateField, type Text } from "@codemirror/state";
import { EditorView, gutter, GutterMarker, ViewPlugin, type ViewUpdate } from "@codemirror/view";
import { invoke } from "@tauri-apps/api/core";
import type { WatchDirectory } from "./disk-changes";

type Kind = "added" | "modified" | "deleted";
interface Span { first: number; last: number; kind: Kind }
interface Changes {
  git_dirs: string[];
  new_file: boolean;
  hunks: { start: number; added: number; removed: number }[];
}

const labels = { added: "新增", modified: "修改", deleted: "删除" };
const hint = "代码缩略图 · 点击或拖动定位 · 绿：新增，蓝：修改，红：删除";
const clamp = (value: number, min: number, max: number) => Math.max(min, Math.min(max, value));
const sourcePath = Facet.define<string, string>({ combine: values => values[0] });
const setSpans = StateEffect.define<Span[]>();
const spans = StateField.define<Span[]>({
  create: () => [],
  update(value, tr) {
    for (const effect of tr.effects) if (effect.is(setSpans)) return effect.value;
    return tr.docChanged ? [] : value;
  },
});

function currentSpans(changes: Changes, doc: Text) {
  const ranges: Span[] = [];
  function add(first: number, last: number, kind: Kind) {
    if (first <= last && first <= doc.lines) ranges.push({ first, last: Math.min(last, doc.lines), kind });
  }
  if (changes.new_file) {
    if (doc.length) add(1, doc.line(doc.lines).length ? doc.lines : doc.lines - 1, "added");
  } else {
    for (const { start, added, removed } of changes.hunks) {
      if (added === 0) {
        // The deleted lines have no coordinates. Mark the surviving line at the gap.
        const anchor = Math.min(start + 1, doc.lines);
        add(anchor, anchor, "deleted");
      } else {
        const overlap = Math.min(added, removed);
        add(start, start + overlap - 1, "modified");
        add(start + overlap, start + added - 1, "added");
      }
    }
  }
  return ranges;
}

function changeAt(ranges: Span[], line: number) {
  let low = 0, high = ranges.length;
  while (low < high) {
    const mid = (low + high) >>> 1;
    if (ranges[mid].last < line) low = mid + 1;
    else high = mid;
  }
  const range = ranges[low];
  return range && range.first <= line ? range.kind : undefined;
}

class ChangeMarker extends GutterMarker {
  constructor(readonly kind: Kind) { super(); }
  toDOM() {
    const mark = document.createElement("span");
    mark.className = "source-mark mark-" + this.kind;
    mark.title = "Git · " + labels[this.kind];
    return mark;
  }
}
const markers = {
  added: new ChangeMarker("added"), modified: new ChangeMarker("modified"), deleted: new ChangeMarker("deleted"),
};
const changeGutter = gutter({
  class: "cm-source-changes",
  lineMarker(view, block) {
    const kind = changeAt(view.state.field(spans), view.state.doc.lineAt(block.from).number);
    return kind ? markers[kind] : null;
  },
  lineMarkerChange: u => u.startState.field(spans) !== u.state.field(spans),
});

const minimap = ViewPlugin.fromClass(class {
  private readonly map = document.createElement("div");
  private readonly canvas = document.createElement("canvas");
  private readonly viewport = document.createElement("div");
  private readonly resize: ResizeObserver;
  private frame = 0;
  private redraw = true;
  private rowHeight = 0;
  private dragAnchor = 0.5;
  private dragPointer: number | null = null;
  private disposed = false;
  private reading = false;
  private pending = false;
  private gitDirs: string[] = [];
  private gitError = "";

  constructor(private readonly view: EditorView) {
    const map = this.map;
    map.className = "source-minimap";
    map.tabIndex = 0;
    map.setAttribute("role", "scrollbar");
    map.setAttribute("aria-orientation", "vertical");
    map.setAttribute("aria-label", "代码缩略图");
    map.setAttribute("aria-controls", "editor");
    map.setAttribute("aria-valuemin", "1");
    map.title = hint;
    this.viewport.className = "minimap-viewport";
    map.append(this.canvas, this.viewport);
    view.dom.append(map);
    this.resize = new ResizeObserver(() => { this.redraw = true; this.schedule(); });
    this.resize.observe(map);
    view.scrollDOM.addEventListener("scroll", this.schedule);
    map.addEventListener("pointerdown", e => {
      if (!e.isPrimary || e.button !== 0 || !this.rowHeight) return;
      e.preventDefault();
      map.focus({ preventScroll: true });
      this.dragPointer = e.pointerId;
      map.setPointerCapture(e.pointerId);
      const mark = this.markAtPointer(e);
      if (mark) {
        this.dragAnchor = 0.5;
        const line = clamp(Math.floor(this.mapPosition(e.clientY)) + 1, mark.first, mark.last);
        view.dispatch({ effects: EditorView.scrollIntoView(view.state.doc.line(line).from, { y: "center" }) });
        return;
      }
      const box = this.viewport.getBoundingClientRect();
      this.dragAnchor = e.clientY >= box.top && e.clientY < box.bottom
        ? (e.clientY - box.top) / box.height : 0.5;
      this.seek(e.clientY);
    });
    map.addEventListener("pointermove", e => {
      if (!this.rowHeight) return;
      if (this.dragPointer === e.pointerId && (e.buttons & 1)) this.seek(e.clientY);
      else {
        const mark = this.markAtPointer(e);
        const line = clamp(Math.floor(this.mapPosition(e.clientY)) + 1,
          mark?.first ?? 1, mark?.last ?? view.state.doc.lines);
        const kind = mark?.kind ?? changeAt(view.state.field(spans), line);
        map.title = (kind ? `第 ${line} 行 · Git ${labels[kind]}\n` : "") + (this.gitError || hint);
      }
    });
    const endDrag = (e: PointerEvent) => {
      if (this.dragPointer === e.pointerId) this.dragPointer = null;
    };
    map.addEventListener("pointerup", endDrag);
    map.addEventListener("pointercancel", endDrag);
    map.addEventListener("lostpointercapture", endDrag);
    map.addEventListener("wheel", e => {
      if (!e.deltaY || e.ctrlKey) return;
      e.preventDefault();
      const unit = e.deltaMode === WheelEvent.DOM_DELTA_LINE ? view.defaultLineHeight :
        e.deltaMode === WheelEvent.DOM_DELTA_PAGE ? view.scrollDOM.clientHeight : 1;
      view.scrollDOM.scrollTop += e.deltaY * unit;
    }, { passive: false });
    map.addEventListener("keydown", e => {
      const scroller = view.scrollDOM;
      const step = view.defaultLineHeight;
      const offsets: Record<string, number> = { ArrowUp: -step, ArrowDown: step,
        PageUp: -scroller.clientHeight, PageDown: scroller.clientHeight,
        Home: -scroller.scrollHeight, End: scroller.scrollHeight };
      if (!(e.key in offsets)) return;
      e.preventDefault();
      e.stopPropagation();
      scroller.scrollTop += offsets[e.key];
    });
    void this.refresh();
  }

  watch(watch: WatchDirectory) {
    const path = this.view.state.facet(sourcePath);
    const parent = path.slice(0, Math.max(path.lastIndexOf("/"), path.lastIndexOf("\\")) + 1);
    watch(parent || ".", false, this.refresh);
    for (const dir of this.gitDirs) watch(dir, true, this.refresh);
  }

  private refresh = async () => {
    if (this.disposed) return;
    if (this.reading) { this.pending = true; return; }
    this.reading = true;
    try {
      const changes = await invoke<Changes>("source_file_changes", { path: this.view.state.facet(sourcePath) });
      if (this.disposed) return;
      const ranges = currentSpans(changes, this.view.state.doc);
      this.gitDirs = changes.git_dirs;
      this.gitError = "";
      if (JSON.stringify(ranges) !== JSON.stringify(this.view.state.field(spans))) {
        this.view.dispatch({ effects: setSpans.of(ranges) });
      }
    } catch (error) {
      if (this.disposed) return;
      this.gitError = String(error).includes("not a git repository")
        ? "代码缩略图 · 当前文件不在 Git 仓库中" : `代码缩略图 · 无法读取 Git 行标记：${error}`;
      if (this.view.state.field(spans).length) this.view.dispatch({ effects: setSpans.of([]) });
    } finally {
      this.map.title = this.gitError || hint;
      this.reading = false;
      if (this.pending) { this.pending = false; void this.refresh(); }
    }
  };

  update(u: ViewUpdate) {
    if (u.docChanged || u.startState.field(spans) !== u.state.field(spans) ||
      u.transactions.some(tr => tr.reconfigured)) this.redraw = true;
    if (this.redraw || u.viewportChanged || u.geometryChanged) this.schedule();
  }

  private schedule = () => {
    if (!this.frame) this.frame = requestAnimationFrame(() => {
      this.frame = 0;
      const height = this.map.clientHeight;
      if (!height) return;
      this.rowHeight = Math.min(3, height / this.view.state.doc.lines);
      if (this.redraw) {
        this.paint(this.map.clientWidth, height);
        this.redraw = false;
      }
      const scroller = this.view.scrollDOM;
      const top = scroller.getBoundingClientRect().top - this.view.documentTop;
      const first = this.lineFraction(top);
      const last = this.lineFraction(top + scroller.clientHeight);
      const boxHeight = Math.min(height, Math.max(4, (last - first) * this.rowHeight));
      this.viewport.style.top = Math.min(height - boxHeight, first * this.rowHeight) + "px";
      this.viewport.style.height = boxHeight + "px";
      this.map.setAttribute("aria-valuemax", String(this.view.state.doc.lines));
      this.map.setAttribute("aria-valuenow", String(Math.min(this.view.state.doc.lines, Math.floor(first) + 1)));
    });
  };

  private lineFraction(y: number) {
    const block = this.view.lineBlockAtHeight(y);
    const doc = this.view.state.doc;
    const first = doc.lineAt(block.from).number - 1;
    return first + clamp((y - block.top) / Math.max(1, block.height), 0, 1) * (doc.lineAt(block.to).number - first);
  }

  private mapPosition(clientY: number) {
    return clamp((clientY - this.map.getBoundingClientRect().top) / this.rowHeight,
      0, this.view.state.doc.lines - 0.0001);
  }

  private markAtPointer(e: PointerEvent) {
    const rect = this.canvas.getBoundingClientRect();
    if (e.clientX - rect.left > 5) return;
    const y = e.clientY - rect.top;
    return this.view.state.field(spans).find(span => {
      const [top, height] = this.markBounds(span, rect.height);
      return y >= top && y < top + height;
    });
  }

  private markBounds(span: Span, height: number): [number, number] {
    const h = Math.max(2, (span.last - span.first + 1) * this.rowHeight);
    return [Math.max(0, Math.min(height - h, (span.first - 1) * this.rowHeight)), h];
  }

  private seek(clientY: number) {
    const index = this.mapPosition(clientY);
    const block = this.view.lineBlockAt(this.view.state.doc.line(Math.floor(index) + 1).from);
    const scroller = this.view.scrollDOM;
    scroller.scrollTop += this.view.documentTop - scroller.getBoundingClientRect().top + block.top
      + (index % 1) * block.height - scroller.clientHeight * this.dragAnchor;
  }

  private paint(width: number, height: number) {
    const ratio = window.devicePixelRatio || 1;
    this.canvas.width = Math.round(width * ratio);
    this.canvas.height = Math.round(height * ratio);
    const ctx = this.canvas.getContext("2d");
    if (!ctx) return;
    ctx.scale(ratio, ratio);
    const css = getComputedStyle(this.map);
    const color = (name: string) => css.getPropertyValue(name).trim();
    const ink = color("--muted"), punctuation = color("--workbench-blue");
    const doc = this.view.state.doc;
    // Sample at most one logical line per device pixel row, independent of file size.
    const rows = Math.min(doc.lines, this.canvas.height);
    const advance = 1.65;
    for (let i = 0; i < rows; i++) {
      const index = Math.floor(i * doc.lines / rows);
      const text = doc.line(index + 1).text.slice(0, width).replace(/\t/g, "    ");
      for (const run of text.matchAll(/[\p{L}\p{N}_$]+|[^\s\p{L}\p{N}_$]+/gu)) {
        const x = 7 + run.index! * advance;
        if (x >= width) break;
        ctx.fillStyle = /^[\p{L}\p{N}_$]/u.test(run[0]) ? ink : punctuation;
        ctx.fillRect(x, index * this.rowHeight, run[0].length * advance - 0.35, Math.max(1 / ratio, this.rowHeight * 0.63));
      }
    }
    for (const span of this.view.state.field(spans)) {
      ctx.fillStyle = color("--source-" + span.kind);
      const [y, h] = this.markBounds(span, height);
      ctx.globalAlpha = 0.15;
      ctx.fillRect(0, y, width, h);
      ctx.globalAlpha = 1;
      ctx.fillRect(0, y, 4, h);
    }
  }

  destroy() {
    this.disposed = true;
    cancelAnimationFrame(this.frame);
    this.resize.disconnect();
    this.view.scrollDOM.removeEventListener("scroll", this.schedule);
    this.map.remove();
  }
});

export function sourceMinimap(path: string) {
  return [sourcePath.of(path), spans, changeGutter, minimap];
}

export function watchMinimap(view: EditorView, watch: WatchDirectory) {
  view.plugin(minimap)?.watch(watch);
}
