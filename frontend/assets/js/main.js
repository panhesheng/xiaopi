import { api, cachedUser, clearSession, get, patch, post, saveSession, session } from "./api.js";
import { balance, loadMeta, refreshMe, state } from "./state.js";
import { $, $$, debounce, esc, fmtBytes, modal, nowClock, toast } from "./ui.js";
import { dispatch, navigate, onRoute, register, start as startRouter } from "./router.js";
import { isLoggedIn } from "./auth.js";
import * as home from "./home.js";
import * as work from "./work.js";
import * as translate from "./translate.js";
import * as media from "./media.js";
import * as realtime from "./realtime.js";
import * as feedback from "./feedback.js";
import * as tasks from "./tasks.js";
import * as editor from "./editor.js";
import * as billing from "./billing.js";

const TITLES = {
  home: "工作台",
  asr: "音视频转字幕",
  translate: "字幕文件翻译",
  media: "媒体工具箱",
  realtime: "实时语音翻译",
  feedback: "留言与建议",
  work: "音视频转字幕",
  tasks: "我的任务",
  editor: "字幕编辑",
  billing: "积分与充值",
};
const CRUMBS = {
  home: "选择工具",
  asr: "工作台 / 音视频转字幕",
  translate: "工作台 / 字幕文件翻译",
  media: "工作台 / 媒体工具箱",
  realtime: "工作台 / 实时语音翻译",
  feedback: "账户 / 留言与建议",
  work: "工作台 / 音视频转字幕",
  tasks: "工作台 / 任务",
  editor: "工作台 / 任务 / 字幕",
  billing: "账户",
};

let authMode = "login";
let routerStarted = false;
let currentModule = null;
let pendingAuth = { action: null, route: "" };
let captchaId = "";

/* ---------------- 认证 ---------------- */

function setAuthMode(mode) {
  authMode = mode === "register" ? "register" : "login";
  $$("[data-auth-tab]").forEach((btn) => btn.classList.toggle("on", btn.dataset.authTab === authMode));
  const confirmField = $("#confirmField");
  const title = $("#authTitle");
  const sub = $("#authSub");
  const submit = $("#authSubmit");
  const tip = $("#authTip");

  confirmField.classList.toggle("hidden", authMode !== "register");
  submit.textContent = authMode === "register" ? "注册并登录" : "登录";
  if (authMode === "register") {
    title.textContent = "创建账号";
    sub.textContent = `注册即赠送 ${state.meta?.register_bonus_credits ?? 30} 积分`;
    tip.style.display = "none";
  } else {
    title.textContent = "密码登录";
    sub.textContent = "使用手机号与密码登录，识别与字幕云端同步";
    tip.style.display = "";
  }
  $("#authError").textContent = "";
  loadCaptcha();
}

async function loadCaptcha() {
  try {
    const data = await get("/auth/captcha");
    captchaId = data.captcha_id;
    const image = $("#captchaImg");
    if (image) image.src = data.image;
    const input = $("#authCaptcha");
    if (input) input.value = "";
  } catch (err) {
    toast(err.message || "验证码加载失败", "err");
  }
}

function showAuth({ dismissible = true, mode = "login" } = {}) {
  $("#appShell").hidden = false;
  $("#authGate").hidden = false;
  $("#authBack").hidden = !dismissible;
  setAuthMode(mode);
  $("#authPhone").focus();
}

function hideAuth() {
  $("#authGate").hidden = true;
  $("#authError").textContent = "";
}

function guardPrivate(route) {
  if (isLoggedIn()) return true;
  pendingAuth = { action: null, route };
  showAuth();
  if (location.hash !== "#/home") navigate("home");
  return false;
}

function showApp() {
  hideAuth();
  $("#appShell").hidden = false;
  syncShell();
  if (!routerStarted) {
    routerStarted = true;
    registerRoutes();
    startRouter();
    return true;
  }
  return false;
}

async function submitAuth(event) {
  event.preventDefault();
  const phone = $("#authPhone").value.trim();
  const password = $("#authPassword").value;
  const confirm = $("#authConfirm").value;
  const captchaCode = $("#authCaptcha").value.trim();
  const error = $("#authError");
  error.textContent = "";

  if (!/^\d{11}$/.test(phone)) {
    error.textContent = "请输入 11 位手机号";
    return;
  }
  if (!password) {
    error.textContent = "请输入密码";
    return;
  }
  if (authMode === "register") {
    if (password.length < 8 || password.length > 32) {
      error.textContent = "密码需 8–32 位";
      return;
    }
    if (!/[A-Za-z]/.test(password) || !/\d/.test(password)) {
      error.textContent = "密码需至少包含字母与数字";
      return;
    }
    if (password !== confirm) {
      error.textContent = "两次输入的密码不一致";
      return;
    }
  }
  if (!captchaCode) {
    error.textContent = "请输入图形验证码";
    return;
  }
  if (!captchaId) {
    error.textContent = "图形验证码已失效，请点击图片刷新";
    loadCaptcha();
    return;
  }

  const submit = $("#authSubmit");
  submit.disabled = true;
  submit.textContent = "请稍候…";
  try {
    let data;
    const body = {
      phone,
      password,
      captcha_id: captchaId,
      captcha_code: captchaCode,
    };
    if (authMode === "register") {
      data = await post("/auth/register", body);
    } else {
      data = await post("/auth/login", body);
    }
    saveSession(data);
    await afterLogin();
  } catch (err) {
    error.textContent = err.message;
    loadCaptcha();
  } finally {
    submit.disabled = false;
    submit.textContent = authMode === "register" ? "注册并登录" : "登录";
  }
}

async function afterLogin() {
  try {
    await refreshMe();
  } catch {
    /* 由 auth:required 处理 */
  }
  hideAuth();
  const pending = pendingAuth;
  pendingAuth = { action: null, route: "" };
  const started = showApp();
  if (pending.route) {
    navigate(pending.route);
  } else if (!started && !pending.action) {
    await dispatch();
  }
  if (pending.action) {
    setTimeout(() => {
      try {
        pending.action();
      } catch {
        /* ignore */
      }
    }, 0);
  }
  toast("欢迎回来");
}

async function logout() {
  try {
    await post("/auth/logout");
  } catch {
    /* ignore */
  }
  clearSession();
  state.me = null;
  pendingAuth = { action: null, route: "" };
  routerStarted = false;
  currentModule?.stop?.();
  currentModule = null;
  history.replaceState(null, "", "#/home");
  showApp();
  toast("已退出登录");
}

/* ---------------- Shell ---------------- */

async function syncShell() {
  const logged = isLoggedIn();
  if (!logged) {
    $("#railBal").textContent = "—";
    $("#railBucket").textContent = "登录后查看";
    $("#railTaskCount").textContent = "";
    $("#topBalance").hidden = true;
    $("#redeemBtn").hidden = true;
    $("#guestLoginBtn").hidden = false;
    $("#userMenu").hidden = true;
    return;
  }

  $("#topBalance").hidden = false;
  $("#redeemBtn").hidden = false;
  $("#guestLoginBtn").hidden = true;
  $("#userMenu").hidden = false;
  const bal = balance();
  $("#railBal").textContent = bal.total;
  $("#railBucket").textContent = `赠送 ${bal.gift} / 充值 ${bal.paid}`;
  $("#topBalance").innerHTML = `<i></i>余额 ${bal.total}`;
  const me = state.me || cachedUser();
  if (me) {
    $("#avatarBtn").textContent = (me.nickname || "声").slice(0, 1);
    $("#menuName").textContent = me.nickname || "未命名用户";
    $("#menuPhone").textContent = me.phone ? `${me.phone.slice(0, 3)}****${me.phone.slice(-4)}` : "未绑定手机号";
  }
  try {
    const data = await get("/asr/tasks", { status: "active", page_size: 1 });
    $("#railTaskCount").textContent = data.total || "";
  } catch {
    /* ignore */
  }
}

function updateHeader(route) {
  $("#pcTitle").textContent = TITLES[route] || "";
  $("#pcCrumb").textContent = CRUMBS[route] || "";
  const navRoute = ["asr", "translate", "media", "work"].includes(route) ? "home" : route;
  $$(".rail-nav button").forEach((btn) => btn.classList.toggle("on", btn.dataset.route === navRoute));
}

function openProfile() {
  const me = state.me || {};
  modal({
    title: "个人资料",
    body: `
      <div class="field" style="padding-top:0"><span class="label">昵称</span><div class="ctl"><input type="text" data-nick value="${esc(me.nickname || "")}" maxlength="32" style="width:220px"></div></div>
      <div class="field"><span class="label">手机号</span><div class="ctl mono">${esc(me.phone || "未绑定")}</div></div>
      <div class="field"><span class="label">注册时间</span><div class="ctl mono">${esc((me.created_at || "").slice(0, 10))}</div></div>
      <div class="field"><span class="label">本月任务</span><div class="ctl mono">${me.stats?.month_task_count ?? 0} 个 · 消耗 ${me.stats?.month_credit_spent ?? 0} 积分</div></div>`,
    footer: `<button class="btn primary" data-save>保存</button>`,
    onMount(mask, close) {
      mask.querySelector("[data-save]").addEventListener("click", async () => {
        const nickname = mask.querySelector("[data-nick]").value.trim();
        if (!nickname) {
          toast("昵称不能为空");
          return;
        }
        try {
          await patch("/users/me", { nickname });
          await refreshMe();
          syncShell();
          close();
          toast("已保存");
        } catch (err) {
          toast(err.message, "err");
        }
      });
    },
  });
}

function registerRoutes() {
  register("home", async () => {
    currentModule = home;
    setView("home");
    await home.render($('[data-view="home"]'));
  });
  register("asr", async () => {
    currentModule = work;
    setView("asr");
    await work.render($('[data-view="asr"]'));
  });
  register("work", async () => {
    currentModule = work;
    setView("asr");
    await work.render($('[data-view="asr"]'));
  });
  register("translate", async (id) => {
    currentModule = translate;
    setView("translate");
    await translate.render($('[data-view="translate"]'), id);
  });
  register("media", async () => {
    currentModule = media;
    setView("media");
    await media.render($('[data-view="media"]'));
  });
  register("realtime", async () => {
    currentModule = realtime;
    setView("realtime");
    await realtime.render($('[data-view="realtime"]'));
  });
  register("feedback", async () => {
    if (!guardPrivate("feedback")) return;
    currentModule = feedback;
    setView("feedback");
    await feedback.render($('[data-view="feedback"]'));
  });
  register("tasks", async () => {
    if (!guardPrivate("tasks")) return;
    currentModule = tasks;
    setView("tasks");
    await tasks.render($('[data-view="tasks"]'));
  });
  register("editor", async (id) => {
    if (!guardPrivate("editor")) return;
    currentModule = editor;
    setView("editor");
    await editor.render(id);
  });
  register("billing", async () => {
    if (!guardPrivate("billing")) return;
    currentModule = billing;
    setView("billing");
    await billing.render($('[data-view="billing"]'));
  });

  onRoute((route) => {
    updateHeader(route);
    if (route !== "tasks") tasks.stop();
    if (route !== "editor") editor.stop();
    if (route !== "translate") translate.stop();
    if (route !== "media") media.stop();
    if (route !== "realtime") realtime.stop();
    if (route !== "billing") billing.stop();
  });
}

function setView(name) {
  $$(".view").forEach((view) => view.classList.toggle("on", view.dataset.view === name));
}

/* ---------------- 启动 ---------------- */

function bindShell() {
  $$("[data-route]").forEach((btn) =>
    btn.addEventListener("click", () => navigate(btn.dataset.route))
  );

  $("#userMenu .avatar").addEventListener("click", (event) => {
    event.stopPropagation();
    $("#userMenu").classList.toggle("open");
  });
  document.addEventListener("click", () => $("#userMenu").classList.remove("open"));
  $("#menuProfile").addEventListener("click", openProfile);
  $("#menuRedeem").addEventListener("click", () => navigate("billing"));
  $("#menuLogout").addEventListener("click", async () => {
    if (await dialogConfirm("确定退出登录？")) logout();
  });
  $("#guestLoginBtn").addEventListener("click", () => {
    pendingAuth = { action: null, route: "" };
    showAuth({ dismissible: true });
  });
  $("#authBack").addEventListener("click", () => {
    pendingAuth = { action: null, route: "" };
    hideAuth();
  });

  window.addEventListener("auth:require", (event) => {
    const detail = event.detail || {};
    pendingAuth = { action: detail.action || null, route: detail.route || "" };
    showAuth({ dismissible: true });
  });
  window.addEventListener("auth:required", () => {
    pendingAuth = { action: null, route: "" };
    showAuth({ dismissible: true });
  });
  window.addEventListener("shell:refresh", async () => {
    await refreshMe();
    syncShell();
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !$("#authGate").hidden && !$("#authBack").hidden) hideAuth();
  });

  $("#authForm").addEventListener("submit", submitAuth);
  $("#captchaImg").addEventListener("click", loadCaptcha);
  $$("[data-auth-tab]").forEach((btn) =>
    btn.addEventListener("click", () => setAuthMode(btn.dataset.authTab))
  );
  $("#authPhone").addEventListener("keydown", (event) => {
    if (event.key === "Enter") {
      event.preventDefault();
      $("#authPassword").focus();
    }
  });

  const wave = $("#authWave");
  if (wave) {
    let seed = 11;
    const random = () => {
      seed = (seed * 9301 + 49297) % 233280;
      return seed / 233280;
    };
    wave.innerHTML = Array.from({ length: 96 }, (_, i) => {
      const envelope = Math.sin((i / 96) * Math.PI);
      const height = Math.max(8, envelope * (46 + 50 * random()));
      return `<i style="height:${Math.round(height)}%"></i>`;
    }).join("");
  }
}

function dialogConfirm(message) {
  return new Promise((resolve) => {
    modal({
      title: "确认",
      body: `<div style="font-size:13px;color:var(--ink-2)">${esc(message)}</div>`,
      footer: `<button class="btn" data-no>取消</button><button class="btn primary" data-yes>确定</button>`,
      onMount(mask, close) {
        mask.querySelector("[data-no]").addEventListener("click", () => {
          close();
          resolve(false);
        });
        mask.querySelector("[data-yes]").addEventListener("click", () => {
          close();
          resolve(true);
        });
      },
    });
  });
}

async function boot() {
  bindShell();
  await loadMeta();
  // $("#authTip").innerHTML = `开发环境演示账号：<b>13800006021</b> / <b>demo1234</b>`;

  // 开发环境直接进入演示账号，便于评审与截图
  const demo = new URLSearchParams(location.search).get("demo");
  if (demo === "1" && state.meta?.env === "dev" && !session.token) {
    try {
      const data = await post("/auth/demo-login");
      saveSession(data);
      await refreshMe();
      const started = showApp();
      if (!started) await dispatch();
      return;
    } catch {
      /* 回落到登录页 */
    }
  }

  const user = cachedUser();
  if (session.token && user) {
    try {
      await refreshMe();
      const started = showApp();
      if (!started) await dispatch();
      return;
    } catch {
      clearSession();
      state.me = null;
      hideAuth();
    }
  }

  // 游客模式：先浏览工作台，使用上传/识别/任务/字幕/充值时再要求登录
  history.replaceState(null, "", "#/home");
  showApp();
}

boot();
