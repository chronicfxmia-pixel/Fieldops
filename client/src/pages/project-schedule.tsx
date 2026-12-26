import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Plus, Upload, Printer, Flag, Copy, Trash2, Pencil, AlertTriangle } from "lucide-react";
import { useAll, useList, db } from "@/lib/data";
import { queryClient } from "@/lib/queryClient";
import { today, fmtDate } from "@/lib/calc";
import { printDoc, esc } from "@/lib/print";
import {
  ACTIVITY_KIND, activitiesOf, toActivity, reschedule, moveTo, addDays, daysBetween, weekStart, isDate, isWorkday, workdays, workdayDiff,
  isLate, isDone, shouldHaveStarted, lookahead, lookaheadStart, risks, nextCode, badPreds, readGcSchedule, mergeGc, crewByWeek, type Activity, type Risk,
} from "@/lib/schedule";
import { RecordDialog, Empty, Tag, type Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { useToast } from "@/hooks/use-toast";
import type { Project, ProjectRecord } from "@shared/schema";

const FIELDS: Field[] = [
  { name: "code", label: "Code", half: true },
  { name: "src", label: "Whose activity", type: "select", options: ["Own", "GC"], half: true },
  { name: "name", label: "Activity" },
  { name: "area", label: "Area or floor", half: true },
  { name: "crew", label: "Crew size", type: "number", half: true },
  { name: "start", label: "Start", type: "date", half: true },
  { name: "finish", label: "Finish", type: "date", half: true },
  { name: "pct", label: "% complete", type: "number", half: true },
  { name: "preds", label: "Starts after (codes, e.g. A1010, M20+2)", half: true },
  { name: "needs", label: "Needs before start (PO, submittal or RFI numbers)" },
  { name: "notes", label: "Notes", type: "textarea" },
];
const RECENT_MOVE_DAYS = 14;
export const recentlyMoved = (a: Activity, t: string) => !!a.moved && isDate(a.movedOn) && daysBetween(a.movedOn, t) <= RECENT_MOVE_DAYS;
const short = (d: string) => (isDate(d) ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : "—");
const signed = (n: number) => `${n > 0 ? "+" : ""}${n}d`;
const invalidate = () => queryClient.invalidateQueries({ queryKey: ["/api/project-records"] });

/** Save one activity, then push the activities that wait on it. Returns how many others moved. */
export async function saveActivity(recs: ProjectRecord[], projectId: number, id: number | undefined, data: Record<string, any>) {
  let rec: ProjectRecord;
  if (id) {
    const old = recs.find((r) => r.id === id)!;
    rec = await db.update("project-records", id, { data: { ...old.data, ...data } });
  } else rec = await db.create("project-records", { projectId, kind: ACTIVITY_KIND, data });
  const all = recs.filter((r) => r.kind === ACTIVITY_KIND && r.projectId === projectId && r.id !== rec.id).concat(rec);
  const shifts = reschedule(all.map(toActivity));
  const self = shifts.get(rec.id);
  for (const [rid, d] of shifts) {
    const r = all.find((x) => x.id === rid)!;
    // A new activity's baseline is where it lands after its links are applied
    const base = !id && rid === rec.id ? { baseStart: d.start, baseFinish: d.finish } : {};
    await db.update("project-records", rid, { data: { ...r.data, ...d, ...base } });
  }
  await invalidate();
  return { moved: [...shifts.keys()].filter((k) => k !== rec.id).length, self };
}
/** Apply reschedule() to stored records */
export async function pushFollowers(all: ProjectRecord[], except?: number) {
  const shifts = reschedule(all.map(toActivity));
  for (const [rid, d] of shifts) { const r = all.find((x) => x.id === rid)!; await db.update("project-records", rid, { data: { ...r.data, ...d } }); }
  return [...shifts.keys()].filter((k) => k !== except).length;
}

function riskTag(r: Risk, i: number) { return <Tag key={i} tone={r.tone === "muted" ? "muted" : r.tone}>{r.text}</Tag>; }

export function statusTags(a: Activity, rs: Risk[], t: string, base = true) {
  const out: ReactNode[] = [];
  if (isDone(a)) out.push(<Tag key="d" tone="good">Done</Tag>);
  else if (isLate(a, t)) out.push(<Tag key="l" tone="bad">Late {workdayDiff(a.finish, t)}d</Tag>);
  else if (shouldHaveStarted(a, t)) out.push(<Tag key="s" tone="warn">Not started</Tag>);
  else if (a.pct > 0) out.push(<Tag key="p" tone="info">{a.pct}%</Tag>);
  if (recentlyMoved(a, t)) out.push(<Tag key="m" tone="warn">GC moved {signed(a.moved)}</Tag>);
  if (base && !recentlyMoved(a, t) && isDate(a.baseFinish) && a.baseFinish !== a.finish) { const v = workdayDiff(a.baseFinish, a.finish); if (v) out.push(<Tag key="b" tone={v > 0 ? "bad" : "good"}>{signed(v)} vs baseline</Tag>); }
  rs.forEach((r, i) => out.push(riskTag(r, i)));
  return out;
}

export function ScheduleTab({ project }: { project: Project }) {
  const { pos, items } = useAll();
  const { data: recs } = useList("project-records");
  const { toast } = useToast();
  const [edit, setEdit] = useState<Partial<Activity> | null>(null);
  const [importing, setImporting] = useState(false);
  const [zoom, setZoom] = useState<"day" | "week">("day");
  const [busy, setBusy] = useState(false);
  const t = today();
  const acts = useMemo(() => activitiesOf(recs, project.id).sort((a, b) => (a.start || "9").localeCompare(b.start || "9") || a.code.localeCompare(b.code)), [recs, project.id]);
  const riskOf = useMemo(() => new Map(acts.map((a) => [a.id, risks(a, pos, items, t)])), [acts, pos, items, t]);

  const run = async (fn: () => Promise<string | void>) => {
    setBusy(true);
    try { const msg = await fn(); if (msg) toast({ title: msg }); }
    catch (e: any) { toast({ title: "Could not save", description: String(e?.message ?? e), variant: "destructive" }); }
    finally { setBusy(false); }
  };
  const submit = (v: Record<string, any>) => run(async () => {
    const name = String(v.name ?? "").trim();
    let start = String(v.start ?? ""), finish = String(v.finish ?? "") || start;
    if (!name || !isDate(start)) throw new Error("Give it a name and a start date.");
    if (finish < start) [start, finish] = [finish, start];
    const { id: _id, projectId: _p, ...rest } = v;
    const data = { ...rest, name, start, finish, code: String(v.code ?? "").trim(), crew: Number(v.crew || 0), pct: Math.max(0, Math.min(100, Number(v.pct || 0))), src: v.src === "GC" ? "GC" : "Own" };
    const isNew = !edit?.id;
    if (isNew) Object.assign(data, { baseStart: start, baseFinish: finish });
    const { moved, self } = await saveActivity(recs, project.id, edit?.id, data);
    setEdit(null);
    const bad = badPreds({ ...(edit as Activity), ...data } as Activity, acts);
    if (bad.length) return `Saved. Not found: ${bad.join(", ")}. Check the codes in "Starts after".`;
    const parts = [isNew ? "Activity added" : "Saved"];
    if (self) parts.push(`Starts ${short(self.start)}, after ${String(v.preds ?? "").split(/[,;]/)[0].trim()} finishes`);
    if (moved) parts.push(`Moved ${moved} activit${moved > 1 ? "ies" : "y"} that wait on this`);
    return parts.join(". ") + ".";
  });
  const move = (a: Activity, days: number) => run(async () => {
    const d = moveTo(a, addDays(a.start, days));
    const { moved, self } = await saveActivity(recs, project.id, a.id, d);
    const f = self ?? d;
    return `${a.name}: ${short(f.start)} to ${short(f.finish)}${self ? " (kept after what it waits on)" : ""}${moved ? `. Moved ${moved} that wait on it.` : ""}`;
  });
  const duplicate = (a: Activity) => run(async () => {
    const r = recs.find((x) => x.id === a.id)!;
    await db.create("project-records", { projectId: project.id, kind: ACTIVITY_KIND, data: { ...r.data, code: a.src === "Own" ? nextCode(acts) : "", gcId: "", src: "Own", name: `${a.name} (copy)`, moved: 0, movedOn: "", pct: 0 } });
    await invalidate(); setEdit(null); return "Copied";
  });
  const remove = (a: Activity) => { if (!confirm(`Delete "${a.name}"?`)) return; run(async () => { await db.remove("project-records", a.id); await invalidate(); setEdit(null); return "Deleted"; }); };
  const baseline = () => { if (!confirm("Save today's dates as the baseline? Later changes will show how many days each activity moved from it.")) return;
    run(async () => { for (const a of acts) { const r = recs.find((x) => x.id === a.id)!; await db.update("project-records", a.id, { data: { ...r.data, baseStart: a.start, baseFinish: a.finish } }); } await invalidate(); return "Baseline saved"; }); };
  const addNew = () => setEdit({ code: nextCode(acts), src: "Own", start: t, finish: t, crew: 2, pct: 0, preds: "", needs: "", notes: "", area: "", name: "" });

  const late = acts.filter((a) => isLate(a, t)).length;
  const atRisk = acts.filter((a) => (riskOf.get(a.id) ?? []).some((r) => r.tone === "bad")).length;
  const movedN = acts.filter((a) => recentlyMoved(a, t)).length;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        <div className="text-sm text-muted-foreground mr-auto">
          {acts.length} activit{acts.length === 1 ? "y" : "ies"}{late ? <span className="text-destructive"> · {late} late</span> : ""}{atRisk ? <span className="text-destructive"> · {atRisk} at risk</span> : ""}{movedN ? <span className="text-warn"> · {movedN} moved by GC</span> : ""}
        </div>
        <div className="inline-flex rounded-md border p-0.5 text-xs">{(["day", "week"] as const).map((z) => (
          <button key={z} onClick={() => setZoom(z)} className={`px-2.5 py-1 rounded ${zoom === z ? "bg-secondary font-medium" : "text-muted-foreground"}`} data-testid={`button-zoom-${z}`}>{z === "day" ? "Days" : "Weeks"}</button>))}</div>
        <Button size="sm" variant="outline" onClick={() => printLookahead(project, acts, riskOf, t)} disabled={!acts.length} data-testid="button-lookahead"><Printer className="h-4 w-4 mr-1" />3-week lookahead</Button>
        <Button size="sm" variant="outline" onClick={baseline} disabled={!acts.length || busy} data-testid="button-baseline"><Flag className="h-4 w-4 mr-1" />Save baseline</Button>
        <Button size="sm" variant="outline" onClick={() => setImporting(true)} data-testid="button-import-gc"><Upload className="h-4 w-4 mr-1" />Import GC schedule</Button>
        <Button size="sm" onClick={addNew} data-testid="button-add-activity"><Plus className="h-4 w-4 mr-1" />Add activity</Button>
      </div>

      {acts.length === 0 ? <Empty title="No schedule yet" body="Import the GC's schedule (CSV from P6, MS Project or Excel), then add your own activities and link them to the GC's with Starts after. When the GC moves a date, your activities move with it."
        action={<Button variant="outline" onClick={() => setImporting(true)}><Upload className="h-4 w-4 mr-1" />Import GC schedule</Button>} /> : (<>
        <Gantt acts={acts} zoom={zoom} today={t} riskOf={riskOf} onOpen={(a) => setEdit(a)} onMove={move} />
        <p className="text-xs text-muted-foreground -mt-2">Your activities are orange, the GC's are gray. On a computer, drag your bars to move them. Tap any bar to edit.</p>
        <div className="rounded-lg border overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{[["Code", "hidden md:table-cell"], ["Activity", ""], ["Start", ""], ["Finish", ""], ["Days", "hidden lg:table-cell"], ["Crew", "hidden lg:table-cell"], ["Status", ""], ["", ""]].map(([h, c]) => <th key={h} className={`text-left font-medium px-3 py-2 whitespace-nowrap ${c}`}>{h}</th>)}</tr></thead>
          <tbody className="divide-y">{acts.map((a) => (
            <tr key={a.id} className="hover:bg-muted/30" data-testid={`row-activity-${a.id}`}>
              <td className="px-3 py-2 text-xs tabular whitespace-nowrap hidden md:table-cell"><span className={`inline-block w-2 h-2 rounded-full mr-1.5 ${a.src === "GC" ? "bg-slate-400" : "bg-primary"}`} />{a.code || "—"}</td>
              <td className="px-3 py-2 min-w-[170px]"><button className="text-left font-medium hover:underline" onClick={() => setEdit(a)}>{a.name}</button>
                {(a.area || a.preds || a.code) && <div className="text-xs text-muted-foreground"><span className="md:hidden">{a.code}{(a.area || a.preds) && " · "}</span>{[a.area, a.preds && `after ${a.preds}`].filter(Boolean).join(" · ")}</div>}</td>
              <td className="px-3 py-2 tabular whitespace-nowrap">{fmtDate(a.start)}</td>
              <td className="px-3 py-2 tabular whitespace-nowrap">{fmtDate(a.finish)}</td>
              <td className="px-3 py-2 tabular hidden lg:table-cell">{workdays(a.start, a.finish)}</td>
              <td className="px-3 py-2 tabular hidden lg:table-cell">{a.crew || "—"}</td>
              <td className="px-3 py-2"><div className="flex flex-wrap gap-1 max-w-[280px]">{statusTags(a, riskOf.get(a.id) ?? [], t)}</div></td>
              <td className="px-3 py-2 whitespace-nowrap text-right">
                <Button size="icon" variant="ghost" onClick={() => setEdit(a)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => duplicate(a)} aria-label="Duplicate" disabled={busy}><Copy className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => remove(a)} aria-label="Delete" disabled={busy}><Trash2 className="h-4 w-4" /></Button>
              </td>
            </tr>))}</tbody>
        </table></div></>)}

      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit activity" : "New activity"} fields={FIELDS} initial={edit ?? {}} pending={busy} onSubmit={submit}
        extra={edit?.id ? <div className="flex flex-wrap gap-2 pt-1">
          <Button type="button" size="sm" variant="outline" onClick={() => duplicate(edit as Activity)} disabled={busy}><Copy className="h-4 w-4 mr-1" />Duplicate</Button>
          <Button type="button" size="sm" variant="outline" onClick={() => remove(edit as Activity)} disabled={busy}><Trash2 className="h-4 w-4 mr-1" />Delete</Button>
          {(riskOf.get(edit.id) ?? []).length > 0 && <div className="w-full flex flex-wrap gap-1 text-xs"><AlertTriangle className="h-4 w-4 text-warn" />{(riskOf.get(edit.id) ?? []).map(riskTag)}</div>}
        </div> : undefined} />
      <ImportDialog open={importing} onOpenChange={setImporting} project={project} recs={recs} acts={acts} onDone={(m) => toast({ title: m })} />
    </div>
  );
}

/* ---------- Gantt chart ---------- */

function Gantt({ acts, zoom, today: t, riskOf, onOpen, onMove }: { acts: Activity[]; zoom: "day" | "week"; today: string; riskOf: Map<number, Risk[]>; onOpen: (a: Activity) => void; onMove: (a: Activity, days: number) => void }) {
  const dayW = zoom === "day" ? 26 : 7;
  const [drag, setDrag] = useState<{ id: number; x: number; delta: number; moved: boolean } | null>(null);
  const dated = acts.filter((a) => isDate(a.start));
  const min = dated.reduce((m, a) => (a.start < m ? a.start : m), dated[0]?.start ?? t);
  const max = dated.reduce((m, a) => ((a.finish || a.start) > m ? a.finish || a.start : m), dated[0]?.finish ?? t);
  const from = weekStart(addDays(min, -3));
  const to = addDays(max, zoom === "day" ? 10 : 28);
  const n = daysBetween(from, to) + 1;
  const days = Array.from({ length: n }, (_, i) => addDays(from, i));
  const x = (d: string) => daysBetween(from, d) * dayW;
  const W = n * dayW;
  const scroller = useRef<HTMLDivElement>(null);
  // Open with today near the left edge
  useEffect(() => { const el = scroller.current; if (el && t > from && t < to) el.scrollLeft = Math.max(0, x(t) - 7 * dayW); }, [zoom, from]); // eslint-disable-line
  const left = "sticky left-0 z-10 bg-card border-r w-[150px] md:w-[240px] shrink-0 px-2 md:px-3";
  return (
    <div ref={scroller} className="rounded-lg border bg-card overflow-x-auto" data-testid="gantt">
      <div style={{ width: W }} className="min-w-full" >
        <div className="flex border-b bg-secondary text-[11px] text-muted-foreground sticky top-0 z-[3]">
          <div className={`${left} !bg-secondary py-1.5 font-medium flex items-end`}>Activity</div>
          <div className="relative h-10" style={{ width: W }}>
            {days.map((d, i) => {
              const first = i === 0 || d.slice(8) === "01";
              const mon = new Date(d + "T12:00:00").getDay() === 1;
              return (<div key={d}>
                {first && <div className="absolute top-0.5 font-medium text-foreground whitespace-nowrap" style={{ left: x(d) + 3 }}>{new Date(d + "T12:00:00").toLocaleDateString("en-US", { month: "short", year: zoom === "week" ? "2-digit" : undefined })}</div>}
                {zoom === "day" ? <div className={`absolute bottom-0.5 text-center ${isWorkday(d) ? "" : "opacity-50"} ${d === t ? "text-primary font-semibold" : ""}`} style={{ left: x(d), width: dayW }}>{Number(d.slice(8))}</div>
                  : mon && <div className="absolute bottom-0.5 whitespace-nowrap" style={{ left: x(d) + 2 }}>{short(d)}</div>}
              </div>);
            })}
          </div>
        </div>
        {acts.map((a) => {
          const has = isDate(a.start);
          const delta = drag?.id === a.id ? drag.delta : 0;
          const bx = has ? x(a.start) + delta * dayW : 0;
          const bw = has ? (daysBetween(a.start, a.finish || a.start) + 1) * dayW : 0;
          const late = isLate(a, t); const rs = riskOf.get(a.id) ?? [];
          const flag = rs.some((r) => r.tone === "bad") || late;
          const mile = has && a.start === a.finish && a.src === "GC" && /milestone|complete|dry.?in|substantial|tco|inspection/i.test(a.name);
          return (
            <div key={a.id} className="flex border-b last:border-b-0 h-9 items-stretch">
              <button className={`${left} text-left text-xs truncate flex items-center gap-1.5`} onClick={() => onOpen(a)} title={a.name}>
                {flag && <span className="w-1.5 h-1.5 rounded-full bg-destructive shrink-0" />}
                <span className="text-muted-foreground tabular shrink-0">{a.code}</span><span className="truncate">{a.name}</span>
              </button>
              <div className="relative" style={{ width: W }}>
                {zoom === "day" && days.map((d) => !isWorkday(d) && <div key={d} className="absolute inset-y-0 bg-muted/50" style={{ left: x(d), width: dayW }} />)}
                {t >= from && t <= to && <div className="absolute inset-y-0 w-0.5 bg-primary/60 z-[1]" style={{ left: x(t) + dayW / 2 }} />}
                {has && isDate(a.baseStart) && (a.baseStart !== a.start || a.baseFinish !== a.finish) && (
                  <div className="absolute bottom-1 h-1 rounded bg-foreground/25" style={{ left: x(a.baseStart), width: (daysBetween(a.baseStart, a.baseFinish || a.baseStart) + 1) * dayW }} title={`Baseline ${short(a.baseStart)} to ${short(a.baseFinish)}`} />)}
                {has && (mile ? (
                  <div className="absolute top-2 w-4 h-4 rotate-45 bg-slate-500 cursor-pointer" style={{ left: bx + dayW / 2 - 8 }} onClick={() => onOpen(a)} title={`${a.name} · ${fmtDate(a.start)}`} />
                ) : (
                  <div role="button" tabIndex={0} aria-label={`${a.name}, ${fmtDate(a.start)} to ${fmtDate(a.finish)}`}
                    title={`${a.name}\n${fmtDate(a.start)} to ${fmtDate(a.finish)} · ${workdays(a.start, a.finish)} workdays${a.crew ? ` · crew ${a.crew}` : ""}`}
                    className={`absolute top-1.5 h-6 rounded overflow-hidden select-none text-[11px] leading-6 px-1.5 whitespace-nowrap
                      ${a.src === "GC" ? "bg-slate-400/80 text-white dark:bg-slate-500" : "bg-primary text-primary-foreground cursor-grab active:cursor-grabbing"}
                      ${late ? "ring-2 ring-destructive" : ""} ${drag?.id === a.id && drag.moved ? "opacity-80 shadow-lg z-[2]" : ""}`}
                    style={{ left: bx, width: Math.max(bw, dayW) }}
                    onKeyDown={(e) => { if (e.key === "Enter") onOpen(a); }}
                    onPointerDown={(e) => { if (e.pointerType !== "mouse" || a.src === "GC") return; e.currentTarget.setPointerCapture(e.pointerId); setDrag({ id: a.id, x: e.clientX, delta: 0, moved: false }); }}
                    onPointerMove={(e) => { if (drag?.id !== a.id) return; const d = Math.round((e.clientX - drag.x) / dayW); if (d !== drag.delta || (!drag.moved && Math.abs(e.clientX - drag.x) > 4)) setDrag({ ...drag, delta: d, moved: drag.moved || Math.abs(e.clientX - drag.x) > 4 }); }}
                    onPointerUp={(e) => { if (drag?.id === a.id) { const dd = drag; setDrag(null); if (dd.moved) { if (dd.delta) onMove(a, dd.delta); } else onOpen(a); } else if (e.pointerType !== "mouse" || a.src === "GC") onOpen(a); }}
                    onPointerCancel={() => setDrag(null)}>
                    <div className="absolute inset-y-0 left-0 bg-black/20" style={{ width: `${a.pct}%` }} />
                    <span className="relative">{bw >= 60 ? a.name : ""}</span>
                  </div>
                ))}
                {has && bw < 60 && !mile && <div className="absolute top-1.5 text-[11px] leading-6 text-muted-foreground whitespace-nowrap pointer-events-none" style={{ left: bx + Math.max(bw, dayW) + 4 }}>{a.name}</div>}
              </div>
            </div>);
        })}
      </div>
    </div>
  );
}

/* ---------- GC schedule import ---------- */

function ImportDialog({ open, onOpenChange, project, recs, acts, onDone }: { open: boolean; onOpenChange: (o: boolean) => void; project: Project; recs: ProjectRecord[]; acts: Activity[]; onDone: (m: string) => void }) {
  const [text, setText] = useState("");
  const [only, setOnly] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const t = today();
  const parsed = useMemo(() => (text.trim() ? readGcSchedule(text, only) : null), [text, only]);
  const plan = useMemo(() => (parsed ? mergeGc(acts, parsed.rows, t) : null), [parsed, acts, t]);
  const file = async (f: File | undefined) => {
    setErr(""); if (!f) return;
    if (/\.(xlsx?|mpp|xer|pdf)$/i.test(f.name)) { setErr("That file type can't be read here. In P6, MS Project or Excel, use Save As or Export and choose CSV, then pick that file."); return; }
    setText(await f.text());
  };
  const go = async () => {
    if (!plan) return; setBusy(true);
    try {
      if (plan.creates.length) await db.createMany("project-records", plan.creates.map((data) => ({ projectId: project.id, kind: ACTIVITY_KIND, data })));
      for (const u of plan.updates) { const r = recs.find((x) => x.id === u.id)!; await db.update("project-records", u.id, { data: { ...r.data, ...u.data } }); }
      const fresh = await db.list("project-records");
      const pushed = await pushFollowers(fresh.filter((r) => r.kind === ACTIVITY_KIND && r.projectId === project.id));
      await invalidate();
      const moved = plan.updates.filter((u) => u.moved).length;
      onDone(`Imported: ${plan.creates.length} new, ${plan.updates.length} updated${moved ? ` (${moved} moved)` : ""}${pushed ? `. ${pushed} of your activities moved with them.` : "."}`);
      setText(""); onOpenChange(false);
    } catch (e: any) { setErr(String(e?.message ?? e)); }
    finally { setBusy(false); }
  };
  const colName = (i: number) => (parsed && i >= 0 ? (readHeader(text)[i] ?? "") : "not found");
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-2xl max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Import GC schedule</DialogTitle></DialogHeader>
        <div className="space-y-3 text-sm">
          <p className="text-muted-foreground">Export the GC's schedule as CSV from P6, MS Project or Excel, then pick the file. You can also copy the rows in Excel and paste them below. Import again whenever the GC sends an update: activities are matched by ID and moved dates are flagged.</p>
          <div className="flex flex-wrap items-center gap-2">
            <Input type="file" accept=".csv,.txt,.tsv,text/csv" className="max-w-xs" onChange={(e) => file(e.target.files?.[0])} data-testid="input-gc-file" />
            {text && <Button size="sm" variant="ghost" onClick={() => setText("")}>Clear</Button>}
          </div>
          <Textarea rows={5} placeholder={"Or paste here, header row first:\nActivity ID, Activity Name, Start, Finish"} value={text} onChange={(e) => setText(e.target.value)} className="font-mono text-xs" data-testid="input-gc-text" />
          <div className="space-y-1"><Label htmlFor="gc-only">Only rows containing (optional)</Label>
            <Input id="gc-only" placeholder="e.g. HVAC, duct, mechanical, roof, ceiling" value={only} onChange={(e) => setOnly(e.target.value)} />
            <p className="text-xs text-muted-foreground">Keeps your schedule to what affects you. Separate words with commas.</p></div>
          {err && <p className="text-destructive">{err}</p>}
          {parsed && (parsed.rows.length === 0 ? <p className="text-destructive">No activities found. The first row needs column names like Activity Name, Start and Finish.</p> : plan && (
            <div className="rounded-md border p-3 space-y-2 bg-muted/30">
              <div className="text-xs text-muted-foreground">Columns used: ID = {colName(parsed.cols.id)}, Name = {colName(parsed.cols.name)}, Start = {colName(parsed.cols.start)}, Finish = {colName(parsed.cols.finish)}{parsed.skipped ? ` · ${parsed.skipped} rows without dates skipped` : ""}</div>
              <div className="flex flex-wrap gap-2"><Tag tone="info">{plan.creates.length} new</Tag><Tag tone={plan.updates.length ? "warn" : "muted"}>{plan.updates.length} changed</Tag><Tag>{plan.same} unchanged</Tag>{plan.missing > 0 && <Tag>{plan.missing} not in this file (kept)</Tag>}</div>
              {plan.updates.filter((u) => u.moved).slice(0, 8).map((u) => <div key={u.id} className="text-xs"><span className={u.moved > 0 ? "text-destructive" : "text-good"}>{signed(u.moved)}</span> {u.name}</div>)}
              {plan.creates.slice(0, 5).map((c, i) => <div key={i} className="text-xs text-muted-foreground">New: {c.gcId ? `${c.gcId} · ` : ""}{c.name} · {short(c.start)} to {short(c.finish)}</div>)}
              {plan.creates.length > 5 && <div className="text-xs text-muted-foreground">…and {plan.creates.length - 5} more</div>}
            </div>))}
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button onClick={go} disabled={busy || !plan || (!plan.creates.length && !plan.updates.length)} data-testid="button-import-go">{busy ? "Importing…" : "Import"}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
function readHeader(text: string) {
  const first = text.split(/\r?\n/).find((l) => /start|finish|name/i.test(l)) ?? "";
  const sep = first.includes("\t") ? "\t" : first.split(";").length > first.split(",").length ? ";" : ",";
  return first.split(sep).map((c) => c.replace(/^"|"$/g, "").trim());
}

/* ---------- 3-week lookahead PDF ---------- */

export function lookaheadHtml(acts: Activity[], riskOf: Map<number, Risk[]>, t: string, showProject?: (a: Activity) => string) {
  const list = lookahead(acts, t, 3);
  const start = lookaheadStart(t);
  const cols = Array.from({ length: 15 }, (_, i) => addDays(start, Math.floor(i / 5) * 7 + (i % 5)));
  const crew = crewByWeek(acts, start, 3);
  const head = `<tr><th rowspan="2">Activity</th><th rowspan="2" class="num">Crew</th>${[0, 1, 2].map((w) => `<th colspan="5" class="wk">Week of ${short(addDays(start, w * 7))}</th>`).join("")}<th rowspan="2">Waits on / notes</th></tr>
    <tr>${cols.map((d) => `<th class="dy${d === t ? " td" : ""}">${"MTWTF"[(new Date(d + "T12:00:00").getDay() + 6) % 7]}<br>${Number(d.slice(8))}</th>`).join("")}</tr>`;
  const rows = list.map((a) => {
    const rs = (riskOf.get(a.id) ?? []).filter((r) => r.tone !== "muted").map((r) => r.text);
    const note = [a.src === "GC" ? "GC activity" : "", isLate(a, t) ? "LATE" : "", recentlyMoved(a, t) ? `GC moved ${signed(a.moved)}` : "", ...rs, a.notes].filter(Boolean).join(" · ");
    return `<tr><td><b>${esc(a.code)}</b> ${esc(a.name)}${showProject ? `<div class="sub">${esc(showProject(a))}</div>` : a.area ? `<div class="sub">${esc(a.area)}</div>` : ""}</td><td class="num">${a.crew || ""}</td>
      ${cols.map((d) => `<td class="c${a.start <= d && (a.finish || a.start) >= d ? (a.src === "GC" ? " gc" : " on") : ""}"></td>`).join("")}<td class="sub">${esc(note)}</td></tr>`;
  }).join("");
  return `<style>@page{size:landscape;margin:0.4in}table.la{width:100%;border-collapse:collapse;font-size:12px}table.la th,table.la td{border:1px solid #ddd;padding:4px 6px;vertical-align:top}
    table.la th{background:#f4f7fa;font-weight:600;text-align:left}th.wk,th.dy{text-align:center}th.dy{width:22px;font-weight:500;font-size:10px}th.td{background:#fde2d4}
    td.c{padding:0}td.on{background:#c2410c}td.gc{background:#94a3b8}.sub{color:#596675;font-size:11px}.num{text-align:right}</style>
    <table class="la"><thead>${head}</thead><tbody>${rows || `<tr><td colspan="18">Nothing scheduled in the next three weeks.</td></tr>`}</tbody>
    <tfoot><tr><td><b>Peak crew</b></td><td></td>${crew.map((w) => `<td colspan="5" class="num"><b>${w.total || "—"}</b></td>`).join("")}<td></td></tr></tfoot></table>`;
}
function printLookahead(p: Project, acts: Activity[], riskOf: Map<number, Risk[]>, t: string) {
  printDoc("3-WEEK LOOKAHEAD", `${p.number} · ${p.name} · ${fmtDate(lookaheadStart(t))} to ${fmtDate(addDays(lookaheadStart(t), 18))}`, lookaheadHtml(acts, riskOf, t));
}
