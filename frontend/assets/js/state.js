import { get } from "./api.js";

export const state = {
  meta: null,
  me: null,
  route: "work",
};

export async function loadMeta() {
  try {
    state.meta = await get("/meta");
  } catch {
    state.meta = { pricing: [], languages: [], enabled_languages: [], payment_enabled: false };
  }
  return state.meta;
}

export async function refreshMe() {
  state.me = await get("/users/me");
  return state.me;
}

export function balance() {
  return state.me?.balance || { total: 0, gift: 0, paid: 0, frozen: 0 };
}

export function languages() {
  const all = state.meta?.languages || [];
  const enabled = state.meta?.enabled_languages || [];
  return all.filter((item) => !enabled.length || enabled.includes(item.code));
}

export function languageLabel(code) {
  return (state.meta?.languages || []).find((item) => item.code === code)?.label || code;
}

export const COMMON_TARGETS = [
  { code: "zh-Hans", label: "简体中文" },
  { code: "en", label: "英语" },
  { code: "ja", label: "日语" },
  { code: "ko", label: "韩语" },
  { code: "es", label: "西班牙语" },
  { code: "de", label: "德语" },
  { code: "ru", label: "俄语" },
];

export function pricingItems(tool = "asr") {
  return (state.meta?.pricing || []).filter((item) => item.tool_code === tool);
}

export function llmSegmentEnabled() {
  return Boolean(
    state.meta?.llm_segment_enabled &&
      pricingItems("llm_segment").some((item) => item.item_code === "batch")
  );
}

export function asrEstimate(durationMs, options = {}) {
  return asrBreakdown(durationMs, options).total;
}

export function asrBreakdown(durationMs, options = {}) {
  const items = pricingItems("asr");
  const base = items.find((item) => item.item_code === "base");
  if (!base) return { total: 0, minutes: 0, rows: [] };
  const minutes = Math.max(1, Math.ceil((durationMs || 0) / 60000));
  const rows = [];
  const baseAmount = Math.max(Math.ceil(minutes * base.unit_price), base.min_charge || 1);
  rows.push({
    key: "base",
    label: "基础识别",
    detail: `${minutes} 分钟 × ${base.unit_price} 积分`,
    amount: baseAmount,
  });
  const add = (key, label, enabled) => {
    if (!enabled) return;
    const item = items.find((i) => i.item_code === key);
    if (!item) return;
    rows.push({
      key,
      label,
      detail: `${minutes} 分钟 × ${item.unit_price} 积分`,
      amount: Math.ceil(minutes * item.unit_price),
    });
  };
  add("diarization", "说话人分离", options.diarization);
  add("polish", "文本润色", options.polish);
  add("word_level", "词级时间戳", options.timestamp === "word");
  if (options.llm_segment) {
    const segment = pricingItems("llm_segment").find((i) => i.item_code === "batch");
    if (segment) {
      const chars = Math.max(1, Math.round(((durationMs || 0) / 1000) * 8));
      const units = Math.max(1, Math.ceil(chars / 1000));
      rows.push({
        key: "llm_segment",
        label: "智能断句（估算）",
        detail: `约 ${chars} 字符 · ${units} 千字符 × ${segment.unit_price}`,
        amount: Math.max(Math.ceil(units * segment.unit_price), segment.min_charge || 1),
      });
    }
  }
  return { total: rows.reduce((sum, row) => sum + row.amount, 0), minutes, rows };
}

export function translateEstimate(chars, langCount) {
  const item = pricingItems("translate").find((i) => i.item_code === "batch");
  if (!item) return 0;
  const units = Math.max(1, Math.ceil((chars || 0) / 1000));
  return Math.max(Math.ceil(units * item.unit_price) * Math.max(1, langCount), item.min_charge || 1);
}

export function paymentEnabled() {
  return Boolean(state.meta?.payment_enabled && state.me?.balance !== undefined);
}
