import { useState } from "react";
import { Link, useRoute, useLocation } from "wouter";
import { ArrowLeft, Pencil, Plus, Trash2, Printer, Calculator, GitCompare } from "lucide-react";
import { coBreakdown, printRfi, printCo, PR_KEYS, PR_LABELS, PR_DEFAULTS } from "@/lib/changes";
import { useAll, useSave, useRemove } from "@/lib/data";
import { projectMetrics, health, marginText, money, pct, fmtDate, daysUntil, isOpen, today, nextNumber } from "@/lib/calc";
import { PageHeader, Kpi, Tag, statusTone, RecordDialog, Empty, Loading, type Field } from "@/components/common";
import { PROJECT_FIELDS } from "./projects";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import type { LogItem, BudgetLine, PayApp } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";
import { RecordsTab, RECORD_KINDS } from "./project-records";
import { ScheduleTab } from "./project-schedule";
import { DailyReportsTab, PurchaseOrdersTab, LienWaiversTab, CloseoutTab, poLate, waiverOpen } from "./project-field";

const LOGS = {
  rfi: { label: "RFIs", single: "RFI", prefix: "RFI-", statuses: ["Open", "Submitted", "Answered", "Closed"], assignee: "Ball in court" },
  submittal: { label: "Submittals", single: "Submittal", prefix: "", statuses: ["Open", "Submitted", "Approved", "Approved as Noted", "Revise & Resubmit", "Rejected"], assignee: "Ball in court" },
  co: { label: "Change orders", single: "Change order", prefix: "COR-", statuses: ["Pending", "Submitted", "Approved", "Rejected", "Void"], assignee: "Owner" },
  task: { label: "Tasks", single: "Task", prefix: "", statuses: ["Open", "Done"], assignee: "Assigned to" },
} as const;
type Kind = keyof typeof LOGS;

function logFields(kind: Kind): Field[] {
  const c = LOGS[kind];
  const f: Field[] = [
    { name: "number", label: "Number", half: true },
    { name: "status", label: "Status", type: "select", options: [...c.statuses], half: true },
    { name: "title", label: kind === "task" ? "Task" : "Subject" },
    { name: "assignee", label: c.assignee, half: true },
    { name: "dueDate", label: "Due", type: "date", half: true },
  ];
  if (kind === "rfi") {
    f.push({ name: "ref", label: "Drawing / spec reference", half: true }, { name: "costImpact", label: "Cost impact", type: "select", options: ["Unknown", "No", "Yes"], half: true },
      { name: "question", label: "Question", type: "textarea" }, { name: "answer", label: "Response from architect / engineer", type: "textarea" },
      { name: "scheduleDays", label: "Schedule impact (days)", type: "number", half: true });
  }
  if (kind === "co") {
    f.push({ name: "ref", label: "Reference (RFI, drawing revision, directive)", half: true }, { name: "scheduleDays", label: "Schedule impact (days)", type: "number", half: true },
      ...PR_KEYS.map((k) => ({ name: `pr_${k}`, label: PR_LABELS[k], type: "number" as const, half: true })),
      { name: "amount", label: "Amount ($), calculated from pricing above when filled", type: "number", half: true });
  }
  f.push({ name: "notes", label: kind === "co" ? "Description of change" : "Notes", type: "textarea" });
  return f;
}

function LogTable({ kind, items, projectId, projectName }: { kind: Kind; items: LogItem[]; projectId: number; projectName: string }) {
  const { toast } = useToast();
  const save = useSave("log-items");
  const remove = useRemove("log-items");
  const [edit, setEdit] = useState<Partial<LogItem> | null>(null);
  const c = LOGS[kind];
  const list = items.filter((i) => i.kind === kind).sort((a, b) => Number(isOpen(b)) - Number(isOpen(a)) || a.dueDate.localeCompare(b.dueDate));
  const next = nextNumber(list.map((i) => i.number), c.prefix);
  const toCor = (r: LogItem) => {
    const num = nextNumber(items.filter((x) => x.kind === "co").map((x) => x.number), "COR-");
    save.mutate({ kind: "co", projectId, number: num, status: "Pending", title: r.title, ref: r.number, notes: r.answer || r.question, createdDate: today(), scheduleDays: r.scheduleDays, pricing: { ...PR_DEFAULTS } } as any,
      { onSuccess: () => toast({ title: `${num} created`, description: "Open the Change orders tab to price it." }) });
  };
  const open = (i: Partial<LogItem>) => {
    const pr = { ...(i.id ? {} : PR_DEFAULTS), ...((i.pricing as any) ?? {}) };
    setEdit({ ...i, ...(kind === "co" ? Object.fromEntries(PR_KEYS.map((k) => [`pr_${k}`, pr[k] ?? ""])) : {}) } as any);
  };
  const submit = (v: Record<string, any>) => {
    const out: Record<string, any> = { ...edit, ...v };
    if (kind === "co") {
      const pricing: Record<string, number> = {};
      for (const k of PR_KEYS) { pricing[k] = Number(out[`pr_${k}`] || 0); delete out[`pr_${k}`]; }
      const t = coBreakdown(pricing).total;
      out.pricing = pricing;
      if (pricing.laborHours || pricing.material || pricing.equipment || pricing.sub) out.amount = Math.round(t * 100) / 100;
    }
    save.mutate(out as any, { onSuccess: () => setEdit(null) });
  };
  return (
    <div>
      <div className="flex justify-between items-center mb-3">
        <div className="text-sm text-muted-foreground">{list.filter(isOpen).length} open · {list.length} total{kind === "co" && ` · ${money(list.filter((i) => i.status === "Approved").reduce((s, i) => s + i.amount, 0))} approved`}</div>
        <Button size="sm" onClick={() => open({ kind, projectId, number: c.prefix || kind === "task" ? (kind === "task" ? "" : next) : "", status: c.statuses[0], createdDate: today() })} data-testid={`button-add-${kind}`}><Plus className="h-4 w-4 mr-1" />Add {c.single.toLowerCase()}</Button>
      </div>
      {list.length === 0 ? <Empty title={`No ${c.label.toLowerCase()} yet`} body="Add one here, or log it straight from an email in the Inbox." /> : (
        <div className="rounded-lg border overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>
              {["#", kind === "task" ? "Task" : "Subject", c.assignee, "Due", ...(kind === "co" ? ["Amount"] : []), "Status", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}
            </tr></thead>
            <tbody className="divide-y">
              {list.map((i) => { const d = daysUntil(i.dueDate); const late = isOpen(i) && d < 0; return (
                <tr key={i.id} data-testid={`row-${kind}-${i.id}`}>
                  <td className="px-3 py-2 tabular whitespace-nowrap text-xs">{i.number || "—"}</td>
                  <td className="px-3 py-2 min-w-[220px]">{i.title}{i.notes && <div className="text-xs text-muted-foreground line-clamp-1">{i.notes}</div>}</td>
                  <td className="px-3 py-2 text-xs whitespace-nowrap">{i.assignee || "—"}</td>
                  <td className={`px-3 py-2 text-xs tabular whitespace-nowrap ${late ? "text-destructive font-medium" : ""}`}>{fmtDate(i.dueDate)}{late && ` · ${-d}d late`}</td>
                  {kind === "co" && <td className="px-3 py-2 tabular">{money(i.amount)}</td>}
                  <td className="px-3 py-2"><Tag tone={statusTone(i.status)}>{i.status}</Tag></td>
                  <td className="px-3 py-2 whitespace-nowrap text-right">
                    {kind === "rfi" && i.costImpact === "Yes" && !items.some((x) => x.kind === "co" && x.ref === i.number) && <Button size="sm" variant="outline" className="mr-1" onClick={() => toCor(i)} data-testid={`button-price-${i.id}`}><Calculator className="h-4 w-4 mr-1" />Price as COR</Button>}
                    {(kind === "rfi" || kind === "co") && <Button size="icon" variant="ghost" onClick={() => kind === "rfi" ? printRfi(i, projectName) : printCo(i, projectName)} aria-label="PDF" data-testid={`button-pdf-${i.id}`}><Printer className="h-4 w-4" /></Button>}
                    <Button size="icon" variant="ghost" onClick={() => open(i)} data-testid={`button-edit-${i.id}`} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => confirm(`Delete ${c.single.toLowerCase()} "${i.title}"?`) && remove.mutate(i.id)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
                  </td>
                </tr>); })}
            </tbody>
          </table>
        </div>
      )}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? `Edit ${c.single.toLowerCase()}` : `New ${c.single.toLowerCase()}`} fields={logFields(kind)} initial={edit ?? {}} pending={save.isPending}
        onSubmit={submit} />
    </div>
  );
}

function BudgetTab({ lines, projectId }: { lines: BudgetLine[]; projectId: number }) {
  const save = useSave("budget-lines");
  const remove = useRemove("budget-lines");
  const [add, setAdd] = useState(false);
  const upd = (l: BudgetLine, k: keyof BudgetLine, val: string) => { const n = Number(val); if (!Number.isNaN(n) && n !== l[k]) save.mutate({ id: l.id, [k]: n } as any); };
  const tot = lines.reduce((s, l) => ({ b: s.b + l.budgetAmount, a: s.a + l.actualAmount }), { b: 0, a: 0 });
  return (
    <div>
      <div className="flex justify-between items-center mb-3 gap-2 flex-wrap">
        <p className="text-sm text-muted-foreground">Update cost to date, hours and % complete each week. Forecasts and alerts update automatically.</p>
        <Button size="sm" onClick={() => setAdd(true)} data-testid="button-add-budget"><Plus className="h-4 w-4 mr-1" />Add cost code</Button>
      </div>
      {lines.length === 0 ? <Empty title="No budget yet" body="Add cost codes, or create this project from a won estimate to build the budget automatically." /> : (
      <div className="rounded-lg border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Code", "Description", "Budget", "Cost to date", "Budget hrs", "Actual hrs", "% done", "Forecast", "Variance", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody className="divide-y">
            {lines.map((l) => { const fc = l.percentComplete > 0 ? Math.max(l.actualAmount / (l.percentComplete / 100), l.actualAmount) : Math.max(l.budgetAmount, l.actualAmount); const v = l.budgetAmount - fc; return (
              <tr key={l.id} data-testid={`row-budget-${l.id}`}>
                <td className="px-3 py-2 tabular text-xs whitespace-nowrap">{l.costCode}</td>
                <td className="px-3 py-2 min-w-[160px]">{l.description}<div className="text-xs text-muted-foreground">{l.category}</div></td>
                <td className="px-3 py-2 tabular">{money(l.budgetAmount)}</td>
                <td className="px-3 py-2"><Input key={`a${l.id}${l.actualAmount}`} className="h-8 w-28 tabular" type="number" defaultValue={l.actualAmount} onBlur={(e) => upd(l, "actualAmount", e.target.value)} data-testid={`input-actual-${l.id}`} /></td>
                <td className="px-3 py-2 tabular">{l.budgetHours || "—"}</td>
                <td className="px-3 py-2">{l.category === "Labor" ? <Input key={`h${l.id}${l.actualHours}`} className="h-8 w-20 tabular" type="number" defaultValue={l.actualHours} onBlur={(e) => upd(l, "actualHours", e.target.value)} /> : "—"}</td>
                <td className="px-3 py-2"><Input key={`p${l.id}${l.percentComplete}`} className="h-8 w-16 tabular" type="number" defaultValue={l.percentComplete} onBlur={(e) => upd(l, "percentComplete", e.target.value)} data-testid={`input-pct-${l.id}`} /></td>
                <td className="px-3 py-2 tabular">{money(fc)}</td>
                <td className={`px-3 py-2 tabular ${v < 0 ? "text-destructive" : "text-good"}`}>{money(v)}</td>
                <td className="px-3 py-2"><Button size="icon" variant="ghost" onClick={() => confirm(`Delete cost code ${l.costCode} ${l.description}?`) && remove.mutate(l.id)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button></td>
              </tr>); })}
            <tr className="font-medium bg-muted/30"><td className="px-3 py-2" colSpan={2}>Total</td><td className="px-3 py-2 tabular">{money(tot.b)}</td><td className="px-3 py-2 tabular">{money(tot.a)}</td><td colSpan={6} /></tr>
          </tbody>
        </table>
      </div>)}
      <RecordDialog open={add} onOpenChange={setAdd} title="Add cost code" pending={save.isPending}
        fields={[{ name: "costCode", label: "Cost code", half: true }, { name: "category", label: "Category", type: "select", options: ["Labor", "Material", "Equipment", "Subcontract", "Other"], half: true }, { name: "description", label: "Description" }, { name: "budgetAmount", label: "Budget ($)", type: "number", half: true }, { name: "budgetHours", label: "Budget hours (labor)", type: "number", half: true }]}
        initial={{ projectId, category: "Labor", budgetAmount: 0, budgetHours: 0 }} onSubmit={(v) => save.mutate({ projectId, ...v } as any, { onSuccess: () => setAdd(false) })} />
    </div>
  );
}

function PayAppsTab({ apps, projectId, contract, retainagePct }: { apps: PayApp[]; projectId: number; contract: number; retainagePct: number }) {
  const save = useSave("pay-apps");
  const [edit, setEdit] = useState<Partial<PayApp> | null>(null);
  const sorted = [...apps].sort((a, b) => a.number - b.number);
  const rows = sorted.map((a, i) => {
    const total = a.workCompleted + a.storedMaterials;
    const ret = total * (retainagePct / 100);
    const earnedLessRet = total - ret;
    const prev = i > 0 ? (sorted[i - 1].workCompleted + sorted[i - 1].storedMaterials) * (1 - retainagePct / 100) : 0;
    return { a, total, ret, due: earnedLessRet - prev, balance: contract - earnedLessRet };
  });
  const last = sorted[sorted.length - 1];
  return (
    <div>
      <div className="flex justify-between items-center mb-3 gap-2 flex-wrap">
        <p className="text-sm text-muted-foreground">AIA G702-style math: retainage at {retainagePct}%, less previous certificates.</p>
        <Button size="sm" onClick={() => setEdit({ projectId, number: (last?.number ?? 0) + 1, periodTo: today(), workCompleted: last?.workCompleted ?? 0, storedMaterials: 0, status: "Draft" })} data-testid="button-add-payapp"><Plus className="h-4 w-4 mr-1" />New pay app</Button>
      </div>
      {rows.length === 0 ? <Empty title="No pay apps yet" body="Create your first pay application. The math is done for you." /> : (
      <div className="rounded-lg border overflow-x-auto">
        <table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["#", "Period to", "Completed + stored", "Retainage", "Current due", "Balance to finish (incl. retainage)", "Status", "Received", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{rows.map(({ a, total, ret, due, balance }) => (
            <tr key={a.id} data-testid={`row-payapp-${a.id}`}>
              <td className="px-3 py-2 tabular">{a.number}</td><td className="px-3 py-2 tabular">{fmtDate(a.periodTo)}</td>
              <td className="px-3 py-2 tabular">{money(total)}</td><td className="px-3 py-2 tabular">{money(ret)}</td>
              <td className="px-3 py-2 tabular font-medium">{money(due)}</td><td className="px-3 py-2 tabular">{money(balance)}</td>
              <td className="px-3 py-2"><Tag tone={statusTone(a.status)}>{a.status}</Tag></td><td className="px-3 py-2 tabular">{a.paidAmount ? money(a.paidAmount) : "—"}</td>
              <td className="px-3 py-2"><Button size="icon" variant="ghost" onClick={() => setEdit(a)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button></td>
            </tr>))}</tbody>
        </table>
      </div>)}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit pay app" : "New pay app"} initial={edit ?? {}} pending={save.isPending}
        fields={[{ name: "number", label: "Application #", type: "number", half: true }, { name: "periodTo", label: "Period to", type: "date", half: true }, { name: "workCompleted", label: "Work completed to date ($)", type: "number", half: true }, { name: "storedMaterials", label: "Stored materials ($)", type: "number", half: true }, { name: "paidAmount", label: "Amount received ($)", type: "number", half: true }, { name: "paidDate", label: "Date received", type: "date", half: true }, { name: "status", label: "Status", type: "select", options: ["Draft", "Submitted", "Approved", "Paid"] }]}
        onSubmit={(v) => save.mutate({ ...edit, ...v } as any, { onSuccess: () => setEdit(null) })} />
    </div>
  );
}

export default function ProjectDetail() {
  const [, params] = useRoute("/projects/:id");
  const id = Number(params?.id);
  const { projects, lines, items, apps, reports, pos, waivers, closeout, isLoading } = useAll();
  const save = useSave("projects");
  const remove = useRemove("projects");
  const [editing, setEditing] = useState(false);
  const [, nav] = useLocation();
  const { toast } = useToast();
  if (isLoading) return <Loading />;
  const p = projects.find((x) => x.id === id);
  if (!p) return <Empty title="Project not found" body="It may have been deleted." action={<Link href="/projects"><Button variant="outline">Back to projects</Button></Link>} />;
  const m = projectMetrics(p, lines, items, apps);
  const h = health(m);
  const pItems = items.filter((i) => i.projectId === p.id);
  const count = (k: Kind) => pItems.filter((i) => i.kind === k && isOpen(i)).length;
  const pReports = reports.filter((r) => r.projectId === p.id);
  const pPos = pos.filter((r) => r.projectId === p.id);
  const pWaivers = waivers.filter((r) => r.projectId === p.id);
  const pClose = closeout.filter((r) => r.projectId === p.id);
  const badge = (n: number) => n > 0 && <span className="ml-1.5 text-xs text-muted-foreground">{n}</span>;
  return (
    <>
      <Link href="/projects" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-3"><ArrowLeft className="h-4 w-4 mr-1" />Projects</Link>
      <PageHeader title={p.name} subtitle={`${p.number} · ${p.client} · ${p.address}`}
        actions={<><Tag tone={statusTone(p.status)}>{p.status}</Tag><Tag tone={h.tone}>{h.label}</Tag>
          <Link href={`/projects/${p.id}/drawings`}><Button size="sm" variant="outline" data-testid="button-drawings"><GitCompare className="h-4 w-4 mr-1" />Drawings &amp; revisions</Button></Link>
          <Button size="sm" variant="outline" onClick={() => setEditing(true)} data-testid="button-edit-project"><Pencil className="h-4 w-4 mr-1" />Edit</Button>
          <Button size="sm" variant="ghost" onClick={() => confirm(`Delete ${p.name} and all of its budget, logs, pay apps, reports, POs, waivers and closeout items? This cannot be undone.`) && remove.mutate(p.id, { onSuccess: () => { toast({ title: "Project deleted" }); nav("/projects"); } })} data-testid="button-delete-project"><Trash2 className="h-4 w-4" /></Button></>} />
      <div className="grid grid-cols-2 lg:grid-cols-6 gap-3 mb-6">
        <Kpi label="Revised contract" value={money(m.revised, true)} hint={m.approvedCO ? `incl. ${money(m.approvedCO, true)} COs` : "No approved COs"} />
        <Kpi label="Complete" value={pct(m.pctComplete)} />
        <Kpi label="Cost to date" value={money(m.cost, true)} hint={`Forecast ${money(m.forecast, true)}`} />
        <Kpi label="Projected margin" value={marginText(m)} hint={m.hasBudget ? `Bid at ${marginText(m, "bid")}` : "Add cost codes below to see margin"} tone={!m.hasBudget ? "warn" : m.projectedMargin < m.originalMargin - 0.02 ? "bad" : "good"} />
        <Kpi label="Labor vs plan" value={m.earnedHours ? `${m.laborFactor > 1 ? "+" : ""}${pct(m.laborFactor - 1)}` : "—"} hint={`${Math.round(m.actualHours)} of ${Math.round(m.earnedHours)} earned hrs`} tone={m.laborFactor > 1.05 ? "bad" : "good"} />
        <Kpi label="Over/under billed" value={money(m.overUnder, true)} hint={`Retainage held ${money(m.retainageHeld, true)}`} tone={m.overUnder < -25000 ? "warn" : undefined} />
      </div>
      <Tabs defaultValue="budget">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="budget" data-testid="tab-budget">Budget & costs</TabsTrigger>
          <TabsTrigger value="schedule" data-testid="tab-schedule">Schedule</TabsTrigger>
          {(Object.keys(LOGS) as Kind[]).map((k) => <TabsTrigger key={k} value={k} data-testid={`tab-${k}`}>{LOGS[k].label}{count(k) > 0 && <span className="ml-1.5 text-xs text-muted-foreground">{count(k)}</span>}</TabsTrigger>)}
          <TabsTrigger value="payapps" data-testid="tab-payapps">Pay apps</TabsTrigger>
          <TabsTrigger value="reports" data-testid="tab-reports">Daily reports</TabsTrigger>
          <TabsTrigger value="pos" data-testid="tab-pos">Purchase orders{badge(pPos.filter(poLate).length)}</TabsTrigger>
          <TabsTrigger value="waivers" data-testid="tab-waivers">Lien waivers{badge(pWaivers.filter(waiverOpen).length)}</TabsTrigger>
          <TabsTrigger value="closeout" data-testid="tab-closeout">Closeout{pClose.length > 0 && <span className="ml-1.5 text-xs text-muted-foreground">{pClose.filter((c) => c.done).length}/{pClose.length}</span>}</TabsTrigger>
          {Object.entries(RECORD_KINDS).map(([k, v]) => <TabsTrigger key={k} value={`r-${k}`} data-testid={`tab-r-${k}`}>{v.label}</TabsTrigger>)}
        </TabsList>
        <TabsContent value="schedule" className="mt-4"><ScheduleTab project={p} /></TabsContent>
        <TabsContent value="budget" className="mt-4"><BudgetTab lines={lines.filter((l) => l.projectId === p.id)} projectId={p.id} /></TabsContent>
        {(Object.keys(LOGS) as Kind[]).map((k) => <TabsContent key={k} value={k} className="mt-4"><LogTable kind={k} items={pItems} projectId={p.id} projectName={p.name} /></TabsContent>)}
        <TabsContent value="payapps" className="mt-4"><PayAppsTab apps={apps.filter((a) => a.projectId === p.id)} projectId={p.id} contract={m.revised} retainagePct={p.retainagePct} /></TabsContent>
        <TabsContent value="reports" className="mt-4"><DailyReportsTab rows={pReports} projectId={p.id} projectName={p.name} /></TabsContent>
        <TabsContent value="pos" className="mt-4"><PurchaseOrdersTab rows={pPos} projectId={p.id} projectNumber={p.number} /></TabsContent>
        <TabsContent value="waivers" className="mt-4"><LienWaiversTab rows={pWaivers} projectId={p.id} client={p.client} /></TabsContent>
        {Object.keys(RECORD_KINDS).map((k) => <TabsContent key={k} value={`r-${k}`} className="mt-4"><RecordsTab projectId={p.id} projectName={p.name} kind={k} /></TabsContent>)}
        <TabsContent value="closeout" className="mt-4"><CloseoutTab rows={pClose} projectId={p.id} /></TabsContent>
      </Tabs>
      <RecordDialog open={editing} onOpenChange={setEditing} title="Edit project" fields={PROJECT_FIELDS} initial={p} pending={save.isPending}
        onSubmit={(v) => { const { id: _i, sample: _s, ...rest } = v; save.mutate({ id: p.id, ...rest } as any, { onSuccess: () => setEditing(false) }); }} />
    </>
  );
}
