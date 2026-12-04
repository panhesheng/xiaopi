import { del, get, post, uuid } from "./api.js";
import { languageLabel, refreshMe } from "./state.js";
import {
  $,
  $$,
  esc,
  fmtDate,
  fmtShort,
  statusPill,
  toast,
  confirmDialog,
  debounce,
  modal,
  emptyState,
} from "./ui.js";
import { navigate } from "./router.js";

const local = {
  filter: "all",
  q: "",
  page: 1,
  pageSize: 15,
  items: [],
  total: 0,
  timer: null,
  loading: false,
};

const FILTERS = [
  ["all", "全部"],
  ["active", "进行中"],
  ["done", "已完成"],
  ["failed", "失败"],
];

const MEDIA_TOOLS = {
  audio_convert: "音频转换",
  video_convert: "视频转换",
  video_to_audio: "视频转音频",
  av_merge: "音视频合并",
  video_compress: "视频压缩",
};
const QUALITY_LABELS = { efficient: "高效压缩", fast: "快速压缩", light: "轻度压缩" };

function taskSubline(task) {
  if (task.tool_code === "translate") {
    const langs = (task.params?.targets || []).map(languageLabel).join(" / ");
    return `字幕翻译${langs ? " · " + langs : ""}`;
  }
  if (MEDIA_TOOLS[task.tool_code]) {
    const pieces = [MEDIA_TOOLS[task.tool_code]];
    if (task.tool_code === "video_compress") {
      pieces.push(QUALITY_LABELS[task.params?.quality] || "视频压缩");
    } else {
      const target = String(task.params?.target_format || "").toUpperCase();
      if (target) pieces.push(`输出 ${target}`);
    }
    return pieces.join(" · ");
  }
  const bits = [];
  if (task.params?.diarization) bits.push("说话人分离");
  bits.push(task.params?.timestamp === "word" ? "字级时间戳" : "句级时间戳");
  if (task.params?.translate && task.params?.targets?.length) {
    bits.push("已翻译" + task.params.targets.map(languageLabel).join("/"));
  }
  return bits.join(" · ");
}

function elapsedText(task) {
  if (!task.started_at) return "—";
  const started = new Date(task.started_at).getTime();
  const end = task.finished_at ? new Date(task.finished_at).getTime() : Date.now();
  return fmtShort(Math.max(0, end - started));
}

function progressCell(task) {
  if (task.status === "succeeded" || task.status === "partial_failed") {
    return `<span class="hint">${task.segment_count ? task.segment_count + " 段" : "已完成"}</span>`;
  }
  if (task.status === "failed" || task.status === "timeout" || task.status === "canceled") {
    return `<span class="hint">${esc(task.error_message || task.status_label)}</span>`;
  }
  const pct = Math.max(2, Math.min(100, task.progress || 0));
  const total = Math.max(1, task.estimated_seconds || 0);
  return `
    <div class="progressbar"><i style="width:${pct}%"></i></div>
    <div class="hint mono" style="margin-top:4px">已用 ${elapsedText(task)} / 预估 ${fmtShort(total * 1000)}</div>`;
}

function actions(task) {
  const buttons = [];
  if (task.subtitle_id) {
    buttons.push(`<button class="btn sm" data-open="${esc(task.task_id)}">${task.tool_code === "translate" ? "查看字幕" : "编辑"}</button>`);
    if (task.tool_code !== "translate") {
      buttons.push(`<button class="btn sm" data-translate="${esc(task.subtitle_id)}">翻译字幕</button>`);
    }
  }
  if (task.output_asset_id) {
    buttons.push(`<button class="btn sm" data-download="${esc(task.output_asset_id)}">下载结果</button>`);
  }
  if (task.status === "queued" || task.status === "submitting") {
    buttons.push(`<button class="btn sm" data-cancel="${esc(task.task_id)}">取消</button>`);
  }
  if (["failed", "timeout", "canceled"].includes(task.status) && task.tool_code === "asr") {
    buttons.push(`<button class="btn sm" data-retry="${esc(task.task_id)}">重试</button>`);
  }
  if (["succeeded", "failed", "timeout", "canceled", "partial_failed"].includes(task.status)) {
    buttons.push(`<button class="btn sm" data-delete="${esc(task.task_id)}">删除</button>`);
  }
  buttons.push(`<button class="btn sm" data-detail="${esc(task.task_id)}">详情</button>`);
  return `<div class="actions">${buttons.join("")}</div>`;
}

function renderRows(root) {
  const body = $("[data-rows]", root);
  if (local.loading) {
    body.innerHTML = `<tr><td colspan="7"><div class="loading"><span class="spin"></span>加载中</div></td></tr>`;
    return;
  }
  if (!local.items.length) {
    body.innerHTML = `<tr><td colspan="7">${emptyState("没有符合条件的任务", "换个筛选条件，或先新建一个转写任务")}</td></tr>`;
  } else {
    body.innerHTML = local.items
      .map(
        (task) => `
      <tr>
        <td style="max-width:320px"><b style="font-weight:600">${esc(task.name || "未命名任务")}</b><div class="sub">${esc(taskSubline(task))}</div></td>
        <td>${statusPill(task.status, task.status_label)}</td>
        <td style="width:190px">${progressCell(task)}</td>
        <td class="num">${task.duration_ms ? fmtShort(task.duration_ms) : "—"}</td>
        <td class="num">${task.credit_actual || task.credit_estimated || 0}</td>
        <td class="num">${fmtDate(task.created_at)}</td>
        <td>${actions(task)}</td>
      </tr>`
      )
      .join("");
  }

  const pager = $("[data-pager]", root);
  const pages = Math.max(1, Math.ceil(local.total / local.pageSize));
  pager.innerHTML = `
    <span>共 ${local.total} 个任务 · 第 ${local.page} / ${pages} 页</span>
    <span style="margin-left:auto;display:flex;gap:8px">
      <button data-prev ${local.page <= 1 ? "disabled" : ""}>上一页</button>
      <button data-next ${local.page >= pages ? "disabled" : ""}>下一页</button>
    </span>`;
  $("[data-prev]", pager)?.addEventListener("click", () => {
    if (local.page > 1) {
      local.page -= 1;
      load(root);
    }
  });
  $("[data-next]", pager)?.addEventListener("click", () => {
    if (local.page < pages) {
      local.page += 1;
      load(root);
    }
  });

  $$("[data-open]", body).forEach((btn) =>
    btn.addEventListener("click", () => {
      const task = local.items.find((t) => t.task_id === btn.dataset.open);
      if (task?.subtitle_id) navigate("editor", task.subtitle_id);
    })
  );
  $$("[data-translate]", body).forEach((btn) =>
    btn.addEventListener("click", () => navigate("translate", btn.dataset.translate))
  );
  $$("[data-download]", body).forEach((btn) =>
    btn.addEventListener("click", async () => {
      try {
        const data = await get(`/files/${btn.dataset.download}/play-url`);
        window.open(data.url, "_blank", "noopener");
      } catch (err) {
        toast(err.message, "err");
      }
    })
  );
  $$("[data-detail]", body).forEach((btn) =>
    btn.addEventListener("click", () => showDetail(btn.dataset.detail))
  );
  $$("[data-cancel]", body).forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!(await confirmDialog("取消后预扣积分会全额退回，确定取消该任务？"))) return;
      try {
        await post(`/asr/tasks/${btn.dataset.cancel}/cancel`);
        toast("任务已取消，积分已退回");
        await refreshMe();
        load(root);
      } catch (err) {
        toast(err.message, "err");
      }
    })
  );
  $$("[data-retry]", body).forEach((btn) =>
    btn.addEventListener("click", async () => {
      try {
        const created = await post(`/asr/tasks/${btn.dataset.retry}/retry`, {
          client_request_id: uuid(),
        });
        toast(`已重新提交，预扣 ${created.estimated_credit_cost} 积分`);
        await refreshMe();
        local.page = 1;
        load(root);
      } catch (err) {
        toast(err.message, "err");
      }
    })
  );
  $$("[data-delete]", body).forEach((btn) =>
    btn.addEventListener("click", async () => {
      if (!(await confirmDialog("删除后任务记录将从列表移除，字幕文件会保留。", { okText: "删除", danger: true }))) return;
      try {
        await del(`/asr/tasks/${btn.dataset.delete}`);
        toast("已删除");
        load(root);
      } catch (err) {
        toast(err.message, "err");
      }
    })
  );
}

async function showDetail(taskId) {
  try {
    const task = await get(`/asr/tasks/${taskId}`);
    const params = JSON.stringify(task.params || {}, null, 2);
    const timeline = (task.timeline || [])
      .map(
        (item) =>
          `<div class="kv"><span>${esc(item.label)}</span><span class="mono">${fmtDate(item.at)}</span></div>`
      )
      .join("");
    modal({
      title: "任务详情",
      width: 560,
      body: `
        <div class="kv"><span>任务 ID</span><span class="mono">${esc(task.task_id)}</span></div>
        <div class="kv"><span>状态</span><span>${statusPill(task.status, task.status_label)}</span></div>
        <div class="kv"><span>模型</span><span class="mono">${esc(task.model || "—")}</span></div>
        <div class="kv"><span>时长</span><span class="mono">${task.duration_ms ? fmtShort(task.duration_ms) : "—"}</span></div>
        <div class="kv"><span>消耗积分</span><span class="mono">${task.credit_actual || task.credit_estimated || 0}</span></div>
        ${task.error_message ? `<div class="alert err" style="margin-top:10px">${esc(task.error_code)} · ${esc(task.error_message)}</div>` : ""}
        <div style="margin-top:14px;font-size:12px;color:var(--ink-3)">时间线</div>
        ${timeline || '<div class="hint">暂无</div>'}
        <div style="margin-top:14px;font-size:12px;color:var(--ink-3)">参数快照</div>
        <pre class="audit-diff">${esc(params)}</pre>`,
      footer: task.subtitle_id
        ? `<button class="btn primary" data-go-editor>打开字幕</button>`
        : "",
      onMount(mask, close) {
        mask.querySelector("[data-go-editor]")?.addEventListener("click", () => {
          close();
          navigate("editor", task.subtitle_id);
        });
      },
    });
  } catch (err) {
    toast(err.message, "err");
  }
}

async function load(root) {
  if (!root.isConnected) return;
  local.loading = true;
  renderRows(root);
  try {
    const data = await get("/asr/tasks", {
      status: local.filter,
      q: local.q,
      page: local.page,
      page_size: local.pageSize,
    });
    local.items = data.items;
    local.total = data.total;
  } catch (err) {
    local.items = [];
    toast(err.message, "err");
  } finally {
    local.loading = false;
  }
  if (!root.isConnected) return;
  renderRows(root);

  const active = local.items.some((task) =>
    ["queued", "submitting", "running", "parsing"].includes(task.status)
  );
  clearInterval(local.timer);
  if (active) local.timer = setInterval(() => load(root), 3000);
}

export async function render(container) {
  clearInterval(local.timer);
  local.filter = "all";
  local.q = "";
  local.page = 1;

  container.innerHTML = `
    <div class="filterbar">
      <div class="segctl" data-filters>
        ${FILTERS.map(
          ([key, label], index) => `<button class="${index === 0 ? "on" : ""}" data-filter="${key}">${label}</button>`
        ).join("")}
      </div>
      <input class="search" type="text" placeholder="搜索文件名" data-search>
    </div>
    <div class="table-wrap" style="margin:22px 26px">
      <table class="tbl">
        <thead><tr><th>任务</th><th>状态</th><th>进度</th><th>时长</th><th>消耗</th><th>创建时间</th><th></th></tr></thead>
        <tbody data-rows></tbody>
      </table>
    </div>
    <div class="pager" data-pager></div>
    <div class="toolbar-tip">失败任务已自动退回积分。所有时长按音频实际长度计算，向上取整到分钟。</div>`;

  $$("[data-filter]", container).forEach((btn) => {
    btn.addEventListener("click", () => {
      local.filter = btn.dataset.filter;
      local.page = 1;
      $$("[data-filter]", container).forEach((x) => x.classList.toggle("on", x === btn));
      load(container);
    });
  });

  const search = $("[data-search]", container);
  search.addEventListener(
    "input",
    debounce(() => {
      local.q = search.value.trim();
      local.page = 1;
      load(container);
    }, 350)
  );

  await load(container);
}

export function stop() {
  clearInterval(local.timer);
}
