import { aget, adminApi, apost, aput, cachedAdmin, clearAdminSession, setAdminSession } from "./admin-api.js";
import {
  $,
  $$,
  confirmDialog,
  debounce,
  download,
  esc,
  fmtBytes,
  fmtDate,
  fmtFullDate,
  modal,
  statusPill,
  toast,
} from "./ui.js";

async function copyText(text) {
  if (!text) return;
  try {
    await navigator.clipboard.writeText(text);
    toast("已复制");
  } catch {
    const input = document.createElement("textarea");
    input.value = text;
    input.style.position = "fixed";
    input.style.opacity = "0";
    document.body.appendChild(input);
    input.select();
    document.execCommand("copy");
    input.remove();
    toast("已复制");
  }
}

const TITLES = {
  config: "平台配置",
  price: "工具价格",
  users: "用户管理",
  monitor: "任务监控",
  feedback: "留言建议",
  orders: "订单管理",
  redeem: "兑换码",
  settings: "运营设置",
  audit: "审计日志",
};
const CRUMBS = {
  config: "所有密钥加密存储",
  price: "只影响新建任务",
  users: "含积分调整与审计",
  monitor: "近 24 小时",
  feedback: "用户留言与建议 · 采纳奖励可配置",
  orders: "充值订单与退款",
  redeem: "一期主要充值通道",
  settings: "运营参数即时生效",
  audit: "管理员写操作留痕",
};
const CONFIG_TABS = [
  ["oss", "对象存储"],
  ["asr", "语音识别"],
  ["llm", "大语言模型"],
  ["wechat_pay", "虚拟支付"],
  ["recharge", "充值引导"],
];

const ASR_PROVIDERS = [
  {
    value: "qianwen",
    label: "阿里云百炼 · 千问 / 通义",
    base: "https://maas.qianwenaiapi.com/api/v1",
    model: "qwen-audio-3.1-asr-flash",
    asyncModel: "qwen-audio-3.1-asr-flash-filetrans",
  },
  {
    value: "openai",
    label: "OpenAI Whisper",
    base: "https://api.openai.com/v1",
    model: "whisper-1",
  },
  {
    value: "groq",
    label: "Groq Whisper",
    base: "https://api.groq.com/openai/v1",
    model: "whisper-large-v3",
  },
  {
    value: "siliconflow",
    label: "硅基流动 SiliconFlow",
    base: "https://api.siliconflow.cn/v1",
    model: "FunAudioLLM/SenseVoiceSmall",
  },
  {
    value: "custom_openai",
    label: "自定义 OpenAI 兼容 ASR",
    base: "",
    model: "whisper-1",
  },
  { value: "mock", label: "开发模式（模拟识别）", base: "", model: "" },
];

const LLM_PROVIDERS = [
  { value: "openai", label: "OpenAI", base: "https://api.openai.com/v1", model: "gpt-4o-mini" },
  { value: "deepseek", label: "DeepSeek", base: "https://api.deepseek.com/v1", model: "deepseek-chat" },
  {
    value: "qianwen",
    label: "阿里云百炼 · 通义千问",
    base: "https://dashscope.aliyuncs.com/compatible-mode/v1",
    model: "qwen-plus",
  },
  {
    value: "zhipu",
    label: "智谱 GLM",
    base: "https://open.bigmodel.cn/api/paas/v4",
    model: "glm-4-flash",
  },
  {
    value: "moonshot",
    label: "Moonshot Kimi",
    base: "https://api.moonshot.cn/v1",
    model: "moonshot-v1-8k",
  },
  {
    value: "baichuan",
    label: "百川智能",
    base: "https://api.baichuan-ai.com/v1",
    model: "Baichuan4",
  },
  {
    value: "minimax",
    label: "MiniMax",
    base: "https://api.minimax.chat/v1",
    model: "abab6.5s-chat",
  },
  {
    value: "siliconflow",
    label: "硅基流动 SiliconFlow",
    base: "https://api.siliconflow.cn/v1",
    model: "Qwen/Qwen2.5-7B-Instruct",
  },
  {
    value: "volcengine",
    label: "火山方舟 · 豆包",
    base: "https://ark.cn-beijing.volces.com/api/v3",
    model: "doubao-pro-32k",
  },
  {
    value: "ollama",
    label: "Ollama / 本地 vLLM",
    base: "http://127.0.0.1:11434/v1",
    model: "qwen2.5:7b",
  },
  {
    value: "custom_openai",
    label: "自定义 OpenAI 兼容",
    base: "",
    model: "gpt-4o-mini",
  },
  { value: "mock", label: "开发模式（模拟翻译）", base: "", model: "" },
];

const CONFIG_FIELDS = {
  oss: [
    { key: "provider", label: "服务商", type: "select", options: [["aliyun_oss", "阿里云 OSS"], ["local", "本地存储（开发）"]] },
    { key: "region", label: "Region", type: "text" },
    { key: "bucket", label: "Bucket", type: "text" },
    { key: "endpoint", label: "Endpoint", type: "text" },
    { key: "access_key_id", label: "AccessKeyId", type: "secret", help: "永久 AccessKey 通常以 LTAI 开头；STS 临时凭证以 TMP. 开头，必须同时填写 SecurityToken" },
    { key: "access_key_secret", label: "AccessKeySecret", type: "secret", required: true },
    { key: "security_token", label: "SecurityToken", type: "secret", help: "仅 STS 临时凭证需要填写；使用永久 AccessKey 时留空" },
    { key: "signed_ttl", label: "签名有效期（秒）", type: "number", help: "需覆盖整段识别任务的处理时长，默认 43200（12 小时）" },
    { key: "cdn_domain", label: "CDN 域名", type: "text", help: "可选，配置后使用 CDN 地址播放" },
    { key: "path_prefix", label: "路径前缀", type: "text" },
    { key: "sts_role_arn", label: "STS RoleArn", type: "text", help: "可选，用于签发直传临时凭证" },
    { key: "base_url", label: "服务对外地址", type: "text", help: "本地存储时用于拼接播放签名链接" },
  ],
  asr: [
    {
      key: "provider",
      label: "服务商",
      type: "select",
      options: ASR_PROVIDERS.map((item) => [item.value, item.label]),
      help: "选择厂商会自动填入推荐 Base URL 与模型；OpenAI 兼容 ASR 为同步转写，长音频建议千问异步",
    },
    { key: "base_url", label: "Base URL", type: "text" },
    { key: "api_key", label: "API Key", type: "secret", required: true },
    { key: "async_model", label: "异步模型", type: "text", help: "长音频（> 路由阈值）使用 filetrans 模型；OpenAI 兼容厂商可留空" },
    { key: "sync_model", label: "同步模型", type: "text", help: "5 分钟以内短音频 / OpenAI 兼容厂商使用该模型" },
    { key: "sync_threshold_seconds", label: "同步路由阈值（秒）", type: "number" },
    { key: "poll_interval", label: "轮询间隔（秒）", type: "number" },
    { key: "max_wait_seconds", label: "单任务超时（秒）", type: "number" },
    { key: "concurrency", label: "全局并发", type: "number" },
    { key: "default_diarization", label: "默认说话人分离", type: "toggle" },
    { key: "default_polish", label: "默认文本润色", type: "toggle" },
    { key: "default_timestamp", label: "默认时间戳", type: "select", options: [["sentence", "句级"], ["word", "字级"]] },
    { key: "max_file_size_mb", label: "单文件大小上限（MB）", type: "number" },
    { key: "max_duration_minutes", label: "单文件时长上限（分钟）", type: "number" },
  ],
  llm: [
    {
      key: "provider",
      label: "服务商",
      type: "select",
      options: LLM_PROVIDERS.map((item) => [item.value, item.label]),
      help: "以上厂商均走 OpenAI 兼容协议，选择后自动填入推荐 Base URL 与模型，可按需修改",
    },
    { key: "base_url", label: "Base URL", type: "text" },
    { key: "model", label: "Model", type: "text" },
    { key: "api_key", label: "API Key", type: "secret", required: true },
    { key: "temperature", label: "Temperature", type: "number" },
    { key: "max_tokens", label: "Max Tokens", type: "number" },
    { key: "timeout", label: "超时（秒）", type: "number" },
    { key: "batch_size", label: "每批段数", type: "number" },
    { key: "concurrency", label: "并发数", type: "number" },
    { key: "prompt_template", label: "提示词模板", type: "textarea", full: true, help: "变量：{{target_lang}} {{glossary}} {{context}} {{max_chars}} {{segments}}" },
  ],
  wechat_pay: [
    { key: "enabled", label: "开启小程序虚拟支付", type: "toggle", help: "仅小程序使用；PC 端支付与虚拟支付完全独立" },
    { key: "app_id", label: "小程序 AppID", type: "text" },
    { key: "app_secret", label: "小程序 AppSecret", type: "secret", required: true },
    { key: "offer_id", label: "OfferId", type: "text" },
    { key: "app_key", label: "虚拟支付 AppKey", type: "secret", required: true },
    {
      key: "env",
      label: "环境",
      type: "select",
      options: [
        [0, "现网环境"],
        [1, "沙箱环境"],
      ],
      help: "现网版本只能使用 env=0；开发联调可用沙箱",
    },
    {
      key: "mode",
      label: "支付方式",
      type: "select",
      options: [["short_series_goods", "道具直购（当前支持）"]],
      help: "每个充值套餐需配置微信虚拟支付后台已发布的道具 ID",
    },
  ],
  recharge: [
    {
      key: "miniapp_qr_url",
      label: "小程序码",
      type: "image",
      upload_kind: "miniapp",
      help: "用户扫码进入微信小程序充值；建议上传小程序码原图",
    },
    {
      key: "admin_wechat_qr_url",
      label: "管理员微信二维码",
      type: "image",
      upload_kind: "admin",
      help: "用户扫码添加管理员微信，转账后由管理员发放兑换码",
    },
    { key: "admin_wechat_id", label: "管理员微信号", type: "text", help: "选填，显示在二维码下方" },
    { key: "miniapp_tip", label: "小程序充值说明", type: "text", full: true },
    { key: "admin_tip", label: "管理员转账说明", type: "text", full: true },
  ],
};

const state = {
  route: "config",
  configGroup: "oss",
  configValues: {},
  timer: null,
  users: { page: 1, total: 0, q: "", status: "" },
  orders: { page: 1, total: 0, status: "", q: "" },
  redeem: { page: 1, total: 0, status: "", batch: "" },
  audit: { page: 1, total: 0, action: "" },
  monitor: { page: 1, total: 0, status: "" },
  pricing: [],
};

/* ---------------- 登录 ---------------- */

function showLogin() {
  $("#adminGate").hidden = false;
  $("#adminShell").hidden = true;
  $("#admUser").value = "";
  $("#admPass").value = "";
  $("#admError").textContent = "";
  $("#admUser").focus();
}

function showShell() {
  $("#adminGate").hidden = true;
  $("#adminShell").hidden = false;
  const admin = cachedAdmin();
  if (admin) {
    $("#adminName").textContent = `管理员 · ${admin.username}`;
    $("#adminRole").textContent = admin.role_label;
    $("#admAvatar").textContent = admin.username.slice(0, 1).toUpperCase();
    $("#admMenuName").textContent = admin.username;
    $("#admMenuRole").textContent = admin.role_label;
  }
  const route = (location.hash.replace(/^#\/?/, "").split("/")[0] || "config").trim();
  navigate(TITLES[route] ? route : "config");
}

async function submitLogin(event) {
  event.preventDefault();
  const username = $("#admUser").value.trim();
  const password = $("#admPass").value;
  const error = $("#admError");
  error.textContent = "";
  if (!username || !password) {
    error.textContent = "请输入账号与密码";
    return;
  }
  const button = $("#admSubmit");
  button.disabled = true;
  button.textContent = "登录中…";
  try {
    const data = await apost("/auth/login", { username, password });
    setAdminSession(data);
    toast("登录成功");
    showShell();
  } catch (err) {
    error.textContent = err.message;
  } finally {
    button.disabled = false;
    button.textContent = "登录";
  }
}

async function logout() {
  clearAdminSession();
  clearInterval(state.timer);
  location.hash = "";
  showLogin();
}

/* ---------------- 路由 ---------------- */

function navigate(route) {
  if (!TITLES[route]) route = "config";
  state.route = route;
  clearInterval(state.timer);
  if (location.hash !== `#/${route}`) history.replaceState(null, "", `#/${route}`);
  $$("[data-anav]").forEach((btn) => btn.classList.toggle("on", btn.dataset.anav === route));
  $$("[data-aview]").forEach((view) => view.classList.toggle("on", view.dataset.aview === route));
  $("#admTitle").textContent = TITLES[route];
  $("#admCrumb").textContent = CRUMBS[route];
  const view = $(`[data-aview="${route}"]`);
  const render = RENDER[route];
  render?.(view);
}

/* ---------------- 配置 ---------------- */

function fieldHtml(field, value) {
  const id = `cfg-${field.key}`;
  if (field.type === "toggle") {
    return `<div class="frow full"><label>${esc(field.label)}</label><div class="row-line"><span class="toggle ${value ? "on" : ""}" data-toggle="${field.key}" data-field="${field.key}" id="${id}"></span>${field.help ? `<span class="help">${esc(field.help)}</span>` : ""}</div></div>`;
  }
  if (field.type === "image") {
    return `<div class="frow full"><label>${esc(field.label)}</label>
      <div class="qr-edit">
        <img data-qr-preview src="${esc(value || "")}" class="${value ? "" : "hidden"}" alt="">
        <input type="hidden" id="${id}" data-field="${field.key}" value="${esc(value || "")}">
        <input type="file" accept="image/png,image/jpeg,image/webp" class="hidden" data-qr-file data-kind="${esc(field.upload_kind || "qr")}">
        <button class="btn sm" type="button" data-qr-upload>上传图片</button>
        <button class="btn sm ghost" type="button" data-qr-clear>清除</button>
      </div>
      ${field.help ? `<div class="help">${esc(field.help)}</div>` : ""}</div>`;
  }
  if (field.type === "select") {
    return `<div class="frow ${field.full ? "full" : ""}"><label>${esc(field.label)}${field.required ? ' <span class="req">*</span>' : ""}</label>
      <select id="${id}" data-field="${field.key}">${field.options.map(([val, label]) => `<option value="${esc(val)}" ${String(value) === String(val) ? "selected" : ""}>${esc(label)}</option>`).join("")}</select>
      ${field.help ? `<div class="help">${esc(field.help)}</div>` : ""}</div>`;
  }
  if (field.type === "textarea") {
    return `<div class="frow ${field.full ? "full" : ""}"><label>${esc(field.label)}</label>
      <textarea rows="6" id="${id}" data-field="${field.key}">${esc(value ?? "")}</textarea>
      ${field.help ? `<div class="help">${esc(field.help)}</div>` : ""}</div>`;
  }
  if (field.type === "secret") {
    return `<div class="frow ${field.full ? "full" : ""}"><label>${esc(field.label)}${field.required ? ' <span class="req">*</span>' : ""}</label>
      <div class="cfg-key"><input type="password" id="${id}" data-field="${field.key}" data-secret="${field.key}" value="${esc(value ?? "")}" autocomplete="new-password"><button class="btn sm" type="button" data-replace="${field.key}">更换</button></div>
      <div class="help">${esc(field.help || "密钥加密存储，界面仅显示脱敏值；更换需重新完整输入")}</div></div>`;
  }
  if (field.key === "model" && state.configGroup === "llm") {
    return `<div class="frow ${field.full ? "full" : ""}"><label>${esc(field.label)}${field.required ? ' <span class="req">*</span>' : ""}</label>
      <div class="model-input-row"><input type="text" id="${id}" data-field="${field.key}" value="${esc(value ?? "")}"><button class="btn sm" type="button" data-llm-models>获取模型列表</button></div>
      ${field.help ? `<div class="help">${esc(field.help)}</div>` : ""}</div>`;
  }
  const type = field.type === "number" ? "number" : "text";
  return `<div class="frow ${field.full ? "full" : ""}"><label>${esc(field.label)}${field.required ? ' <span class="req">*</span>' : ""}</label>
    <input type="${type}" id="${id}" data-field="${field.key}" value="${esc(value ?? "")}">
    ${field.help ? `<div class="help">${esc(field.help)}</div>` : ""}</div>`;
}

async function renderConfig(view) {
  view.innerHTML = `
    <div class="adm-tabs">
      ${CONFIG_TABS.map(
        ([key, label]) => `<button class="${state.configGroup === key ? "on" : ""}" data-cfg="${key}">${label}</button>`
      ).join("")}
    </div>
    <div class="form" data-config-form><div class="loading"><span class="spin"></span>加载配置…</div></div>
    <div class="adm-foot">
      <button class="btn primary" data-save-config>保存配置</button>
      <button class="btn" data-test-config>测试连接</button>
      <span class="ok" data-test-result></span>
      <button class="btn ghost" style="margin-left:auto" data-history>变更历史</button>
    </div>`;

  $$("[data-cfg]", view).forEach((btn) => {
    btn.addEventListener("click", () => {
      state.configGroup = btn.dataset.cfg;
      $$("[data-cfg]", view).forEach((x) => x.classList.toggle("on", x === btn));
      loadConfig(view);
    });
  });
  $("[data-save-config]", view).addEventListener("click", () => saveConfig(view));
  $("[data-test-config]", view).addEventListener("click", () => testConfig(view));
  $("[data-history]", view).addEventListener("click", () => showConfigHistory(view));
  await loadConfig(view);
}

function applyProviderPreset(group, form, provider) {
  const presets = group === "asr" ? ASR_PROVIDERS : LLM_PROVIDERS;
  const preset = presets.find((item) => item.value === provider);
  if (!preset) return;
  const set = (key, value) => {
    if (value === undefined || value === null || value === "") return;
    const input = form.querySelector(`[data-field="${key}"]`);
    if (input) input.value = value;
  };
  set("base_url", preset.base);
  if (group === "asr") {
    set("sync_model", preset.model);
    set("async_model", preset.asyncModel || preset.model);
  } else {
    set("model", preset.model);
  }
}

async function loadConfig(view) {
  const form = $("[data-config-form]", view);
  form.innerHTML = `<div class="loading"><span class="spin"></span>加载配置…</div>`;
  try {
    const data = await aget(`/configs/${state.configGroup}`);
    state.configValues = data.values;
    const fields = CONFIG_FIELDS[state.configGroup] || [];
    form.innerHTML = `<div class="cfg-grid">${fields.map((field) => fieldHtml(field, data.values[field.key])).join("")}</div>`;
    form.querySelectorAll("[data-toggle]").forEach((toggle) => {
      toggle.addEventListener("click", () => toggle.classList.toggle("on"));
    });
    form.querySelectorAll("[data-replace]").forEach((btn) => {
      btn.addEventListener("click", () => {
        const input = form.querySelector(`[data-secret="${btn.dataset.replace}"]`);
        input.value = "";
        input.type = "password";
        input.focus();
      });
    });
    form.querySelectorAll("[data-qr-upload]").forEach((btn) => {
      const wrap = btn.closest(".qr-edit");
      const fileInput = wrap.querySelector("[data-qr-file]");
      const hidden = wrap.querySelector("[data-field]");
      const preview = wrap.querySelector("[data-qr-preview]");
      btn.addEventListener("click", () => fileInput.click());
      fileInput.addEventListener("change", async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        btn.disabled = true;
        btn.textContent = "上传中…";
        try {
          const imageBase64 = await new Promise((resolve, reject) => {
            const reader = new FileReader();
            reader.onload = () => resolve(String(reader.result || ""));
            reader.onerror = () => reject(new Error("读取图片失败"));
            reader.readAsDataURL(file);
          });
          const data = await apost("/upload-qr", {
            image_base64: imageBase64,
            kind: fileInput.dataset.kind || "qr",
          });
          hidden.value = data.url;
          preview.src = data.url;
          preview.classList.remove("hidden");
          toast("二维码已上传，请点击保存配置");
        } catch (err) {
          toast(err.message, "err");
        } finally {
          btn.disabled = false;
          btn.textContent = "上传图片";
          fileInput.value = "";
        }
      });
      wrap.querySelector("[data-qr-clear]").addEventListener("click", () => {
        hidden.value = "";
        preview.src = "";
        preview.classList.add("hidden");
      });
    });
    const providerSelect = form.querySelector('[data-field="provider"]');
    if (providerSelect && (state.configGroup === "asr" || state.configGroup === "llm")) {
      providerSelect.addEventListener("change", () =>
        applyProviderPreset(state.configGroup, form, providerSelect.value)
      );
    }
    const modelsBtn = form.querySelector("[data-llm-models]");
    if (modelsBtn) {
      modelsBtn.addEventListener("click", () => loadLlmModels(form, modelsBtn));
    }
  } catch (err) {
    form.innerHTML = `<div class="alert err">${esc(err.message)}</div>`;
  }
}

async function loadLlmModels(form, button) {
  const baseUrl = form.querySelector('[data-field="base_url"]')?.value.trim() || "";
  const apiKey = form.querySelector('[data-field="api_key"]')?.value.trim() || "";
  if (!baseUrl) {
    toast("请先填写 Base URL", "err");
    return;
  }
  button.disabled = true;
  const oldText = button.textContent;
  button.textContent = "获取中…";
  try {
    const data = await apost("/configs/llm/models", { base_url: baseUrl, api_key: apiKey });
    const models = data.models || [];
    if (!models.length) {
      toast("该接口没有返回模型列表");
      return;
    }
    const current = form.querySelector('[data-field="model"]')?.value || "";
    const { root: mask, close } = modal({
      title: "选择大语言模型",
      body: `<div class="model-picker">${models
        .map(
          (model) =>
            `<button class="model-option ${model === current ? "on" : ""}" type="button" data-model="${esc(model)}">${esc(model)}</button>`
        )
        .join("")}</div>`,
      footer: `<span class="muted" style="font-size:11px">共 ${models.length} 个模型，点击选择</span>`,
      width: 520,
    });
    mask.querySelectorAll("[data-model]").forEach((item) => {
      item.addEventListener("click", () => {
        const input = form.querySelector('[data-field="model"]');
        if (input) input.value = item.dataset.model;
        close();
        toast(`已选择 ${item.dataset.model}`);
      });
    });
  } catch (err) {
    toast(err.message, "err");
  } finally {
    button.disabled = false;
    button.textContent = oldText;
  }
}

function collectConfig(view) {
  const values = {};
  const fields = CONFIG_FIELDS[state.configGroup] || [];
  fields.forEach((field) => {
    const el = view.querySelector(`[data-field="${field.key}"]`);
    if (!el) return;
    if (field.type === "toggle") values[field.key] = el.classList.contains("on");
    else if (field.type === "number") values[field.key] = Number(el.value);
    else values[field.key] = el.value;
  });
  return values;
}

async function saveConfig(view) {
  const button = $("[data-save-config]", view);
  button.disabled = true;
  button.textContent = "保存中…";
  try {
    const data = await aput(`/configs/${state.configGroup}`, { values: collectConfig(view) });
    toast("配置已保存并立即生效");
    $("#admStatus").innerHTML = "<i></i>配置已生效";
    state.configValues = data.values;
  } catch (err) {
    toast(err.message, "err");
  } finally {
    button.disabled = false;
    button.textContent = "保存配置";
  }
}

async function testConfig(view) {
  const result = $("[data-test-result]", view);
  result.textContent = "正在连接…";
  result.style.color = "var(--ink-3)";
  try {
    const data = await apost(`/configs/${state.configGroup}/test`);
    result.textContent = data.message;
    result.style.color = data.ok ? "var(--ok)" : "var(--signal)";
  } catch (err) {
    result.textContent = err.message;
    result.style.color = "var(--signal)";
  }
}

async function showConfigHistory(view) {
  try {
    const data = await aget(`/configs/${state.configGroup}/history`, { page_size: 20 });
    modal({
      title: "配置变更历史",
      width: 640,
      body: data.items.length
        ? data.items
            .map(
              (item) => `
          <div style="padding:10px 0;border-bottom:1px solid var(--line)">
            <div class="row-line" style="font-size:12.5px"><b>${esc(item.admin_name || "system")}</b><span class="muted mono">${fmtDate(item.created_at)}</span></div>
            <div class="mini-note" style="margin-top:4px">${esc(diffText(item.before, item.after))}</div>
          </div>`
            )
            .join("")
        : '<div class="empty">暂无变更记录</div>',
    });
  } catch (err) {
    toast(err.message, "err");
  }
  void view;
}

function diffText(before, after) {
  if (!before || !after) return "—";
  const changes = [];
  Object.keys(after).forEach((key) => {
    if (key.endsWith("_set")) return;
    if (JSON.stringify(before[key]) !== JSON.stringify(after[key])) {
      changes.push(`${key}: ${String(before[key] ?? "—")} → ${String(after[key] ?? "—")}`);
    }
  });
  return changes.slice(0, 6).join("；") || "无字段变化";
}

/* ---------------- 价格 ---------------- */

async function renderPrice(view) {
  view.innerHTML = `<div class="table-wrap" style="margin-top:22px"><div class="loading"><span class="spin"></span>加载价格表…</div></div>`;
  try {
    const data = await aget("/pricing");
    state.pricing = data.items;
    view.innerHTML = `
      <div class="table-wrap" style="margin-top:22px">
        <table class="tbl">
          <thead><tr><th>工具</th><th>计费项</th><th>单位</th><th style="text-align:right">单价（积分）</th><th style="text-align:right">最低扣费</th><th>状态</th><th></th></tr></thead>
          <tbody>
            ${data.items
              .map(
                (item) => `
              <tr data-price-row="${esc(item.id)}">
                <td>${esc(item.tool_name || item.tool_code)}</td>
                <td>${esc(item.item_name || item.item_code)}</td>
                <td>${esc(item.unit_label)}</td>
                <td style="text-align:right"><input class="price-edit" type="number" step="0.1" min="0" value="${item.unit_price}" data-price="${esc(item.id)}"></td>
                <td style="text-align:right"><input class="price-edit" type="number" step="1" min="0" value="${item.min_charge}" data-min="${esc(item.id)}" style="width:64px"></td>
                <td><span class="pill ${item.enabled ? "green" : "amber"}" data-status="${esc(item.id)}"><i></i>${item.enabled ? "启用" : "未上架"}</span></td>
                <td style="text-align:right"><button class="btn sm" data-save-price="${esc(item.id)}">保存</button></td>
              </tr>`
              )
              .join("")}
          </tbody>
        </table>
      </div>
      <div class="calc">
        <span style="font-size:12.5px;color:var(--ink-2)">试算</span>
        <select data-calc-tool style="height:30px"><option value="asr">音频转字幕</option><option value="translate">字幕翻译</option><option value="realtime">实时语音翻译</option></select>
        <input type="number" data-calc-qty value="32" min="0" step="1" style="text-align:right;width:80px">
        <span data-calc-unit style="font-size:12px;color:var(--ink-3)">分钟</span>
        <label style="font-size:12px"><input type="checkbox" data-calc-item value="diarization"> 说话人分离</label>
        <label style="font-size:12px"><input type="checkbox" data-calc-item value="word_level"> 字级时间戳</label>
        <span class="res" data-calc-res>— <small>积分</small></span>
        <button class="btn sm" data-calc>按当前配置重算</button>
      </div>
      <div style="padding:0 26px 18px;font-size:12px;color:var(--ink-3)">价格调整只影响之后新建的任务；已创建任务按创建时的价格快照结算。</div>`;

    $$("[data-save-price]", view).forEach((btn) => {
      btn.addEventListener("click", async () => {
        const id = btn.dataset.savePrice;
        try {
          await aput(`/pricing/${id}`, {
            unit_price: Number(view.querySelector(`[data-price="${id}"]`).value),
            min_charge: Number(view.querySelector(`[data-min="${id}"]`).value),
          });
          toast("价格已更新，仅影响新建任务");
        } catch (err) {
          toast(err.message, "err");
        }
      });
    });
    $$("[data-status]", view).forEach((pill) => {
      pill.style.cursor = "pointer";
      pill.title = "点击切换上下架";
      pill.addEventListener("click", async () => {
        const enabled = !pill.classList.contains("green");
        try {
          await aput(`/pricing/${pill.dataset.status}`, { enabled });
          pill.classList.toggle("green", enabled);
          pill.classList.toggle("amber", !enabled);
          pill.innerHTML = `<i></i>${enabled ? "启用" : "未上架"}`;
          toast(enabled ? "已启用" : "已下架");
        } catch (err) {
          toast(err.message, "err");
        }
      });
    });
    const updateUnit = () => {
      const calcTool = view.querySelector("[data-calc-tool]").value;
      const isAsr = calcTool === "asr";
      view.querySelector("[data-calc-unit]").textContent = isAsr || calcTool === "realtime" ? "分钟" : "千字符";
      view.querySelectorAll("[data-calc-item]").forEach((el) => {
        el.closest("label").style.display = isAsr ? "" : "none";
        if (!isAsr) el.checked = false;
      });
    };
    view.querySelector("[data-calc-tool]").addEventListener("change", updateUnit);
    updateUnit();
    $("[data-calc]", view).addEventListener("click", async () => {
      const tool = view.querySelector("[data-calc-tool]").value;
      const items = Array.from(view.querySelectorAll("[data-calc-item]:checked")).map((el) => el.value);
      try {
        const result = await apost("/pricing/calc", {
          tool_code: tool,
          quantity: Number(view.querySelector("[data-calc-qty]").value || 0),
          items,
        });
        view.querySelector("[data-calc-res]").innerHTML = `${result.cost} <small>积分</small>`;
      } catch (err) {
        toast(err.message, "err");
      }
    });
  } catch (err) {
    view.innerHTML = `<div class="alert err" style="margin:22px 26px">${esc(err.message)}</div>`;
  }
}

/* ---------------- 用户 ---------------- */

async function renderUsers(view) {
  view.innerHTML = `
    <div class="filterbar">
      <input type="text" placeholder="手机号 / 昵称 / 用户 ID" data-uq style="width:260px">
      <select data-ustatus style="height:32px"><option value="">全部状态</option><option value="active">正常</option><option value="disabled">已禁用</option></select>
      <button class="btn sm" data-usearch>搜索</button>
      <span class="spacer"></span>
      <span class="muted" data-utotal></span>
      <button class="btn sm" data-uexport>导出流水 CSV</button>
    </div>
    <div class="table-wrap" style="margin:18px 26px">
      <table class="tbl">
        <thead><tr><th>用户</th><th>来源</th><th>注册时间</th><th style="text-align:right">赠送</th><th style="text-align:right">充值</th><th style="text-align:right">累计消耗</th><th>状态</th><th></th></tr></thead>
        <tbody data-urows><tr><td colspan="8"><div class="loading"><span class="spin"></span>加载中</div></td></tr></tbody>
      </table>
    </div>
    <div class="pager" data-upager></div>`;

  const load = async () => {
    const body = $("[data-urows]", view);
    body.innerHTML = `<tr><td colspan="8"><div class="loading"><span class="spin"></span>加载中</div></td></tr>`;
    try {
      const data = await aget("/users", {
        q: state.users.q,
        status: state.users.status,
        page: state.users.page,
        page_size: 20,
      });
      state.users.total = data.total;
      $("[data-utotal]", view).textContent = `共 ${data.total} 位用户`;
      body.innerHTML = data.items.length
        ? data.items
            .map(
              (user) => `
          <tr>
            <td><b style="font-weight:600">${esc(user.phone_masked)}</b><div class="sub">${esc(user.nickname || "未命名")} · <span class="copy-id" data-copy-id="${esc(user.id)}">${esc(user.id)}</span></div></td>
            <td>${user.source === "miniapp" ? "小程序" : "PC"}</td>
            <td class="num">${fmtFullDate(user.created_at)}</td>
            <td style="text-align:right" class="num">${user.gift_balance}</td>
            <td style="text-align:right" class="num">${user.paid_balance}</td>
            <td style="text-align:right" class="num">${user.total_spent}</td>
            <td><span class="pill ${user.status === "active" ? "green" : "red"}"><i></i>${user.status === "active" ? "正常" : "已禁用"}</span></td>
            <td><div class="actions">
              <button class="btn sm" data-adjust="${esc(user.id)}">调整积分</button>
              <button class="btn sm" data-udetail="${esc(user.id)}">详情</button>
            </div></td>
          </tr>`
            )
            .join("")
        : `<tr><td colspan="8"><div class="empty">没有匹配的用户</div></td></tr>`;
      const pages = Math.max(1, Math.ceil(data.total / 20));
      $("[data-upager]", view).innerHTML = `<span>第 ${state.users.page} / ${pages} 页</span><span style="margin-left:auto;display:flex;gap:8px"><button data-uprev ${state.users.page <= 1 ? "disabled" : ""}>上一页</button><button data-unext ${state.users.page >= pages ? "disabled" : ""}>下一页</button></span>`;
      $("[data-uprev]", view)?.addEventListener("click", () => {
        state.users.page -= 1;
        load();
      });
      $("[data-unext]", view)?.addEventListener("click", () => {
        state.users.page += 1;
        load();
      });
      $$("[data-adjust]", body).forEach((btn) =>
        btn.addEventListener("click", () => openAdjust(btn.dataset.adjust, load))
      );
      $$("[data-udetail]", body).forEach((btn) =>
        btn.addEventListener("click", () => openUserDetail(btn.dataset.udetail, load))
      );
    } catch (err) {
      body.innerHTML = `<tr><td colspan="8"><div class="alert err">${esc(err.message)}</div></td></tr>`;
    }
  };

  const search = () => {
    state.users.q = $("[data-uq]", view).value.trim();
    state.users.status = $("[data-ustatus]", view).value;
    state.users.page = 1;
    load();
  };
  $("[data-usearch]", view).addEventListener("click", search);
  $("[data-uq]", view).addEventListener("keydown", (event) => {
    if (event.key === "Enter") search();
  });
  $("[data-ustatus]", view).addEventListener("change", search);
  $("[data-uexport]", view).addEventListener("click", () =>
    downloadCsv("/export/transactions.csv", "credit-transactions.csv")
  );
  await load();
}

function openAdjust(userId, refresh) {
  modal({
    title: "调整积分",
    body: `
      <div class="field" style="padding-top:0"><span class="label">赠送积分</span><div class="ctl"><input type="number" data-gift value="0" style="width:140px"> <span class="muted">正数增加，负数扣减</span></div></div>
      <div class="field"><span class="label">充值积分</span><div class="ctl"><input type="number" data-paid value="0" style="width:140px"></div></div>
      <div class="frow" style="padding-top:10px"><label>原因 <span class="req">*</span></label><input type="text" data-reason placeholder="必填，写入审计日志" style="height:34px"></div>`,
    footer: `<button class="btn primary" data-submit>确认调整</button>`,
    onMount(mask, close) {
      mask.querySelector("[data-submit]").addEventListener("click", async () => {
        const reason = mask.querySelector("[data-reason]").value.trim();
        const gift = Number(mask.querySelector("[data-gift]").value || 0);
        const paid = Number(mask.querySelector("[data-paid]").value || 0);
        if (!reason) {
          toast("请填写调整原因");
          return;
        }
        if (!gift && !paid) {
          toast("调整值不能都为 0");
          return;
        }
        try {
          const data = await apost(`/users/${userId}/credits`, {
            gift_delta: gift,
            paid_delta: paid,
            remark: reason,
          });
          close();
          toast(`已调整，当前余额 ${data.balance.total}`);
          refresh();
        } catch (err) {
          toast(err.message, "err");
        }
      });
    },
  });
}

async function openUserDetail(userId, refresh) {
  try {
    const data = await aget(`/users/${userId}`);
    const user = data.user;
    modal({
      title: "用户详情",
      width: 620,
      body: `
        <div class="kv"><span>用户</span><span>${esc(user.nickname)} · ${esc(user.phone_masked)}</span></div>
        <div class="kv"><span>用户 ID</span><span class="mono">${esc(user.id)}</span></div>
        <div class="kv"><span>余额</span><span class="mono">总 ${user.balance} · 赠 ${user.gift_balance} / 充 ${user.paid_balance}</span></div>
        <div class="kv"><span>累计消耗</span><span class="mono">${user.total_spent} 积分</span></div>
        <div class="kv"><span>状态</span><span>${user.status === "active" ? "正常" : "已禁用"}</span></div>
        <div class="kv"><span>注册时间</span><span class="mono">${fmtDate(user.created_at)}</span></div>
        <div style="margin-top:14px;font-size:12px;color:var(--ink-3)">最近流水</div>
        ${data.transactions
          .slice(0, 6)
          .map(
            (tx) =>
              `<div class="kv"><span>${esc(tx.type)} · ${esc(tx.remark || "—")}</span><span class="mono">${tx.amount > 0 ? "+" : ""}${tx.amount} · ${fmtDate(tx.created_at)}</span></div>`
          )
          .join("") || '<div class="mini-note">暂无流水</div>'}
        <div style="margin-top:14px;font-size:12px;color:var(--ink-3)">最近任务</div>
        ${data.tasks
          .slice(0, 5)
          .map(
            (task) =>
              `<div class="kv"><span>${esc(task.name || task.id)}</span><span>${statusPill(task.status)}</span></div>`
          )
          .join("") || '<div class="mini-note">暂无任务</div>'}`,
      footer: `<button class="btn" data-toggle-status>${user.status === "active" ? "禁用账号" : "启用账号"}</button><button class="btn primary" data-adjust>调整积分</button>`,
      onMount(mask, close) {
        mask.querySelector("[data-adjust]").addEventListener("click", () => {
          close();
          openAdjust(userId, refresh);
        });
        mask.querySelector("[data-toggle-status]").addEventListener("click", async () => {
          const next = user.status === "active" ? "disabled" : "active";
          if (!(await confirmDialog(next === "disabled" ? "禁用后该用户将无法登录与使用，确定？" : "确定启用该账号？"))) return;
          try {
            await apost(`/users/${userId}/status`, { status: next, reason: "管理员操作" });
            close();
            toast("状态已更新");
            refresh();
          } catch (err) {
            toast(err.message, "err");
          }
        });
      },
    });
  } catch (err) {
    toast(err.message, "err");
  }
}

/* ---------------- 监控 ---------------- */

async function renderMonitor(view) {
  view.innerHTML = `
    <div class="stat-grid" data-stats></div>
    <div class="table-wrap" style="margin-top:22px">
      <table class="tbl">
        <thead><tr><th>任务</th><th>用户</th><th>模型</th><th>状态</th><th>创建时间</th><th>耗时</th><th>错误</th></tr></thead>
        <tbody data-mrows><tr><td colspan="7"><div class="loading"><span class="spin"></span>加载中</div></td></tr></tbody>
      </table>
    </div>
    <div class="adm-section">
      <h3>今日失败原因 Top</h3>
      <div data-merrors class="mini-note">加载中…</div>
    </div>
    <div class="pager" data-mpager></div>`;

  const load = async () => {
    try {
      const [overview, stats, tasks] = await Promise.all([
        aget("/stats/overview"),
        aget("/stats/tasks"),
        aget("/tasks", { page: state.monitor.page, page_size: 15, status: state.monitor.status }),
      ]);
      $("[data-stats]", view).innerHTML = `
        <div class="bal"><div class="k">今日任务</div><div class="v">${overview.today_tasks}</div></div>
        <div class="bal"><div class="k">成功率</div><div class="v">${overview.success_rate}<span class="u">%</span></div></div>
        <div class="bal"><div class="k">平均耗时</div><div class="v">${overview.avg_minutes}<span class="u">min</span></div></div>
        <div class="bal"><div class="k">排队中</div><div class="v">${overview.queued}</div></div>`;
      $("[data-mrows]", view).innerHTML = tasks.items.length
        ? tasks.items
            .map(
              (task) => `<tr>
                <td class="num">${esc(task.id)}<div class="sub">${esc(task.name || "")}</div></td>
                <td><b>${esc(task.phone_masked || "—")}</b><div class="sub">${esc(task.nickname || "")}</div><div class="sub">ID：<span class="copy-id" data-copy-id="${esc(task.user_id)}">${esc(task.user_id)}</span></div></td>
                <td class="mono" style="font-size:11.5px">${esc(task.model || "—")}</td>
                <td>${statusPill(task.status)}</td>
                <td class="num">${fmtFullDate(task.created_at)}</td>
                <td class="num">${elapsedAdmin(task)}</td>
                <td class="num">${esc(task.error_code ? task.error_code + " " + (task.error_message || "") : "—")}</td>
              </tr>`
            )
            .join("")
        : `<tr><td colspan="7"><div class="empty">暂无任务</div></td></tr>`;
      $("[data-merrors]", view).innerHTML = stats.errors.length
        ? stats.errors
            .map((item) => `<div class="kv"><span>${esc(item.code)} · ${esc(item.message || "—")}</span><span class="mono">${item.count} 次</span></div>`)
            .join("")
        : "今日暂无失败记录";
      const pages = Math.max(1, Math.ceil(tasks.total / 15));
      $("[data-mpager]", view).innerHTML = `<span>共 ${tasks.total} 个任务 · 第 ${state.monitor.page} / ${pages} 页</span><span style="margin-left:auto;display:flex;gap:8px"><button data-mprev ${state.monitor.page <= 1 ? "disabled" : ""}>上一页</button><button data-mnext ${state.monitor.page >= pages ? "disabled" : ""}>下一页</button></span>`;
      $("[data-mprev]", view)?.addEventListener("click", () => {
        state.monitor.page -= 1;
        load();
      });
      $("[data-mnext]", view)?.addEventListener("click", () => {
        state.monitor.page += 1;
        load();
      });
    } catch (err) {
      toast(err.message, "err");
    }
  };
  await load();
  state.timer = setInterval(load, 5000);
}

function elapsedAdmin(task) {
  if (!task.started_at) return "—";
  const start = new Date(task.started_at).getTime();
  const end = task.finished_at ? new Date(task.finished_at).getTime() : Date.now();
  const seconds = Math.max(0, Math.floor((end - start) / 1000));
  return `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/* ---------------- 订单 ---------------- */

async function renderOrders(view) {
  view.innerHTML = `
    <div class="filterbar">
      <select data-ostatus style="height:32px"><option value="">全部状态</option><option value="pending">待支付</option><option value="paid">已支付</option><option value="closed">已关闭</option><option value="refunded">已退款</option></select>
      <input type="text" placeholder="订单号 / 交易号" data-oq style="width:240px">
      <button class="btn sm" data-osearch>搜索</button>
      <span class="spacer"></span>
      <span class="muted" data-ototal></span>
      <button class="btn sm" data-oexport>导出对账 CSV</button>
    </div>
    <div class="table-wrap" style="margin:18px 26px">
      <table class="tbl">
        <thead><tr><th>订单号</th><th>用户</th><th style="text-align:right">金额</th><th style="text-align:right">积分</th><th>状态</th><th>时间</th><th></th></tr></thead>
        <tbody data-orows><tr><td colspan="7"><div class="loading"><span class="spin"></span>加载中</div></td></tr></tbody>
      </table>
    </div>
    <div class="pager" data-opager></div>`;

  const load = async () => {
    const body = $("[data-orows]", view);
    try {
      const data = await aget("/orders", {
        status: state.orders.status,
        q: state.orders.q,
        page: state.orders.page,
        page_size: 15,
      });
      state.orders.total = data.total;
      $("[data-ototal]", view).textContent = `共 ${data.total} 笔订单`;
      body.innerHTML = data.items.length
        ? data.items
            .map(
              (order) => `<tr>
              <td class="mono">${esc(order.order_no)}</td>
              <td><b>${esc(order.phone_masked || "—")}</b><div class="sub">${esc(order.nickname || "")}</div><div class="sub">ID：<span class="copy-id" data-copy-id="${esc(order.user_id)}">${esc(order.user_id)}</span></div></td>
              <td class="num" style="text-align:right">¥ ${(order.amount_cents / 100).toFixed(2)}</td>
              <td class="num" style="text-align:right">${order.credits}${order.bonus_credits ? ` +${order.bonus_credits}` : ""}</td>
              <td>${orderPill(order.status)}</td>
              <td class="num">${fmtDate(order.created_at)}</td>
              <td><div class="actions">
                ${order.status === "pending" ? `<button class="btn sm" data-close="${esc(order.id)}">关闭</button>` : ""}
                ${order.status === "paid" && order.channel !== "redeem" ? `<button class="btn sm" data-refund="${esc(order.id)}">退款</button>` : ""}
              </div></td>
            </tr>`
            )
            .join("")
        : `<tr><td colspan="7"><div class="empty">暂无订单</div></td></tr>`;
      const pages = Math.max(1, Math.ceil(data.total / 15));
      $("[data-opager]", view).innerHTML = `<span>第 ${state.orders.page} / ${pages} 页</span><span style="margin-left:auto;display:flex;gap:8px"><button data-oprev ${state.orders.page <= 1 ? "disabled" : ""}>上一页</button><button data-onext ${state.orders.page >= pages ? "disabled" : ""}>下一页</button></span>`;
      $("[data-oprev]", view)?.addEventListener("click", () => {
        state.orders.page -= 1;
        load();
      });
      $("[data-onext]", view)?.addEventListener("click", () => {
        state.orders.page += 1;
        load();
      });
      $$("[data-close]", body).forEach((btn) =>
        btn.addEventListener("click", async () => {
          if (!(await confirmDialog("关闭该待支付订单？"))) return;
          try {
            await apost(`/orders/${btn.dataset.close}/close`, { reason: "管理员关闭" });
            toast("订单已关闭");
            load();
          } catch (err) {
            toast(err.message, "err");
          }
        })
      );
      $$("[data-refund]", body).forEach((btn) =>
        btn.addEventListener("click", () => askReason("订单退款", async (reason) => {
          try {
            await apost(`/orders/${btn.dataset.refund}/refund`, { reason });
            toast("已退款，积分从充值桶优先扣回");
            load();
          } catch (err) {
            toast(err.message, "err");
          }
        }))
      );
    } catch (err) {
      body.innerHTML = `<tr><td colspan="7"><div class="alert err">${esc(err.message)}</div></td></tr>`;
    }
  };

  const search = () => {
    state.orders.status = $("[data-ostatus]", view).value;
    state.orders.q = $("[data-oq]", view).value.trim();
    state.orders.page = 1;
    load();
  };
  $("[data-osearch]", view).addEventListener("click", search);
  $("[data-ostatus]", view).addEventListener("change", search);
  $("[data-oexport]", view).addEventListener("click", () =>
    downloadCsv("/export/orders.csv", "orders.csv")
  );
  await load();
}

function orderPill(status) {
  const map = {
    pending: ["amber", "待支付"],
    paid: ["green", "已支付"],
    closed: ["", "已关闭"],
    refunded: ["red", "已退款"],
  };
  const [tone, label] = map[status] || ["", status];
  return `<span class="pill ${tone}"><i></i>${label}</span>`;
}

async function downloadCsv(path, filename) {
  try {
    const resp = await adminApi(path, { raw: true });
    const blob = await resp.blob();
    const url = URL.createObjectURL(blob);
    download(url, filename);
    setTimeout(() => URL.revokeObjectURL(url), 4000);
    toast("已导出 CSV");
  } catch (err) {
    toast(err.message, "err");
  }
}

function askReason(title, onSubmit) {
  modal({
    title,
    body: `<div class="frow"><label>操作原因</label><input type="text" data-reason style="height:34px" placeholder="写入审计日志"></div>`,
    footer: `<button class="btn primary" data-ok>确认</button>`,
    onMount(mask, close) {
      mask.querySelector("[data-ok]").addEventListener("click", async () => {
        const reason = mask.querySelector("[data-reason]").value.trim();
        if (!reason) {
          toast("请填写原因");
          return;
        }
        close();
        onSubmit(reason);
      });
    },
  });
}

/* ---------------- 兑换码 ---------------- */

async function renderRedeem(view) {
  view.innerHTML = `
    <div class="adm-section" style="display:flex;gap:10px;align-items:flex-end;flex-wrap:wrap">
      <div><label class="mini-note">数量</label><input type="number" data-gcount value="10" min="1" max="1000" style="height:34px;width:90px;display:block;margin-top:4px"></div>
      <div><label class="mini-note">面额（积分）</label><input type="number" data-gcredits value="100" min="1" style="height:34px;width:110px;display:block;margin-top:4px"></div>
      <div><label class="mini-note">有效期（天）</label><input type="number" data-gdays value="365" min="1" style="height:34px;width:110px;display:block;margin-top:4px"></div>
      <div><label class="mini-note">批次号（可选）</label><input type="text" data-gbatch style="height:34px;width:140px;display:block;margin-top:4px"></div>
      <button class="btn primary" data-generate>批量生成</button>
      <button class="btn" data-export-codes>导出 CSV</button>
    </div>
    <div class="filterbar">
      <select data-rstatus style="height:32px"><option value="">全部状态</option><option value="unused">未使用</option><option value="used">已使用</option><option value="void">已作废</option></select>
      <input type="text" placeholder="批次号" data-rbatch style="width:180px">
      <button class="btn sm" data-rsearch>筛选</button>
      <span class="spacer"></span><span class="muted" data-rtotal></span>
    </div>
    <div class="table-wrap" style="margin:0 26px">
      <table class="tbl">
        <thead><tr><th>兑换码</th><th style="text-align:right">面额</th><th>批次</th><th>状态</th><th>有效期</th><th>使用人</th><th></th></tr></thead>
        <tbody data-rrows><tr><td colspan="7"><div class="loading"><span class="spin"></span>加载中</div></td></tr></tbody>
      </table>
    </div>
    <div class="pager" data-rpager></div>`;

  const load = async () => {
    const body = $("[data-rrows]", view);
    try {
      const data = await aget("/redeem-codes", {
        status: state.redeem.status,
        batch: state.redeem.batch,
        page: state.redeem.page,
        page_size: 20,
      });
      state.redeem.total = data.total;
      $("[data-rtotal]", view).textContent = `共 ${data.total} 个兑换码`;
      body.innerHTML = data.items.length
        ? data.items
            .map(
              (code) => `<tr>
              <td class="mono">${esc(code.code)}</td>
              <td class="num" style="text-align:right">${code.credits}</td>
              <td class="mono">${esc(code.batch_no)}</td>
              <td>${codePill(code.status)}</td>
              <td class="num">${code.expires_at ? fmtFullDate(code.expires_at) : "永久"}</td>
              <td class="mono">${esc(code.used_by || "—")}</td>
              <td style="text-align:right">${code.status === "unused" ? `<button class="btn sm" data-void="${esc(code.id)}">作废</button>` : ""}</td>
            </tr>`
            )
            .join("")
        : `<tr><td colspan="7"><div class="empty">暂无兑换码</div></td></tr>`;
      const pages = Math.max(1, Math.ceil(data.total / 20));
      $("[data-rpager]", view).innerHTML = `<span>第 ${state.redeem.page} / ${pages} 页</span><span style="margin-left:auto;display:flex;gap:8px"><button data-rprev ${state.redeem.page <= 1 ? "disabled" : ""}>上一页</button><button data-rnext ${state.redeem.page >= pages ? "disabled" : ""}>下一页</button></span>`;
      $("[data-rprev]", view)?.addEventListener("click", () => {
        state.redeem.page -= 1;
        load();
      });
      $("[data-rnext]", view)?.addEventListener("click", () => {
        state.redeem.page += 1;
        load();
      });
      $$("[data-void]", body).forEach((btn) =>
        btn.addEventListener("click", async () => {
          if (!(await confirmDialog("作废后该兑换码不可再使用，确定？"))) return;
          try {
            await apost(`/redeem-codes/${btn.dataset.void}/void`);
            toast("已作废");
            load();
          } catch (err) {
            toast(err.message, "err");
          }
        })
      );
    } catch (err) {
      body.innerHTML = `<tr><td colspan="7"><div class="alert err">${esc(err.message)}</div></td></tr>`;
    }
  };

  $("[data-generate]", view).addEventListener("click", async () => {
    try {
      const data = await apost("/redeem-codes/generate", {
        count: Number($("[data-gcount]", view).value || 1),
        credits: Number($("[data-gcredits]", view).value || 1),
        expires_in_days: Number($("[data-gdays]", view).value || 365),
        batch_no: $("[data-gbatch]", view).value.trim(),
      });
      showCodes(data);
      state.redeem.page = 1;
      load();
    } catch (err) {
      toast(err.message, "err");
    }
  });
  $("[data-rsearch]", view).addEventListener("click", () => {
    state.redeem.status = $("[data-rstatus]", view).value;
    state.redeem.batch = $("[data-rbatch]", view).value.trim();
    state.redeem.page = 1;
    load();
  });
  $("[data-export-codes]", view).addEventListener("click", async () => {
    try {
      const resp = await adminApi("/redeem-codes/export", { params: { batch: state.redeem.batch }, raw: true });
      const blob = await resp.blob();
      const url = URL.createObjectURL(blob);
      download(url, "redeem-codes.csv");
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    } catch (err) {
      toast(err.message, "err");
    }
  });
  await load();
}

function codePill(status) {
  const map = { unused: ["green", "未使用"], used: ["", "已使用"], void: ["red", "已作废"] };
  const [tone, label] = map[status] || ["", status];
  return `<span class="pill ${tone}"><i></i>${label}</span>`;
}

function showCodes(data) {
  const text = data.items.map((item) => item.code).join("\n");
  modal({
    title: `已生成 ${data.items.length} 个兑换码`,
    width: 560,
    body: `<div class="mini-note">批次 ${esc(data.batch_no || "—")} · 面额 ${data.items[0]?.credits || 0} 积分</div>
      <pre class="audit-diff" style="max-height:260px">${esc(text)}</pre>`,
    footer: `<button class="btn" data-copy>复制全部</button><button class="btn primary" data-close>完成</button>`,
    onMount(mask, close) {
      mask.querySelector("[data-copy]").addEventListener("click", async () => {
        await navigator.clipboard?.writeText(text);
        toast("已复制全部兑换码");
      });
      mask.querySelector("[data-close]").addEventListener("click", close);
    },
  });
}

/* ---------------- 运营设置 ---------------- */

const SETTING_FIELDS = [
  { key: "register_bonus_credits", label: "注册赠送积分", type: "number" },
  { key: "register_bonus_enabled", label: "开启注册赠送", type: "toggle" },
  { key: "feedback_reward_credits", label: "建议采纳奖励积分", type: "number", help: "用户建议被采纳后发放的积分" },
  { key: "user_concurrent_tasks", label: "单用户并发任务上限", type: "number" },
  { key: "daily_task_limit", label: "单用户单日任务上限", type: "number" },
  { key: "max_upload_mb", label: "单文件大小上限（MB）", type: "number" },
  { key: "max_duration_minutes", label: "单文件时长上限（分钟）", type: "number" },
  { key: "asset_retention_days", label: "音频保留天数", type: "number" },
  { key: "payment_enabled", label: "开启在线支付", type: "toggle", help: "微信支付权限尚未申请，一期保持关闭，仅使用兑换码" },
];

async function renderSettings(view) {
  view.innerHTML = `<div class="form"><div class="loading"><span class="spin"></span>加载运营设置…</div></div>`;
  try {
    const [data, packages] = await Promise.all([aget("/settings/operations"), aget("/packages")]);
    view.innerHTML = `
      <div class="form">
        <div class="cfg-grid">
          ${SETTING_FIELDS.map((field) => {
            if (field.type === "toggle") {
              return `<div class="frow full"><label>${esc(field.label)}</label><div class="row-line"><span class="toggle ${data[field.key] ? "on" : ""}" data-setting-toggle="${field.key}"></span>${field.help ? `<span class="help">${esc(field.help)}</span>` : ""}</div></div>`;
            }
            return `<div class="frow"><label>${esc(field.label)}</label><input type="number" data-setting="${field.key}" value="${esc(data[field.key] ?? "")}"></div>`;
          }).join("")}
        </div>
        <div class="mini-note" style="margin-top:12px">注册赠送、并发与限额对所有用户即时生效；价格相关参数在「工具价格」中维护。</div>
      </div>
      <div class="adm-section" style="padding-bottom:16px">
        <div class="row-line" style="margin-bottom:10px"><h3 style="font-size:13px">充值套餐</h3><button class="btn sm" style="margin-left:auto" data-add-package>新增套餐</button></div>
        <div class="table-wrap" style="margin:0">
          <table class="tbl">
            <thead><tr><th>名称</th><th style="text-align:right">价格（元）</th><th style="text-align:right">到账积分</th><th style="text-align:right">赠送积分</th><th>标签</th><th>微信道具 ID</th><th>状态</th><th></th></tr></thead>
            <tbody data-pkg-rows>
              ${packages.items
                .map(
                  (pkg) => `<tr data-pkg="${esc(pkg.id)}">
                    <td><input type="text" value="${esc(pkg.name)}" data-pkg-name style="height:30px;width:120px"><input type="hidden" value="${pkg.sort || 0}" data-pkg-sort></td>
                    <td style="text-align:right"><input type="number" value="${(pkg.price_cents / 100).toFixed(2)}" step="0.01" min="0" data-pkg-price style="height:30px;width:86px;text-align:right"></td>
                    <td style="text-align:right"><input type="number" value="${pkg.credits}" min="0" data-pkg-credits style="height:30px;width:86px;text-align:right"></td>
                    <td style="text-align:right"><input type="number" value="${pkg.bonus_credits}" min="0" data-pkg-bonus style="height:30px;width:86px;text-align:right"></td>
                    <td><input type="text" value="${esc(pkg.badge || "")}" data-pkg-badge style="height:30px;width:110px"></td>
                    <td><input type="text" value="${esc(pkg.wx_product_id || "")}" data-pkg-product placeholder="道具 ID" style="height:30px;width:130px;font-family:var(--mono);font-size:11px"></td>
                    <td><span class="pill ${pkg.enabled ? "green" : "amber"}" data-pkg-status title="点击切换上架/下架" style="cursor:pointer"><i></i>${pkg.enabled ? "上架" : "下架"}</span></td>
                    <td style="text-align:right;white-space:nowrap"><button class="btn sm" data-pkg-save>保存</button> <button class="btn sm ghost" data-pkg-toggle>${pkg.enabled ? "下架" : "上架"}</button></td>
                  </tr>`
                )
                .join("")}
            </tbody>
          </table>
        </div>
      </div>
      <div class="adm-foot"><button class="btn primary" data-save-settings>保存运营设置</button></div>`;
    view.querySelectorAll("[data-setting-toggle]").forEach((toggle) => {
      toggle.addEventListener("click", () => toggle.classList.toggle("on"));
    });
    view.querySelector("[data-save-settings]").addEventListener("click", async () => {
      const values = {};
      SETTING_FIELDS.forEach((field) => {
        if (field.type === "toggle") {
          values[field.key] = view.querySelector(`[data-setting-toggle="${field.key}"]`).classList.contains("on");
        } else {
          values[field.key] = Number(view.querySelector(`[data-setting="${field.key}"]`).value || 0);
        }
      });
      try {
        await aput("/settings/operations", { values });
        toast("运营设置已保存");
      } catch (err) {
        toast(err.message, "err");
      }
    });
    const packagePayload = (row, enabled = null) => ({
      name: row.querySelector("[data-pkg-name]").value.trim(),
      price_cents: Math.round(Number(row.querySelector("[data-pkg-price]").value || 0) * 100),
      credits: Number(row.querySelector("[data-pkg-credits]").value || 0),
      bonus_credits: Number(row.querySelector("[data-pkg-bonus]").value || 0),
      badge: row.querySelector("[data-pkg-badge]").value.trim(),
      wx_product_id: row.querySelector("[data-pkg-product]").value.trim(),
      sort: Number(row.querySelector("[data-pkg-sort]")?.value || 0),
      enabled:
        enabled === null
          ? row.querySelector("[data-pkg-status]").classList.contains("green")
          : enabled,
    });

    view.querySelectorAll("[data-pkg-status]").forEach((pill) => {
      pill.addEventListener("click", async () => {
        const row = pill.closest("[data-pkg]");
        const enabled = !pill.classList.contains("green");
        try {
          await aput(`/packages/${row.dataset.pkg}`, packagePayload(row, enabled));
          pill.classList.toggle("green", enabled);
          pill.classList.toggle("amber", !enabled);
          pill.innerHTML = `<i></i>${enabled ? "上架" : "下架"}`;
          const toggle = row.querySelector("[data-pkg-toggle]");
          if (toggle) toggle.textContent = enabled ? "下架" : "上架";
          toast(enabled ? "套餐已上架" : "套餐已下架");
        } catch (err) {
          toast(err.message, "err");
        }
      });
    });

    view.querySelectorAll("[data-pkg-save]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const row = btn.closest("[data-pkg]");
        try {
          await aput(`/packages/${row.dataset.pkg}`, packagePayload(row));
          toast("套餐已保存");
        } catch (err) {
          toast(err.message, "err");
        }
      });
    });

    view.querySelectorAll("[data-pkg-toggle]").forEach((btn) => {
      btn.addEventListener("click", async () => {
        const row = btn.closest("[data-pkg]");
        const enabled = !row.querySelector("[data-pkg-status]").classList.contains("green");
        try {
          await aput(`/packages/${row.dataset.pkg}`, packagePayload(row, enabled));
          toast(enabled ? "套餐已上架" : "套餐已下架");
          await renderSettings(view);
        } catch (err) {
          toast(err.message, "err");
        }
      });
    });
    view.querySelector("[data-add-package]").addEventListener("click", () => {
      modal({
        title: "新增充值套餐",
        body: `
          <div class="field" style="padding-top:0"><span class="label">名称</span><div class="ctl"><input type="text" data-np-name placeholder="例如 标准 320" style="width:220px"></div></div>
          <div class="field"><span class="label">价格（元）</span><div class="ctl"><input type="number" data-np-price value="29.9" step="0.01" style="width:140px"></div></div>
          <div class="field"><span class="label">到账积分</span><div class="ctl"><input type="number" data-np-credits value="320" style="width:140px"></div></div>
          <div class="field"><span class="label">赠送积分</span><div class="ctl"><input type="number" data-np-bonus value="30" style="width:140px"></div></div>
          <div class="field"><span class="label">标签</span><div class="ctl"><input type="text" data-np-badge placeholder="可选" style="width:180px"></div></div>
          <div class="field"><span class="label">微信道具 ID</span><div class="ctl"><input type="text" data-np-product placeholder="虚拟支付后台发布的道具 ID" style="width:220px"></div></div>`,
        footer: `<button class="btn primary" data-create>创建</button>`,
        onMount(mask, close) {
          mask.querySelector("[data-create]").addEventListener("click", async () => {
            try {
              await apost("/packages", {
                name: mask.querySelector("[data-np-name]").value.trim() || "新套餐",
                price_cents: Math.round(Number(mask.querySelector("[data-np-price]").value || 0) * 100),
                credits: Number(mask.querySelector("[data-np-credits]").value || 0),
                bonus_credits: Number(mask.querySelector("[data-np-bonus]").value || 0),
                badge: mask.querySelector("[data-np-badge]").value.trim(),
                wx_product_id: mask.querySelector("[data-np-product]").value.trim(),
                enabled: true,
              });
              close();
              toast("套餐已创建");
              renderSettings(view);
            } catch (err) {
              toast(err.message, "err");
            }
          });
        },
      });
    });
  } catch (err) {
    view.innerHTML = `<div class="alert err" style="margin:22px 26px">${esc(err.message)}</div>`;
  }
}

/* ---------------- 审计日志 ---------------- */

const ACTION_LABELS = {
  "admin.login": "管理员登录",
  "config.update": "配置变更",
  "settings.update": "运营设置变更",
  "pricing.update": "价格调整",
  "credits.adjust": "积分调整",
  "user.status": "用户状态",
  "order.close": "关闭订单",
  "order.refund": "订单退款",
  "redeem.generate": "生成兑换码",
  "redeem.void": "作废兑换码",
  "package.create": "新增套餐",
  "package.update": "更新套餐",
};

async function renderAudit(view) {
  view.innerHTML = `
    <div class="filterbar">
      <select data-afilter style="height:32px">
        <option value="">全部操作</option>
        ${Object.entries(ACTION_LABELS).map(([key, label]) => `<option value="${key}">${label}</option>`).join("")}
      </select>
      <button class="btn sm" data-asearch>筛选</button>
      <span class="spacer"></span><span class="muted" data-atotal></span>
    </div>
    <div class="table-wrap" style="margin:18px 26px">
      <table class="tbl">
        <thead><tr><th>时间</th><th>管理员</th><th>操作</th><th>对象</th><th>变更</th></tr></thead>
        <tbody data-arows><tr><td colspan="5"><div class="loading"><span class="spin"></span>加载中</div></td></tr></tbody>
      </table>
    </div>
    <div class="pager" data-apager></div>`;

  const load = async () => {
    const body = $("[data-arows]", view);
    try {
      const data = await aget("/audit-logs", {
        action: state.audit.action,
        page: state.audit.page,
        page_size: 20,
      });
      $("[data-atotal]", view).textContent = `共 ${data.total} 条`;
      body.innerHTML = data.items.length
        ? data.items
            .map(
              (row) => `<tr>
                <td class="num nowrap">${fmtDate(row.created_at)}</td>
                <td>${esc(row.admin_name || "system")}<div class="sub">${esc(row.ip || "")}</div></td>
                <td>${esc(ACTION_LABELS[row.action] || row.action)}</td>
                <td class="mono">${esc(row.target_type || "—")} ${esc(row.target_id || "")}</td>
                <td><div class="mini-note">${esc(diffText(row.before, row.after))}</div></td>
              </tr>`
            )
            .join("")
        : `<tr><td colspan="5"><div class="empty">暂无审计记录</div></td></tr>`;
      const pages = Math.max(1, Math.ceil(data.total / 20));
      $("[data-apager]", view).innerHTML = `<span>第 ${state.audit.page} / ${pages} 页</span><span style="margin-left:auto;display:flex;gap:8px"><button data-aprev ${state.audit.page <= 1 ? "disabled" : ""}>上一页</button><button data-anext ${state.audit.page >= pages ? "disabled" : ""}>下一页</button></span>`;
      $("[data-aprev]", view)?.addEventListener("click", () => {
        state.audit.page -= 1;
        load();
      });
      $("[data-anext]", view)?.addEventListener("click", () => {
        state.audit.page += 1;
        load();
      });
    } catch (err) {
      body.innerHTML = `<tr><td colspan="5"><div class="alert err">${esc(err.message)}</div></td></tr>`;
    }
  };
  $("[data-asearch]", view).addEventListener("click", () => {
    state.audit.action = $("[data-afilter]", view).value;
    state.audit.page = 1;
    load();
  });
  await load();
}

async function renderFeedback(view) {
  view.innerHTML = `
    <div class="filterbar">
      <select data-fbstatus style="height:32px">
        <option value="">全部状态</option>
        <option value="pending">待处理</option>
        <option value="read">已查看</option>
        <option value="adopted">已采纳</option>
        <option value="rejected">未采纳</option>
      </select>
      <select data-fbtype style="height:32px">
        <option value="">全部类型</option>
        <option value="suggestion">建议</option>
        <option value="message">留言</option>
      </select>
      <input type="text" data-fbq placeholder="搜索内容" style="width:240px">
      <button class="btn sm" data-fbsearch>搜索</button>
      <span class="hint" data-fbtotal style="margin-left:auto"></span>
    </div>
    <div class="table-wrap">
      <table class="tbl">
        <thead><tr><th>用户</th><th>类型</th><th>内容</th><th>状态</th><th>奖励</th><th>时间</th><th></th></tr></thead>
        <tbody data-fbrows></tbody>
      </table>
    </div>`;

  const statusLabels = {
    pending: ["待处理", "amber"],
    read: ["已查看", "blue"],
    adopted: ["已采纳", "green"],
    rejected: ["未采纳", "muted"],
  };
  const load = async () => {
    const body = $("[data-fbrows]", view);
    body.innerHTML = `<tr><td colspan="7"><div class="loading"><span class="spin"></span>加载中</div></td></tr>`;
    try {
      const [data, settings] = await Promise.all([
        aget("/feedback", {
          status: $("[data-fbstatus]", view).value,
          type: $("[data-fbtype]", view).value,
          q: $("[data-fbq]", view).value.trim(),
          page_size: 50,
        }),
        aget("/settings/operations"),
      ]);
      const reward = Math.max(1, Number(settings.feedback_reward_credits || 50));
      $("[data-fbtotal]", view).textContent = `共 ${data.total} 条`;
      body.innerHTML = data.items.length
        ? data.items
            .map((item) => {
              const [label, tone] = statusLabels[item.status] || [item.status, "muted"];
              const user = item.user || {};
              return `<tr>
                <td><b>${esc(user.nickname || user.phone || "用户")}</b><div class="sub">${esc(user.phone || "")}</div><div class="sub">ID：<span class="copy-id" data-copy-id="${esc(user.id || "")}">${esc(user.id || "—")}</span></div></td>
                <td>${item.type === "suggestion" ? "建议" : "留言"}</td>
                <td style="max-width:360px"><div class="sub" style="white-space:pre-wrap;line-height:1.6">${esc(item.content)}</div>${item.admin_note ? `<div class="sub">回复：${esc(item.admin_note)}</div>` : ""}</td>
                <td><span class="pill ${tone}"><i></i>${esc(label)}</span></td>
                <td class="num">${item.awarded_credits ? `+${item.awarded_credits}` : "—"}</td>
                <td class="num">${fmtDate(item.created_at)}</td>
                <td style="text-align:right;white-space:nowrap">
                  ${item.status === "pending" ? `<button class="btn sm" data-fbread="${esc(item.id)}">已查看</button>` : ""}
                  ${item.status !== "adopted" && item.status !== "rejected" ? `<button class="btn sm primary" data-fbadopt="${esc(item.id)}">采纳 +${reward}</button>` : ""}
                  ${item.status !== "adopted" && item.status !== "rejected" ? `<button class="btn sm ghost" data-fbreject="${esc(item.id)}">驳回</button>` : ""}
                </td>
              </tr>`;
            })
            .join("")
        : `<tr><td colspan="7"><div class="empty" style="padding:26px 0">暂无留言或建议</div></td></tr>`;

      const act = (id, action) => {
        modal({
          title: action === "adopt" ? `采纳并奖励 ${reward} 积分` : action === "reject" ? "驳回建议" : "标记已查看",
          body: `<div class="field"><span class="label">管理员回复/备注</span><div class="ctl"><textarea data-fbnote rows="4" style="width:100%" placeholder="可选，用户可见">${esc(
            data.items.find((item) => item.id === id)?.admin_note || ""
          )}</textarea></div></div>`,
          footer: `<button class="btn primary" data-fbconfirm>${action === "adopt" ? `确认采纳并发放 ${reward} 积分` : "确认"}</button>`,
          onMount(mask, close) {
            mask.querySelector("[data-fbconfirm]").addEventListener("click", async () => {
              const note = mask.querySelector("[data-fbnote]").value.trim();
              try {
                await apost(`/feedback/${id}/action`, { action, note });
                toast(action === "adopt" ? `已采纳，${reward} 积分已发放` : "已更新");
                close();
                await load();
              } catch (err) {
                toast(err.message, "err");
              }
            });
          },
        });
      };
      $$("[data-fbread]", body).forEach((btn) => btn.addEventListener("click", () => act(btn.dataset.fbread, "read")));
      $$("[data-fbadopt]", body).forEach((btn) => btn.addEventListener("click", () => act(btn.dataset.fbadopt, "adopt")));
      $$("[data-fbreject]", body).forEach((btn) => btn.addEventListener("click", () => act(btn.dataset.fbreject, "reject")));
    } catch (err) {
      body.innerHTML = `<tr><td colspan="7"><div class="alert err">${esc(err.message)}</div></td></tr>`;
    }
  };
  $("[data-fbsearch]", view).addEventListener("click", load);
  $("[data-fbstatus]", view).addEventListener("change", load);
  $("[data-fbtype]", view).addEventListener("change", load);
  $("[data-fbq]", view).addEventListener("keydown", (event) => {
    if (event.key === "Enter") load();
  });
  await load();
}

const RENDER = {
  config: renderConfig,
  price: renderPrice,
  users: renderUsers,
  monitor: renderMonitor,
  feedback: renderFeedback,
  orders: renderOrders,
  redeem: renderRedeem,
  settings: renderSettings,
  audit: renderAudit,
};

/* ---------------- 启动 ---------------- */

function bind() {
  $("#adminForm").addEventListener("submit", submitLogin);
  $("#admLogout").addEventListener("click", async () => {
    if (await confirmDialog("确定退出管理后台？")) logout();
  });
  $("#admMenu .avatar").addEventListener("click", (event) => {
    event.stopPropagation();
    $("#admMenu").classList.toggle("open");
  });
  document.addEventListener("click", () => $("#admMenu").classList.remove("open"));
  document.addEventListener("click", (event) => {
    const target = event.target.closest?.("[data-copy-id]");
    if (target) copyText(target.dataset.copyId);
  });
  $$("[data-anav]").forEach((btn) => btn.addEventListener("click", () => navigate(btn.dataset.anav)));
  window.addEventListener("hashchange", () => {
    if ($("#adminShell").hidden) return;
    const route = location.hash.replace(/^#\/?/, "").split("/")[0] || "config";
    if (TITLES[route] && route !== state.route) navigate(route);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape") $("#admMenu").classList.remove("open");
  });
  window.addEventListener("admin:login", showLogin);

  const wave = $("#adminWave");
  let seed = 19;
  const random = () => {
    seed = (seed * 9301 + 49297) % 233280;
    return seed / 233280;
  };
  if (wave) {
    wave.innerHTML = Array.from({ length: 96 }, (_, i) => {
      const envelope = Math.sin((i / 96) * Math.PI);
      const height = Math.max(8, envelope * (46 + 50 * random()));
      return `<i style="height:${Math.round(height)}%"></i>`;
    }).join("");
  }
}

async function boot() {
  bind();
  const demo = new URLSearchParams(location.search).get("demo");
  if (demo === "1" && !adminSessionToken()) {
    try {
      const meta = await (await fetch("/api/v1/meta")).json();
      if (meta?.data?.env === "dev") {
        const data = await apost("/auth/login", { username: "admin", password: "admin123" });
        setAdminSession(data);
        showShell();
        return;
      }
    } catch {
      /* 回落到登录页 */
    }
  }
  if (!adminSessionToken()) {
    showLogin();
    return;
  }
  try {
    const admin = await aget("/auth/me");
    const stored = cachedAdmin();
    if (stored) Object.assign(stored, admin);
    else localStorage.setItem("sj_admin_user", JSON.stringify(admin));
    showShell();
  } catch {
    showLogin();
  }
}

function adminSessionToken() {
  return localStorage.getItem("sj_admin_token") || "";
}

boot();
void debounce;
void fmtBytes;
void adminApi;
