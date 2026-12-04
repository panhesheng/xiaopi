export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

export function esc(value) {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

export function pad(n, width = 2) {
  return String(Math.floor(n)).padStart(width, "0");
}

export function fmtClock(ms) {
  ms = Math.max(0, Number(ms) || 0);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const millis = Math.floor(ms % 1000);
  return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(millis, 3)}`;
}

export function fmtShort(ms) {
  ms = Math.max(0, Number(ms) || 0);
  const h = Math.floor(ms / 3600000);
  const m = Math.floor((ms % 3600000) / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  return h > 0 ? `${pad(h)}:${pad(m)}:${pad(s)}` : `${pad(m)}:${pad(s)}`;
}

export function fmtPlayer(ms) {
  ms = Math.max(0, Number(ms) || 0);
  const m = Math.floor(ms / 60000);
  const s = Math.floor((ms % 60000) / 1000);
  const millis = Math.floor(ms % 1000);
  return `${pad(m)}:${pad(s)}.${pad(millis, 3)}`;
}

export function parseTime(input) {
  if (typeof input === "number") return Math.max(0, Math.round(input));
  const text = String(input || "").trim().replace(",", ".");
  if (!text) return null;
  const parts = text.split(":").map((p) => p.trim());
  if (parts.some((p) => p === "" || Number.isNaN(Number(p)))) return null;
  let h = 0;
  let m = 0;
  let s = 0;
  if (parts.length === 3) [h, m, s] = parts.map(Number);
  else if (parts.length === 2) [m, s] = parts.map(Number);
  else if (parts.length === 1) s = Number(parts[0]);
  else return null;
  return Math.max(0, Math.round((h * 3600 + m * 60 + s) * 1000));
}

export function fmtBytes(bytes) {
  if (!bytes) return "—";
  const units = ["B", "KB", "MB", "GB"];
  let value = bytes;
  let index = 0;
  while (value >= 1024 && index < units.length - 1) {
    value /= 1024;
    index += 1;
  }
  return `${value.toFixed(index === 0 ? 0 : 1)} ${units[index]}`;
}

export function fmtDate(iso, withTime = true) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const now = new Date();
  const sameDay = date.toDateString() === now.toDateString();
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  const hm = `${pad(date.getHours())}:${pad(date.getMinutes())}`;
  if (sameDay) return withTime ? `今天 ${hm}` : "今天";
  if (date.toDateString() === yesterday.toDateString()) return withTime ? `昨天 ${hm}` : "昨天";
  const md = `${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${md} ${hm}` : md;
}

export function fmtFullDate(iso, withTime = true) {
  if (!iso) return "—";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "—";
  const day = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
  return withTime ? `${day} ${pad(date.getHours())}:${pad(date.getMinutes())}` : day;
}

export function nowClock() {
  const d = new Date();
  return `${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export const STATUS = {
  queued: ["排队中", "blue"],
  submitting: ["提交中", "blue"],
  running: ["识别中", "blue"],
  parsing: ["解析中", "amber"],
  succeeded: ["已完成", "green"],
  failed: ["失败", "red"],
  timeout: ["超时", "red"],
  canceled: ["已取消", ""],
  partial_failed: ["部分失败", "amber"],
};

export function statusPill(status, customLabel) {
  const [label, tone] = STATUS[status] || [status, ""];
  return `<span class="pill ${tone}"><i></i>${esc(customLabel || label)}</span>`;
}

let toastTimer = null;
export function toast(message, tone = "") {
  let el = $("#toast");
  if (!el) {
    el = document.createElement("div");
    el.id = "toast";
    el.className = "toast";
    document.body.appendChild(el);
  }
  el.textContent = message;
  el.style.borderLeft = tone === "err" ? "3px solid #E0462C" : "";
  el.classList.add("show");
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove("show"), 2200);
}

export function modal({ title, body, footer = "", width = "", onMount }) {
  const mask = document.createElement("div");
  mask.className = "modal-mask open";
  mask.innerHTML = `
    <div class="modal" style="${width ? `width:${width}px` : ""}">
      <div class="modal-head"><h3>${esc(title)}</h3><button class="x" data-close>×</button></div>
      <div class="modal-body">${body}</div>
      ${footer ? `<div class="modal-foot">${footer}</div>` : ""}
    </div>`;
  document.body.appendChild(mask);
  const close = () => mask.remove();
  mask.querySelectorAll("[data-close]").forEach((btn) => btn.addEventListener("click", close));
  mask.addEventListener("click", (event) => {
    if (event.target === mask) close();
  });
  const onKey = (event) => {
    if (event.key === "Escape") {
      close();
      document.removeEventListener("keydown", onKey);
    }
  };
  document.addEventListener("keydown", onKey);
  if (onMount) onMount(mask, close);
  return { root: mask, close };
}

export function confirmDialog(message, { title = "确认操作", okText = "确认", danger = false } = {}) {
  return new Promise((resolve) => {
    const { close } = modal({
      title,
      body: `<div style="font-size:13px;color:var(--ink-2);line-height:1.8">${esc(message)}</div>`,
      footer: `<button class="btn" data-cancel>取消</button><button class="btn ${danger ? "primary" : "primary"}" data-ok>${esc(okText)}</button>`,
      onMount(root, closeFn) {
        root.querySelector("[data-cancel]").addEventListener("click", () => {
          closeFn();
          resolve(false);
        });
        root.querySelector("[data-ok]").addEventListener("click", () => {
          closeFn();
          resolve(true);
        });
      },
    });
    void close;
  });
}

export function debounce(fn, wait = 400) {
  let timer = null;
  const wrapped = (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), wait);
  };
  wrapped.cancel = () => clearTimeout(timer);
  wrapped.flush = (...args) => {
    clearTimeout(timer);
    fn(...args);
  };
  return wrapped;
}

export function charCount(text) {
  if (!text) return 0;
  const cleaned = String(text).replace(/\s+/g, " ").trim();
  const cjk = (cleaned.match(/[\u3400-\u9fff\u3040-\u30ff\uac00-\ud7af]/g) || []).length;
  const latin = (cleaned.match(/[A-Za-z0-9][A-Za-z0-9'’\-]*/g) || []).length;
  const punct = (cleaned.match(/[，。！？；：、（）「」『』“”‘’]/g) || []).length;
  return cjk + punct + latin;
}

export function copyText(text) {
  if (navigator.clipboard?.writeText) {
    return navigator.clipboard.writeText(text).then(() => toast("已复制"));
  }
  const area = document.createElement("textarea");
  area.value = text;
  document.body.appendChild(area);
  area.select();
  document.execCommand("copy");
  area.remove();
  toast("已复制");
  return Promise.resolve();
}

export function download(url, filename) {
  const a = document.createElement("a");
  a.href = url;
  if (filename) a.download = filename;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
}

export function emptyState(title, hint = "") {
  return `<div class="empty"><b>${esc(title)}</b>${hint ? esc(hint) : ""}</div>`;
}
