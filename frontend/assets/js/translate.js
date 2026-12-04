import { get, post } from "./api.js";
import { isGuest, requireLogin } from "./auth.js";
import { COMMON_TARGETS, pricingItems, translateEstimate } from "./state.js";
import { $, $$, charCount, esc, fmtShort, modal, toast } from "./ui.js";
import { navigate } from "./router.js";

const ALLOWED = ["srt", "vtt", "ass", "ssa", "txt"];
const local = {
  subtitle: null,
  segments: [],
  targets: ["zh-Hans"],
  customLabels: {},
  mode: "bilingual",
  translating: false,
  timer: null,
  status: "",
};

function totalChars() {
  return local.segments.reduce((sum, segment) => sum + charCount(segment.text || ""), 0);
}

function renderPreview(container) {
  const box = $("[data-preview]", container);
  if (!local.subtitle) {
    box.innerHTML = "";
    return;
  }
  const preview = local.segments.slice(0, 5);
  box.innerHTML = `
    <div class="translate-file">
      <div class="translate-file-ico">文</div>
      <div class="grow">
        <div class="translate-file-name">${esc(local.subtitle.title)}</div>
        <div class="translate-file-meta mono">${local.segments.length} 段 · ${fmtShort(local.subtitle.duration_ms)}</div>
      </div>
      <button class="btn sm" data-reselect>重新选择</button>
    </div>
    <div class="preview-list">
      ${preview
        .map(
          (segment, index) => `
        <div class="preview-row">
          <span class="preview-idx mono">${String(index + 1).padStart(2, "0")}</span>
          <span class="preview-time mono">${fmtShort(segment.start_ms)}</span>
          <span class="preview-text">${esc(segment.text)}</span>
        </div>`
        )
        .join("")}
      ${local.segments.length > preview.length ? `<div class="preview-more">仅预览前 ${preview.length} 段，共 ${local.segments.length} 段</div>` : ""}
    </div>`;
  $("[data-reselect]", box).addEventListener("click", () => {
    if (!requireLogin()) return;
    $("#translateFile", container).click();
  });
}

function openCustomLanguage(container) {
  const { root: mask, close } = modal({
    title: "自定义目标语种",
    body: `<div class="field"><span class="label">输入语种名称或代码</span><div class="ctl"><input data-custom-input type="text" placeholder="例如：it / 意大利语 / 粤语" style="width:100%"></div></div><div class="hint">用于常用语种列表之外的翻译目标。</div>`,
    footer: `<button class="btn primary" data-custom-done>添加</button>`,
    width: 420,
  });
  const input = mask.querySelector("[data-custom-input]");
  input.focus();
  const done = () => {
    const value = input.value.trim();
    if (!value) {
      toast("请输入语种");
      return;
    }
    const code = value;
    local.customLabels[code] = value;
    local.targets = [code];
    close();
    renderSettings(container);
  };
  mask.querySelector("[data-custom-done]").addEventListener("click", done);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") done();
  });
}

function renderSettings(container) {
  const panel = $("[data-settings]", container);
  if (!panel) return;
  const all = COMMON_TARGETS;
  const selected = local.targets;
  panel.innerHTML = `
    <div class="panel-h"><h3>翻译设置</h3><span class="hint">${local.subtitle ? "可翻译" : "等待文件"}</span></div>
    <div class="panel-b">
      <div class="field">
        <span class="label">目标语言</span>
        <div class="ctl">
          <div class="lang-chips">
            ${all
              .map(
                (item) =>
                  `<span class="chip ${selected.includes(item.code) ? "on" : ""}" data-lang="${esc(item.code)}">${esc(
                    item.label
                  )}</span>`
              )
              .join("")}
            ${selected
              .filter((code) => !all.some((item) => item.code === code))
              .map(
                (code) =>
                  `<span class="chip on" data-lang="${esc(code)}">${esc(local.customLabels[code] || code)}</span>`
              )
              .join("")}
            <button class="chip chip-add" data-custom-lang>＋ 自定义语种</button>
          </div>
        </div>
      </div>
      <div class="field">
        <span class="label">输出方式</span>
        <div class="ctl">
          <div class="segctl" data-mode>
            <button class="${local.mode === "bilingual" ? "on" : ""}" data-mode-value="bilingual">双语对照</button>
            <button class="${local.mode === "translation" ? "on" : ""}" data-mode-value="translation">仅译文</button>
          </div>
        </div>
      </div>
      <div class="cost">
        <b data-estimate>—</b><span>积分</span>
        <span class="bal">按源字幕字符数计费</span>
      </div>
      <div class="cost-breakdown" data-translate-price>
        <div class="hint">上传字幕后显示单价与预估明细</div>
      </div>
      <button class="btn primary" style="width:100%;height:38px;justify-content:center" data-start data-translate-start ${
        local.subtitle ? "" : "disabled"
      }>开始翻译</button>
      <div class="note" data-status>${esc(local.status || "支持 SRT / VTT / ASS / TXT，文件 ≤ 5MB")}</div>
    </div>`;

  $$("[data-lang]", panel).forEach((chip) => {
    chip.addEventListener("click", () => {
      const code = chip.dataset.lang;
      local.targets = [code];
      renderSettings(container);
    });
  });
  $("[data-custom-lang]", panel).addEventListener("click", () => openCustomLanguage(container));
  $$("[data-mode-value]", panel).forEach((button) => {
    button.addEventListener("click", () => {
      local.mode = button.dataset.modeValue;
      renderSettings(container);
    });
  });
  $("[data-start]", panel).addEventListener("click", () => startTranslate(container));

  const estimate = translateEstimate(totalChars(), local.targets.length);
  const est = $("[data-estimate]", panel);
  if (est) est.textContent = local.subtitle ? String(estimate) : "—";
  const priceBox = $("[data-translate-price]", panel);
  if (priceBox) {
    const item = pricingItems("translate").find((row) => row.item_code === "batch");
    const unitPrice = item ? Number(item.unit_price) : 0;
    if (!local.subtitle) {
      priceBox.innerHTML = `
        <div class="cost-row"><span>翻译单价<small>${unitPrice} 积分 / 千字符</small></span><b>${unitPrice}</b></div>
        <div class="cost-row"><span>源字幕<small>上传后按实际字符数计算</small></span><b>—</b></div>
        <div class="cost-row total"><span>预计合计</span><b>— 积分</b></div>`;
    } else {
      const chars = totalChars();
      const units = Math.max(1, Math.ceil(chars / 1000));
      priceBox.innerHTML = `
        <div class="cost-row"><span>翻译单价<small>${unitPrice} 积分 / 千字符</small></span><b>${unitPrice}</b></div>
        <div class="cost-row"><span>源字幕<small>${chars} 字符 → ${units} 千字符</small></span><b>${units}</b></div>
        <div class="cost-row"><span>目标语言<small>单选 · ${local.targets.length} 种</small></span><b>×${local.targets.length}</b></div>
        <div class="cost-row total"><span>预计合计</span><b>${estimate} 积分</b></div>`;
    }
  }
}

function setStatus(container, text) {
  local.status = text;
  const el = $("[data-status]", container);
  if (el) el.textContent = text;
}

async function loadSubtitle(container, subtitleId) {
  try {
    const subtitle = await get(`/subtitles/${subtitleId}`);
    local.subtitle = subtitle;
    local.segments = subtitle.segments || [];
    const existing = (subtitle.languages || []).map((item) => item.lang);
    if (existing.length) local.targets = existing;
    renderPreview(container);
    renderSettings(container);
  } catch (err) {
    toast(err.message, "err");
  }
}

async function importFile(container, file) {
  const ext = file.name.split(".").pop()?.toLowerCase();
  if (!ALLOWED.includes(ext)) {
    toast("仅支持 SRT / VTT / ASS / TXT 字幕文件", "err");
    return;
  }
  if (file.size > 5 * 1024 * 1024) {
    toast("字幕文件超过 5MB 限制", "err");
    return;
  }
  try {
    const content = await file.text();
    const data = await post("/subtitles/import", { file_name: file.name, content });
    local.subtitle = data;
    local.segments = data.segments || [];
    local.status = "";
    renderPreview(container);
    renderSettings(container);
    toast("字幕文件已导入");
  } catch (err) {
    toast(err.message, "err");
  }
}

async function startTranslate(container) {
  if (!local.subtitle || local.translating) return;
  if (!requireLogin()) return;
  local.translating = true;
  setStatus(container, "正在创建翻译任务…");
  try {
    const task = await post(`/subtitles/${local.subtitle.id}/translate`, {
      targets: local.targets,
      mode: local.mode,
      only_failed: false,
    });
    poll(container, task.task_id);
  } catch (err) {
    local.translating = false;
    setStatus(container, "");
    toast(err.message, "err");
  }
}

function poll(container, taskId) {
  clearInterval(local.timer);
  const started = Date.now();
  const tick = async () => {
    if (!container.isConnected) {
      clearInterval(local.timer);
      return;
    }
    try {
      const data = await get(`/asr/tasks/${taskId}/progress`);
      setStatus(container, `${data.status_label} · ${data.progress}%`);
      if (["succeeded", "partial_failed", "failed", "timeout", "canceled"].includes(data.status)) {
        clearInterval(local.timer);
        local.translating = false;
        if (data.status === "succeeded") {
          toast("翻译完成");
          navigate("editor", local.subtitle.id);
        } else if (data.status === "partial_failed") {
          toast("部分段落翻译失败，可在编辑器中续译", "err");
          navigate("editor", local.subtitle.id);
        } else {
          toast(data.error_message || "翻译失败", "err");
        }
      }
    } catch {
      /* keep polling */
    }
    if (Date.now() - started > 10 * 60 * 1000) clearInterval(local.timer);
  };
  local.timer = setInterval(tick, 1500);
  tick();
}

export async function render(container, subtitleId) {
  clearInterval(local.timer);
  local.subtitle = null;
  local.segments = [];
  local.translating = false;
  local.status = "";
  const defaults = COMMON_TARGETS;
  local.targets = defaults.some((item) => item.code === "zh-Hans")
    ? ["zh-Hans"]
    : [defaults[0]?.code || "zh-Hans"];

  container.innerHTML = `
    <div class="translate-tool">
      <div>
        <h1>字幕文件翻译</h1>
        <p class="lede">上传已有字幕，或从「我的任务」的识别结果进入。翻译后可继续校对、导出。</p>

        <div class="dropzone" id="translateDrop">
          <div class="ico">文</div>
          <div class="t">拖入字幕文件，或点击选择</div>
          <div class="s">SRT / VTT / ASS / TXT · 单文件 ≤ 5MB</div>
        </div>
        <input type="file" id="translateFile" class="sr-only" accept=".srt,.vtt,.ass,.ssa,.txt">
        <div data-preview></div>

        <div class="section-t">说明</div>
        <div class="panel">
          <div class="panel-b" style="font-size:12.5px;color:var(--ink-2);line-height:1.9">
            <div>1. 字幕文件翻译与音频识别相互独立，可单独使用。</div>
            <div>2. 音频识别完成后，在任务列表点击「翻译字幕」会带入识别结果。</div>
            <div>3. 翻译按源字幕字符数计费，失败段落会退回；完成后自动进入字幕编辑。</div>
          </div>
        </div>
      </div>
      <aside>
        <div class="panel" data-settings></div>
      </aside>
    </div>`;

  const drop = $("#translateDrop", container);
  const input = $("#translateFile", container);
  const openPicker = () => {
    if (!requireLogin()) return;
    input.click();
  };
  drop.addEventListener("click", openPicker);
  drop.addEventListener("dragover", (event) => {
    event.preventDefault();
    drop.classList.add("drag");
  });
  drop.addEventListener("dragleave", () => drop.classList.remove("drag"));
  drop.addEventListener("drop", (event) => {
    event.preventDefault();
    drop.classList.remove("drag");
    if (!requireLogin()) return;
    const file = event.dataTransfer.files?.[0];
    if (file) importFile(container, file);
  });
  input.addEventListener("change", () => {
    if (input.files?.[0]) importFile(container, input.files[0]);
    input.value = "";
  });

  renderSettings(container);
  if (subtitleId) {
    if (isGuest()) {
      window.dispatchEvent(new CustomEvent("auth:require", { detail: {} }));
    } else {
      await loadSubtitle(container, subtitleId);
    }
  }
}

export function stop() {
  clearInterval(local.timer);
  local.timer = null;
}
