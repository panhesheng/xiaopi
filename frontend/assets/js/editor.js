import { api, get, patch, post, put, session } from "./api.js";
import { languageLabel, languages, refreshMe, state, translateEstimate } from "./state.js";
import {
  $,
  $$,
  charCount,
  confirmDialog,
  debounce,
  download,
  esc,
  fmtClock,
  fmtDate,
  fmtPlayer,
  fmtShort,
  modal,
  nowClock,
  pad,
  parseTime,
  statusPill,
  toast,
} from "./ui.js";
import { navigate } from "./router.js";

const ed = {
  subtitle: null,
  segments: [],
  version: 0,
  lang: "",
  bilingual: true,
  trOnly: false,
  follow: true,
  current: 0,
  selection: new Set(),
  anchor: null,
  audio: null,
  audioSrc: "",
  audioFailed: false,
  audioWarned: false,
  playing: false,
  rate: 1,
  timeMs: 0,
  simBase: 0,
  simStarted: 0,
  raf: null,
  lastManualScroll: 0,
  suppressUntil: 0,
  saveTimer: null,
  pending: new Map(),
  saving: false,
  undo: [],
  redo: [],
  editSnapshot: false,
  format: "srt",
  contentModes: new Set(["source", "translation"]),
  position: "bottom",
  bom: false,
  search: "",
  hits: [],
  hitIndex: 0,
  root: null,
  task: null,
  translateTask: null,
  translateTimer: null,
  segCount: 0,
};

const EXPORT_FORMATS = [
  ["srt", "SRT", "通用字幕"],
  ["vtt", "VTT", "网页字幕"],
  ["ass", "ASS", "带样式"],
  ["txt", "TXT", "纯文本"],
  ["txt_ts", "TXT", "带时间戳"],
  ["csv", "CSV", "表格数据"],
];

const SPEAKER_LABEL = (segment) =>
  segment.speaker_name || (segment.speaker_id !== "" ? `说话人 ${Number(segment.speaker_id) + 1}` : "未标注");

function waveform(seed = 7, count = 150) {
  let value = seed;
  const bars = [];
  const random = () => {
    value = (value * 9301 + 49297) % 233280;
    return value / 233280;
  };
  for (let i = 0; i < count; i += 1) {
    const envelope = Math.sin((i / count) * Math.PI);
    bars.push(Math.max(0.12, envelope * (0.45 + 0.5 * random())));
  }
  return bars;
}

function segAt(ms) {
  const segments = ed.segments;
  if (!segments.length) return 0;
  let lo = 0;
  let hi = segments.length - 1;
  let candidate = -1;
  while (lo <= hi) {
    const mid = Math.floor((lo + hi) / 2);
    if (segments[mid].start_ms <= ms) {
      candidate = mid;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (candidate < 0) return 0;
  if (ms > segments[candidate].end_ms && candidate < segments.length - 1) {
    // 落在段间空隙时保持上一段高亮
    return candidate;
  }
  return candidate;
}

function currentTranslation(segment) {
  return segment.translations?.[ed.lang] || "";
}

function charTotal() {
  return ed.segments.reduce((sum, segment) => sum + charCount(segment.text || ""), 0);
}

function setSaveState(text, isError = false) {
  const el = $("[data-save-state]", ed.root);
  if (!el) return;
  el.textContent = text;
  el.classList.toggle("err", isError);
}

function renderMeta() {
  const subtitle = ed.subtitle;
  const speakers = new Set(ed.segments.map((s) => s.speaker_id).filter((v) => v !== ""));
  const langs = subtitle.languages || [];
  const parts = [fmtShort(subtitle.duration_ms)];
  if (speakers.size) parts.push(`说话人分离 <b>${speakers.size} 人</b>`);
  if (langs.length) parts.push("已翻译" + langs.map((item) => item.label).join(" / "));
  parts.push(`更新于 ${fmtDate(subtitle.updated_at)}`);
  $("[data-deck-name]", ed.root).textContent = subtitle.title;
  $("[data-deck-meta]", ed.root).innerHTML = parts.join(" · ");
  $("[data-total-time]", ed.root).textContent = fmtPlayer(subtitle.duration_ms);
  $("[data-seg-count]", ed.root).textContent = `${ed.segments.length} 段 · ${fmtShort(subtitle.duration_ms)}`;
}

function renderSegments({ keepScroll = false } = {}) {
  const scroller = $("[data-script]", ed.root);
  if (!scroller) return;
  const top = scroller.scrollTop;
  if (!ed.segments.length) {
    scroller.innerHTML = `<div class="script-empty">这段音频还没有字幕段</div>`;
    return;
  }
  scroller.innerHTML = ed.segments
    .map((segment, index) => {
      const selected = ed.selection.has(segment.id) ? " selected" : "";
      const current = index === ed.current ? " current" : "";
      const hit = ed.search && (segment.text || "").toLowerCase().includes(ed.search.toLowerCase()) ? " hit" : "";
      const translation = currentTranslation(segment);
      return `
      <div class="seg${current}${selected}${hit}" data-id="${esc(segment.id)}" data-i="${index}">
        <div class="seg-gut">
          <button class="tc-btn" data-time="start" title="修改开始时间">${fmtPlayer(segment.start_ms)}</button>
          <button class="tc-btn" data-time="end" title="修改结束时间">${fmtPlayer(segment.end_ms)}</button>
        </div>
        <div class="seg-main">
          <div class="seg-head">
            <span class="spk">${esc(SPEAKER_LABEL(segment))}</span>
            <span class="dur">${((segment.end_ms - segment.start_ms) / 1000).toFixed(1)}s</span>
            <span class="seg-tools">
              ${ed.lang ? `<button data-retranslate="${esc(segment.id)}" title="重译本段">重译</button>` : ""}
              <button data-split-here="${esc(segment.id)}">在此拆分</button>
            </span>
          </div>
          <div class="seg-text" contenteditable="true" spellcheck="false" data-text="${esc(segment.id)}" data-placeholder="（空段落）">${esc(segment.text)}</div>
          <div class="seg-tr" contenteditable="true" spellcheck="false" data-tr="${esc(segment.id)}" data-placeholder="点击添加译文">${esc(translation)}</div>
        </div>
      </div>`;
    })
    .join("");
  if (keepScroll) scroller.scrollTop = top;
  bindSegmentEvents(scroller);
  markCurrent(ed.current, false);
}

function bindSegmentEvents(scroller) {
  $$(".seg", scroller).forEach((row) => {
    row.addEventListener("click", (event) => {
      if (event.target.closest("[contenteditable=true]")) {
        if (event.target.classList.contains("seg-text")) {
          // 点文字也跳转，但保留光标
          seek(Number(row.dataset.i), false);
        }
        return;
      }
      if (event.target.closest("[data-time]")) return;
      if (event.target.closest("button")) return;
      const index = Number(row.dataset.i);
      if (event.ctrlKey || event.metaKey) {
        toggleSelect(index);
        return;
      }
      if (event.shiftKey) {
        selectRange(index);
        return;
      }
      seek(index, false);
    });
  });

  $$("[data-time]", scroller).forEach((btn) => {
    btn.addEventListener("click", (event) => {
      event.stopPropagation();
      openTimePopover(btn.closest(".seg"), btn.dataset.time, btn);
    });
  });

  $$("[data-text]", scroller).forEach((el) => {
    el.addEventListener("focus", () => {
      const row = el.closest(".seg");
      const index = Number(row.dataset.i);
      setCurrent(index, false);
      if (!ed.editSnapshot) {
        pushUndo();
        ed.editSnapshot = true;
      }
    });
    el.addEventListener("blur", () => {
      ed.editSnapshot = false;
    });
    el.addEventListener("input", () => {
      const id = el.dataset.text;
      const segment = ed.segments.find((s) => s.id === id);
      if (!segment) return;
      segment.text = el.textContent;
      ed.pending.set(id, el.textContent);
      setSaveState("保存中…");
      scheduleSave();
    });
    el.addEventListener("keydown", (event) => {
      if (event.key === "Tab") {
        event.preventDefault();
        moveFocus(el, event.shiftKey ? -1 : 1);
      } else if (event.key === "Escape") {
        el.blur();
      } else if (event.key === "Enter" && (event.ctrlKey || event.metaKey)) {
        event.preventDefault();
        splitSegment(idOf(el), caretOffset(el));
      }
    });
  });

  $$("[data-tr]", scroller).forEach((el) => {
    el.addEventListener("blur", async () => {
      const id = el.dataset.tr;
      const text = el.textContent.trim();
      const segment = ed.segments.find((s) => s.id === id);
      if (!segment || !ed.lang) return;
      if ((segment.translations?.[ed.lang] || "") === text) return;
      try {
        const result = await patch(`/subtitles/${ed.subtitle.id}/translations/${ed.lang}/segments/${id}`, { text });
        segment.translations = segment.translations || {};
        segment.translations[ed.lang] = text;
        ed.version = result.version || ed.version;
        setSaveState("已自动保存 " + nowClock());
      } catch (err) {
        toast(err.message, "err");
      }
    });
    el.addEventListener("keydown", (event) => {
      if (event.key === "Escape") el.blur();
    });
  });

  $$("[data-retranslate]", scroller).forEach((btn) => {
    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      await retranslateSegment(btn.dataset.retranslate);
    });
  });

  $$("[data-split-here]", scroller).forEach((btn) => {
    btn.addEventListener("click", async (event) => {
      event.stopPropagation();
      const id = btn.dataset.splitHere;
      const row = btn.closest(".seg");
      const textEl = row.querySelector(".seg-text");
      splitSegment(id, textEl ? caretOffset(textEl) : null);
    });
  });
}

function idOf(el) {
  return el.dataset.text;
}

function caretOffset(el) {
  const selection = window.getSelection();
  if (!selection.rangeCount) return null;
  const range = selection.getRangeAt(0);
  if (!el.contains(range.startContainer)) return null;
  const pre = range.cloneRange();
  pre.selectNodeContents(el);
  pre.setEnd(range.startContainer, range.startOffset);
  return pre.toString().length;
}

function moveFocus(el, direction) {
  const nodes = $$("[data-text]", ed.root);
  const index = nodes.indexOf(el);
  const next = nodes[index + direction];
  if (next) {
    next.focus();
    const range = document.createRange();
    range.selectNodeContents(next);
    range.collapse(direction > 0);
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
  }
}

function toggleSelect(index) {
  const id = ed.segments[index].id;
  if (ed.selection.has(id)) ed.selection.delete(id);
  else ed.selection.add(id);
  ed.anchor = index;
  paintSelection();
}

function selectRange(index) {
  if (ed.anchor === null) ed.anchor = ed.current;
  const [from, to] = ed.anchor < index ? [ed.anchor, index] : [index, ed.anchor];
  ed.selection.clear();
  for (let i = from; i <= to; i += 1) ed.selection.add(ed.segments[i].id);
  paintSelection();
}

function paintSelection() {
  $$(".seg", ed.root).forEach((row) => {
    row.classList.toggle("selected", ed.selection.has(row.dataset.id));
  });
  updateSelectionHint();
}

function updateSelectionHint() {
  const hint = $("[data-selection-hint]", ed.root);
  if (!hint) return;
  hint.textContent = ed.selection.size > 1 ? `已选 ${ed.selection.size} 段` : "";
}

function markCurrent(index, scroll = true) {
  ed.current = index;
  $$(".seg", ed.root).forEach((row) => row.classList.toggle("current", Number(row.dataset.i) === index));
  if (!scroll) return;
  const scroller = $("[data-script]", ed.root);
  const row = scroller?.querySelector(`.seg[data-i="${index}"]`);
  if (!row) return;
  if (!ed.follow) return;
  if (Date.now() - ed.lastManualScroll < 4000) return;
  ed.suppressUntil = Date.now() + 600;
  const top = row.offsetTop - scroller.clientHeight * 0.32;
  scroller.scrollTo({ top: Math.max(0, top), behavior: "smooth" });
}

function setCurrent(index, scroll = true) {
  if (index < 0 || index >= ed.segments.length) return;
  if (index !== ed.current) markCurrent(index, scroll);
}

function seek(index, scroll = true) {
  if (index < 0 || index >= ed.segments.length) return;
  seekMs(ed.segments[index].start_ms);
  setCurrent(index, scroll);
}

function seekMs(ms) {
  ms = Math.max(0, Math.min(ed.subtitle.duration_ms || ms, ms));
  ed.timeMs = ms;
  ed.simBase = ms;
  ed.simStarted = performance.now();
  if (ed.audio && ed.audioSrc && !ed.audioFailed) {
    try {
      ed.audio.currentTime = ms / 1000;
    } catch {
      ed.audioFailed = true;
    }
  }
  paintTime();
}

function paintTime() {
  if (!ed.root) return;
  const total = ed.subtitle?.duration_ms || 1;
  const pct = Math.min(100, (ed.timeMs / total) * 100);
  const now = $("[data-now-time]", ed.root);
  if (now) now.textContent = fmtPlayer(ed.timeMs);
  const playhead = $("[data-playhead]", ed.root);
  if (playhead) playhead.style.left = pct + "%";
  const playbars = $("[data-bars-play]", ed.root);
  if (playbars) playbars.style.clipPath = `inset(0 ${100 - pct}% 0 0)`;
}

function tick() {
  if (!ed.playing) return;
  if (ed.audio && ed.audioSrc && !ed.audioFailed) {
    ed.timeMs = ed.audio.currentTime * 1000;
  } else {
    ed.timeMs = ed.simBase + (performance.now() - ed.simStarted) * ed.rate;
  }
  if (ed.timeMs >= (ed.subtitle.duration_ms || 0)) {
    ed.timeMs = ed.subtitle.duration_ms || 0;
    pause();
  }
  paintTime();
  const index = segAt(ed.timeMs);
  if (index !== ed.current) markCurrent(index, true);
  ed.raf = requestAnimationFrame(tick);
}

async function play() {
  if (ed.playing) return;
  ed.playing = true;
  const button = $("[data-play]", ed.root);
  button.textContent = "❚❚";
  button.classList.add("live");
  ed.simBase = ed.timeMs;
  ed.simStarted = performance.now();
  if (ed.audio && ed.audioSrc && !ed.audioFailed) {
    ed.audio.playbackRate = ed.rate;
    try {
      await ed.audio.play();
    } catch {
      ed.audioFailed = true;
      if (!ed.audioWarned) {
        ed.audioWarned = true;
        toast("浏览器拒绝播放音频，已切换为静音时间轴", "err");
      }
    }
  } else if (!ed.audioSrc && !ed.audioWarned) {
    ed.audioWarned = true;
    toast("该字幕没有关联音频，播放为静音时间轴");
  }
  ed.raf = requestAnimationFrame(tick);
}

function pause() {
  ed.playing = false;
  ed.simBase = ed.timeMs;
  const button = ed.root ? $("[data-play]", ed.root) : null;
  if (button) {
    button.textContent = "▶";
    button.classList.remove("live");
  }
  if (ed.audio) ed.audio.pause();
  if (ed.raf) cancelAnimationFrame(ed.raf);
  ed.raf = null;
}

function togglePlay() {
  if (ed.playing) pause();
  else play();
}

function renderWave() {
  const bars = waveform();
  const html = bars.map((value) => `<i style="height:${Math.round(value * 100)}%"></i>`).join("");
  $("[data-bars-base]", ed.root).innerHTML = html;
  $("[data-bars-play]", ed.root).innerHTML = html;
}

async function loadAudio(subtitle) {
  let url = "";
  try {
    if (subtitle.task_id) {
      const task = await get(`/asr/tasks/${subtitle.task_id}`);
      ed.task = task;
      url = task.play_url || "";
      if (!subtitle.duration_ms && task.duration_ms) {
        subtitle.duration_ms = task.duration_ms;
        renderMeta();
      }
    }
    if (!url && subtitle.asset_id) {
      const data = await get(`/files/${subtitle.asset_id}/play-url`);
      url = data.url;
    }
  } catch {
    url = "";
  }
  // 本地存储的签名地址可能被配置成 127.0.0.1/旧域名；浏览器从其他 host 打开时改为当前站点
  if (url && /\/api\/v1\/files\/media\//.test(url)) {
    try {
      const parsed = new URL(url, location.origin);
      url = `${location.origin}${parsed.pathname}${parsed.search}`;
    } catch {
      /* keep original */
    }
  }
  ed.audio = $("[data-audio]", ed.root);
  ed.audioSrc = url;
  ed.audioFailed = !url;
  if (url) {
    ed.audio.volume = 1;
    ed.audio.src = url;
    ed.audio.load();
    ed.audio.addEventListener("loadedmetadata", () => {
      if (ed.subtitle && !ed.subtitle.duration_ms && Number.isFinite(ed.audio.duration)) {
        ed.subtitle.duration_ms = Math.round(ed.audio.duration * 1000);
        renderMeta();
      }
    });
    ed.audio.addEventListener("error", () => {
      ed.audioFailed = true;
      toast("音频加载失败，已切换为静音时间轴；请刷新页面或检查音频链接", "err");
    });
  } else if (subtitle.task_id || subtitle.asset_id) {
    toast("没有取到音频播放地址，已切换为静音时间轴", "err");
  }
}

function pushUndo() {
  ed.undo.push(ed.segments.map((segment) => ({ ...segment })));
  if (ed.undo.length > 50) ed.undo.shift();
  ed.redo = [];
  updateUndoButtons();
}

function updateUndoButtons() {
  const undo = $("[data-undo]", ed.root);
  const redo = $("[data-redo]", ed.root);
  if (undo) undo.disabled = !ed.undo.length;
  if (redo) redo.disabled = !ed.redo.length;
}

async function restoreSnapshot(snapshot, targetStack) {
  const payload = snapshot.map((segment, index) => ({
    idx: index,
    start_ms: segment.start_ms,
    end_ms: segment.end_ms,
    text: segment.text,
    speaker_id: segment.speaker_id || "",
    speaker_name: segment.speaker_name || "",
    split_parent_id: segment.split_parent_id || "",
  }));
  try {
    const result = await post(`/subtitles/${ed.subtitle.id}/batch`, {
      op: "replace_all",
      payload: { segments: payload },
      expected_version: ed.version,
    });
    ed.version = result.version;
    targetStack.push(ed.segments.map((segment) => ({ ...segment })));
    await reloadData();
    toast("已恢复");
  } catch (err) {
    toast(err.message, "err");
  }
}

async function undo() {
  if (!ed.undo.length) return;
  const snapshot = ed.undo.pop();
  ed.redo.push(ed.segments.map((segment) => ({ ...segment })));
  await restoreSnapshot(snapshot, []);
  updateUndoButtons();
}

async function redo() {
  if (!ed.redo.length) return;
  const snapshot = ed.redo.pop();
  ed.undo.push(ed.segments.map((segment) => ({ ...segment })));
  await restoreSnapshot(snapshot, []);
  updateUndoButtons();
}

async function reloadData() {
  const subtitle = await get(`/subtitles/${ed.subtitle.id}`);
  ed.subtitle = subtitle;
  ed.segments = subtitle.segments;
  ed.version = subtitle.version;
  if (!ed.lang) ed.lang = subtitle.languages?.[0]?.lang || languages()[0]?.code || "en";
  renderMeta();
  renderSegments({ keepScroll: true });
  paintTime();
  await loadVersions();
}

function scheduleSave() {
  clearTimeout(ed.saveTimer);
  ed.saveTimer = setTimeout(savePending, 1200);
}

async function savePending(force = false) {
  if (ed.saving || !ed.pending.size) return;
  const entries = Array.from(ed.pending.entries());
  ed.pending.clear();
  ed.saving = true;
  setSaveState("保存中…");
  try {
    for (const [id, text] of entries) {
      if (!force && !ed.root.isConnected) return;
      const result = await patch(`/subtitles/${ed.subtitle.id}/segments/${id}`, {
        text,
        expected_version: ed.version,
      });
      ed.version = result.version;
    }
    setSaveState("已自动保存 " + nowClock());
  } catch (err) {
    setSaveState("保存失败", true);
    if (err.code === 1005) {
      showConflict(entries);
    } else {
      entries.forEach(([id, text]) => ed.pending.set(id, text));
      toast(err.message, "err");
    }
  } finally {
    ed.saving = false;
  }
}

function showConflict(entries) {
  modal({
    title: "内容已在其他端修改",
    body: `<div class="alert warn">这条字幕在另一个窗口被修改过（版本冲突）。你可以刷新获取最新内容，或用当前编辑内容覆盖保存。</div>`,
    footer: `<button class="btn" data-refresh>刷新最新内容</button><button class="btn primary" data-overwrite>覆盖保存</button>`,
    onMount(mask, close) {
      mask.querySelector("[data-refresh]").addEventListener("click", async () => {
        close();
        ed.pending.clear();
        await reloadData();
        toast("已刷新为最新内容");
      });
      mask.querySelector("[data-overwrite]").addEventListener("click", async () => {
        close();
        try {
          const latest = await get(`/subtitles/${ed.subtitle.id}`);
          ed.version = latest.version;
          entries.forEach(([id, text]) => ed.pending.set(id, text));
          await savePending(true);
        } catch (err) {
          toast(err.message, "err");
        }
      });
    },
  });
}

async function structural(action, fn) {
  pushUndo();
  try {
    await fn();
    await reloadData();
  } catch (err) {
    ed.undo.pop();
    toast(err.message, "err");
    if (err.code === 1005) showConflict([]);
  }
  updateUndoButtons();
}

function splitSelected() {
  const segment = ed.segments[ed.current];
  if (!segment) return;
  const focused = document.activeElement;
  const atChar =
    focused && focused.classList?.contains("seg-text") && focused.dataset.text === segment.id
      ? caretOffset(focused)
      : null;
  splitSegment(segment.id, atChar);
}

async function splitSegment(segmentId, atChar) {
  const segment = ed.segments.find((item) => item.id === segmentId);
  if (!segment) return;
  const midpoint = Math.floor((segment.start_ms + segment.end_ms) / 2);
  await structural("split", async () => {
    const result = await post(`/subtitles/${ed.subtitle.id}/segments/${segmentId}/split`, {
      at_char: atChar || null,
      at_ms: atChar ? null : midpoint,
      expected_version: ed.version,
    });
    ed.version = result.version;
    toast(`已拆分：${fmtClock(midpoint)}`);
  });
}

async function mergeSelected() {
  let ids = ed.selection.size >= 2 ? Array.from(ed.selection) : [];
  if (!ids.length) {
    const a = ed.segments[ed.current];
    const b = ed.segments[ed.current + 1];
    if (!a || !b) {
      toast("已经是最后一段");
      return;
    }
    ids = [a.id, b.id];
  }
  await structural("merge", async () => {
    const result = await post(`/subtitles/${ed.subtitle.id}/segments/merge`, {
      segment_ids: ids,
      expected_version: ed.version,
    });
    ed.version = result.version;
    ed.selection.clear();
    toast("已合并");
  });
}

async function insertAfterCurrent() {
  const current = ed.segments[ed.current];
  await structural("insert", async () => {
    const result = await post(`/subtitles/${ed.subtitle.id}/segments`, {
      after_id: current?.id || null,
      start_ms: current?.end_ms || 0,
      end_ms: (current?.end_ms || 0) + 2000,
      text: "（新段落）",
      expected_version: ed.version,
    });
    ed.version = result.version;
    toast("已插入空段");
  });
  const next = ed.segments.findIndex((segment) => segment.id === current?.id) + 1;
  setTimeout(() => {
    const el = ed.root.querySelector(`.seg[data-i="${next}"] [data-text]`);
    if (el) {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el);
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
    }
  }, 60);
}

async function deleteSelected() {
  let ids = ed.selection.size ? Array.from(ed.selection) : [ed.segments[ed.current]?.id].filter(Boolean);
  if (!ids.length) return;
  if (ids.length >= ed.segments.length) {
    toast("至少保留一段字幕");
    return;
  }
  if (!(await confirmDialog(`删除选中的 ${ids.length} 段字幕？`, { okText: "删除", danger: true }))) return;
  await structural("delete", async () => {
    const result = await post(`/subtitles/${ed.subtitle.id}/batch`, {
      op: "delete",
      payload: { ids },
      expected_version: ed.version,
    });
    ed.version = result.version;
    ed.selection.clear();
    toast("已删除");
  });
}

function openTimePopover(row, which, anchor) {
  const segment = ed.segments.find((item) => item.id === row.dataset.id);
  if (!segment) return;
  let pop = $("#timePop");
  if (pop) pop.remove();
  pop = document.createElement("div");
  pop.id = "timePop";
  pop.className = "tc-pop open";
  const value = which === "start" ? segment.start_ms : segment.end_ms;
  pop.innerHTML = `
    <div class="t">${which === "start" ? "开始时间" : "结束时间"}</div>
    <input type="text" value="${fmtClock(value)}" spellcheck="false">
    <div class="nudges">
      <button data-nudge="-1000">-1s</button>
      <button data-nudge="-100">-.1s</button>
      <button data-nudge="100">+.1s</button>
      <button data-nudge="1000">+1s</button>
    </div>
    <div class="foot">
      <button data-take>取播放位置</button>
      <button class="primary" data-apply>应用</button>
    </div>`;
  document.body.appendChild(pop);
  const rect = anchor.getBoundingClientRect();
  pop.style.left = Math.min(window.innerWidth - 260, rect.left) + "px";
  pop.style.top = Math.min(window.innerHeight - 190, rect.bottom + 6) + "px";
  const input = pop.querySelector("input");
  input.focus();
  input.select();
  const currentValue = () => {
    const parsed = parseTime(input.value);
    return parsed === null ? value : parsed;
  };
  pop.querySelectorAll("[data-nudge]").forEach((btn) => {
    btn.addEventListener("click", () => {
      input.value = fmtClock(Math.max(0, currentValue() + Number(btn.dataset.nudge)));
    });
  });
  pop.querySelector("[data-take]").addEventListener("click", () => {
    input.value = fmtClock(ed.timeMs);
  });
  pop.querySelector("[data-apply]").addEventListener("click", async () => {
    const ms = parseTime(input.value);
    if (ms === null) {
      toast("时间格式应为 HH:MM:SS.mmm 或 MM:SS.mmm", "err");
      return;
    }
    const body = which === "start" ? { start_ms: ms } : { end_ms: ms };
    if (which === "start" && ms >= segment.end_ms) {
      toast("开始时间必须小于结束时间", "err");
      return;
    }
    if (which === "end" && ms <= segment.start_ms) {
      toast("结束时间必须大于开始时间", "err");
      return;
    }
    try {
      const result = await patch(`/subtitles/${ed.subtitle.id}/segments/${segment.id}`, {
        ...body,
        expected_version: ed.version,
      });
      ed.version = result.version;
      segment.start_ms = result.segment.start_ms;
      segment.end_ms = result.segment.end_ms;
      renderSegments({ keepScroll: true });
      pop.remove();
      setSaveState("已自动保存 " + nowClock());
    } catch (err) {
      toast(err.message, "err");
    }
  });
  const close = (event) => {
    if (!pop.contains(event.target)) {
      pop.remove();
      document.removeEventListener("mousedown", close);
    }
  };
  setTimeout(() => document.addEventListener("mousedown", close), 0);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") pop.querySelector("[data-apply]").click();
    if (event.key === "Escape") pop.remove();
  });
}

function renderTranslationPanel() {
  const panel = $("[data-translation-panel]", ed.root);
  if (!panel) return;
  const subtitle = ed.subtitle;
  const langs = subtitle.languages || [];
  const selectedLangs = langs.map((item) => item.lang);
  const chips = selectedLangs
    .map(
      (code) =>
        `<span class="chip ${ed.lang === code ? "on" : ""}" data-lang="${esc(code)}">${esc(
          languageLabel(code)
        )}${(langs.find((item) => item.lang === code)?.failed_count || 0) ? " !" : ""}</span>`
    )
    .join("");
  const failed = langs.some((item) => item.failed_count > 0);
  const est = translateEstimate(charTotal(), Math.max(1, ed.extraLangs?.length || 1));
  panel.innerHTML = `
    <div class="panel-h"><h3>翻译</h3><span class="hint">${langs.length ? "已开启" : "未翻译"}</span></div>
    <div class="panel-b">
      <div class="row" style="flex-wrap:wrap;gap:6px">
        ${chips || '<span class="muted" style="font-size:12px">暂无译文</span>'}
        <span class="chip" data-add-lang>+ 添加</span>
      </div>
      <div class="field" style="margin-top:4px">
        <span class="label">显示</span>
        <div class="ctl"><div class="segctl" data-display-mode>
          <button class="${!ed.trOnly ? "on" : ""}" data-mode="both">双语</button><button class="${ed.trOnly ? "on" : ""}" data-mode="tr">仅译文</button>
        </div></div>
      </div>
      <div class="note">按段批量翻译，原文改动后仅需重译该段。${langs.length ? "" : `预计消耗 ${est} 积分（按源字幕字符数）。`}</div>
      <button class="btn" style="width:100%;justify-content:center;margin-top:10px" data-translate>
        ${failed ? "重新翻译失败段" : langs.length ? "翻译其他语言" : "开始翻译"}
      </button>
      <div class="note" data-translate-state></div>
    </div>`;
  $$("[data-lang]", panel).forEach((chip) => {
    chip.addEventListener("click", () => {
      ed.lang = chip.dataset.lang;
      renderTranslationPanel();
      renderSegments({ keepScroll: true });
    });
  });
  $("[data-add-lang]", panel).addEventListener("click", openTranslatePicker);
  $$("[data-mode]", panel).forEach((btn) => {
    btn.addEventListener("click", () => {
      ed.trOnly = btn.dataset.mode === "tr";
      ed.root.querySelector("[data-script]").classList.toggle("tr-only", ed.trOnly);
      renderTranslationPanel();
    });
  });
  $("[data-translate]", panel).addEventListener("click", async () => {
    if (failed) {
      await startTranslate(langs.filter((item) => item.failed_count > 0).map((item) => item.lang), true);
    } else {
      openTranslatePicker();
    }
  });
}

function openTranslatePicker() {
  const existing = new Set((ed.subtitle.languages || []).map((item) => item.lang));
  const candidates = languages().filter((item) => !existing.has(item.code));
  if (!candidates.length) {
    toast("所有语言都已翻译，可在段落上使用「重译」");
    return;
  }
  const picked = new Set(ed.extraLangs || [candidates[0].code]);
  const body = `<div class="row" style="flex-wrap:wrap;gap:8px">${candidates
    .map(
      (item) =>
        `<span class="chip ${picked.has(item.code) ? "on" : ""}" data-pick="${esc(item.code)}">${esc(item.label)}</span>`
    )
    .join("")}</div>
    <div class="hint">预计消耗约 ${translateEstimate(charTotal(), picked.size)} 积分，失败部分会退回。</div>`;
  modal({
    title: "翻译字幕",
    body,
    footer: `<button class="btn primary" data-start-translate>开始翻译</button>`,
    onMount(mask, close) {
      mask.querySelectorAll("[data-pick]").forEach((chip) => {
        chip.addEventListener("click", () => {
          if (picked.has(chip.dataset.pick)) picked.delete(chip.dataset.pick);
          else picked.add(chip.dataset.pick);
          chip.classList.toggle("on", picked.has(chip.dataset.pick));
          const hint = mask.querySelector(".hint");
          if (hint) hint.textContent = `预计消耗约 ${translateEstimate(charTotal(), Math.max(1, picked.size))} 积分，失败部分会退回。`;
        });
      });
      mask.querySelector("[data-start-translate]").addEventListener("click", async () => {
        if (!picked.size) {
          toast("请选择目标语言");
          return;
        }
        close();
        await startTranslate(Array.from(picked), false);
      });
    },
  });
}

async function startTranslate(targets, onlyFailed) {
  try {
    const data = await post(`/subtitles/${ed.subtitle.id}/translate`, {
      targets,
      mode: "bilingual",
      only_failed: onlyFailed,
    });
    toast(`翻译任务已创建，预扣 ${data.estimated_credit_cost} 积分`);
    await refreshMe();
    pollTranslate(data.task_id);
    setTranslateState("翻译中…");
  } catch (err) {
    toast(err.message, "err");
  }
}

function setTranslateState(text) {
  const el = $("[data-translate-state]", ed.root);
  if (el) el.textContent = text;
}

function pollTranslate(taskId) {
  clearInterval(ed.translateTimer);
  const start = Date.now();
  const check = async () => {
    if (!ed.root?.isConnected) {
      clearInterval(ed.translateTimer);
      return;
    }
    try {
      const data = await get(`/asr/tasks/${taskId}/progress`);
      setTranslateState(`${data.status_label} · ${data.progress}%`);
      if (["succeeded", "partial_failed", "failed", "timeout", "canceled"].includes(data.status)) {
        clearInterval(ed.translateTimer);
        if (data.status === "succeeded") {
          toast("翻译完成");
          await reloadData();
          renderTranslationPanel();
        } else if (data.status === "partial_failed") {
          toast("部分段落翻译失败，可继续翻译", "err");
          await reloadData();
          renderTranslationPanel();
        } else {
          toast(data.error_message || "翻译失败", "err");
          await refreshMe();
        }
      }
    } catch {
      /* ignore polling errors */
    }
    if (Date.now() - start > 10 * 60 * 1000) clearInterval(ed.translateTimer);
  };
  ed.translateTimer = setInterval(check, 1500);
  check();
}

async function retranslateSegment(segmentId) {
  if (!ed.lang) {
    toast("请先选择翻译语言");
    return;
  }
  try {
    const data = await post(`/subtitles/${ed.subtitle.id}/segments/${segmentId}/retranslate`, {
      lang: ed.lang,
    });
    const segment = ed.segments.find((item) => item.id === segmentId);
    if (segment) {
      segment.translations = segment.translations || {};
      segment.translations[ed.lang] = data.text;
    }
    renderSegments({ keepScroll: true });
    await refreshMe();
    toast(`已重译本段（${data.cost} 积分）`);
  } catch (err) {
    toast(err.message, "err");
  }
}

function renderExportPanel() {
  const panel = $("[data-export-panel]", ed.root);
  if (!panel) return;
  panel.innerHTML = `
    <div class="panel-h"><h3>导出</h3><span class="hint">UTF-8${ed.bom ? " BOM" : ""}</span></div>
    <div class="panel-b">
      <div class="fmt-grid">
        ${EXPORT_FORMATS.map(
          ([key, label, sub]) =>
            `<button class="fmt ${ed.format === key ? "on" : ""}" data-format="${key}"><b>${label}</b><span>${sub}</span></button>`
        ).join("")}
      </div>
      <div class="row" style="margin-top:12px;gap:6px">
        <span class="chip ${ed.contentModes.has("source") ? "on" : ""}" data-content="source">原文</span>
        <span class="chip ${ed.contentModes.has("translation") ? "on" : ""}" data-content="translation">译文</span>
      </div>
      <div class="row" style="margin-top:8px;gap:8px;font-size:11.5px;color:var(--ink-3)">
        <label style="display:flex;align-items:center;gap:5px"><input type="checkbox" data-bom ${ed.bom ? "checked" : ""}> BOM</label>
        <select data-position style="height:26px;font-size:11.5px">
          <option value="bottom" ${ed.position === "bottom" ? "selected" : ""}>译文在下</option>
          <option value="top" ${ed.position === "top" ? "selected" : ""}>译文在上</option>
        </select>
      </div>
      <button class="btn primary" style="width:100%;justify-content:center;margin-top:10px" data-export>导出字幕文件</button>
      <div class="note" data-export-state></div>
    </div>`;
  $$("[data-format]", panel).forEach((btn) => {
    btn.addEventListener("click", () => {
      ed.format = btn.dataset.format;
      renderExportPanel();
    });
  });
  $$("[data-content]", panel).forEach((chip) => {
    chip.addEventListener("click", () => {
      const key = chip.dataset.content;
      if (ed.contentModes.has(key)) {
        if (ed.contentModes.size === 1) {
          toast("至少选择一种导出内容");
          return;
        }
        ed.contentModes.delete(key);
      } else {
        ed.contentModes.add(key);
      }
      renderExportPanel();
    });
  });
  $("[data-bom]", panel).addEventListener("change", (event) => {
    ed.bom = event.target.checked;
    renderExportPanel();
  });
  $("[data-position]", panel).addEventListener("change", (event) => {
    ed.position = event.target.value;
  });
  $("[data-export]", panel).addEventListener("click", doExport);
}

async function doExport() {
  const content =
    ed.contentModes.has("source") && ed.contentModes.has("translation")
      ? "bilingual"
      : ed.contentModes.has("translation")
        ? "translation"
        : "source";
  const stateEl = $("[data-export-state]", ed.root);
  if (stateEl) stateEl.textContent = "正在生成文件…";
  try {
    const data = await api(`/subtitles/${ed.subtitle.id}/export`, {
      params: {
        format: ed.format,
        content,
        lang: ed.lang,
        position: ed.position,
        bom: ed.bom ? "true" : "false",
      },
    });
    download(data.download_url, data.file_name);
    if (stateEl) {
      stateEl.innerHTML = `${esc(data.file_name)} · ${Math.ceil(data.size / 1024)} KB · <a href="${esc(
        data.download_url
      )}" target="_blank" rel="noopener">重新下载</a>`;
    }
    toast(`已生成 ${data.file_name}，链接 24 小时内有效`);
    await loadVersions();
  } catch (err) {
    if (stateEl) stateEl.textContent = "";
    toast(err.message, "err");
  }
}

async function loadVersions() {
  if (!ed.subtitle) return;
  try {
    const data = await get(`/subtitles/${ed.subtitle.id}/versions`);
    const box = $("[data-versions]", ed.root);
    if (!box) return;
    box.innerHTML = data.items.length
      ? data.items
          .slice(0, 8)
          .map(
            (item) => `
          <div class="ver-row">
            <span>${fmtDate(item.created_at)} ${esc(item.label)}</span>
            <span class="mono">v${item.version}</span>
            <button data-restore="${esc(item.id)}">回滚</button>
          </div>`
          )
          .join("")
      : `<div class="note">暂无快照，导出前会自动创建。</div>`;
    $$("[data-restore]", box).forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!(await confirmDialog("回滚会把当前内容替换为该快照，当前内容也会自动保存一份快照。", { okText: "回滚" }))) return;
        try {
          await post(`/subtitles/${ed.subtitle.id}/versions/${btn.dataset.restore}/restore`);
          await reloadData();
          toast("已回滚到该版本");
        } catch (err) {
          toast(err.message, "err");
        }
      });
    });
  } catch {
    /* ignore */
  }
}

function openBatchModal() {
  const currentSpeaker = ed.segments.find((s) => s.speaker_id !== "")?.speaker_id || "";
  modal({
    title: "批量操作",
    width: 560,
    body: `
      <div class="field"><span class="label">操作</span><div class="ctl">
        <select data-op style="height:32px">
          <option value="shift">整体平移时间轴</option>
          <option value="replace">查找替换文本</option>
          <option value="delete_empty">删除空段</option>
          <option value="delete_short">删除过短段</option>
          <option value="speaker_rename">说话人改名</option>
        </select>
      </div></div>
      <div data-fields></div>
      <div class="hint">批量操作会作为一次保存写入，可通过撤销恢复。</div>`,
    footer: `<button class="btn primary" data-apply-batch>执行</button>`,
    onMount(mask, close) {
      const op = mask.querySelector("[data-op]");
      const fields = mask.querySelector("[data-fields]");
      const renderFields = () => {
        if (op.value === "shift") {
          fields.innerHTML = `<div class="field"><span class="label">平移</span><div class="ctl"><input type="number" step="100" value="0" data-shift style="width:120px"> <span class="muted">毫秒（可为负）</span></div></div>`;
        } else if (op.value === "replace") {
          fields.innerHTML = `
            <div class="field"><span class="label">查找</span><div class="ctl"><input type="text" data-find style="width:220px"></div></div>
            <div class="field"><span class="label">替换为</span><div class="ctl"><input type="text" data-replace style="width:220px"></div></div>
            <div class="field"><span class="label">正则</span><div class="ctl"><span class="toggle" data-regex></span></div></div>`;
        } else if (op.value === "delete_short") {
          fields.innerHTML = `<div class="field"><span class="label">阈值</span><div class="ctl"><input type="number" value="500" data-short style="width:120px"> <span class="muted">毫秒</span></div></div>`;
        } else if (op.value === "speaker_rename") {
          fields.innerHTML = `
            <div class="field"><span class="label">说话人</span><div class="ctl"><input type="text" value="${esc(currentSpeaker)}" data-speaker style="width:120px"></div></div>
            <div class="field"><span class="label">新名称</span><div class="ctl"><input type="text" placeholder="例如：罗科" data-name style="width:220px"></div></div>`;
        } else {
          fields.innerHTML = `<div class="hint">将删除所有文本为空或仅含空白的段落。</div>`;
        }
        fields.querySelector("[data-regex]")?.addEventListener("click", (event) => event.currentTarget.classList.toggle("on"));
      };
      op.addEventListener("change", renderFields);
      renderFields();
      mask.querySelector("[data-apply-batch]").addEventListener("click", async () => {
        const payload = {};
        if (op.value === "shift") payload.ms = Number(fields.querySelector("[data-shift]").value || 0);
        if (op.value === "replace") {
          payload.find = fields.querySelector("[data-find]").value;
          payload.replace = fields.querySelector("[data-replace]").value;
          payload.regex = fields.querySelector("[data-regex]").classList.contains("on");
          if (!payload.find) {
            toast("请输入查找内容");
            return;
          }
        }
        if (op.value === "delete_short") payload.max_ms = Number(fields.querySelector("[data-short]").value || 500);
        if (op.value === "speaker_rename") {
          payload.speaker_id = fields.querySelector("[data-speaker]").value;
          payload.name = fields.querySelector("[data-name]").value;
          if (!payload.name) {
            toast("请输入新名称");
            return;
          }
        }
        close();
        await structural("batch", async () => {
          const result = await post(`/subtitles/${ed.subtitle.id}/batch`, {
            op: op.value,
            payload,
            expected_version: ed.version,
          });
          ed.version = result.version;
          toast(`已处理 ${result.changed} 段`);
        });
      });
    },
  });
}

function toggleSearch() {
  const bar = $("[data-searchbar]", ed.root);
  bar.classList.toggle("open");
  if (bar.classList.contains("open")) {
    bar.querySelector("input").focus();
  } else {
    ed.search = "";
    renderSegments({ keepScroll: true });
  }
}

function applySearch(query) {
  ed.search = query.trim();
  ed.hits = [];
  if (ed.search) {
    ed.segments.forEach((segment, index) => {
      if ((segment.text || "").toLowerCase().includes(ed.search.toLowerCase())) ed.hits.push(index);
    });
  }
  ed.hitIndex = 0;
  renderSegments({ keepScroll: true });
  $("[data-hit-count]", ed.root).textContent = ed.search ? `${ed.hits.length} 处` : "";
  if (ed.hits.length) jumpHit(0);
}

function jumpHit(delta) {
  if (!ed.hits.length) return;
  ed.hitIndex = (ed.hitIndex + delta + ed.hits.length) % ed.hits.length;
  const index = ed.hits[ed.hitIndex];
  const row = ed.root.querySelector(`.seg[data-i="${index}"]`);
  if (row) {
    ed.follow = false;
    $("[data-follow]", ed.root)?.classList.remove("on");
    row.scrollIntoView({ block: "center", behavior: "smooth" });
    ed.current = index;
    markCurrent(index, false);
    $("[data-hit-count]", ed.root).textContent = `${ed.hitIndex + 1} / ${ed.hits.length}`;
  }
}

function bindToolbar() {
  const root = ed.root;
  $("[data-split]", root).addEventListener("click", splitSelected);
  $("[data-merge]", root).addEventListener("click", mergeSelected);
  $("[data-insert]", root).addEventListener("click", insertAfterCurrent);
  $("[data-delete]", root).addEventListener("click", deleteSelected);
  $("[data-undo]", root).addEventListener("click", undo);
  $("[data-redo]", root).addEventListener("click", redo);
  $("[data-bilingual]", root).addEventListener("click", () => {
    ed.bilingual = !ed.bilingual;
    root.querySelector("[data-script]").classList.toggle("bilingual", ed.bilingual);
    $("[data-bilingual]", root).classList.toggle("on", ed.bilingual);
    if (!ed.bilingual) {
      // 关闭双语时仍允许仅显示译文
    }
  });
  $("[data-find]", root).addEventListener("click", toggleSearch);
  $("[data-batch]", root).addEventListener("click", openBatchModal);
  $("[data-snapshot]", root).addEventListener("click", async () => {
    try {
      await post(`/subtitles/${ed.subtitle.id}/versions`, { label: "手动快照" });
      await loadVersions();
      toast("已创建快照");
    } catch (err) {
      toast(err.message, "err");
    }
  });

  $("[data-play]", root).addEventListener("click", togglePlay);
  $("[data-prev]", root).addEventListener("click", () => seek(Math.max(0, ed.current - 1)));
  $("[data-next]", root).addEventListener("click", () => seek(Math.min(ed.segments.length - 1, ed.current + 1)));
  $("[data-speed]", root).addEventListener("click", () => {
    const speeds = [1, 1.25, 1.5, 2, 0.5, 0.75];
    const index = speeds.indexOf(ed.rate);
    ed.rate = speeds[(index + 1) % speeds.length];
    if (ed.audio) ed.audio.playbackRate = ed.rate;
    $("[data-speed]", root).textContent = ed.rate.toFixed(ed.rate === 1 ? 1 : 2).replace(/0$/, "") + "×";
  });
  $("[data-back3]", root).addEventListener("click", () => seekMs(ed.timeMs - 3000));
  $("[data-forward3]", root).addEventListener("click", () => seekMs(ed.timeMs + 3000));
  $("[data-follow]", root).addEventListener("click", (event) => {
    event.stopPropagation();
    ed.follow = !ed.follow;
    $("[data-follow]", root).classList.toggle("on", ed.follow);
    toast(ed.follow ? "已开启播放跟随" : "已关闭播放跟随");
  });

  const scroller = $("[data-script]", root);
  scroller.addEventListener("scroll", () => {
    if (Date.now() < ed.suppressUntil) return;
    ed.lastManualScroll = Date.now();
  });

  $("[data-search-input]", root).addEventListener("input", debounce((event) => applySearch(event.target.value), 200));
  $("[data-search-next]", root).addEventListener("click", () => jumpHit(1));
  $("[data-search-prev]", root).addEventListener("click", () => jumpHit(-1));

  document.addEventListener("keydown", onKeyDown);
}

function onKeyDown(event) {
  if (!ed.root?.isConnected) {
    document.removeEventListener("keydown", onKeyDown);
    return;
  }
  const tag = document.activeElement?.tagName;
  const editing = document.activeElement?.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(tag);
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "z") {
    if (editing) return;
    event.preventDefault();
    if (event.shiftKey) redo();
    else undo();
    return;
  }
  if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "s") {
    event.preventDefault();
    savePending(true);
    return;
  }
  if (editing) {
    if (event.key === "Escape") document.activeElement.blur();
    return;
  }
  if (event.key === " ") {
    event.preventDefault();
    togglePlay();
  } else if (event.key === "ArrowLeft") {
    seekMs(ed.timeMs - 3000);
  } else if (event.key === "ArrowRight") {
    seekMs(ed.timeMs + 3000);
  }
}

export async function render(subtitleId) {
  clearInterval(ed.translateTimer);
  if (ed.audio) {
    ed.audio.pause();
    ed.audio.src = "";
  }
  if (ed.raf) cancelAnimationFrame(ed.raf);
  ed.root = document.querySelector('[data-view="editor"]');
  Object.assign(ed, {
    subtitle: null,
    segments: [],
    version: 0,
    lang: "",
    bilingual: true,
    trOnly: false,
    follow: true,
    current: 0,
    selection: new Set(),
    anchor: null,
    audio: null,
    audioSrc: "",
    audioFailed: false,
    audioWarned: false,
    playing: false,
    rate: 1,
    timeMs: 0,
    simBase: 0,
    simStarted: 0,
    raf: null,
    undo: [],
    redo: [],
    pending: new Map(),
    search: "",
    hits: [],
    hitIndex: 0,
    format: "srt",
    contentModes: new Set(["source", "translation"]),
    bom: false,
  });

  if (!subtitleId) {
    try {
      const data = await get("/subtitles", { page: 1, page_size: 1 });
      if (data.items?.length) {
        navigate("editor", data.items[0].id);
        return;
      }
    } catch {
      /* ignore */
    }
    ed.root.innerHTML = `<div class="empty" style="padding-top:120px"><b>还没有可编辑的字幕</b>先完成一次语音识别，字幕会自动出现在这里。<div style="margin-top:18px"><button class="btn primary" data-goto-work>新建转写</button></div></div>`;
    $("[data-goto-work]", ed.root).addEventListener("click", () => navigate("work"));
    return;
  }

  ed.root.innerHTML = `<div class="loading" style="padding-top:120px"><span class="spin"></span>正在加载字幕…</div>`;
  let subtitle;
  try {
    subtitle = await get(`/subtitles/${subtitleId}`);
  } catch (err) {
    ed.root.innerHTML = `<div class="empty" style="padding-top:100px"><b>字幕不存在或无权访问</b>${esc(err.message)}</div>`;
    return;
  }

  ed.subtitle = subtitle;
  ed.segments = subtitle.segments;
  ed.version = subtitle.version;
  ed.lang = subtitle.languages?.[0]?.lang || "";

  const speakers = new Set(ed.segments.map((s) => s.speaker_id).filter((v) => v !== ""));
  ed.root.innerHTML = `
    <div class="editor">
      <div class="deck">
        <div class="deck-top">
          <div>
            <div class="deck-name" data-deck-name></div>
            <div class="deck-meta" data-deck-meta></div>
          </div>
          <div class="tc">
            <span class="now" data-now-time>00:00.000</span>
            <span class="sep">/</span>
            <span class="tot" data-total-time>00:00.000</span>
          </div>
        </div>
        <div class="wave">
          <div class="bars" data-bars-base></div>
          <div class="bars play" data-bars-play style="clip-path:inset(0 100% 0 0)"></div>
          <div class="playhead" data-playhead></div>
        </div>
        <div class="transport">
          <button class="tbtn" data-prev aria-label="上一段">⏮</button>
          <button class="tbtn play" data-play aria-label="播放">▶</button>
          <button class="tbtn" data-next aria-label="下一段">⏭</button>
          <button class="spd" data-speed>1.0×</button>
          <button class="spd" data-back3>-3s</button>
          <button class="spd" data-forward3>+3s</button>
          <label class="follow"><span class="toggle on" data-follow></span>跟随播放</label>
          <span class="save" data-save-state>已自动保存</span>
        </div>
      </div>

      <div class="editor-body">
        <div class="script-wrap">
          <div class="script-toolbar">
            <button class="tb" data-split>拆分</button>
            <button class="tb" data-merge>合并</button>
            <button class="tb" data-insert>插入</button>
            <button class="tb danger" data-delete>删除</button>
            <span class="tb-sep"></span>
            <button class="tb" data-undo disabled>撤销</button>
            <button class="tb" data-redo disabled>重做</button>
            <span class="tb-sep"></span>
            <button class="tb on" data-bilingual>双语对照</button>
            <button class="tb" data-find>查找</button>
            <button class="tb" data-batch>批量</button>
            <span style="margin-left:auto;color:var(--ink-3);font-size:11.5px" data-seg-count></span>
            <span style="color:var(--accent-ink);font-size:11.5px" data-selection-hint></span>
          </div>
          <div class="searchbar" data-searchbar>
            <input type="text" placeholder="查找字幕内容" data-search-input>
            <span class="n" data-hit-count></span>
            <button class="tb" data-search-prev>上一个</button>
            <button class="tb" data-search-next>下一个</button>
            <button class="tb" data-find>关闭</button>
          </div>
          <div class="script bilingual" data-script></div>
        </div>

        <aside class="side">
          <div class="panel" data-translation-panel></div>
          <div class="panel" data-export-panel></div>
          <div class="panel">
            <div class="panel-h"><h3>版本</h3><span class="hint">保留 20 个</span></div>
            <div class="panel-b">
              <div data-versions></div>
              <button class="btn" style="width:100%;justify-content:center;margin-top:8px" data-snapshot>创建快照</button>
            </div>
          </div>
        </aside>
      </div>
      <audio data-audio preload="metadata"></audio>
    </div>`;

  // 关闭按钮也绑定到查找条
  const closeBtn = ed.root.querySelector("[data-searchbar] [data-find]");
  closeBtn?.addEventListener("click", toggleSearch);

  renderWave();
  renderMeta();
  renderSegments();
  renderTranslationPanel();
  renderExportPanel();
  bindToolbar();
  paintTime();
  updateUndoButtons();

  const scroller = $("[data-script]", ed.root);
  scroller.classList.toggle("tr-only", ed.trOnly);

  await loadAudio(subtitle);
  await loadVersions();

  if (!window.__editorEscapeBound) {
    window.__editorEscapeBound = true;
  }
  const first = $(".seg.current .seg-text", ed.root);
  if (first) {
    const observer = new IntersectionObserver((entries) => {
      entries.forEach((entry) => {
        if (entry.isIntersecting) observer.disconnect();
      });
    });
    observer.observe(first);
  }
  void speakers;
}

export function stop() {
  pause();
  clearInterval(ed.translateTimer);
  clearTimeout(ed.saveTimer);
  document.removeEventListener("keydown", onKeyDown);
}
