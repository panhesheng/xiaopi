import { get } from "./api.js";
import { isGuest } from "./auth.js";
import { $, $$, esc, fmtDate, fmtShort, statusPill, toast } from "./ui.js";
import { navigate } from "./router.js";

/** 工作台工具注册表：新增工具只需追加一项并注册对应路由。 */
export const TOOLS = [
  {
    key: "asr",
    icon: "转",
    title: "音视频转字幕",
    desc: "上传音频，自动生成带时间轴的可编辑字幕",
    badge: "音频",
    route: "asr",
  },
  {
    key: "translate",
    icon: "译",
    title: "字幕文件翻译",
    desc: "上传 SRT / VTT / ASS / TXT，翻译已有字幕",
    badge: "字幕",
    route: "translate",
  },
  {
    key: "realtime",
    icon: "声",
    title: "实时语音翻译",
    desc: "对话模式 / 会议纪要，自动识别并逐段翻译",
    badge: "实时",
    route: "realtime",
  },
  {
    key: "media",
    icon: "媒",
    title: "媒体工具箱",
    desc: "音频/视频转换、视频转音频、音视频合并、视频压缩",
    badge: "5 项",
    route: "media",
  },
];

export async function render(container) {
  container.innerHTML = `
    <div class="home">
      <div class="home-head">
        <h1>工作台</h1>
        <p class="lede">选择要使用的工具，按需选择。</p>
      </div>
      <div class="tool-grid">
        ${TOOLS.map(
          (tool) => `
          <div class="tool-card ${tool.disabled ? "disabled" : ""}" data-tool="${esc(tool.key)}">
            <div class="tool-icon tool-${esc(tool.key)}">${esc(tool.icon)}</div>
            <div class="tool-body">
              <div class="tool-head">
                <h3>${esc(tool.title)}</h3>
                <span class="pill ${tool.disabled ? "amber" : "blue"}"><i></i>${esc(tool.badge)}</span>
              </div>
              <p>${esc(tool.desc)}</p>
            </div>
            <span class="tool-arrow">›</span>
          </div>`
        ).join("")}
      </div>

      <div class="section-t">最近任务</div>
      <div class="panel home-recent">
        <div class="panel-b" data-recent>
          <div class="loading">加载中…</div>
        </div>
      </div>
      <div class="home-note">识别完成后可在「我的任务」中选择是否翻译字幕；不需要翻译也可以直接导出。</div>
    </div>`;

  $$("[data-tool]", container).forEach((card) => {
    card.addEventListener("click", () => {
      const tool = TOOLS.find((item) => item.key === card.dataset.tool);
      if (!tool) return;
      if (tool.disabled) {
        toast("实时语音翻译即将上线");
        return;
      }
      navigate(tool.route);
    });
  });

  await renderRecent(container);
}

async function renderRecent(container) {
  const box = $("[data-recent]", container);
  if (isGuest()) {
    box.innerHTML = `
      <div class="guest-cta">
        <div class="guest-hint">登录后可查看历史任务、同步积分与继续校对字幕。</div>
        <button class="btn primary sm" data-login>登录 / 注册</button>
      </div>`;
    $("[data-login]", box).addEventListener("click", () =>
      window.dispatchEvent(new CustomEvent("auth:require", { detail: {} }))
    );
    return;
  }
  try {
    const data = await get("/asr/tasks", { page_size: 5, tool: "asr" });
    if (!data.items.length) {
      box.innerHTML = `<div class="empty" style="padding:28px 0">还没有任务，从上方「音视频转字幕」开始</div>`;
      return;
    }
    box.innerHTML = `
      <div class="home-task-list">
        ${data.items
          .map(
            (task) => `
          <div class="home-task" data-task="${esc(task.task_id)}">
            <div class="grow">
              <div class="nm">${esc(task.name || "未命名任务")}</div>
              <div class="mt">${fmtDate(task.created_at)} · ${task.duration_ms ? fmtShort(task.duration_ms) : "—"} · ${
                task.credit_actual || task.credit_estimated || 0
              } 积分</div>
            </div>
            ${statusPill(task.status)}
            ${task.subtitle_id ? `<button class="btn sm" data-edit="${esc(task.subtitle_id)}">编辑</button>` : ""}
          </div>`
          )
          .join("")}
      </div>
      <div class="home-all" data-all>全部任务 ›</div>`;
    $$("[data-task]", box).forEach((row) =>
      row.addEventListener("click", (event) => {
        if (event.target.closest("[data-edit]")) return;
        navigate("tasks");
      })
    );
    $$("[data-edit]", box).forEach((btn) =>
      btn.addEventListener("click", (event) => {
        event.stopPropagation();
        navigate("editor", btn.dataset.edit);
      })
    );
    $("[data-all]", box).addEventListener("click", () => navigate("tasks"));
  } catch (err) {
    box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`;
  }
}
