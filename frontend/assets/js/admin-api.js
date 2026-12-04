const BASE = "/api/v1/admin";
const KEY = "sj_admin_token";
const ADMIN_KEY = "sj_admin_user";

export const adminSession = {
  token: localStorage.getItem(KEY) || "",
  admin: null,
};

export class AdminError extends Error {
  constructor(message, code, status) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

export function setAdminSession(data) {
  adminSession.token = data.access_token;
  localStorage.setItem(KEY, data.access_token);
  if (data.admin) {
    adminSession.admin = data.admin;
    localStorage.setItem(ADMIN_KEY, JSON.stringify(data.admin));
  }
}

export function clearAdminSession() {
  adminSession.token = "";
  adminSession.admin = null;
  localStorage.removeItem(KEY);
  localStorage.removeItem(ADMIN_KEY);
}

export function cachedAdmin() {
  if (adminSession.admin) return adminSession.admin;
  try {
    adminSession.admin = JSON.parse(localStorage.getItem(ADMIN_KEY) || "null");
  } catch {
    adminSession.admin = null;
  }
  return adminSession.admin;
}

export async function adminApi(path, options = {}) {
  const { method = "GET", body, params, raw = false } = options;
  let url = `${BASE}${path}`;
  if (params) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([key, value]) => {
      if (value !== undefined && value !== null && value !== "") search.append(key, value);
    });
    const qs = search.toString();
    if (qs) url += "?" + qs;
  }
  const headers = {};
  if (adminSession.token) headers.Authorization = `Bearer ${adminSession.token}`;
  const init = { method, headers };
  if (body !== undefined) {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let resp;
  try {
    resp = await fetch(url, init);
  } catch {
    throw new AdminError("网络连接失败", 9999, 0);
  }
  if (raw) {
    if (!resp.ok) throw new AdminError("下载失败", 9999, resp.status);
    return resp;
  }
  let data;
  try {
    data = await resp.json();
  } catch {
    throw new AdminError(`服务异常（HTTP ${resp.status}）`, 9999, resp.status);
  }
  if (!resp.ok || data.code !== 0) {
    if (resp.status === 401) {
      clearAdminSession();
      window.dispatchEvent(new Event("admin:login"));
    }
    throw new AdminError(data.message || "请求失败", data.code, resp.status);
  }
  return data.data;
}

export const aget = (path, params) => adminApi(path, { params });
export const apost = (path, body) => adminApi(path, { method: "POST", body });
export const aput = (path, body) => adminApi(path, { method: "PUT", body });
