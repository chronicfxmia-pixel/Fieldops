import { useMemo, useState } from "react";
import { Link } from "wouter";
import { Printer, Users } from "lucide-react";
import { useAll, useList } from "@/lib/data";
import { today, fmtDate } from "@/lib/calc";
import { printDoc } from "@/lib/print";
import { activitiesOf, crewByWeek, lookahead, lookaheadStart, risks, isLate, addDays, type Activity } from "@/lib/schedule";
import { statusTags, lookaheadHtml } from "./project-schedule";
import { PageHeader, Empty, Loading, Kpi } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

const CAP_KEY = "fieldops.crewCapacity";
const readCap = () => { try { return Number(localStorage.getItem(CAP_KEY) || 0); } catch { return 0; } };
const short = (d: string) => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`;

export default function SchedulePage() {
  const { projects, pos, items, isLoading } = useAll();
  const { data: recs } = useList("project-records");
  const [cap, setCap] = useState(readCap);
  const [weeks, setWeeks] = useState(8);
  const t = today();
  const live = projects.filter((p) => p.status === "Active" || p.status === "Closeout" || p.status === "Bidding");
  const acts = useMemo(() => activitiesOf(recs).filter((a) => live.some((p) => p.id === a.projectId)), [recs, live]);
  const riskOf = useMemo(() => new Map(acts.map((a) => [a.id, risks(a, pos, items, t)])), [acts, pos, items, t]);
  if (isLoading) return <Loading />;
  const pname = (id: number) => projects.find((p) => p.id === id);
  const crew = crewByWeek(acts.filter((a) => a.src === "Own"), t, weeks);
  const withCrew = live.filter((p) => crew.some((w) => w.byProject[p.id]));
  const peak = Math.max(0, ...crew.map((w) => w.total));
  const short4 = crew.slice(0, 4).filter((w) => cap && w.total > cap).length;
  const late = acts.filter((a) => isLate(a, t));
  const la = lookahead(acts, t, 3);
  const saveCap = (v: string) => { const n = Math.max(0, Number(v) || 0); setCap(n); try { localStorage.setItem(CAP_KEY, String(n)); } catch { /* private mode */ } };
  const print = () => printDoc("3-WEEK LOOKAHEAD", `All projects · ${fmtDate(lookaheadStart(t))} to ${fmtDate(addDays(lookaheadStart(t), 18))}`,
    lookaheadHtml(acts, riskOf, t, (a) => { const p = pname(a.projectId); return p ? `${p.number} · ${p.name}` : ""; }));
  const byProject = new Map<number, Activity[]>();
  for (const a of la) byProject.set(a.projectId, [...(byProject.get(a.projectId) ?? []), a]);

  return (
    <>
      <PageHeader title="Schedule" subtitle="Crew needs and the next three weeks across every project"
        actions={<Button variant="outline" onClick={print} disabled={!la.length} data-testid="button-lookahead-all"><Printer className="h-4 w-4 mr-1" />3-week lookahead, all projects</Button>} />
      {acts.length === 0 ? <Empty title="No schedules yet" body="Open a project and use the Schedule tab to import the GC's schedule and add your activities. Crew needs show up here." action={<Link href="/projects"><Button variant="outline">Go to projects</Button></Link>} /> : (<>
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
          <Kpi label="Peak crew" value={String(peak || "—")} hint={`Next ${weeks} weeks`} tone={cap && peak > cap ? "bad" : undefined} />
          <Kpi label="Short-handed weeks" value={cap ? String(short4) : "—"} hint={cap ? "Next 4 weeks over your crew" : "Enter your crew size below"} tone={short4 ? "bad" : cap ? "good" : undefined} />
          <Kpi label="Late activities" value={String(late.length)} tone={late.length ? "bad" : "good"} />
          <Kpi label="Next 3 weeks" value={String(la.length)} hint="Activities working or starting" />
        </div>

        <section className="rounded-lg border bg-card mb-6">
          <div className="flex flex-wrap items-center gap-3 px-4 py-3 border-b">
            <h2 className="font-semibold text-sm flex items-center gap-2 mr-auto"><Users className="h-4 w-4" />Crew needed by week</h2>
            <label className="text-xs text-muted-foreground flex items-center gap-2">Crew you have<Input type="number" min={0} className="w-20 h-8" value={cap || ""} placeholder="0" onChange={(e) => saveCap(e.target.value)} data-testid="input-crew-capacity" /></label>
            <div className="inline-flex rounded-md border p-0.5 text-xs">{[4, 8, 12].map((n) => <button key={n} onClick={() => setWeeks(n)} className={`px-2 py-1 rounded ${weeks === n ? "bg-secondary font-medium" : "text-muted-foreground"}`}>{n} wk</button>)}</div>
          </div>
          <div className="overflow-x-auto"><table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr><th className="text-left font-medium px-4 py-2 min-w-[180px]">Week of</th>{crew.map((w) => <th key={w.week} className="text-center font-medium px-2 py-2 tabular whitespace-nowrap">{short(w.week)}</th>)}</tr></thead>
            <tbody className="divide-y">
              {withCrew.map((p) => <tr key={p.id}><td className="px-4 py-2"><Link href={`/projects/${p.id}`} className="hover:underline">{p.name}</Link><div className="text-xs text-muted-foreground">{p.number}</div></td>
                {crew.map((w) => <td key={w.week} className="text-center px-2 py-2 tabular">{w.byProject[p.id] || <span className="text-muted-foreground">·</span>}</td>)}</tr>)}
              <tr className="bg-muted/30 font-medium"><td className="px-4 py-2">Total{cap ? <span className="text-xs text-muted-foreground font-normal"> · you have {cap}</span> : ""}</td>
                {crew.map((w) => { const over = cap && w.total > cap; return <td key={w.week} className={`text-center px-2 py-2 tabular ${over ? "bg-destructive/10 text-destructive" : ""}`} title={over ? `${w.total - cap} short` : ""}>{w.total || "—"}{over ? <div className="text-[10px] font-normal">{w.total - cap} short</div> : null}</td>; })}</tr>
            </tbody>
          </table></div>
          <p className="text-xs text-muted-foreground px-4 py-2 border-t">Highest crew on any day that week, from your own activities. Set Crew size on each activity in the project Schedule tab.</p>
        </section>

        <section className="rounded-lg border bg-card">
          <div className="px-4 py-3 border-b"><h2 className="font-semibold text-sm">Next three weeks</h2></div>
          {la.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nothing working or starting in the next three weeks.</p> : (
            <div className="divide-y">{[...byProject.entries()].map(([pid, list]) => { const p = pname(pid); return (
              <div key={pid} className="px-4 py-3">
                <Link href={`/projects/${pid}`} className="font-medium text-sm hover:underline">{p?.name}</Link><span className="text-xs text-muted-foreground"> · {p?.number}</span>
                <ul className="mt-2 space-y-1.5">{list.map((a) => (
                  <li key={a.id} className="flex flex-wrap items-center gap-2 text-sm">
                    <span className="w-24 text-xs text-muted-foreground tabular">{short(a.start)} to {short(a.finish)}</span>
                    <span className={`w-2 h-2 rounded-full ${a.src === "GC" ? "bg-slate-400" : "bg-primary"}`} />
                    <span className="min-w-[160px] flex-1">{a.name}{a.crew ? <span className="text-xs text-muted-foreground"> · crew {a.crew}</span> : ""}</span>
                    <span className="flex flex-wrap gap-1">{statusTags(a, (riskOf.get(a.id) ?? []).filter((r) => r.tone !== "muted"), t, false)}</span>
                  </li>))}</ul>
              </div>); })}</div>)}
        </section>
      </>)}
    </>
  );
}
