import { session } from "./api.js";
import { state } from "./state.js";

export function isLoggedIn() {
  return Boolean(session.token && state.me);
}

export function isGuest() {
  return !isLoggedIn();
}

/**
 * 游客使用工具前触发登录。action 会在登录成功后执行。
 * 返回 true 表示已登录，可以继续。
 */
export function requireLogin(action = null, route = "") {
  if (isLoggedIn()) return true;
  window.dispatchEvent(
    new CustomEvent("auth:require", { detail: { action, route } })
  );
  return false;
}
