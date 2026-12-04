const BASE = "/api/v1";
const TOKEN_KEY = "sj_token";
const REFRESH_KEY = "sj_refresh";
const USER_KEY = "sj_user";

/** HTTP 局域网访问时 crypto.randomUUID 可能不可用（非 secure context）。 */
export function uuid() {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}-${Math.random()
    .toString(36)
    .slice(2, 10)}`;
}

export const session = {
  token: localStorage.getItem(TOKEN_KEY) || "",
  refresh: localStorage.getItem(REFRESH_KEY) || "",
  user: null,
  meta: null,
};

export class ApiError extends Error {
  constructor(message, code, status, payload) {
    super(message);
    this.code = code;
    this.status = status;
    this.payload = payload;
  }
}

export function saveSession(data) {
  if (data.access_token) {
    session.token = data.access_token;
    localStorage.setItem(TOKEN_KEY, session.token);
  }
  if (data.refresh_token) {
    session.refresh = data.refresh_token;
    localStorage.setItem(REFRESH_KEY, session.refresh);
  }
  if (data.user) {
    session.user = data.user;
    localStorage.setItem(USER_KEY, JSON.stringify(session.user));
  }
}

export function clearSession() {
  session.token = "";
  session.refresh = "";
  session.user = null;
  localStorage.removeItem(TOKEN_KEY);
  localStorage.removeItem(REFRESH_KEY);
  localStorage.removeItem(USER_KEY);
}

export function cachedUser() {
  if (session.user) return session.user;
  try {
    session.user = JSON.parse(localStorage.getItem(USER_KEY) || "null");
  } catch {
    session.user = null;
  }
  return session.user;
}

export async function refreshToken() {
  if (!session.refresh) return false;
  try {
    const resp = await fetch(`${BASE}/auth/refresh`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refresh_token: session.refresh }),
    });
    const data = await resp.json();
    if (!resp.ok || data.code !== 0) return false;
    session.token = data.data.access_token;
    localStorage.setItem(TOKEN_KEY, session.token);
    return true;
  } catch {
    return false;
  }
}

export async function api(path, options = {}) {
  const { method = "GET", body, params, headers = {}, retry = true, raw = false } = options;
  let url = path.startsWith("http") ? path : `${BASE}${path}`;
  if (params) {
    const search = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => {
      if (v !== undefined && v !== null && v !== "") search.append(k, v);
    });
    const qs = search.toString();
    if (qs) url += (url.includes("?") ? "&" : "?") + qs;
  }
  const init = { method, headers: { ...headers } };
  if (method === "GET") init.cache = "no-store";
  if (session.token) init.headers.Authorization = `Bearer ${session.token}`;
  if (body instanceof FormData) {
    init.body = body;
  } else if (body !== undefined) {
    init.headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }

  let resp;
  try {
    resp = await fetch(url, init);
  } catch (err) {
    throw new ApiError("网络连接失败，请检查服务是否启动", 9999, 0, null);
  }

  if (resp.status === 401 && retry && session.refresh) {
    const ok = await refreshToken();
    if (ok) return api(path, { ...options, retry: false });
  }

  if (raw) {
    if (!resp.ok) throw new ApiError("下载失败", 9999, resp.status, null);
    return resp;
  }

  let data = null;
  try {
    data = await resp.json();
  } catch {
    throw new ApiError(`服务异常（HTTP ${resp.status}）`, 9999, resp.status, null);
  }

  if (!resp.ok || data.code !== 0) {
    if (resp.status === 401) {
      clearSession();
      window.dispatchEvent(new CustomEvent("auth:required"));
    }
    throw new ApiError(data.message || "请求失败", data.code, resp.status, data);
  }
  return data.data;
}

export function uploadFile(file, onProgress) {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const url = `${BASE}/files/upload?file_name=${encodeURIComponent(file.name)}`;
    xhr.open("POST", url);
    if (session.token) xhr.setRequestHeader("Authorization", `Bearer ${session.token}`);
    xhr.setRequestHeader("Content-Type", file.type || "application/octet-stream");
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable && onProgress) onProgress(Math.round((e.loaded / e.total) * 100));
    };
    xhr.onload = () => {
      let data = null;
      try {
        data = JSON.parse(xhr.responseText);
      } catch {
        reject(new ApiError("上传响应异常", 9999, xhr.status, null));
        return;
      }
      if (xhr.status >= 200 && xhr.status < 300 && data.code === 0) resolve(data.data);
      else reject(new ApiError(data.message || "上传失败", data.code, xhr.status, data));
    };
    xhr.onerror = () => reject(new ApiError("上传失败，请检查网络", 9999, 0, null));
    xhr.send(file);
  });
}

export const get = (path, params) => api(path, { params });
export const post = (path, body) => api(path, { method: "POST", body });
export const patch = (path, body) => api(path, { method: "PATCH", body });
export const put = (path, body) => api(path, { method: "PUT", body });
export const del = (path, params) => api(path, { method: "DELETE", params });
