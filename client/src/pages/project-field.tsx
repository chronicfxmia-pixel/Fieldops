import { printDoc, esc } from "@/lib/print";
import { useState, type ReactNode } from "react";
import { Pencil, Plus, Trash2, ListChecks, Printer } from "lucide-react";
import { useSave, useRemove, useList, db } from "@/lib/data";
import { queryClient } from "@/lib/queryClient";
import { money, fmtDate, daysUntil, today, nextNumber, addDays } from "@/lib/calc";
import { Tag, statusTone, RecordDialog, Empty, type Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { useToast } from "@/hooks/use-toast";
import type { DailyReport, PurchaseOrder, LienWaiver, CloseoutItem } from "@shared/schema";

type Col<T> = { h: string; cell: (r: T) => ReactNode; cls?: string };

function RecordTable<T extends { id: number }>({ rows, cols, onEdit, onDelete, testKey }: { rows: T[]; cols: Col<T>[]; onEdit: (r: T) => void; onDelete: (r: T) => void; testKey: string }) {
  return (
    <div className="rounded-lg border overflow-x-auto">
      <table className="w-full text-sm">
        <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
          {cols.map((c) => <th key={c.h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{c.h}</th>)}<th />
        </tr></thead>
        <tbody className="divide-y">
          {rows.map((r) => (
            <tr key={r.id} data-testid={`row-${testKey}-${r.id}`}>
              {cols.map((c) => <td key={c.h} className={`px-3 py-2 align-top ${c.cls ?? ""}`}>{c.cell(r)}</td>)}
              <td className="px-3 py-2 whitespace-nowrap text-right align-top">
                <Button size="icon" variant="ghost" onClick={() => onEdit(r)} aria-label="Edit" data-testid={`button-edit-${testKey}-${r.id}`}><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => onDelete(r)} aria-label="Delete" data-testid={`button-delete-${testKey}-${r.id}`}><Trash2 className="h-4 w-4" /></Button>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function Bar({ left, children }: { left: ReactNode; children: ReactNode }) {
  return <div className="flex flex-wrap gap-2 justify-between items-center mb-3"><div className="text-sm text-muted-foreground">{left}</div><div className="flex gap-2">{children}</div></div>;
}

/* ---------------- Daily field reports ---------------- */
const WEATHER = ["Sunny", "Partly cloudy", "Cloudy", "Rain", "Thunderstorms", "Windy", "Hot (heat advisory)", "Hurricane watch/warning"];
const REPORT_FIELDS: Field[] = [
  { name: "reportDate", label: "Date", type: "date", half: true },
  { name: "author", label: "Foreman / author", half: true },
  { name: "weather", label: "Weather", type: "select", options: WEATHER, half: true },
  { name: "crewCount", label: "Crew on site", type: "number", half: true },
  { name: "hours", label: "Total man-hours", type: "number", half: true },
  { name: "visitors", label: "Inspections / visitors", half: true },
  { name: "workPerformed", label: "Work performed", type: "textarea" },
  { name: "delays", label: "Delays, issues, extra work", type: "textarea" },
  { name: "safety", label: "Safety (toolbox talk, incidents, near misses)", type: "textarea" },
];

export function DailyReportsTab({ rows, projectId, projectName }: { rows: DailyReport[]; projectId: number; projectName: string }) {
  const save = useSave("daily-reports"); const remove = useRemove("daily-reports");
  const [edit, setEdit] = useState<Partial<DailyReport> | null>(null);
  const list = [...rows].sort((a, b) => b.reportDate.localeCompare(a.reportDate));
  const hrs = list.reduce((s, r) => s + Number(r.hours || 0), 0);
  const hasToday = list.some((r) => r.reportDate === today());
  const print = (r: DailyReport) => {
    printDoc("Daily Field Report", `${projectName} · ${fmtDate(r.reportDate)}`, `
      <table><tr><td><b>Date</b></td><td>${fmtDate(r.reportDate)}</td><td><b>Weather</b></td><td>${esc(r.weather)}</td></tr><tr><td><b>Foreman</b></td><td>${esc(r.author)}</td><td><b>Crew / hours</b></td><td>${r.crewCount} / ${r.hours}</td></tr></table>
      <h2>Work performed</h2><div>${esc(r.workPerformed) || "—"}</div><h2>Delays &amp; issues</h2><div>${esc(r.delays) || "None"}</div>
      <h2>Safety</h2><div>${esc(r.safety) || "—"}</div><h2>Inspections / visitors</h2><div>${esc(r.visitors) || "None"}</div>
      <p style="margin-top:48px">Signature: ______________________</p>`);
  };
  return (
    <div>
      <Bar left={<>{list.length} reports · {Math.round(hrs)} man-hours logged{!hasToday && list.length > 0 && <span className="text-amber-600 dark:text-amber-400"> · no report for today yet</span>}</>}>
        <Button size="sm" onClick={() => setEdit({ projectId, reportDate: today(), weather: "Sunny", crewCount: 0, hours: 0 })} data-testid="button-add-report"><Plus className="h-4 w-4 mr-1" />New daily report</Button>
      </Bar>
      {list.length === 0 ? <Empty title="No daily reports yet" body="Have the foreman log crew, hours, work done and any delays each day. It's your best evidence in a delay claim or backcharge dispute." /> : (
        <RecordTable testKey="report" rows={list} onEdit={setEdit} onDelete={(r) => confirm(`Delete daily report for ${fmtDate(r.reportDate)}?`) && remove.mutate(r.id)} cols={[
          { h: "Date", cell: (r) => fmtDate(r.reportDate), cls: "whitespace-nowrap tabular" },
          { h: "Weather", cell: (r) => r.weather || "—", cls: "whitespace-nowrap text-xs" },
          { h: "Crew", cell: (r) => r.crewCount, cls: "tabular" },
          { h: "Hours", cell: (r) => r.hours, cls: "tabular" },
          { h: "Work performed", cell: (r) => <div className="min-w-[240px]"><div className="line-clamp-2">{r.workPerformed || "—"}</div>{r.delays && <div className="text-xs text-destructive line-clamp-1">Delay: {r.delays}</div>}</div> },
          { h: "Print", cell: (r) => <Button size="icon" variant="ghost" onClick={() => print(r)} aria-label="Print"><Printer className="h-4 w-4" /></Button> },
        ]} />
      )}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit daily report" : "New daily report"} fields={REPORT_FIELDS} initial={edit ?? {}} pending={save.isPending}
        onSubmit={(v) => save.mutate({ ...edit, ...v } as any, { onSuccess: () => setEdit(null) })} />
    </div>
  );
}

/* ---------------- Purchase orders ---------------- */
export const PO_STATUSES = ["Draft", "Issued", "Partially received", "Received", "Invoiced", "Closed", "Cancelled"];
export const poLate = (p: PurchaseOrder) => ["Draft", "Issued", "Partially received"].includes(p.status) && !!p.needBy && daysUntil(p.needBy) < 0;
const PO_FIELDS: Field[] = [
  { name: "number", label: "PO number", half: true },
  { name: "status", label: "Status", type: "select", options: PO_STATUSES, half: true },
  { name: "vendor", label: "Vendor / supplier" },
  { name: "description", label: "Description", type: "textarea" },
  { name: "costCode", label: "Cost code", half: true },
  { name: "amount", label: "Amount ($)", type: "number", half: true },
  { name: "issuedDate", label: "Issued", type: "date", half: true },
  { name: "needBy", label: "Needed on site by", type: "date", half: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

export function PurchaseOrdersTab({ rows, projectId, projectNumber }: { rows: PurchaseOrder[]; projectId: number; projectNumber: string }) {
  const save = useSave("purchase-orders"); const remove = useRemove("purchase-orders");
  const { data: vendors } = useList("vendors");
  const vendorNames = Array.from(new Set([...vendors.map((v) => v.name), ...rows.map((r) => r.vendor).filter(Boolean)]));
  const [edit, setEdit] = useState<Partial<PurchaseOrder> | null>(null);
  const list = [...rows].sort((a, b) => b.number.localeCompare(a.number));
  const committed = list.filter((p) => !["Draft", "Cancelled"].includes(p.status)).reduce((s, p) => s + Number(p.amount || 0), 0);
  const late = list.filter(poLate).length;
  const prefix = `${projectNumber}-PO-`;
  return (
    <div>
      <Bar left={<>{list.length} POs · {money(committed)} committed{late > 0 && <span className="text-destructive"> · {late} late delivery</span>}</>}>
        <Button size="sm" onClick={() => setEdit({ projectId, number: nextNumber(list.map((p) => p.number), prefix), status: "Draft", issuedDate: today(), needBy: addDays(14), amount: 0 })} data-testid="button-add-po"><Plus className="h-4 w-4 mr-1" />New PO</Button>
      </Bar>
      {list.length === 0 ? <Empty title="No purchase orders yet" body="Track equipment and material buys so committed cost shows up before the invoice does, and late deliveries get flagged." /> : (
        <RecordTable testKey="po" rows={list} onEdit={setEdit} onDelete={(r) => confirm(`Delete ${r.number || "this PO"}?`) && remove.mutate(r.id)} cols={[
          { h: "PO #", cell: (r) => r.number || "—", cls: "whitespace-nowrap text-xs tabular" },
          { h: "Vendor", cell: (r) => <div className="min-w-[180px]">{r.vendor}{r.description && <div className="text-xs text-muted-foreground line-clamp-1">{r.description}</div>}</div> },
          { h: "Cost code", cell: (r) => r.costCode || "—", cls: "text-xs whitespace-nowrap" },
          { h: "Amount", cell: (r) => money(r.amount), cls: "tabular whitespace-nowrap" },
          { h: "Need by", cell: (r) => <span className={poLate(r) ? "text-destructive font-medium" : ""}>{fmtDate(r.needBy)}{poLate(r) && ` · ${-daysUntil(r.needBy)}d late`}</span>, cls: "text-xs whitespace-nowrap tabular" },
          { h: "Status", cell: (r) => <Tag tone={poLate(r) ? "bad" : statusTone(r.status)}>{r.status}</Tag> },
        ]} />
      )}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit purchase order" : "New purchase order"} fields={vendorNames.length ? PO_FIELDS.map((f) => f.name === "vendor" ? { ...f, type: "select" as const, options: vendorNames } : f) : PO_FIELDS} initial={edit ?? {}} pending={save.isPending}
        onSubmit={(v) => { if (!String(v.vendor ?? "").trim()) return; save.mutate({ ...edit, ...v } as any, { onSuccess: () => setEdit(null) }); }} />
    </div>
  );
}

/* ---------------- Lien waivers ---------------- */
const WAIVER_TYPES = ["Conditional Progress", "Unconditional Progress", "Conditional Final", "Unconditional Final"];
const WAIVER_STATUSES = ["Needed", "Requested", "Received", "Sent", "Executed"];
const WAIVER_FIELDS: Field[] = [
  { name: "direction", label: "Direction", type: "select", options: ["Outgoing", "Incoming"], half: true },
  { name: "waiverType", label: "Type", type: "select", options: WAIVER_TYPES, half: true },
  { name: "party", label: "GC / owner (outgoing) or sub / supplier (incoming)" },
  { name: "amount", label: "Amount ($)", type: "number", half: true },
  { name: "throughDate", label: "Through date", type: "date", half: true },
  { name: "payAppNumber", label: "Pay app # (0 = none)", type: "number", half: true },
  { name: "status", label: "Status", type: "select", options: WAIVER_STATUSES, half: true },
  { name: "notes", label: "Notes", type: "textarea" },
];
export const waiverOpen = (w: LienWaiver) => !["Received", "Executed"].includes(w.status) && !(w.direction === "Outgoing" && w.status === "Sent");

export function LienWaiversTab({ rows, projectId, client }: { rows: LienWaiver[]; projectId: number; client: string }) {
  const save = useSave("lien-waivers"); const remove = useRemove("lien-waivers");
  const [edit, setEdit] = useState<Partial<LienWaiver> | null>(null);
  const list = [...rows].sort((a, b) => b.throughDate.localeCompare(a.throughDate));
  const open = list.filter(waiverOpen).length;
  return (
    <div>
      <Bar left={<>{list.length} waivers · {open} outstanding · Florida uses the statutory forms in s. 713.20, F.S.</>}>
        <Button size="sm" variant="outline" onClick={() => setEdit({ projectId, direction: "Incoming", waiverType: "Conditional Progress", status: "Requested", throughDate: today(), amount: 0 })} data-testid="button-add-waiver-in"><Plus className="h-4 w-4 mr-1" />From sub/supplier</Button>
        <Button size="sm" onClick={() => setEdit({ projectId, direction: "Outgoing", party: client, waiverType: "Conditional Progress", status: "Needed", throughDate: today(), amount: 0 })} data-testid="button-add-waiver"><Plus className="h-4 w-4 mr-1" />To GC/owner</Button>
      </Bar>
      {list.length === 0 ? <Empty title="No lien waivers yet" body="Log the waivers you give the GC with each pay app, and collect waivers from your subs and suppliers before you pay them." /> : (
        <RecordTable testKey="waiver" rows={list} onEdit={setEdit} onDelete={(r) => confirm("Delete this lien waiver?") && remove.mutate(r.id)} cols={[
          { h: "Direction", cell: (r) => <Tag tone={r.direction === "Outgoing" ? "info" : "muted"}>{r.direction === "Outgoing" ? "To GC" : "From sub"}</Tag> },
          { h: "Party", cell: (r) => <div className="min-w-[160px]">{r.party || "—"}</div> },
          { h: "Type", cell: (r) => r.waiverType, cls: "text-xs whitespace-nowrap" },
          { h: "Through", cell: (r) => fmtDate(r.throughDate), cls: "text-xs whitespace-nowrap tabular" },
          { h: "Amount", cell: (r) => money(r.amount), cls: "tabular whitespace-nowrap" },
          { h: "Pay app", cell: (r) => (r.payAppNumber ? `#${r.payAppNumber}` : "—"), cls: "text-xs" },
          { h: "Status", cell: (r) => <Tag tone={waiverOpen(r) ? "warn" : "good"}>{r.status}</Tag> },
        ]} />
      )}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit lien waiver" : "New lien waiver"} fields={WAIVER_FIELDS} initial={edit ?? {}} pending={save.isPending}
        onSubmit={(v) => save.mutate({ ...edit, ...v, payAppNumber: Number(v.payAppNumber) > 0 ? Number(v.payAppNumber) : null } as any, { onSuccess: () => setEdit(null) })} />
    </div>
  );
}

/* ---------------- Closeout checklist ---------------- */
export const STANDARD_CLOSEOUT: [string, string][] = [
  ["Documents", "O&M manuals submitted (bound + PDF)"],
  ["Documents", "As-built drawings / redlines submitted"],
  ["Documents", "Equipment warranties and start-up reports"],
  ["Documents", "Contractor 1-year warranty letter"],
  ["Testing", "Test, adjust & balance (TAB) report approved"],
  ["Testing", "Duct leakage / pressure test reports"],
  ["Testing", "Refrigerant pipe pressure test & evacuation logs"],
  ["Testing", "Controls / BAS point-to-point checkout"],
  ["Inspections", "Final mechanical inspection passed (permit closed)"],
  ["Inspections", "Fire/smoke damper inspection report"],
  ["Inspections", "Punch list complete and signed off"],
  ["Turnover", "Owner training completed (sign-in sheet)"],
  ["Turnover", "Attic stock / spare filters delivered (signed receipt)"],
  ["Turnover", "Filters replaced at turnover"],
  ["Turnover", "Equipment tags and valve charts installed"],
  ["Financial", "All change orders executed"],
  ["Financial", "Final pay app submitted"],
  ["Financial", "Final lien waivers from all subs & suppliers"],
  ["Financial", "Final (unconditional) lien waiver to GC"],
  ["Financial", "Retainage billed and collected"],
];
const CLOSE_FIELDS: Field[] = [
  { name: "item", label: "Item" },
  { name: "category", label: "Category", type: "select", options: ["Documents", "Testing", "Inspections", "Turnover", "Financial", "Other"], half: true },
  { name: "dueDate", label: "Due", type: "date", half: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

export function CloseoutTab({ rows, projectId }: { rows: CloseoutItem[]; projectId: number }) {
  const save = useSave("closeout-items"); const remove = useRemove("closeout-items");
  const { toast } = useToast();
  const [edit, setEdit] = useState<Partial<CloseoutItem> | null>(null);
  const [loading, setLoading] = useState(false);
  const list = [...rows].sort((a, b) => Number(a.done) - Number(b.done) || a.sort - b.sort);
  const done = list.filter((r) => r.done).length;
  const pctDone = list.length ? Math.round((done / list.length) * 100) : 0;
  const loadStandard = async () => {
    if (loading) return; setLoading(true);
    try {
      const have = new Set(list.map((r) => r.item));
      const add = STANDARD_CLOSEOUT.filter(([, i]) => !have.has(i)).map(([category, item], n) => ({ projectId, category, item, done: false, dueDate: "", notes: "", sort: list.length + n }));
      if (add.length) await db.createMany("closeout-items", add as any);
      await queryClient.invalidateQueries({ queryKey: ["/api/closeout-items"] });
      toast({ title: add.length ? `Added ${add.length} closeout items` : "Standard checklist already loaded" });
    } catch (e: any) { toast({ title: "Couldn't load checklist", description: e.message, variant: "destructive" }); }
    finally { setLoading(false); }
  };
  const cats = Array.from(new Set(list.map((r) => r.category)));
  return (
    <div>
      <Bar left={<>{done} of {list.length} done · {pctDone}%</>}>
        <Button size="sm" variant="outline" onClick={loadStandard} disabled={loading} data-testid="button-load-closeout"><ListChecks className="h-4 w-4 mr-1" />{loading ? "Loading…" : "Load standard checklist"}</Button>
        <Button size="sm" onClick={() => setEdit({ projectId, category: "Other", done: false, sort: list.length })} data-testid="button-add-closeout"><Plus className="h-4 w-4 mr-1" />Add item</Button>
      </Bar>
      {list.length > 0 && <div className="h-2 rounded-full bg-muted mb-4 overflow-hidden"><div className="h-full bg-primary transition-all" style={{ width: `${pctDone}%` }} /></div>}
      {list.length === 0 ? <Empty title="No closeout items yet" body="Load the standard mechanical closeout checklist (O&M manuals, TAB report, warranties, final inspection, lien waivers, retainage) and tick items off as you go." /> : (
        <div className="space-y-4">
          {cats.map((c) => (
            <div key={c} className="rounded-lg border bg-card">
              <div className="px-4 py-2 border-b text-xs font-medium text-muted-foreground uppercase tracking-wide">{c}</div>
              <ul className="divide-y">
                {list.filter((r) => r.category === c).map((r) => { const late = !r.done && r.dueDate && daysUntil(r.dueDate) < 0; return (
                  <li key={r.id} className="flex items-start gap-3 px-4 py-2" data-testid={`row-closeout-${r.id}`}>
                    <Checkbox className="mt-0.5" checked={r.done} onCheckedChange={(v) => save.mutate({ id: r.id, done: !!v } as any)} data-testid={`check-closeout-${r.id}`} aria-label={r.item} />
                    <div className="flex-1 min-w-0">
                      <div className={`text-sm ${r.done ? "line-through text-muted-foreground" : ""}`}>{r.item}</div>
                      {(r.notes || r.dueDate) && <div className={`text-xs ${late ? "text-destructive" : "text-muted-foreground"}`}>{r.dueDate && `Due ${fmtDate(r.dueDate)}`}{r.dueDate && r.notes && " · "}{r.notes}</div>}
                    </div>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setEdit(r)} aria-label="Edit"><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => confirm(`Remove "${r.item}"?`) && remove.mutate(r.id)} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></Button>
                  </li>); })}
              </ul>
            </div>
          ))}
        </div>
      )}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit closeout item" : "New closeout item"} fields={CLOSE_FIELDS} initial={edit ?? {}} pending={save.isPending}
        onSubmit={(v) => { if (!String(v.item ?? "").trim()) return; save.mutate({ ...edit, ...v } as any, { onSuccess: () => setEdit(null) }); }} />
    </div>
  );
}
