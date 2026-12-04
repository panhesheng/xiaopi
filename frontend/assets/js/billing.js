import { get, post } from "./api.js";
import { state, pricingItems, refreshMe, languageLabel, loadMeta } from "./state.js";
import { $, $$, esc, fmtDate, modal, toast, debounce, emptyState } from "./ui.js";

const local = { page: 1, pageSize: 15, type: "", total: 0, items: [], bindTimer: null };

function qrBlock(url, title, tip, adminId = "") {
  return `
    <div class="guide-card">
      <div class="guide-qr">
        ${url ? `<img src="${esc(url)}" alt="${esc(title)}">` : `<span class="empty">管理员暂未配置</span>`}
      </div>
      <div class="guide-copy">
        <h4>${esc(title)}</h4>
        <p>${esc(tip)}</p>
        ${adminId ? `<div class="wechat-id">微信号：${esc(adminId)}</div>` : ""}
      </div>
    </div>`;
}

function renderRechargeGuide(root) {
  const info = state.meta?.recharge || {};
  const box = $("[data-recharge-guide]", root);
  if (!box) return;
  box.innerHTML = `
    <div class="guide-banner">
      <b>PC 端暂未开通在线支付</b>
      <span>推荐扫码进入微信小程序充值；已登录小程序的账号可绑定本页账号，积分共用。</span>
    </div>
    <div class="guide-grid">
      ${qrBlock(
        info.miniapp_qr_url,
        "微信扫码进入小程序充值",
        info.miniapp_tip || "微信扫码进入小皮小程序，登录后选择套餐完成充值。"
      )}
      ${qrBlock(
        info.admin_wechat_qr_url,
        "添加管理员微信转账",
        info.admin_tip || "扫码添加管理员微信，转账后向管理员获取兑换码，在下方兑换积分。",
        info.admin_wechat_id || ""
      )}
    </div>
    <div class="bind-code-panel">
      <div class="bind-code-copy">
        <b>小程序账号绑定 PC 账号</b>
        点击生成 10 分钟有效绑定码，在小程序「我的 → 绑定 PC 账号」输入，即可合并积分与任务。
      </div>
      <div>
        <div class="bind-code-box" data-bind-result>
          <button class="btn primary sm" data-bind-code>生成绑定码</button>
        </div>
      </div>
    </div>`;
  $("[data-bind-code]", box).addEventListener("click", () => generateBindCode(root, $("[data-bind-code]", box)));
}

async function generateBindCode(root, button) {
  button.disabled = true;
  button.textContent = "生成中…";
  try {
    const data = await post("/auth/bind-code");
    const box = $("[data-bind-result]", root);
    let left = Number(data.expires_in) || 600;
    box.innerHTML = `
      <div>
        <div class="bind-code-value" data-bind-value>${esc(data.code)}</div>
        <div class="bind-countdown" data-bind-countdown>10:00 内有效</div>
      </div>
      <button class="btn sm" data-copy-code>复制</button>`;
    $("[data-copy-code]", box).addEventListener("click", async () => {
      try {
        await navigator.clipboard.writeText(data.code);
        toast("绑定码已复制");
      } catch {
        toast(`绑定码：${data.code}`);
      }
    });
    clearInterval(local.bindTimer);
    local.bindTimer = setInterval(() => {
      left -= 1;
      const countdown = $("[data-bind-countdown]", box);
      if (!countdown) {
        clearInterval(local.bindTimer);
        return;
      }
      if (left <= 0) {
        clearInterval(local.bindTimer);
        countdown.textContent = "已过期，请重新生成";
        return;
      }
      countdown.textContent = `${String(Math.floor(left / 60)).padStart(2, "0")}:${String(left % 60).padStart(2, "0")} 内有效`;
    }, 1000);
  } catch (err) {
    button.disabled = false;
    button.textContent = "生成绑定码";
    toast(err.message, "err");
  }
}

function renderCards(root) {
  const bal = state.me?.balance || { total: 0, gift: 0, paid: 0 };
  $("[data-bal-total]", root).textContent = bal.total;
  $("[data-bal-gift]", root).textContent = bal.gift;
  $("[data-bal-paid]", root).textContent = bal.paid;
  $("[data-bal-frozen]", root).innerHTML =
    bal.frozen > 0 ? `<div class="orders-note">冻结中 ${bal.frozen} 积分（进行中的任务）</div>` : "";
}

async function renderPackages(root) {
  const box = $("[data-packages]", root);
  try {
    const data = await get("/credits/packages");
    const payment = data.payment_enabled;
    state.meta.payment_enabled = payment;
    const packages = (data.items || []).filter((pkg) => pkg.enabled !== false);
    box.innerHTML = packages.length
      ? packages
          .map(
            (pkg) => `
        <div class="pkg-card" data-pkg="${esc(pkg.id)}">
          <div class="amt">¥ ${Number(pkg.price.toFixed(2))}</div>
          <div class="cr">${pkg.credits} 积分${pkg.bonus_credits ? ` · 赠 ${pkg.bonus_credits}` : ""}</div>
          ${pkg.badge ? `<div class="bonus">${esc(pkg.badge)}</div>` : ""}
          <button class="buy" ${payment ? "" : "disabled"} data-buy="${esc(pkg.id)}">${payment ? "购买" : "暂未开通"}</button>
        </div>`
          )
          .join("")
      : emptyState("暂无充值套餐", "请联系管理员配置");
    $$("[data-buy]", box).forEach((btn) => {
      btn.addEventListener("click", async () => {
        if (!payment) {
          toast("在线支付尚未开通，请使用兑换码充值");
          return;
        }
        try {
          const order = await post("/orders", { package_id: btn.dataset.buy });
          toast(`订单 ${order.order_no} 已创建，支付通道接入后即可支付`);
        } catch (err) {
          if (err.code === 6001) toast("在线支付尚未开通，请使用兑换码充值");
          else toast(err.message, "err");
        }
      });
    });
  } catch (err) {
    box.innerHTML = `<div class="alert err">${esc(err.message)}</div>`;
  }
}

async function loadTransactions(root) {
  const body = $("[data-tx-rows]", root);
  body.innerHTML = `<tr><td colspan="6"><div class="loading"><span class="spin"></span>加载中</div></td></tr>`;
  try {
    const data = await get("/credits/transactions", {
      page: local.page,
      page_size: local.pageSize,
      type: local.type,
    });
    local.items = data.items;
    local.total = data.total;
    body.innerHTML = data.items.length
      ? data.items
          .map(
            (tx) => `
        <tr>
          <td class="num">${fmtDate(tx.created_at)}</td>
          <td>${esc(tx.type_label)}</td>
          <td>${esc(tx.remark || "—")}</td>
          <td class="num" style="text-align:right">${tx.gift_amount > 0 ? "+" : ""}${tx.gift_amount || 0}</td>
          <td class="num" style="text-align:right">${tx.paid_amount > 0 ? "+" : ""}${tx.paid_amount || 0}</td>
          <td class="num" style="text-align:right">${tx.balance_after}</td>
        </tr>`
          )
          .join("")
      : `<tr><td colspan="6">${emptyState("暂无积分流水")}</td></tr>`;
    const pages = Math.max(1, Math.ceil(local.total / local.pageSize));
    $("[data-tx-pager]", root).innerHTML = `
      <span>共 ${local.total} 条 · 第 ${local.page} / ${pages} 页</span>
      <span style="margin-left:auto;display:flex;gap:8px">
        <button data-prev ${local.page <= 1 ? "disabled" : ""}>上一页</button>
        <button data-next ${local.page >= pages ? "disabled" : ""}>下一页</button>
      </span>`;
    $("[data-prev]", root)?.addEventListener("click", () => {
      if (local.page > 1) {
        local.page -= 1;
        loadTransactions(root);
      }
    });
    $("[data-next]", root)?.addEventListener("click", () => {
      if (local.page < pages) {
        local.page += 1;
        loadTransactions(root);
      }
    });
  } catch (err) {
    body.innerHTML = `<tr><td colspan="6"><div class="alert err">${esc(err.message)}</div></td></tr>`;
  }
}

function renderPricing(root) {
  const box = $("[data-pricing]", root);
  const asr = pricingItems("asr");
  const translate = pricingItems("translate").find((item) => item.item_code === "batch");
  const rows = [];
  const base = asr.find((item) => item.item_code === "base");
  if (base) rows.push(["基础识别", `${base.unit_price} 积分 / ${base.unit_label}`]);
  for (const item of asr.filter((x) => x.item_code !== "base")) {
    rows.push([item.item_name, `+${item.unit_price} / ${item.unit_label}`]);
  }
  if (translate) rows.push(["翻译", `${translate.unit_price} 积分 / ${translate.unit_label}`]);
  rows.push(["最低扣费", "1 积分 / 任务"]);
  box.innerHTML =
    rows
      .map(
        ([label, value], index) =>
          `<div style="display:flex;justify-content:space-between;${index === rows.length - 1 ? "padding-top:8px;border-top:1px solid var(--line);margin-top:8px" : ""}"><span>${esc(
            label
          )}</span><span class="mono">${esc(value)}</span></div>`
      )
      .join("") +
    `<p class="note" style="margin-top:12px;color:var(--ink-3)">赠送积分与充值积分使用效果相同，消耗时优先扣除赠送积分。</p>`;
}

function openRedeem() {
  modal({
    title: "兑换码充值",
    body: `<div class="field" style="padding-top:0"><span class="label">兑换码</span><div class="ctl"><input type="text" data-code placeholder="例如 A7K2-9FQ1" style="width:240px;text-transform:uppercase"></div></div>
      <div class="hint">兑换码由管理员生成，兑换后积分进入充值桶，可在流水里查看。</div>`,
    footer: `<button class="btn primary" data-redeem>兑换</button>`,
    onMount(mask, close) {
      const input = mask.querySelector("[data-code]");
      input.focus();
      const submit = async () => {
        const code = input.value.trim();
        if (!code) {
          toast("请输入兑换码");
          return;
        }
        try {
          const data = await post("/credits/redeem", { code });
          close();
          await refreshMe();
          window.dispatchEvent(new Event("shell:refresh"));
          toast(`兑换成功，+${data.credits} 积分`);
          const root = document.querySelector('[data-view="billing"]');
          if (root?.isConnected) {
            renderCards(root);
            await loadTransactions(root);
          }
        } catch (err) {
          toast(err.message, "err");
        }
      };
      mask.querySelector("[data-redeem]").addEventListener("click", submit);
      input.addEventListener("keydown", (event) => {
        if (event.key === "Enter") submit();
      });
    },
  });
}

export async function render(container) {
  local.page = 1;
  local.type = "";
  clearInterval(local.bindTimer);
  await loadMeta();
  const bal = state.me?.balance || { total: 0, gift: 0, paid: 0 };
  container.innerHTML = `
    <div class="billing">
      <div>
        <div class="bal-cards">
          <div class="bal accent">
            <div class="k">总余额</div>
            <div class="v"><span data-bal-total>${bal.total}</span><span class="u">积分</span></div>
          </div>
          <div class="bal">
            <div class="k">赠送积分</div>
            <div class="v"><span data-bal-gift>${bal.gift}</span><span class="u">积分</span></div>
          </div>
          <div class="bal">
            <div class="k">充值积分</div>
            <div class="v"><span data-bal-paid>${bal.paid}</span><span class="u">积分</span></div>
          </div>
        </div>
        <div data-bal-frozen></div>

        <div data-recharge-guide></div>

        <div class="section-t" style="margin-top:20px">充值套餐</div>
        <div class="pkg" data-packages></div>

        <div class="panel" style="margin-top:16px">
          <div class="panel-b" style="display:flex;gap:10px;align-items:center;font-size:12.5px;color:var(--ink-2)">
            <span>已获得兑换码？在下方输入兑换；也可以扫描上方管理员微信二维码转账后获取兑换码。</span>
            <span style="margin-left:auto;display:flex;gap:8px">
              <input type="text" placeholder="输入兑换码" data-redeem-input style="width:180px">
              <button class="btn sm" data-redeem-btn>兑换</button>
            </span>
          </div>
        </div>

        <div class="section-t">积分流水</div>
        <div class="tx-filter">
          <select data-tx-type>
            <option value="">全部类型</option>
            <option value="pre_deduct">任务预扣</option>
            <option value="settle">任务结算</option>
            <option value="refund">退款</option>
            <option value="recharge">充值</option>
            <option value="redeem">兑换码</option>
            <option value="register_bonus">注册赠送</option>
            <option value="feedback_bonus">建议奖励</option>
            <option value="admin_adjust">管理员调整</option>
          </select>
        </div>
        <div class="table-wrap" style="margin:0">
          <table class="tbl">
            <thead><tr><th>时间</th><th>类型</th><th>说明</th><th style="text-align:right">赠送</th><th style="text-align:right">充值</th><th style="text-align:right">余额</th></tr></thead>
            <tbody data-tx-rows></tbody>
          </table>
        </div>
        <div class="pager" data-tx-pager></div>
      </div>

      <aside>
        <div class="panel">
          <div class="panel-h"><h3>计费说明</h3></div>
          <div class="panel-b" style="font-size:12.5px;color:var(--ink-2);line-height:1.9" data-pricing></div>
        </div>
      </aside>
    </div>`;

  renderCards(container);
  renderPricing(container);
  renderRechargeGuide(container);
  await renderPackages(container);

  const redeem = async () => {
    const input = $("[data-redeem-input]", container);
    const code = input.value.trim();
    if (!code) {
      openRedeem();
      return;
    }
    try {
      const data = await post("/credits/redeem", { code });
      input.value = "";
      await refreshMe();
      window.dispatchEvent(new Event("shell:refresh"));
      toast(`兑换成功，+${data.credits} 积分`);
      renderCards(container);
      await loadTransactions(container);
    } catch (err) {
      toast(err.message, "err");
    }
  };
  $("[data-redeem-btn]", container).addEventListener("click", redeem);
  $("[data-redeem-input]", container).addEventListener("keydown", (event) => {
    if (event.key === "Enter") redeem();
  });

  $("[data-tx-type]", container).addEventListener("change", (event) => {
    local.type = event.target.value;
    local.page = 1;
    loadTransactions(container);
  });

  await loadTransactions(container);
  void languageLabel;
  void debounce;
}

export function stop() {
  clearInterval(local.bindTimer);
  local.bindTimer = null;
}
