import { post } from "./api.js";
import { requireLogin } from "./auth.js";
import { COMMON_TARGETS, pricingItems, state } from "./state.js";
import { $, $$, esc, modal, toast } from "./ui.js";
import { navigate } from "./router.js";

const local = {
  mode: "conversation",
  target: "en",
  customLabels: {},
  translate: true,
  recorder: null,
  stream: null,
  chunks: [],
  meetingTimer: null,
  meetingActive: false,
  busy: false,
  items: [],
  needRecharge: false,
};

function targetOptions() {
  const custom = Object.keys(local.customLabels)
    .filter((code) => !COMMON_TARGETS.some((item) => item.code === code))
    .map((code) => ({ code, label: local.customLabels[code] }));
  return [...COMMON_TARGETS, ...custom];
}

function realtimeUnitPrice() {
  const item = pricingItems("realtime").find((row) => row.item_code === "minute");
  return item ? Number(item.unit_price) : 0;
}

function renderPage(root) {
  const langOptions = targetOptions()
    .map((item) => `<option value="${esc(item.code)}" ${local.target === item.code ? "selected" : ""}>${esc(item.label)}</option>`)
    .join("");
  root.innerHTML = `
    <div class="realtime-page">
      <div>
        <h1>实时语音翻译</h1>
        <p class="lede">对话模式按住说话；会议纪要持续录音并分段落输出。翻译结果会逐段追加。</p>
        <div class="realtime-tabs">
          <button class="${local.mode === "conversation" ? "on" : ""}" data-rt-mode="conversation">对话模式</button>
          <button class="${local.mode === "meeting" ? "on" : ""}" data-rt-mode="meeting">会议纪要</button>
        </div>
        <div class="realtime-card">
          <div class="realtime-controls">
            ${local.mode === "meeting" ? `<label class="realtime-check"><input type="checkbox" data-rt-translate ${local.translate ? "checked" : ""}> 是否翻译</label>` : ""}
            ${
              local.translate
                ? `<div class="field">
                    <span class="label">翻译为</span>
                    <div class="ctl"><select data-rt-target>${langOptions}</select></div>
                    <button class="btn sm ghost" data-rt-custom>自定义语种</button>
                  </div>`
                : ""
            }
          </div>
          <div class="rt-price">
            实时识别单价 <b>${realtimeUnitPrice()}</b> 积分/分钟 · 每段按分钟向上取整
            ${state.me?.balance ? ` · 当前余额 ${state.me.balance.total}` : ""}
          </div>
          ${local.needRecharge ? `<div class="rt-recharge"><span>积分不足，继续识别前请先充值</span><button class="btn sm primary" data-rt-recharge>去充值</button></div>` : ""}
          ${
            local.mode === "conversation"
              ? `<button class="rt-talk" data-talk><span class="mic">◉</span><b>按住说话</b><small>松开后自动识别${local.translate ? "并翻译" : ""}</small></button>`
              : `<div class="meeting-controls"><button class="rt-meeting ${local.meetingActive ? "live" : ""}" data-meeting>${local.meetingActive ? "结束会议" : "开始会议"}</button><span data-rt-status>${local.meetingActive ? "录音中，每 5 秒输出一段" : "录音会按 5 秒分段识别"}</span></div>`
          }
          <div class="rt-status" data-rt-status>${local.mode === "conversation" ? "按住按钮开始录音" : ""}</div>
          ${local.mode === "meeting" ? `<button class="btn sm" style="margin-top:12px" data-rt-export>导出会议纪要（TXT）</button>` : ""}
        </div>
        <div class="rt-stream" data-rt-stream>
          ${local.items.length ? "" : `<div class="empty" style="padding:30px 0">识别和翻译结果会出现在这里</div>`}
        </div>
      </div>
      <aside>
        <div class="panel">
          <div class="panel-h"><h3>使用说明</h3></div>
          <div class="panel-b" style="font-size:12px;color:var(--ink-2);line-height:1.9">
            <div>· 对话模式：按住说话，松开后输出一句原文${local.translate ? "与译文" : ""}。</div>
            <div>· 会议纪要：开始后每 5 秒识别一段，逐段追加。</div>
            <div>· 自动识别语种，翻译目标语言可选，也可自定义语种。</div>
            <div>· 会议结束后可导出 TXT；需要麦克风权限，局域网 HTTP 可能限制录音，请使用 localhost 或 HTTPS。</div>
          </div>
        </div>
      </aside>
    </div>`;
  bind(root);
  renderItems(root);
}

function renderItems(root) {
  const box = $("[data-rt-stream]", root);
  if (!box) return;
  box.innerHTML = local.items.length
    ? local.items
        .slice()
        .reverse()
        .map(
          (item) => `
          <div class="rt-item">
            <div class="rt-item-head"><span>${esc(item.time)}</span><span class="pill blue"><i></i>${esc(item.language || "自动识别")}</span></div>
            <div class="rt-text">${esc(item.text)}</div>
            ${item.translation ? `<div class="rt-translation">${esc(item.translation)}</div>` : ""}
          </div>`
        )
        .join("")
    : `<div class="empty" style="padding:30px 0">识别和翻译结果会出现在这里</div>`;
}

async function startRecorder() {
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) {
    toast("当前浏览器不支持麦克风录音", "err");
    return false;
  }
  try {
    local.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const mime = MediaRecorder.isTypeSupported("audio/webm;codecs=opus")
      ? "audio/webm;codecs=opus"
      : "audio/webm";
    local.recorder = new MediaRecorder(local.stream, { mimeType: mime });
    local.chunks = [];
    local.recorder.ondataavailable = (event) => {
      if (event.data.size) local.chunks.push(event.data);
    };
    local.recorder.start();
    return true;
  } catch (err) {
    toast("无法打开麦克风，请检查权限", "err");
    return false;
  }
}

function stopRecorder() {
  return new Promise((resolve) => {
    if (!local.recorder || local.recorder.state === "inactive") {
      resolve(null);
      return;
    }
    local.recorder.onstop = async () => {
      const blob = new Blob(local.chunks, { type: local.recorder.mimeType || "audio/webm" });
      local.recorder = null;
      local.stream?.getTracks().forEach((track) => track.stop());
      local.stream = null;
      if (!blob.size || blob.size < 600) {
        resolve(null);
        return;
      }
      resolve(await blobToBase64(blob));
    };
    local.recorder.stop();
  });
}

function blobToBase64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ""));
    reader.onerror = reject;
    reader.readAsDataURL(blob);
  });
}

async function sendSegment(root, base64) {
  if (!base64 || local.busy) return;
  local.busy = true;
  const status = $("[data-rt-status]", root);
  if (status) status.textContent = "识别中…";
  try {
    const data = await post("/realtime/segment", {
      file_name: "chunk.webm",
      audio_base64: base64,
      language: "auto",
      target_lang: local.translate ? local.target : "",
      translate: local.translate,
    });
    if (data.balance && state.me) state.me.balance = data.balance;
    local.needRecharge = false;
    const now = new Date();
    for (const item of data.segments || []) {
      local.items.push({
        text: item.text,
        translation: item.translation,
        language: "自动识别",
        time: now.toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit", second: "2-digit" }),
      });
    }
    renderItems(root);
    renderPage(root);
    if (status) status.textContent = "";
  } catch (err) {
    if (status) status.textContent = "";
    if (err.code === 2001 || /积分不足/.test(err.message)) {
      local.needRecharge = true;
      local.meetingActive = false;
      clearInterval(local.meetingTimer);
      local.meetingTimer = null;
      renderPage(root);
      toast("积分不足，请先充值", "err");
      return;
    }
    toast(err.message, "err");
  } finally {
    local.busy = false;
  }
}

async function handleTalkStart(root) {
  if (!requireLogin() || local.busy) return;
  local.talking = true;
  const ok = await startRecorder();
  if (!ok) local.talking = false;
  const status = $("[data-rt-status]", root);
  if (ok && status) status.textContent = "录音中，松开结束";
}

async function handleTalkEnd(root) {
  if (!local.talking) return;
  local.talking = false;
  const base64 = await stopRecorder();
  await sendSegment(root, base64);
}

async function toggleMeeting(root) {
  if (!requireLogin()) return;
  if (local.meetingActive) {
    local.meetingActive = false;
    clearInterval(local.meetingTimer);
    local.meetingTimer = null;
    const base64 = await stopRecorder();
    await sendSegment(root, base64);
    renderPage(root);
    return;
  }
  const ok = await startRecorder();
  if (!ok) return;
  local.meetingActive = true;
  renderPage(root);
  local.meetingTimer = setInterval(async () => {
    if (!local.meetingActive) return;
    const base64 = await stopRecorder();
    await sendSegment(root, base64);
    if (local.meetingActive) await startRecorder();
  }, 5000);
}

function addCustomTarget(root) {
  const { root: mask, close } = modal({
    title: "自定义翻译语种",
    body: `<div class="field"><span class="label">语种名称或代码</span><div class="ctl"><input data-rt-custom-input type="text" placeholder="例如：it / 意大利语 / 粤语" style="width:100%"></div></div>`,
    footer: `<button class="btn primary" data-rt-custom-done>添加</button>`,
    width: 420,
  });
  const input = mask.querySelector("[data-rt-custom-input]");
  input.focus();
  const done = () => {
    const value = input.value.trim();
    if (!value) {
      toast("请输入语种");
      return;
    }
    local.customLabels[value] = value;
    local.target = value;
    close();
    renderPage(root);
  };
  mask.querySelector("[data-rt-custom-done]").addEventListener("click", done);
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter") done();
  });
}

function exportMeeting(root) {
  if (!local.items.length) {
    toast("暂无可导出的会议内容");
    return;
  }
  const lines = local.items
    .slice()
    .reverse()
    .map(
      (item) =>
        `[${item.time}]\n原文：${item.text}${
          item.translation ? `\n译文：${item.translation}` : ""
        }\n`
    );
  const text = `小皮语音视频转换字幕实时翻译 · 实时会议纪要\n导出时间：${new Date().toLocaleString("zh-CN")}\n\n${lines.join("\n")}`;
  const blob = new Blob(["\uFEFF", text], { type: "text/plain;charset=utf-8" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `会议纪要_${new Date().toISOString().slice(0, 10)}.txt`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  toast("会议纪要已导出");
}

function bind(root) {
  $$("[data-rt-mode]", root).forEach((button) =>
    button.addEventListener("click", () => {
      local.mode = button.dataset.rtMode;
      if (local.mode === "conversation") local.translate = true;
      if (local.mode === "meeting") local.translate = true;
      renderPage(root);
    })
  );
  $("[data-rt-target]", root)?.addEventListener("change", (event) => {
    local.target = event.target.value;
  });
  $("[data-rt-translate]", root)?.addEventListener("change", (event) => {
    local.translate = event.target.checked;
    renderPage(root);
  });
  $("[data-rt-custom]", root)?.addEventListener("click", () => addCustomTarget(root));
  $("[data-rt-export]", root)?.addEventListener("click", () => exportMeeting(root));
  $("[data-rt-recharge]", root)?.addEventListener("click", () => navigate("billing"));
  const talk = $("[data-talk]", root);
  if (talk) {
    talk.addEventListener("mousedown", () => handleTalkStart(root));
    talk.addEventListener("mouseup", () => handleTalkEnd(root));
    talk.addEventListener("mouseleave", () => handleTalkEnd(root));
    talk.addEventListener("touchstart", (event) => {
      event.preventDefault();
      handleTalkStart(root);
    });
    talk.addEventListener("touchend", (event) => {
      event.preventDefault();
      handleTalkEnd(root);
    });
  }
  $("[data-meeting]", root)?.addEventListener("click", () => toggleMeeting(root));
}

export async function render(container) {
  local.mode = "conversation";
  local.target = "en";
  local.translate = true;
  local.items = [];
  renderPage(container);
}

export function stop() {
  clearInterval(local.meetingTimer);
  local.meetingTimer = null;
  local.meetingActive = false;
  if (local.recorder && local.recorder.state !== "inactive") {
    try { local.recorder.stop(); } catch { /* ignore */ }
  }
  local.stream?.getTracks().forEach((track) => track.stop());
  local.stream = null;
}
