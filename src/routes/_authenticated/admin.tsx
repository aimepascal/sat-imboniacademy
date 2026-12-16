import { createFileRoute } from "@tanstack/react-router";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useState } from "react";
import { supabase } from "@/integrations/supabase/client";
import { useIsAdmin } from "@/hooks/use-is-admin";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { toast } from "sonner";
import { Pencil, Trash2, Plus, ShieldAlert, Sparkles, Send, Loader2 } from "lucide-react";
import type { Resource } from "@/lib/db-types";
import type { ContentType, ChatMessage, GeneratedDraft, ResourceDraft, ForumPostDraft } from "@/lib/admin-ai.functions";
import { generateContent, publishGeneratedContent } from "@/lib/admin-ai.functions";
import { useServerFn } from "@tanstack/react-start";
import { LessonsAdmin, ReportsAdmin } from "@/components/admin/LessonEditor";
import { SiteHealth } from "@/components/admin/SiteHealth";

export const Route = createFileRoute("/_authenticated/admin")({
  head: () => ({ meta: [{ title: "Control Center | Imboni SAT Hub" }] }),
  component: AdminPage,
});

type Tab = "overview" | "lessons" | "reports" | "resources" | "users" | "ai";
const TAB_LABEL: Record<Tab, string> = {
  overview: "Overview",
  lessons: "Lessons",
  reports: "Reports from students",
  resources: "Cheat codes",
  users: "Users & Roles",
  ai: "Writing helper",
};

function AdminPage() {
  const { user } = Route.useRouteContext();
  const { data: isAdmin, isLoading } = useIsAdmin(user.id);
  const { data: me } = useQuery({
    queryKey: ["display-name", user.id],
    queryFn: async () => (await supabase.from("profiles").select("display_name").eq("id", user.id).maybeSingle()).data?.display_name ?? "",
  });
  const firstName = me && !me.includes("@") ? me.split(" ")[0] : "";
  const [tab, setTab] = useState<Tab>("overview");

  if (isLoading) {
    return <div className="mx-auto max-w-7xl px-4 py-16 text-sm text-muted-foreground">Checking access…</div>;
  }

  if (!isAdmin) {
    return (
      <div className="mx-auto max-w-xl px-4 py-20 text-center">
        <ShieldAlert className="mx-auto h-10 w-10 text-muted-foreground" />
        <h1 className="mt-4 font-display text-2xl font-semibold">This page is for admins</h1>
        <p className="mt-2 text-sm text-muted-foreground">
          You are signed in, but your account does not have admin access. If you help run Imboni, ask Aime Pascal to add you.
        </p>
        <a href="/learn" className="mt-6 inline-flex h-11 items-center rounded-md bg-primary px-5 text-sm font-semibold text-primary-foreground">Back to learning</a>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-7xl px-4 py-10 sm:px-6">
      <div className="max-w-2xl">
        <h1 className="font-display text-3xl font-semibold tracking-tight sm:text-4xl">Control Center</h1>
        <p className="mt-2 text-muted-foreground">{firstName ? `Welcome back, ${firstName}. ` : ""}Visitors, students and content for Imboni SAT Hub.</p>
      </div>

      <div className="mt-8 flex gap-1 rounded-lg border border-border bg-surface p-1 w-fit flex-wrap">
        {(Object.keys(TAB_LABEL) as Tab[]).map((t) => (
          <button
            key={t}
            onClick={() => setTab(t)}
            className={`rounded-md px-4 py-1.5 text-sm font-medium transition ${tab === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
          >
            {TAB_LABEL[t]}
          </button>
        ))}
      </div>

      <div className="mt-6">
        {tab === "overview" && <><Overview /><SiteHealth /></>}
        {tab === "lessons" && <LessonsAdmin userId={user.id} />}
        {tab === "reports" && <ReportsAdmin />}
        {tab === "resources" && <ResourcesAdmin authorId={user.id} />}
        {tab === "users" && <UsersAudit myId={user.id} />}
        {tab === "ai" && <AiCopilot authorId={user.id} />}
      </div>
    </div>
  );
}

/* -------------------- OVERVIEW (visitor statistics) -------------------- */

type Stats = {
  visits: number;
  visitors: number;
  signups: number;
  students: number;
  active: number;
  answered: number;
  per_day: { day: string; visits: number }[];
  top_pages: { name: string; n: number }[];
  devices: { name: string; n: number }[];
  sources: { name: string; n: number }[];
};

const RANGES = [
  { days: 1, label: "Today" },
  { days: 7, label: "7 days" },
  { days: 30, label: "30 days" },
  { days: 90, label: "90 days" },
];

function Overview() {
  const [days, setDays] = useState(30);
  const { data, isLoading, error } = useQuery({
    queryKey: ["admin-stats", days],
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ data: Stats | null; error: Error | null }>)(
        "admin_stats",
        { days },
      );
      if (error) throw error;
      return data as Stats;
    },
  });

  const cards = data
    ? [
        { label: "Visitors", value: data.visitors, sub: `${data.visits.toLocaleString()} page views` },
        { label: "New sign-ups", value: data.signups, sub: `${data.students.toLocaleString()} students in total` },
        { label: "Active learners", value: data.active, sub: "Studied or practised" },
        { label: "Questions answered", value: data.answered, sub: "In practice" },
      ]
    : [];
  // Fill in days with no visits so the bars line up with the calendar.
  const series = (() => {
    const byDay = new Map((data?.per_day ?? []).map((d) => [String(d.day).slice(0, 10), d.visits]));
    const out: { day: string; visits: number }[] = [];
    const today = new Date();
    for (let i = days - 1; i >= 0; i--) {
      const t = new Date(today.getFullYear(), today.getMonth(), today.getDate() - i);
      const k = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
      out.push({ day: k, visits: byDay.get(k) ?? 0 });
    }
    return out;
  })();
  const max = Math.max(1, ...series.map((d) => d.visits));

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="Date range">
          {RANGES.map((r) => (
            <button
              key={r.days}
              type="button"
              onClick={() => setDays(r.days)}
              aria-pressed={days === r.days}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${days === r.days ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {r.label}
            </button>
          ))}
        </div>
        {data && (
          <Button variant="outline" size="sm" onClick={() => downloadCsv(data, days)}>
            Export CSV
          </Button>
        )}
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && (
        <div className="rounded-xl border border-dashed border-border-strong bg-card p-6 text-sm text-muted-foreground">
          Statistics are not switched on yet. Run the database update
          <code className="mx-1 rounded bg-muted px-1">20261103120000_page_views_and_admin_stats.sql</code>
          in Supabase, then reload this page.
        </div>
      )}

      {data && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {cards.map((c) => (
              <div key={c.label} className="rounded-xl border border-border bg-card p-5">
                <p className="text-sm text-muted-foreground">{c.label}</p>
                <p className="mt-1 font-display text-3xl font-bold">{c.value.toLocaleString()}</p>
                <p className="mt-1 text-xs text-muted-foreground">{c.sub}</p>
              </div>
            ))}
          </div>

          <div className="rounded-xl border border-border bg-card p-5">
            <h2 className="font-display text-lg font-bold">Visits per day</h2>
            {data.per_day.length === 0 ? (
              <p className="mt-3 text-sm text-muted-foreground">No visits recorded yet in this period.</p>
            ) : (
              <>
                <div className="mt-6 flex h-48 items-end gap-1 border-b border-border" role="img" aria-label="Bar chart of visits per day">
                  {series.map((d) => (
                    <div
                      key={d.day}
                      title={`${fmtDay(d.day)}: ${d.visits} visits`}
                      className="relative min-w-[3px] flex-1 rounded-t bg-primary/70 hover:bg-primary"
                      style={{ height: `${d.visits ? Math.max(3, Math.round((d.visits / max) * 100)) : 1}%` }}
                    >
                      {series.length <= 14 && d.visits > 0 && (
                        <span className="absolute -top-5 left-1/2 -translate-x-1/2 text-[11px] font-semibold text-muted-foreground">{d.visits}</span>
                      )}
                    </div>
                  ))}
                </div>
                {series.length <= 14 ? (
                  <div className="mt-1.5 flex gap-1 text-[11px] text-muted-foreground">
                    {series.map((d) => <span key={d.day} className="flex-1 text-center">{fmtDay(d.day)}</span>)}
                  </div>
                ) : (
                  <div className="mt-1.5 flex justify-between text-xs text-muted-foreground">
                    <span>{fmtDay(series[0].day)}</span>
                    <span>Busiest day: {max} visits</span>
                    <span>{fmtDay(series[series.length - 1].day)}</span>
                  </div>
                )}
              </>
            )}
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <StatList title="Top pages" rows={data.top_pages} />
            <StatList title="Phone, tablet or computer" rows={data.devices} />
            <StatList title="Where visitors come from" rows={data.sources} />
          </div>
        </>
      )}

      <VisitorPlaces days={days} />
    </div>
  );
}

/* Where visitors are and how long they stay (table: site_visits, function: site_stats). */

type PlaceRow = { visitors: number; views: number; avg_seconds: number };
type SiteStats = {
  totals: { views: number; visitors: number; countries: number; avg_seconds: number; total_seconds: number };
  countries: (PlaceRow & { country: string })[];
  cities: (PlaceRow & { city: string; country: string })[];
  pages: (PlaceRow & { site: string; path: string })[];
};
const SITES = [
  { id: "sat", label: "SAT Hub" },
  { id: "web", label: "Main website" },
  { id: "all", label: "Both" },
] as const;

const regionName = (() => {
  try {
    const dn = new Intl.DisplayNames(["en"], { type: "region" });
    return (c: string) => {
      try {
        return dn.of(c) ?? c;
      } catch {
        return c;
      }
    };
  } catch {
    return (c: string) => c;
  }
})();
const place = (c: string) => (c && c !== "??" ? regionName(c) : "Unknown");
function duration(sec: number) {
  const s = Math.round(sec || 0);
  if (!s) return "–";
  if (s < 60) return `${s}s`;
  if (s < 3600) return `${Math.floor(s / 60)}m ${s % 60}s`;
  return `${Math.floor(s / 3600)}h ${Math.floor((s % 3600) / 60)}m`;
}

function VisitorPlaces({ days }: { days: number }) {
  const [site, setSite] = useState<(typeof SITES)[number]["id"]>("sat");
  const { data, isLoading, error } = useQuery({
    queryKey: ["site-stats", days, site],
    queryFn: async () => {
      const { data, error } = await (supabase.rpc as unknown as (fn: string, args: object) => Promise<{ data: SiteStats | null; error: Error | null }>)(
        "site_stats",
        { p_days: days, p_site: site === "all" ? null : site },
      );
      if (error) throw error;
      return data as SiteStats;
    },
  });
  const t = data?.totals;

  return (
    <section className="space-y-4 pt-4" aria-labelledby="places-h">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 id="places-h" className="font-display text-xl font-bold">Where visitors are and how long they stay</h2>
          <p className="text-sm text-muted-foreground">Recorded since 16 December 2026. Time counts only while the page is open on screen.</p>
        </div>
        <div className="flex rounded-lg border border-border bg-card p-0.5" role="group" aria-label="Which site">
          {SITES.map((x) => (
            <button
              key={x.id}
              type="button"
              onClick={() => setSite(x.id)}
              aria-pressed={site === x.id}
              className={`rounded-md px-3 py-1.5 text-sm font-semibold ${site === x.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"}`}
            >
              {x.label}
            </button>
          ))}
        </div>
      </div>

      {isLoading && <p className="text-sm text-muted-foreground">Loading…</p>}
      {error && <p className="rounded-xl border border-dashed border-border-strong bg-card p-6 text-sm text-muted-foreground">Could not load locations and time.</p>}

      {data && t && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {[
              { label: "Countries", value: t.countries.toLocaleString(), sub: `${t.visitors.toLocaleString()} visitors` },
              { label: "Average time on a page", value: duration(t.avg_seconds), sub: `${t.views.toLocaleString()} page views` },
              { label: "Total time spent", value: duration(t.total_seconds), sub: "All visitors together" },
              { label: "Top city", value: data.cities[0]?.city ?? "–", sub: data.cities[0] ? place(data.cities[0].country) : "No data yet" },
            ].map((c) => (
              <div key={c.label} className="rounded-xl border border-border bg-card p-5">
                <p className="text-sm text-muted-foreground">{c.label}</p>
                <p className="mt-1 truncate font-display text-3xl font-bold">{c.value}</p>
                <p className="mt-1 text-xs text-muted-foreground">{c.sub}</p>
              </div>
            ))}
          </div>
          <div className="grid gap-4 lg:grid-cols-3">
            <PlaceTable title="Countries" head="Country" rows={data.countries.map((r) => ({ key: r.country, name: place(r.country), ...r }))} />
            <PlaceTable title="Cities" head="City" rows={data.cities.map((r) => ({ key: r.city + r.country, name: `${r.city}, ${place(r.country)}`, ...r }))} />
            <PlaceTable
              title="Time on each page"
              head="Page"
              rows={data.pages.map((r) => ({ key: r.site + r.path, name: (site === "all" ? (r.site === "sat" ? "SAT " : "Web ") : "") + r.path, ...r }))}
            />
          </div>
        </>
      )}
    </section>
  );
}

function PlaceTable({ title, head, rows }: { title: string; head: string; rows: (PlaceRow & { key: string; name: string })[] }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <h3 className="font-display text-base font-bold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <table className="mt-3 w-full text-sm">
          <thead className="text-left text-xs text-muted-foreground">
            <tr>
              <th className="pb-1 font-medium">{head}</th>
              <th className="pb-1 text-right font-medium">Visitors</th>
              <th className="pb-1 text-right font-medium">Avg time</th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.key} className="border-t border-border">
                <td className="max-w-0 truncate py-1.5 pr-2">{r.name}</td>
                <td className="py-1.5 text-right font-semibold">{r.visitors.toLocaleString()}</td>
                <td className="py-1.5 pl-2 text-right whitespace-nowrap">{duration(r.avg_seconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  );
}

const fmtDay = (d: string) => new Date(d + (d.length === 10 ? "T00:00:00" : "")).toLocaleDateString("en-GB", { day: "numeric", month: "short" });

function StatList({ title, rows }: { title: string; rows: { name: string; n: number }[] }) {
  return (
    <div className="rounded-xl border border-border bg-card p-5">
      <h3 className="font-display text-base font-bold">{title}</h3>
      {rows.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground">Nothing yet.</p>
      ) : (
        <ul className="mt-3 space-y-2 text-sm">
          {rows.map((r) => (
            <li key={r.name} className="flex justify-between gap-3">
              <span className="truncate">{r.name}</span>
              <b>{r.n.toLocaleString()}</b>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function downloadCsv(s: Stats, days: number) {
  const lines = [
    "section,name,value",
    `summary,visitors,${s.visitors}`,
    `summary,page views,${s.visits}`,
    `summary,new sign-ups,${s.signups}`,
    `summary,active learners,${s.active}`,
    `summary,questions answered,${s.answered}`,
    ...s.per_day.map((d) => `day,${d.day},${d.visits}`),
    ...s.top_pages.map((r) => `page,"${r.name.replace(/"/g, '""')}",${r.n}`),
    ...s.devices.map((r) => `device,${r.name},${r.n}`),
    ...s.sources.map((r) => `source,"${r.name.replace(/"/g, '""')}",${r.n}`),
  ];
  const blob = new Blob([lines.join("\n")], { type: "text/csv" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `imboni-sat-hub-stats-${days}-days.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

/* -------------------- RESOURCES -------------------- */

const EMPTY_RESOURCE = {
  title: "",
  category: "",
  section: "Math",
  summary: "",
  content: "",
};

function ResourcesAdmin({ authorId }: { authorId: string }) {
  const qc = useQueryClient();
  const [editing, setEditing] = useState<Partial<Resource> | null>(null);

  const { data: items = [] } = useQuery({
    queryKey: ["admin-resources"],
    queryFn: async () => {
      const { data } = await supabase.from("resources").select("*").order("created_at", { ascending: false });
      return (data ?? []) as Resource[];
    },
  });

  const save = useMutation({
    mutationFn: async (r: Partial<Resource>) => {
      if (r.id) {
        const { error } = await supabase
          .from("resources")
          .update({ title: r.title, category: r.category, section: r.section, summary: r.summary, content: r.content })
          .eq("id", r.id);
        if (error) throw error;
      } else {
        const { error } = await supabase.from("resources").insert({
          title: r.title!,
          category: r.category!,
          section: r.section!,
          summary: r.summary!,
          content: r.content!,
          author_id: authorId,
        });
        if (error) throw error;
      }
    },
    onSuccess: () => {
      toast.success("Saved");
      setEditing(null);
      qc.invalidateQueries({ queryKey: ["admin-resources"] });
      qc.invalidateQueries({ queryKey: ["resources"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const remove = useMutation({
    mutationFn: async (id: string) => {
      const { error } = await supabase.from("resources").delete().eq("id", id);
      if (error) throw error;
    },
    onSuccess: () => {
      toast.success("Deleted");
      qc.invalidateQueries({ queryKey: ["admin-resources"] });
      qc.invalidateQueries({ queryKey: ["resources"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  return (
    <div>
      <div className="mb-4 flex items-center justify-between">
        <p className="text-sm text-muted-foreground">{items.length} cheat codes</p>
        <Button size="sm" onClick={() => setEditing({ ...EMPTY_RESOURCE })}>
          <Plus className="mr-1 h-4 w-4" /> New cheat code
        </Button>
      </div>

      <div className="overflow-hidden rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-surface text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">Title</th>
              <th className="px-4 py-3">Section</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {items.map((r) => (
              <tr key={r.id}>
                <td className="px-4 py-3 font-medium">{r.title}</td>
                <td className="px-4 py-3 text-muted-foreground">{r.section}</td>
                <td className="px-4 py-3 text-muted-foreground">{r.category}</td>
                <td className="px-4 py-3 text-right">
                  <Button size="sm" variant="ghost" onClick={() => setEditing(r)}>
                    <Pencil className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => confirm(`Delete "${r.title}"?`) && remove.mutate(r.id)}
                  >
                    <Trash2 className="h-3.5 w-3.5 text-destructive" />
                  </Button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {editing && (
        <Modal onClose={() => setEditing(null)} title={editing.id ? "Edit cheat code" : "New cheat code"}>
          <div className="space-y-3">
            <Field label="Title">
              <Input value={editing.title ?? ""} onChange={(e) => setEditing({ ...editing, title: e.target.value })} />
            </Field>
            <div className="grid grid-cols-2 gap-3">
              <Field label="Section">
                <select
                  className="w-full rounded-md border border-input bg-background px-3 py-2 text-sm"
                  value={editing.section ?? "Math"}
                  onChange={(e) => setEditing({ ...editing, section: e.target.value })}
                >
                  <option>Math</option>
                  <option>Reading</option>
                  <option>Writing</option>
                </select>
              </Field>
              <Field label="Category">
                <Input value={editing.category ?? ""} onChange={(e) => setEditing({ ...editing, category: e.target.value })} placeholder="Algebra, Grammar..." />
              </Field>
            </div>
            <Field label="Summary">
              <Textarea rows={2} value={editing.summary ?? ""} onChange={(e) => setEditing({ ...editing, summary: e.target.value })} />
            </Field>
            <Field label="Content">
              <Textarea rows={8} value={editing.content ?? ""} onChange={(e) => setEditing({ ...editing, content: e.target.value })} />
            </Field>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setEditing(null)}>Cancel</Button>
              <Button onClick={() => save.mutate(editing)} disabled={save.isPending || !editing.title || !editing.category || !editing.summary || !editing.content}>
                Save
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

/* -------------------- AI COPILOT -------------------- */

const PLACEHOLDERS: Record<ContentType, string> = {
  resource: "e.g., A quick trick for solving systems of linear equations without full algebra",
  forum_post: "e.g., How do I stop running out of time on the Reading section?",
};

function AiCopilot({ authorId }: { authorId: string }) {
  const qc = useQueryClient();
  const generate = useServerFn(generateContent);
  const publish = useServerFn(publishGeneratedContent);

  const [type, setType] = useState<ContentType>("resource");
  const [prompt, setPrompt] = useState("");
  const [history, setHistory] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState<GeneratedDraft | null>(null);
  const [loading, setLoading] = useState(false);
  const [refine, setRefine] = useState("");

  const handleGenerate = async () => {
    if (!prompt.trim()) return;
    setLoading(true);
    try {
      const userMsg: ChatMessage = { role: "user", content: prompt.trim() };
      const res = await generate({ data: { type, prompt: prompt.trim(), history } });
      setHistory([...history, userMsg, res.assistantMessage]);
      setDraft(res.draft);
      setPrompt("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Generation failed");
    } finally {
      setLoading(false);
    }
  };

  const handleRefine = async () => {
    if (!refine.trim()) return;
    setLoading(true);
    try {
      const userMsg: ChatMessage = { role: "user", content: refine.trim() };
      const res = await generate({ data: { type, prompt: refine.trim(), history } });
      setHistory([...history, userMsg, res.assistantMessage]);
      setDraft(res.draft);
      setRefine("");
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Refinement failed");
    } finally {
      setLoading(false);
    }
  };

  const handlePublish = async () => {
    if (!draft) return;
    try {
      await publish({ data: { type, draft } });
      toast.success("Published");
      qc.invalidateQueries({ queryKey: ["admin-resources"] });
      qc.invalidateQueries({ queryKey: ["resources"] });
      qc.invalidateQueries({ queryKey: ["forum-posts"] });
      setDraft(null);
      setHistory([]);
    } catch (e) {
      toast.error(e instanceof Error ? e.message : "Publish failed");
    }
  };

  return (
    <div className="grid gap-6 lg:grid-cols-2">
      <section className="space-y-4 rounded-2xl border border-border bg-card p-6">
        <div>
          <h2 className="font-display text-lg font-semibold flex items-center gap-2">
            <Sparkles className="h-5 w-5 text-primary" /> Writing helper
          </h2>
          <p className="mt-1 text-sm text-muted-foreground">Generate a draft, refine it by chatting, then publish.</p>
        </div>

        <div className="flex flex-wrap gap-2">
          {(["resource", "forum_post"] as ContentType[]).map((t) => (
            <button
              key={t}
              onClick={() => { setType(t); setDraft(null); setHistory([]); setPrompt(""); setRefine(""); }}
              className={`rounded-full px-3 py-1 text-xs font-medium capitalize transition ${type === t ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground hover:text-foreground"}`}
            >
              {t === "forum_post" ? "Forum post" : t}
            </button>
          ))}
        </div>

        <Textarea
          placeholder={PLACEHOLDERS[type]}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          rows={4}
        />
        <Button onClick={handleGenerate} disabled={loading || !prompt.trim()}>
          {loading ? <Loader2 className="mr-1 h-4 w-4 animate-spin" /> : <Sparkles className="mr-1 h-4 w-4" />}
          Generate
        </Button>

        {history.length > 0 && (
          <div className="mt-4 space-y-3 rounded-xl bg-surface p-4">
            <h3 className="text-xs font-medium uppercase tracking-wider text-muted-foreground">Conversation</h3>
            {history.map((m, i) => (
              <div key={i} className="text-sm">
                <span className="text-xs uppercase text-primary">{m.role === "user" ? "You" : "AI"}</span>
                <p className={`mt-0.5 ${m.role === "user" ? "font-medium" : "text-muted-foreground"}`}>
                  {m.role === "assistant" ? "Generated a new draft" : m.content}
                </p>
              </div>
            ))}
            <div className="flex gap-2 pt-2">
              <Input
                placeholder="Ask to refine: make it shorter, add an example..."
                value={refine}
                onChange={(e) => setRefine(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); void handleRefine(); } }}
              />
              <Button size="icon" onClick={handleRefine} disabled={loading || !refine.trim()}>
                <Send className="h-4 w-4" />
              </Button>
            </div>
          </div>
        )}
      </section>

      <section className="rounded-2xl border border-border bg-card p-6">
        <div className="flex items-center justify-between">
          <h3 className="font-display text-lg font-semibold">Draft preview</h3>
          {draft && (
            <Button size="sm" onClick={handlePublish}>
              Publish
            </Button>
          )}
        </div>
        {draft ? (
          <div className="mt-4 space-y-4">
            {type === "resource" && <ResourcePreview draft={draft as ResourceDraft} />}
            {type === "forum_post" && <ForumPostPreview draft={draft as ForumPostDraft} />}
          </div>
        ) : (
          <p className="mt-8 text-center text-sm text-muted-foreground">Generate a draft to see the preview here.</p>
        )}
      </section>
    </div>
  );
}

function ResourcePreview({ draft }: { draft: ResourceDraft }) {
  return (
    <div className="space-y-3">
      <div className="flex flex-wrap gap-2">
        <span className="inline-flex items-center rounded-full bg-primary-soft px-2 py-0.5 text-xs font-medium text-primary">{draft.section}</span>
        <span className="inline-flex items-center rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">{draft.category}</span>
      </div>
      <h4 className="font-display text-xl font-semibold">{draft.title}</h4>
      <p className="text-sm text-muted-foreground">{draft.summary}</p>
      <div className="prose prose-sm max-w-none text-sm text-foreground">
        {draft.content.split("\n").map((p: string, i: number) => p ? <p key={i}>{p}</p> : <br key={i} />)}
      </div>
    </div>
  );
}

function ForumPostPreview({ draft }: { draft: ForumPostDraft }) {
  return (
    <div className="space-y-3">
      <span className="inline-flex items-center rounded-full bg-accent px-2 py-0.5 text-xs font-medium text-accent-foreground">{draft.topic}</span>
      <h4 className="font-display text-xl font-semibold">{draft.title}</h4>
      <p className="whitespace-pre-line text-sm text-muted-foreground">{draft.body}</p>
    </div>
  );
}

/* -------------------- USERS & ROLES -------------------- */

const ROLE_INFO: { role: "teacher" | "reviewer" | "admin"; label: string; help: string }[] = [
  { role: "teacher", label: "Teacher", help: "Can make classes and give assignments" },
  { role: "reviewer", label: "Reviewer", help: "Can check and approve questions" },
  { role: "admin", label: "Admin", help: "Full access to the Control Center" },
];

function UsersAudit({ myId }: { myId: string }) {
  const qc = useQueryClient();
  const [q, setQ] = useState("");
  const { data: profiles = [] } = useQuery({
    queryKey: ["admin-profiles"],
    queryFn: async () => {
      const { data } = await supabase
        .from("profiles")
        .select("id, display_name, avatar_url, created_at")
        .order("created_at", { ascending: false });
      return data ?? [];
    },
  });

  const { data: roles = [] } = useQuery({
    queryKey: ["admin-user-roles"],
    queryFn: async () => {
      const { data } = await supabase.from("user_roles").select("user_id, role");
      return data ?? [];
    },
  });

  const rolesByUser = new Map<string, string[]>();
  for (const r of roles) {
    const list = rolesByUser.get(r.user_id) ?? [];
    list.push(r.role);
    rolesByUser.set(r.user_id, list);
  }

  const toggle = useMutation({
    mutationFn: async ({ userId, role, on }: { userId: string; role: string; on: boolean }) => {
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      const t = supabase.from("user_roles") as any;
      const { error } = on ? await t.insert({ user_id: userId, role }) : await t.delete().eq("user_id", userId).eq("role", role);
      if (error) throw error;
    },
    onSuccess: (_d, v) => {
      toast.success(v.on ? `Added ${v.role}` : `Removed ${v.role}`);
      qc.invalidateQueries({ queryKey: ["admin-user-roles"] });
    },
    onError: (e: Error) => toast.error(e.message),
  });

  const flip = (userId: string, name: string, role: string, on: boolean) => {
    if (userId === myId && role === "admin" && !on) return toast.error("You cannot remove your own admin access.");
    const msg = on ? `Give ${name} the ${role} role?` : `Remove the ${role} role from ${name}?`;
    if (role === "admin" && !confirm(msg)) return;
    toggle.mutate({ userId, role, on });
  };

  const count = (role: string) => profiles.filter((p) => rolesByUser.get(p.id)?.includes(role)).length;
  const shown = profiles
    .filter((p) => (p.display_name ?? "").toLowerCase().includes(q.trim().toLowerCase()))
    .sort((a, b) => Number(rolesByUser.get(b.id)?.includes("admin") ?? false) - Number(rolesByUser.get(a.id)?.includes("admin") ?? false));

  return (
    <div>
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-5 text-sm text-muted-foreground">
          <span><strong className="text-foreground">{profiles.length}</strong> users</span>
          <span><strong className="text-foreground">{count("admin")}</strong> admin{count("admin") === 1 ? "" : "s"}</span>
          <span><strong className="text-foreground">{count("teacher")}</strong> teacher{count("teacher") === 1 ? "" : "s"}</span>
          <span><strong className="text-foreground">{count("reviewer")}</strong> reviewer{count("reviewer") === 1 ? "" : "s"}</span>
        </div>
        <Input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search by name" className="w-56" />
      </div>

      <div className="overflow-x-auto rounded-2xl border border-border bg-card">
        <table className="w-full text-sm">
          <thead className="bg-surface text-left text-xs uppercase tracking-wider text-muted-foreground">
            <tr>
              <th className="px-4 py-3">User</th>
              {ROLE_INFO.map((r) => (
                <th key={r.role} className="px-3 py-3 text-center" title={r.help}>{r.label}</th>
              ))}
              <th className="px-4 py-3">Joined</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-border">
            {shown.map((p) => {
              const userRoles = rolesByUser.get(p.id) ?? [];
              const name = p.display_name ?? "this user";
              return (
                <tr key={p.id}>
                  <td className="px-4 py-3">
                    <div className="flex items-center gap-3">
                      {p.avatar_url ? (
                        <img src={p.avatar_url} alt="" className="h-8 w-8 rounded-full object-cover" />
                      ) : (
                        <div className="flex h-8 w-8 items-center justify-center rounded-full bg-primary-soft text-xs font-medium text-primary">
                          {p.display_name?.[0]?.toUpperCase() ?? "?"}
                        </div>
                      )}
                      <div>
                        <div className="font-medium">
                          {p.display_name ?? "Unnamed"}
                          {p.id === myId && <span className="ml-2 rounded-full bg-secondary px-2 py-0.5 text-[11px] font-semibold text-primary">You</span>}
                        </div>
                        <div className="text-xs text-muted-foreground">{userRoles.length ? userRoles.join(", ") : "student"}</div>
                      </div>
                    </div>
                  </td>
                  {ROLE_INFO.map((r) => {
                    const on = userRoles.includes(r.role);
                    return (
                      <td key={r.role} className="px-3 py-3 text-center">
                        <input
                          type="checkbox"
                          aria-label={`${r.label} role for ${name}`}
                          className="h-4 w-4 accent-[hsl(var(--primary))]"
                          checked={on}
                          disabled={toggle.isPending || (p.id === myId && r.role === "admin")}
                          onChange={() => flip(p.id, name, r.role, !on)}
                        />
                      </td>
                    );
                  })}
                  <td className="px-4 py-3 text-xs text-muted-foreground">
                    {new Date(p.created_at).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" })}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <p className="mt-3 text-xs text-muted-foreground">
        Tick a box to give a role, untick to take it away. Everyone without a role is a student. Every change is saved in the audit log.
      </p>
    </div>
  );
}

/* -------------------- SHARED -------------------- */

function Modal({ children, onClose, title }: { children: React.ReactNode; onClose: () => void; title: string }) {
  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-foreground/40 p-0 sm:items-center sm:p-6" onClick={onClose}>
      <div className="max-h-[90vh] w-full max-w-2xl overflow-y-auto rounded-t-2xl bg-card p-6 shadow-elevated sm:rounded-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="mb-4 flex items-center justify-between">
          <h2 className="font-display text-xl font-semibold">{title}</h2>
          <button onClick={onClose} className="text-sm text-muted-foreground hover:text-foreground">Close</button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Field({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <label className="block">
      <span className="mb-1 block text-xs font-medium uppercase tracking-wider text-muted-foreground">{label}</span>
      {children}
    </label>
  );
}
