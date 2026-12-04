import { post, uploadFile, uuid } from "./api.js";
import { state, asrEstimate, asrBreakdown, balance, llmSegmentEnabled, loadMeta, refreshMe } from "./state.js";
import { isGuest, requireLogin } from "./auth.js";
import { $, $$, esc, fmtBytes, fmtShort, modal, toast } from "./ui.js";
import { navigate } from "./router.js";

const ACCEPT_EXT = ["mp3", "wav", "m4a", "aac", "flac", "ogg", "opus", "wma", "amr", "mp4", "mov", "mkv", "avi", "flv", "webm", "mpeg", "wmv"];

const local = {
  asset: null,
  options: {
    language: "auto",
    languages: [],
    diarization: true,
    polish: true,
    timestamp: "sentence",
    llm_segment: false,
  },
};

function optionsPayload() {
  return {
    language: local.options.language,
    languages: local.options.languages,
    diarization: local.options.diarization,
    polish: local.options.polish,
    timestamp: local.options.timestamp,
    llm_segment: local.options.llm_segment,
    translate: false,
    targets: [],
  };
}

function estimate() {
  return local.asset ? asrEstimate(local.asset.duration_ms, local.options) : null;
}

function renderCost(root) {
  const value = estimate();
  $("[data-cost]", root).textContent = value === null ? "—" : String(value);
  const breakdown = $("[data-cost-breakdown]", root);
  if (breakdown) {
    if (value === null) {
      breakdown.innerHTML = `<div class="hint">选择音频后显示预估明细</div>`;
    } else {
      const detail = asrBreakdown(local.asset.duration_ms, local.options);
      breakdown.innerHTML =
        detail.rows
          .map(
            (row) =>
              `<div class="cost-row"><span>${esc(row.label)}<small>${esc(row.detail)}</small></span><b>${row.amount}</b></div>`
          )
          .join("") +
        `<div class="cost-row total"><span>预计合计</span><b>${detail.total}</b></div>`;
    }
  }
  const bal = balance();
  $("[data-cost-balance]", root).textContent = isGuest()
    ? "登录后查看余额 · 赠送优先"
    : `余额 ${bal.total} · 赠送优先`;
  const btn = $("[data-start]", root);
  btn.textContent = "开始识别";
  btn.classList.remove("disabled");
}

function storageWarning() {
  const meta = state.meta || {};
  const uploadedByUs = ["openai", "groq", "siliconflow", "custom_openai", "openai_compatible"].includes(
    meta.asr_provider
  );
  if (
    meta.storage_provider === "local" &&
    meta.asr_provider &&
    meta.asr_provider !== "mock" &&
    !uploadedByUs &&
    !meta.storage_public
  ) {
    return `<div class="alert warn" style="margin-top:14px">当前音频存储在服务端，云端识别无法访问「本地上传」的文件。请使用下方「导入链接」，或在管理后台配置 OSS / 将服务对外地址改为公网地址。</div>`;
  }
  return "";
}

function renderAsset(root) {
  const box = $("[data-asset]", root);
  if (!local.asset) {
    box.innerHTML = "";
    return;
  }
  const asset = local.asset;
  box.innerHTML = `
    <div class="filecard">
      <div class="ico">♪</div>
      <div style="min-width:0">
        <div class="nm">${esc(asset.file_name)}</div>
        <div class="mt">${fmtShort(asset.duration_ms)} · ${fmtBytes(asset.size)} · ${esc((asset.ext || "").toUpperCase())}</div>
      </div>
      <button class="x" title="移除" data-clear-asset>×</button>
    </div>`;
  $("[data-clear-asset]", box).addEventListener("click", () => {
    local.asset = null;
    renderAsset(root);
    renderCost(root);
  });
}


function languageSummary() {
  const selected = local.options.languages || [];
  if (!selected.length) return "自动检测";
  const map = Object.fromEntries((state.meta?.asr_languages || []).map((item) => [item.code, item.label]));
  return selected.map((code) => map[code] || code).join("、");
}

function priceHint(tool, item, unit) {
  const row = (state.meta?.pricing || []).find((x) => x.tool_code === tool && x.item_code === item);
  return row ? `-${row.unit_price} 积分/${unit}` : "";
}

function openLanguagePicker(container) {
  const all = state.meta?.asr_languages || [];
  let picked = (local.options.languages || []).slice();
  const body = `
    <div class="lang-pick-grid">
      ${all
        .map(
          (item) =>
            `<button class="lang-pick ${picked.includes(item.code) ? "on" : ""}" data-code="${esc(item.code)}">${esc(
              item.label
            )}<small>${esc(item.code)}</small></button>`
        )
        .join("")}
    </div>
    <div class="hint" style="margin-top:10px">默认自动识别；最多选择 4 种语言，超出不生效。</div>`;
  const { root: mask, close } = modal({
    title: "待识别语言",
    body,
    footer: `<button class="btn" data-clear>自动检测</button><button class="btn primary" data-done>确定</button>`,
    width: 560,
  });
  const sync = () => {
    mask.querySelectorAll("[data-code]").forEach((btn) => {
      btn.classList.toggle("on", picked.includes(btn.dataset.code));
    });
  };
  mask.querySelectorAll("[data-code]").forEach((btn) => {
    btn.addEventListener("click", () => {
      const code = btn.dataset.code;
      if (picked.includes(code)) {
        picked = picked.filter((item) => item !== code);
      } else if (picked.length >= 4) {
        toast("最多选择 4 种语言");
        return;
      } else {
        picked.push(code);
      }
      sync();
    });
  });
  mask.querySelector("[data-clear]").addEventListener("click", () => {
    picked = [];
    sync();
  });
  mask.querySelector("[data-done]").addEventListener("click", () => {
    local.options.languages = picked.slice(0, 4);
    local.options.language = "auto";
    const label = $("[data-language-label]", container);
    if (label) label.textContent = languageSummary();
    close();
  });
}

export async function render(container) {
  // 工具价格可能在用户登录后由管理员调整，进入页面时刷新一次能力与价格
  await loadMeta();
  const bal = balance();
  const llmSegment = llmSegmentEnabled();
  const hints = {
    diarization: priceHint("asr", "diarization", "分钟"),
    polish: priceHint("asr", "polish", "分钟"),
    word: priceHint("asr", "word_level", "分钟"),
    llm: priceHint("llm_segment", "batch", "千字符"),
  };
  container.innerHTML = `
  <div class="work">
    <div>
      <h1>把声音变成可编辑的字幕</h1>
      <p class="lede">上传音频或粘贴链接，识别完成后导出字幕；需要翻译时，可在任务列表选择「翻译字幕」。</p>
      ${storageWarning()}

      <div class="dropzone" id="dz">
        <div class="ico">⤒</div>
        <div class="t">拖入音频，或点击选择文件</div>
        <div class="s">mp3 / wav / m4a / mp4 等 · 单文件 ≤ 2GB · 时长 ≤ 12 小时</div>
        <div class="progress hidden"><i></i></div>
      </div>
      <input type="file" id="fileInput" class="sr-only" accept="audio/*,video/*,.${ACCEPT_EXT.join(",.")}">
      <div data-asset></div>
      <div class="import-row">
        <input type="text" id="urlInput" placeholder="或粘贴音频链接 https://…">
        <button class="btn" id="importBtn">导入链接</button>
      </div>
    </div>

    <aside>
      <div class="panel">
        <div class="panel-h"><h3>识别设置</h3><span class="hint">按需调整</span></div>
        <div class="panel-b">
          <div class="field">
            <span class="label">待识别语言</span>
            <div class="ctl">
              <button class="lang-btn" data-language-picker><span data-language-label>${esc(languageSummary())}</span><span class="hint">最多 4 种</span></button>
            </div>
          </div>
          <div class="field">
            <span class="label">说话人分离 ${hints.diarization ? `<small class="price-hint">${hints.diarization}</small>` : ""}</span>
            <div class="ctl"><span class="toggle on" data-toggle="diarization"></span></div>
          </div>
          <div class="field">
            <span class="label">文本润色 ${hints.polish ? `<small class="price-hint">${hints.polish}</small>` : ""}</span>
            <div class="ctl"><span class="toggle on" data-toggle="polish"></span></div>
          </div>
          <div class="field">
            <span class="label">时间戳 <small class="price-hint" data-ts-hint>${local.options.timestamp === "word" ? (hints.word || "免费") : "句级免费"}</small></span>
            <div class="ctl">
              <div class="segctl" data-timestamp>
                <button class="${local.options.timestamp === "sentence" ? "on" : ""}" data-ts="sentence">句级</button><button class="${local.options.timestamp === "word" ? "on" : ""}" data-ts="word">词级</button>
              </div>
            </div>
          </div>
          ${llmSegment ? `<div class="field">
            <span class="label">智能断句 ${hints.llm ? `<small class="price-hint">${hints.llm}</small>` : ""}</span>
            <div class="ctl"><span class="toggle ${local.options.llm_segment ? "on" : ""}" data-toggle="llm_segment"></span></div>
          </div>` : ""}
          <div class="cost">
            <b data-cost>—</b><span>积分</span>
            <span class="bal" data-cost-balance>${isGuest() ? "登录后查看余额 · 赠送优先" : `余额 ${bal.total} · 赠送优先`}</span>
          </div>
          <div class="cost-breakdown" data-cost-breakdown></div>
          <button class="btn primary" style="width:100%;height:38px;justify-content:center" data-start>开始识别</button>
        </div>
      </div>
      <div class="panel" style="margin-top:12px">
        <div class="panel-b" style="font-size:12px;color:var(--ink-3);line-height:1.7">
          按音频实际时长向上取整到分钟计费，开启说话人分离、文本润色或词级时间戳会叠加对应单价。价格以任务创建时为准，失败或取消全额退回；管理员调价后刷新页面即可看到最新价格。
        </div>
      </div>
    </aside>
  </div>`;

  const dz = $("#dz", container);
  const fileInput = $("#fileInput", container);
  const progress = $(".progress", dz);

  dz.addEventListener("click", () => {
    if (!requireLogin()) return;
    fileInput.click();
  });
  dz.addEventListener("dragover", (event) => {
    event.preventDefault();
    dz.classList.add("drag");
  });
  dz.addEventListener("dragleave", () => dz.classList.remove("drag"));
  dz.addEventListener("drop", (event) => {
    event.preventDefault();
    dz.classList.remove("drag");
    if (!requireLogin()) return;
    const file = event.dataTransfer.files?.[0];
    if (file) handleFile(file);
  });
  fileInput.addEventListener("change", () => {
    if (fileInput.files?.[0]) handleFile(fileInput.files[0]);
    fileInput.value = "";
  });

  async function handleFile(file) {
    if (!requireLogin()) return;
    const ext = file.name.split(".").pop()?.toLowerCase();
    if (!ACCEPT_EXT.includes(ext)) {
      toast("不支持的文件格式：" + (ext || "未知"), "err");
      return;
    }
    if (file.size > 2 * 1024 * 1024 * 1024) {
      toast("文件超过 2GB 限制", "err");
      return;
    }
    dz.classList.add("busy");
    progress.classList.remove("hidden");
    const bar = $("i", progress);
    bar.style.width = "0%";
    $(".t", dz).textContent = "正在上传…";
    $(".s", dz).textContent = `${fmtBytes(file.size)} · ${ext.toUpperCase()}`;
    try {
      const asset = await uploadFile(file, (pct) => {
        bar.style.width = pct + "%";
        $(".s", dz).textContent = `已上传 ${pct}% · ${fmtBytes(file.size)}`;
      });
      local.asset = asset;
      renderAsset(container);
      renderCost(container);
      toast("上传完成，可以开始识别");
    } catch (err) {
      toast(err.message, "err");
    } finally {
      dz.classList.remove("busy");
      progress.classList.add("hidden");
      $(".t", dz).textContent = "拖入音频，或点击选择文件";
      $(".s", dz).textContent = "mp3 / wav / m4a / mp4 等 · 单文件 ≤ 2GB · 时长 ≤ 12 小时";
    }
  }

  $("#importBtn", container).addEventListener("click", async () => {
    if (!requireLogin(() => $("#importBtn", container).click())) return;
    const url = $("#urlInput", container).value.trim();
    if (!url) {
      toast("请先粘贴音频链接");
      return;
    }
    if (!/^https?:\/\//i.test(url)) {
      toast("链接必须以 http:// 或 https:// 开头", "err");
      return;
    }
    const button = $("#importBtn", container);
    button.disabled = true;
    button.textContent = "导入中…";
    try {
      const name = decodeURIComponent(new URL(url).pathname.split("/").pop() || "imported-audio");
      const asset = await post("/files/import-url", { url, name });
      local.asset = asset;
      renderAsset(container);
      renderCost(container);
      $("#urlInput", container).value = "";
      toast("导入完成，可以开始识别");
    } catch (err) {
      toast(err.message, "err");
    } finally {
      button.disabled = false;
      button.textContent = "导入链接";
    }
  });

  $("[data-language-picker]", container).addEventListener("click", () => openLanguagePicker(container));

  $$("[data-toggle]", container).forEach((toggle) => {
    toggle.addEventListener("click", () => {
      const key = toggle.dataset.toggle;
      local.options[key] = !local.options[key];
      toggle.classList.toggle("on", local.options[key]);
      renderCost(container);
    });
  });

  $$("[data-ts]", container).forEach((button) => {
    button.addEventListener("click", () => {
      $$("[data-ts]", container).forEach((x) => x.classList.toggle("on", x === button));
      local.options.timestamp = button.dataset.ts;
      const tsHint = $("[data-ts-hint]", container);
      if (tsHint) tsHint.textContent = local.options.timestamp === "word" ? (hints.word || "免费") : "句级免费";
      renderCost(container);
    });
  });

  renderCost(container);

  $("[data-start]", container).addEventListener("click", async () => {
    if (!requireLogin()) return;
    if (!local.asset) {
      toast("请先选择音频");
      return;
    }
    const button = $("[data-start]", container);
    button.disabled = true;
    button.textContent = "正在创建任务…";
    try {
      // 创建前拉取最新价格；后端仍以创建瞬间的价格快照计费
      await loadMeta();
      renderCost(container);
      const data = await post("/asr/tasks", {
        client_request_id: uuid(),
        asset_id: local.asset.id,
        name: local.asset.file_name,
        options: optionsPayload(),
      });
      await refreshMe();
      toast(`任务已创建，预扣 ${data.estimated_credit_cost} 积分`);
      local.asset = null;
      navigate("tasks");
    } catch (err) {
      toast(err.message, "err");
      button.disabled = false;
      renderCost(container);
    }
  });
}
