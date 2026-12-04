const registry = new Map();
const listeners = [];

export function register(name, handler) {
  registry.set(name, handler);
}

export function onRoute(callback) {
  listeners.push(callback);
}

export function currentRoute() {
  const hash = location.hash.replace(/^#\/?/, "");
  const [name, param] = hash.split("/");
  return { name: registry.has(name) ? name : "home", param: param || "" };
}

export function navigate(name, param = "") {
  const target = `#/${name}${param ? `/${param}` : ""}`;
  if (location.hash === target) {
    dispatch();
  } else {
    location.hash = target;
  }
}

export async function dispatch() {
  const { name, param } = currentRoute();
  const handler = registry.get(name) || registry.get("home");
  listeners.forEach((fn) => fn(name, param));
  if (handler) await handler(param);
}

export function start() {
  window.addEventListener("hashchange", dispatch);
  if (!location.hash || location.hash === "#") location.hash = "#/home";
  else dispatch();
}
