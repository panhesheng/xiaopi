import { get, post } from "./api.js";
import { requireLogin } from "./auth.js";
import { state, loadMeta } from "./state.js";
import { $, $$, esc, fmtDate, toast } from "./ui.js";

const local = { type: "suggestion", items: [], loading: false };
const STATUS = {
  pending: ["待处理", "amber"],
  read: ["已查看", "blue"],
  adopted: ["已采纳", "green"],
  rejected: ["未采纳", "muted"],
};

function renderForm(root) {
  const reward = Math.max(1, Number(state.meta?.feedback_reward_credits || 50));
  root.innerHTML = `
    <div class="feedback-page">
      <div>
        <h1>留言与建议</h1>
        <p class="lede">遇到问题或有好想法都可以告诉我们。被采纳的建议会赠送 ${reward} 积分。</p>
        <div class="feedback-tabs">
          <button class="${local.type === "message" ? "on" : ""}" data-feedback-type="message">留言</button>
          <button class="${local.type === "suggestion" ? "on" : ""}" data-feedback-type="suggestion">建议</button>
        </div>
        <div class="feedback-card">
          <textarea data-feedback-content maxlength="2000" placeholder="${local.type === "suggestion" ? "写下你的功能建议或改进想法…" : "写下遇到的问题、需要帮助的内容…"}"></textarea>
          <div class="feedback-form-row">
            <input type="text" data-feedback-contact maxlength="100" placeholder="联系方式（选填，邮箱/微信/手机号）">
            <button class="btn primary" data-feedback-submit>提交${local.type === "suggestion" ? "建议" : "留言"}</button>
          </div>
          <div class="feedback-tip">建议被管理员采纳后，${reward} 积分会自动发放到账户；请勿提交敏感信息。</div>
        </div>

        <div class="section-t">我的记录</div>
        <div class="feedback-list" data-feedback-list>
          <div class="loading"><span class="spin"></span>加载中</div>
        </div>
      </div>
      <aside>
        <div class="panel">
          <div class="panel-h"><h3>积分奖励</h3></div>
          <div class="panel-b" style="font-size:12.5px;color:var(--ink-2);line-height:1.9">
            <div>· 留言：问题反馈、使用求助</div>
            <div>· 建议：功能想法、体验改进</div>
            <div>· 被采纳的建议赠送 <b style="color:var(--warn)">${reward} 积分</b></div>
            <div>· 处理结果会显示在「我的记录」</div>
          </div>
        </div>
      </aside>
    </div>`;

  $$("[data-feedback-type]", root).forEach((button) => {
    button.addEventListener("click", () => {
      local.type = button.dataset.feedbackType;
      renderForm(root);
    });
  });
  $("[data-feedback-submit]", root).addEventListener("click", () => submit(root));
  loadMine(root);
}

async function loadMine(root) {
  const box = $("[data-feedback-list]", root);
  try {
    const data = await get("/feedback/mine");
    local.items = data.items || [];
    if (!local.items.length) {
      box.innerHTML = `<div class="empty" style="padding:26px 0">还没有提交过留言或建议</div>`;
      return;
    }
    box.innerHTML = local.items
      .map((item) => {
        const [label, tone] = STATUS[item.status] || [item.status, "muted"];
        return `
          <div class="feedback-item">
            <div class="feedback-item-head">
              <span class="pill ${tone}"><i></i>${esc(label)}</span>
              <span class="feedback-kind">${item.type === "suggestion" ? "建议" : "留言"}</span>
              <span class="feedback-time mono">${fmtDate(item.created_at)}</span>
            </div>
            <div class="feedback-content">${esc(item.content)}</div>
            ${item.admin_note ? `<div class="feedback-note">管理员回复：${esc(item.admin_note)}</div>` : ""}
            ${item.awarded_credits ? `<div class="feedback-award">已奖励 ${item.awarded_credits} 积分</div>` : ""}
          </div>`;
      })
      .join("");
  } catch (err) {
    box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`;
  }
}

async function submit(root) {
  if (!requireLogin()) return;
  const content = $("[data-feedback-content]", root).value.trim();
  const contact = $("[data-feedback-contact]", root).value.trim();
  if (content.length < 2) {
    toast("请至少输入 2 个字");
    return;
  }
  const button = $("[data-feedback-submit]", root);
  button.disabled = true;
  button.textContent = "提交中…";
  try {
    await post("/feedback", { type: local.type, content, contact });
    toast("已提交，感谢你的反馈");
    renderForm(root);
  } catch (err) {
    toast(err.message, "err");
    button.disabled = false;
    button.textContent = `提交${local.type === "suggestion" ? "建议" : "留言"}`;
  }
}

export async function render(container) {
  if (!requireLogin()) return;
  await loadMeta();
  local.type = "suggestion";
  renderForm(container);
}
