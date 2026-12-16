// Counts page visits for the Control Center (tables: page_views and site_visits).
//
// What is stored: the page, the website the visitor came from, phone/tablet/computer,
// the site language, a random visit id kept in this browser, and the user id when
// signed in. site_visits also keeps the approximate country and city (looked up by
// imboniacademy.org/api/geo) and how many seconds the page was on screen.
// No names, no emails, no IP addresses.
//
// The same logic runs on the static /learn page (public/learn/app.js).
import { supabase } from "@/integrations/supabase/client";

const SESSION_KEY = "imboni_visit_id";

function visitId(): string {
  try {
    let id = localStorage.getItem(SESSION_KEY);
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem(SESSION_KEY, id);
    }
    return id;
  } catch {
    return crypto.randomUUID();
  }
}

function deviceType(): "phone" | "tablet" | "computer" {
  const w = window.innerWidth;
  if (w < 700) return "phone";
  if (w < 1100 && navigator.maxTouchPoints > 0) return "tablet";
  return "computer";
}

// Only the website name, and only when it is another site (e.g. "google.com").
function referrerHost(): string | null {
  try {
    if (!document.referrer) return null;
    const host = new URL(document.referrer).hostname.replace(/^www\./, "");
    return host === window.location.hostname ? null : host.slice(0, 200);
  } catch {
    return null;
  }
}

type Geo = { country?: string; region?: string; city?: string };
const GEO_KEY = "imboni_geo";
let geoPromise: Promise<Geo> | null = null;

// Country and city from the main site's edge location lookup, once per browser session.
function geo(): Promise<Geo> {
  if (geoPromise) return geoPromise;
  try {
    const saved = sessionStorage.getItem(GEO_KEY);
    if (saved) return (geoPromise = Promise.resolve(JSON.parse(saved) as Geo));
  } catch {
    // Storage blocked: look it up again.
  }
  geoPromise = fetch("https://imboniacademy.org/api/geo", { cache: "no-store" })
    .then((r) => (r.ok ? (r.json() as Promise<Geo>) : {}))
    .catch(() => ({}))
    .then((g) => {
      try {
        sessionStorage.setItem(GEO_KEY, JSON.stringify(g));
      } catch {
        // Fine: it is only a cache.
      }
      return g;
    });
  return geoPromise;
}

// Calls a database function; never throws.
function rpc(fn: string, args: object): Promise<unknown> {
  return Promise.resolve((supabase.rpc as unknown as (f: string, a: object) => PromiseLike<unknown>)(fn, args)).catch(() => null);
}

// Time on screen for the page being viewed. A new page starts a new visit row.
let current: { id: string; saved: boolean; seconds: number; since: number; sent: number } | null = null;

function seconds(): number {
  if (!current) return 0;
  return current.seconds + (current.since ? Math.round((Date.now() - current.since) / 1000) : 0);
}

function sendTime(final: boolean) {
  if (!current || !current.saved) return;
  const s = seconds();
  if (s - current.sent < 3 && !final) return;
  current.sent = s;
  void rpc("track_time", { p_id: current.id, p_seconds: s });
}

let timersOn = false;
function startTimers() {
  if (timersOn) return;
  timersOn = true;
  document.addEventListener("visibilitychange", () => {
    if (!current) return;
    if (document.hidden) {
      current.seconds = seconds();
      current.since = 0;
      sendTime(true);
    } else current.since = Date.now();
  });
  window.addEventListener("pagehide", () => sendTime(true));
  setInterval(() => {
    if (!document.hidden) sendTime(false);
  }, 30000);
}

async function trackVisit(path: string) {
  sendTime(true);
  const visit = { id: crypto.randomUUID(), saved: false, seconds: 0, since: document.hidden ? 0 : Date.now(), sent: 0 };
  current = visit;
  startTimers();
  const g = await geo();
  const d = deviceType();
  await rpc("track_visit", {
    p_id: visit.id,
    p_visitor: visitId(),
    p_site: "sat",
    p_path: path.slice(0, 300),
    p_referrer: referrerHost() ?? "",
    p_country: g.country ?? "",
    p_region: g.region ?? "",
    p_city: g.city ?? "",
    p_device: d === "phone" ? "mobile" : d === "computer" ? "desktop" : "tablet",
  });
  visit.saved = true;
}

let lastPath = "";

export async function trackPageView(path: string) {
  if (typeof window === "undefined" || !import.meta.env.PROD) return;
  if (path === lastPath) return;
  lastPath = path;
  trackVisit(path).catch(() => {});
  try {
    const { data } = await supabase.auth.getSession();
    await (supabase as unknown as { from: (t: string) => { insert: (r: object) => Promise<unknown> } })
      .from("page_views")
      .insert({
        path: path.slice(0, 200),
        referrer: referrerHost(),
        device: deviceType(),
        language: (document.documentElement.lang || "en").slice(0, 10),
        session_id: visitId(),
        user_id: data.session?.user.id ?? null,
      });
  } catch {
    // Counting must never break the page.
  }
}
