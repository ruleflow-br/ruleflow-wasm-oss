// Explicit, one-time project transfer within the same tab; nothing is sent to a server.
const KEY = "ruleflow.playground.project-transfer";
export function openProject(project, page) {
  sessionStorage.setItem(KEY, JSON.stringify(project));
  location.assign(new URL(page + "?transfer=1", location.href));
}
export function takeProject() {
  if (new URLSearchParams(location.search).get("transfer") !== "1") return null;
  try {
    const raw = sessionStorage.getItem(KEY);
    sessionStorage.removeItem(KEY);
    history.replaceState(null, "", location.pathname);
    return raw ? JSON.parse(raw) : null;
  } catch { return null; }
}
