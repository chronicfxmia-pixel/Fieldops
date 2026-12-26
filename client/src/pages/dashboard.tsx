import { useState } from "react";
import { Link } from "wouter";
import { AlertTriangle, Clock, FileWarning, Mail, TrendingDown, ArrowRight, Truck, FileSignature, CalendarRange, ShieldAlert, Wrench } from "lucide-react";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis, Legend } from "recharts";
import { useAll, useList } from "@/lib/data";
import { activitiesOf, isLate, risks } from "@/lib/schedule";
import { recentlyMoved } from "./project-schedule";
import { rentalDue } from "./project-records";
import { needsAttention, vendorInsurance } from "@/lib/insurance";
import { projectMetrics, health, marginText, money, pct, daysUntil, fmtDate, isOpen, today as fmtToday } from "@/lib/calc";
import { PageHeader, Kpi, Tag, statusTone, Loading, Empty } from "@/components/common";
import { Button } from "@/components/ui/button";
import { poLate, waiverOpen } from "./project-field";

const KIND: Record<string, string> = { rfi: "RFI", submittal: "Submittal", co: "Change order", task: "Task" };

export default function Dashboard() {
  const { projects, lines, items, apps, emails, pos, waivers, isLoading } = useAll();
  const [showAll, setShowAll] = useState(false);
  const { data: recs } = useList("project-records");
  const { data: vendors } = useList("vendors");
  if (isLoading) return <Loading />;
  const active = projects.filter((p) => p.status === "Active" || p.status === "Closeout");
  const rows = active.map((p) => ({ p, m: projectMetrics(p, lines, items, apps) }));
  const backlog = rows.reduce((s, r) => s + r.m.revised * (1 - r.m.pctComplete), 0);
  const billed = rows.reduce((s, r) => s + r.m.billed, 0);
  const budgeted = rows.filter((r) => r.m.hasBudget);
  const profit = budgeted.reduce((s, r) => s + r.m.projectedProfit, 0);
  const budgetedRevised = budgeted.reduce((s, r) => s + r.m.revised, 0);
  const noBudget = rows.length - budgeted.length;
  const revised = rows.reduce((s, r) => s + r.m.revised, 0);
  const pendingCO = rows.reduce((s, r) => s + r.m.pendingCO, 0);
  const pname = (id: number) => projects.find((p) => p.id === id);

  const open = items.filter((i) => isOpen(i) && active.some((p) => p.id === i.projectId));
  const overdue = open.filter((i) => daysUntil(i.dueDate) < 0);
  const soon = open.filter((i) => { const d = daysUntil(i.dueDate); return d >= 0 && d <= 7; });
  const urgentMail = emails.filter((e) => e.status === "New" && e.priority === "High");
  const newMail = emails.filter((e) => e.status === "New");

  type Alert = { icon: any; tone: string; text: string; sub: string; href: string };
  const alerts: Alert[] = [];
  for (const e of urgentMail) alerts.push({ icon: Mail, tone: "bad", text: e.subject, sub: `Urgent email from ${e.fromName}`, href: "/inbox" });
  for (const i of overdue) alerts.push({ icon: Clock, tone: "bad", text: `${i.number ? i.number + " · " : ""}${i.title}`, sub: `${KIND[i.kind]} overdue ${-daysUntil(i.dueDate)}d · ${pname(i.projectId)?.name ?? ""}`, href: `/projects/${i.projectId}` });
  for (const r of rows) {
    if (r.m.laborFactor > 1.05) alerts.push({ icon: TrendingDown, tone: "warn", text: `Labor running ${pct(r.m.laborFactor - 1)} over plan`, sub: `${r.p.name} · ${Math.round(r.m.actualHours)} hrs used vs ${Math.round(r.m.earnedHours)} earned`, href: `/projects/${r.p.id}` });
    if (r.m.overUnder < -25000) alerts.push({ icon: FileWarning, tone: "warn", text: `Underbilled by ${money(-r.m.overUnder)}`, sub: `${r.p.name} · bill on next pay app`, href: `/projects/${r.p.id}` });
  }
  for (const po of pos.filter((x) => poLate(x) && active.some((p) => p.id === x.projectId)))
    alerts.push({ icon: Truck, tone: "bad", text: `${po.number || "PO"} · ${po.vendor} delivery late`, sub: `Needed ${fmtDate(po.needBy)} · ${pname(po.projectId)?.name ?? ""}`, href: `/projects/${po.projectId}` });
  const waitingWaivers = waivers.filter((w) => waiverOpen(w) && w.direction === "Incoming" && active.some((p) => p.id === w.projectId));
  if (waitingWaivers.length) alerts.push({ icon: FileSignature, tone: "warn", text: `${waitingWaivers.length} lien waiver${waitingWaivers.length > 1 ? "s" : ""} still owed by subs/suppliers`, sub: "Collect before releasing payment", href: `/projects/${waitingWaivers[0].projectId}` });
  const t = fmtToday();
  const isActive = (pid: number) => active.some((p) => p.id === pid);
  for (const a of activitiesOf(recs).filter((x) => isActive(x.projectId))) {
    const href = `/projects/${a.projectId}`, where = pname(a.projectId)?.name ?? "";
    if (isLate(a, t)) alerts.push({ icon: CalendarRange, tone: "bad", text: `Late: ${a.name}`, sub: `${where} · was due ${fmtDate(a.finish)}`, href });
    if (recentlyMoved(a, t)) alerts.push({ icon: CalendarRange, tone: "warn", text: `GC moved ${a.name} ${a.moved > 0 ? "+" : ""}${a.moved} days`, sub: `${where} · now ${fmtDate(a.start)} to ${fmtDate(a.finish)}`, href });
    const bad = risks(a, pos, items, t).filter((r) => r.tone === "bad");
    if (bad.length) alerts.push({ icon: AlertTriangle, tone: "bad", text: `${a.name}: ${bad[0].text}${bad.length > 1 ? ` (+${bad.length - 1} more)` : ""}`, sub: `${where} · starts ${fmtDate(a.start)}`, href });
  }
  for (const r of recs.filter((x) => x.kind === "rental" && isActive(x.projectId))) {
    const d = rentalDue(r.data); if (d === null || d > 2) continue;
    alerts.push({ icon: Wrench, tone: d < 0 ? "bad" : "warn", text: d < 0 ? `Still on rent: ${r.data.item}` : `Call off rent soon: ${r.data.item}`, sub: `${r.data.ven ? `${r.data.ven} · ` : ""}planned off rent ${fmtDate(r.data.off)} · ${pname(r.projectId)?.name ?? ""}`, href: `/projects/${r.projectId}` });
  }
  for (const v of vendors.filter(needsAttention)) {
    const st = vendorInsurance(v);
    alerts.push({ icon: ShieldAlert, tone: st.tone === "bad" ? "bad" : "warn", text: `${v.name} insurance ${st.tone === "bad" ? "expired" : "expiring"}`, sub: `${st.policy && st.policy.type !== "Insurance" ? `${st.policy.type} · ` : ""}${st.label}`, href: "/vendors" });
  }
  if (pendingCO > 0) alerts.push({ icon: AlertTriangle, tone: "warn", text: `${money(pendingCO)} in change orders not yet approved`, sub: "Push for approval before doing the work", href: "/projects" });

  alerts.sort((a, b) => Number(b.tone === "bad") - Number(a.tone === "bad"));
  const chart = rows.map((r) => ({ name: r.p.number, Contract: Math.round(r.m.revised), Earned: Math.round(r.m.earnedRevenue), Billed: Math.round(r.m.billed) }));
  const dateStr = new Date().toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric" });

  if (!projects.length)
    return (<><PageHeader title="Command center" subtitle={dateStr} />
      <Empty title="No projects yet" body="Add your first project, or turn a won estimate into a project. Everything here fills in automatically from there." action={<Link href="/projects"><Button data-testid="button-first-project">Add a project</Button></Link>} /></>);

  return (
    <>
      <PageHeader title="Command center" subtitle={`${dateStr} · ${active.length} active project${active.length === 1 ? "" : "s"}`} />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <Kpi label="Backlog" value={money(backlog, true)} hint="Contract left to perform" />
        <Kpi label="Billed to date" value={money(billed, true)} hint={`of ${money(revised, true)} contract`} />
        {budgeted.length === 0
          ? <Kpi label="Projected profit" value="—" hint="Add a budget to see profit" tone="warn" />
          : <Kpi label="Projected profit" value={money(profit, true)} hint={`${pct(profit / (budgetedRevised || 1), 1)} margin${noBudget ? ` · ${noBudget} project${noBudget > 1 ? "s" : ""} without budget` : ""}`} tone={profit / (budgetedRevised || 1) < 0.1 ? "warn" : "good"} />}
        <Kpi label="Overdue items" value={String(overdue.length)} hint={`${soon.length} due this week`} tone={overdue.length ? "bad" : "good"} />
        <Kpi label="Emails to handle" value={String(newMail.length)} hint={`${urgentMail.length} urgent`} tone={urgentMail.length ? "bad" : undefined} />
      </div>

      <div className="grid lg:grid-cols-[1.1fr_1fr] gap-6 mb-6">
        <section className="rounded-lg border bg-card">
          <div className="flex items-center justify-between px-4 py-3 border-b"><h2 className="font-semibold text-sm">Needs your attention</h2><span className="text-xs text-muted-foreground">{alerts.length} items</span></div>
          {alerts.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nothing urgent. Good day to chase new work.</p> : (
            <ul className="divide-y">
              {(showAll ? alerts : alerts.slice(0, 8)).map((a, i) => (
                <li key={i}>
                  <Link href={a.href} className="flex items-start gap-3 px-4 py-3 hover-elevate" data-testid={`alert-${i}`}>
                    <a.icon className={`h-4 w-4 mt-0.5 shrink-0 ${a.tone === "bad" ? "text-destructive" : "text-warn"}`} />
                    <div className="min-w-0 flex-1"><div className="text-sm font-medium break-words">{a.text}</div><div className="text-xs text-muted-foreground break-words">{a.sub}</div></div>
                    <ArrowRight className="h-4 w-4 text-muted-foreground shrink-0" />
                  </Link>
                </li>
              ))}
              {alerts.length > 8 && <li><button className="w-full px-4 py-2 text-xs text-muted-foreground hover:text-foreground text-left" onClick={() => setShowAll(!showAll)} data-testid="button-show-all-alerts">{showAll ? "Show fewer" : `Show all ${alerts.length}`}</button></li>}
            </ul>
          )}
        </section>
        <section className="rounded-lg border bg-card p-4">
          <h2 className="font-semibold text-sm mb-3">Contract vs earned vs billed</h2>
          <div className="h-[260px]">
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={chart} margin={{ left: 0, right: 8 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="hsl(var(--border))" />
                <XAxis dataKey="name" tick={{ fontSize: 12 }} stroke="hsl(var(--muted-foreground))" />
                <YAxis tickFormatter={(v) => money(v, true)} tick={{ fontSize: 12 }} width={56} stroke="hsl(var(--muted-foreground))" />
                <Tooltip formatter={(v: number) => money(v)} contentStyle={{ fontSize: 12, borderRadius: 6 }} />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="Contract" fill="hsl(var(--chart-3))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="Earned" fill="hsl(var(--chart-1))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
                <Bar dataKey="Billed" fill="hsl(var(--chart-2))" radius={[3, 3, 0, 0]} isAnimationActive={false} />
              </BarChart>
            </ResponsiveContainer>
          </div>
          <p className="text-xs text-muted-foreground mt-2">If billed trails earned, you're carrying the project with your own cash.</p>
        </section>
      </div>

      <section className="rounded-lg border bg-card overflow-hidden mb-6">
        <div className="px-4 py-3 border-b"><h2 className="font-semibold text-sm">Project health</h2></div>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
              {["Project", "Status", "% complete", "Contract", "Projected margin", "Labor vs plan", "Over/under billed", "Open items"].map((h) => <th key={h} className="text-left font-medium px-4 py-2 whitespace-nowrap">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y">
              {rows.map(({ p, m }) => { const h = health(m); return (
                <tr key={p.id} className="hover:bg-muted/30" data-testid={`row-job-${p.id}`}>
                  <td className="px-4 py-3 min-w-[200px]"><Link href={`/projects/${p.id}`} className="font-medium hover:underline">{p.name}</Link><div className="text-xs text-muted-foreground">{p.number} · {p.client}</div></td>
                  <td className="px-4 py-3"><Tag tone={h.tone}>{h.label}</Tag></td>
                  <td className="px-4 py-3 tabular">{pct(m.pctComplete)}</td>
                  <td className="px-4 py-3 tabular">{money(m.revised)}</td>
                  <td className="px-4 py-3 tabular">{m.hasBudget ? <>{marginText(m)} <span className="text-xs text-muted-foreground">bid {marginText(m, "bid")}</span></> : <span className="text-xs text-warn">No budget yet</span>}</td>
                  <td className={`px-4 py-3 tabular ${m.laborFactor > 1.05 ? "text-destructive" : m.earnedHours ? "text-good" : "text-muted-foreground"}`}>{m.earnedHours ? `${m.laborFactor > 1 ? "+" : ""}${pct(m.laborFactor - 1)}` : "—"}</td>
                  <td className={`px-4 py-3 tabular ${m.overUnder < 0 ? "text-warn" : ""}`}>{money(m.overUnder)}</td>
                  <td className="px-4 py-3 tabular">{m.open.length}{m.overdue.length > 0 && <span className="text-destructive"> · {m.overdue.length} late</span>}</td>
                </tr>); })}
            </tbody>
          </table>
        </div>
      </section>

      <section className="rounded-lg border bg-card">
        <div className="px-4 py-3 border-b"><h2 className="font-semibold text-sm">Due in the next 7 days</h2></div>
        {soon.length === 0 ? <p className="p-4 text-sm text-muted-foreground">Nothing due this week.</p> : (
          <ul className="divide-y">{soon.sort((a, b) => a.dueDate.localeCompare(b.dueDate)).map((i) => (
            <li key={i.id} className="flex flex-wrap items-center gap-3 px-4 py-3 text-sm">
              <span className="w-14 text-xs text-muted-foreground tabular">{fmtDate(i.dueDate)}</span>
              <Tag>{KIND[i.kind]}</Tag>
              <Link href={`/projects/${i.projectId}`} className="flex-1 min-w-[180px] hover:underline">{i.number ? `${i.number} · ` : ""}{i.title}</Link>
              <span className="text-xs text-muted-foreground">{pname(i.projectId)?.number}</span>
              <Tag tone={statusTone(i.status)}>{i.status}</Tag>
            </li>))}</ul>
        )}
      </section>
    </>
  );
}
