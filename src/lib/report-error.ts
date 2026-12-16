// Sends page errors to the Control Center (table site_errors). No names, no
// emails: only the page, the message (with its underlying cause and the browser name)
// and the kind of device. At most five per visit.
import { supabase } from "@/integrations/supabase/client";

let sent = 0;

export function reportError(error: unknown) {
  if (typeof window === "undefined" || !import.meta.env.PROD || sent >= 5) return;
  const text = (e: unknown) => (e instanceof Error ? `${e.name}: ${e.message}` : String(e));
  // React's "recovered" errors (e.g. #418-#425, #520) keep the real problem in `cause`.
  const cause = error instanceof Error && error.cause ? ` | Cause: ${text(error.cause)}` : "";
  const message = `${text(error)}${cause} | ${browserName()}`.slice(0, 500);
  // Network blips and browser extensions are not bugs in the Hub.
  if (/Failed to fetch|NetworkError|Load failed|ResizeObserver|chrome-extension/i.test(message)) return;
  sent++;
  const device = window.innerWidth < 700 ? "phone" : window.innerWidth < 1100 ? "tablet" : "computer";
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  void (supabase as any).from("site_errors").insert({ path: window.location.pathname.slice(0, 200), message, device }).then(() => undefined, () => undefined);
}

// "Edge 131", "Chrome 131", "Safari 18", "Firefox 133" or "Other browser".
function browserName(): string {
  const ua = navigator.userAgent;
  const m = ua.match(/(Edg|OPR|SamsungBrowser|Firefox)\/(\d+)/) || ua.match(/(Chrome)\/(\d+)/);
  if (m) {
    const names: Record<string, string> = { Edg: "Edge", OPR: "Opera", SamsungBrowser: "Samsung Internet" };
    return `${names[m[1]] ?? m[1]} ${m[2]}`;
  }
  const safari = /Safari\//.test(ua) ? ua.match(/Version\/(\d+)/) : null;
  return safari ? `Safari ${safari[1]}` : "Other browser";
}

export function listenForErrors() {
  window.addEventListener("error", (e) => reportError(e.error ?? e.message));
  window.addEventListener("unhandledrejection", (e) => reportError(e.reason));
}
