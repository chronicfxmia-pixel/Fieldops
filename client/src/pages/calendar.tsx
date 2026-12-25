import { useMemo, useState } from "react";
import { Link } from "wouter";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useAll, useList } from "@/lib/data";
import { isOpen, today } from "@/lib/calc";
import { activitiesOf, isDone } from "@/lib/schedule";
import { policiesOf } from "@/lib/insurance";
import { PageHeader, Loading } from "@/components/common";
import { Button } from "@/components/ui/button";

type Ev = { date: string; label: string; href: string; color: string; group: string };
const G: Record<string, string> = { Schedule: "#c2410c", Bids: "#e11d48", "RFIs & submittals": "#2563eb", "Change orders": "#d97706", Field: "#16a34a", Purchasing: "#0891b2", Closeout: "#9333ea" };
const ymd = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;

export default function CalendarPage() {
  const { projects, items, estimates, pos, isLoading } = useAll();
  const { data: recs } = useList("project-records");
  const { data: vendors } = useList("vendors");
  const [m, setM] = useState(() => { const d = new Date(); return new Date(d.getFullYear(), d.getMonth(), 1); });
  const [off, setOff] = useState<Record<string, boolean>>({});
  const pn = (id: number) => projects.find((p) => p.id === id)?.name ?? "";
  const events = useMemo(() => {
    const e: Ev[] = [];
    const add = (date: string | undefined, label: string, href: string, group: string) => { if (date && /^\d{4}-\d{2}-\d{2}/.test(date)) e.push({ date: date.slice(0, 10), label, href, group, color: G[group] }); };
    for (const x of estimates) if (x.status === "Draft" || x.status === "Submitted") add(x.bidDate, `Bid due: ${x.name}`, `/estimates/${x.id}`, "Bids");
    for (const i of items) if (isOpen(i)) add(i.dueDate, `${i.number || i.kind.toUpperCase()} ${i.title} · ${pn(i.projectId)}`, `/projects/${i.projectId}`, i.kind === "co" ? "Change orders" : i.kind === "task" ? "Field" : "RFIs & submittals");
    for (const p of pos) if (p.status !== "Received" && p.status !== "Cancelled") add(p.needBy, `PO ${p.number} ${p.vendor} needed · ${pn(p.projectId)}`, `/projects/${p.projectId}`, "Purchasing");
    for (const r of recs) {
      const d = r.data ?? {}, w = pn(r.projectId), h = `/projects/${r.projectId}`;
      if (r.kind === "inspection" && d.st === "Scheduled") add(d.d, `Inspection: ${d.type} · ${w}`, h, "Field");
      if (r.kind === "meeting") add(d.d, `Meeting: ${d.kind} · ${w}`, h, "Field");
      if (r.kind === "delivery") add(d.d, `Delivery: ${d.item} · ${w}`, h, "Purchasing");
      if (r.kind === "punch" && d.st !== "Done") add(d.due, `Punch: ${d.item} · ${w}`, h, "Closeout");
      if (r.kind === "permit" && d.st !== "Closed") add(d.exp, `Permit expires: ${d.type} · ${w}`, h, "Closeout");
      if (r.kind === "warranty") add(d.ends, `Warranty ends: ${d.issue} · ${w}`, h, "Closeout");
    }
    for (const a of activitiesOf(recs)) if (!isDone(a) && (a.src === "Own" || a.start === a.finish)) add(a.start, `${a.src === "GC" ? "GC: " : "Start: "}${a.name} · ${pn(a.projectId)}`, `/projects/${a.projectId}`, "Schedule");
    for (const r of recs) if (r.kind === "rental" && r.data?.st === "On rent") add(r.data.off, `Off rent: ${r.data.item} · ${pn(r.projectId)}`, `/projects/${r.projectId}`, "Purchasing");
    for (const v of vendors) if (v.active !== false) for (const pl of policiesOf(v)) add(pl.exp, `Insurance expires: ${v.name}${pl.type !== "Insurance" ? ` (${pl.type})` : ""}`, "/vendors", "Purchasing");
    for (const p of projects) { add(p.startDate, `Start: ${p.name}`, `/projects/${p.id}`, "Field"); add(p.endDate, `Finish: ${p.name}`, `/projects/${p.id}`, "Closeout"); }
    return e.filter((x) => !off[x.group]);
  }, [projects, items, estimates, pos, recs, vendors, off]);
  if (isLoading) return <Loading />;
  const start = new Date(m); start.setDate(1 - m.getDay());
  const days = Array.from({ length: 42 }, (_, i) => { const d = new Date(start); d.setDate(start.getDate() + i); return d; });
  const t = today();
  return (
    <>
      <PageHeader title="Calendar" subtitle="Bids, due dates, inspections, deliveries and deadlines across all projects"
        actions={<div className="flex items-center gap-1">
          <Button size="icon" variant="outline" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() - 1, 1))} aria-label="Previous month"><ChevronLeft className="h-4 w-4" /></Button>
          <div className="w-36 text-center font-medium text-sm">{m.toLocaleDateString("en-US", { month: "long", year: "numeric" })}</div>
          <Button size="icon" variant="outline" onClick={() => setM(new Date(m.getFullYear(), m.getMonth() + 1, 1))} aria-label="Next month"><ChevronRight className="h-4 w-4" /></Button>
          <Button size="sm" variant="ghost" onClick={() => { const d = new Date(); setM(new Date(d.getFullYear(), d.getMonth(), 1)); }}>Today</Button></div>} />
      <div className="flex flex-wrap gap-2 mb-3 text-xs">{Object.entries(G).map(([g, c]) => (
        <button key={g} onClick={() => setOff((o) => ({ ...o, [g]: !o[g] }))} className={`inline-flex items-center gap-1 rounded-full border px-2 py-1 ${off[g] ? "opacity-40" : ""}`}><span className="w-2.5 h-2.5 rounded-full" style={{ background: c }} />{g}</button>))}</div>
      <div className="rounded-lg border overflow-x-auto"><div className="grid grid-cols-7 min-w-[720px]">
        {["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].map((d) => <div key={d} className="text-xs text-muted-foreground px-2 py-1.5 border-b bg-muted/50">{d}</div>)}
        {days.map((d) => { const k = ymd(d); const ev = events.filter((e) => e.date === k); const inM = d.getMonth() === m.getMonth(); return (
          <div key={k} className={`min-h-[104px] border-b border-r p-1 ${inM ? "" : "bg-muted/30 text-muted-foreground"}`}>
            <div className={`text-xs mb-1 ${k === t ? "inline-flex items-center justify-center w-5 h-5 rounded-full bg-primary text-primary-foreground" : ""}`}>{d.getDate()}</div>
            <div className="space-y-0.5">{ev.slice(0, 4).map((e, i) => (
              <Link key={i} href={e.href} title={e.label} className="block truncate text-[11px] leading-tight rounded px-1 py-0.5 hover:opacity-80" style={{ background: `${e.color}22`, borderLeft: `3px solid ${e.color}` }}>{e.label}</Link>))}
              {ev.length > 4 && <div className="text-[11px] text-muted-foreground px-1" title={ev.slice(4).map((e) => e.label).join("\n")}>+{ev.length - 4} more</div>}</div>
          </div>); })}
      </div></div>
    </>
  );
}
