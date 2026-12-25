import { useState } from "react";
import { Link } from "wouter";
import { Plus, Pencil, Trash2, Download } from "lucide-react";
import { useAll, useList, useSave, useRemove } from "@/lib/data";
import { projectMetrics, marginText, money, pct, fmtDate, daysUntil, today } from "@/lib/calc";
import { PageHeader, Kpi, Tag, statusTone, Empty, Loading, RecordDialog } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { ProjectRecord } from "@shared/schema";

const openPo = (st: string) => !["Draft", "Cancelled", "Closed", "Invoiced"].includes(st);
const openBill = (st: string) => st !== "Paid";

export default function Accounting() {
  const { projects, lines, items, apps, pos, waivers, isLoading } = useAll();
  const { data: recs } = useList("project-records");
  const { data: vendors } = useList("vendors");
  const saveRec = useSave("project-records"); const removeRec = useRemove("project-records");
  const [editBill, setEditBill] = useState<ProjectRecord | Partial<ProjectRecord> | null>(null);
  const [costProj, setCostProj] = useState<string>("");

  const bills = recs.filter((r) => r.kind === "bill");
  const M = projects.map((p) => {
    const m = projectMetrics(p, lines, items, apps);
    const paid = apps.filter((a) => a.projectId === p.id).reduce((s, a) => s + Number(a.paidAmount || 0), 0);
    const openPOs = pos.filter((x) => x.projectId === p.id && openPo(x.status));
    const committed = openPOs.reduce((s, x) => s + Number(x.amount || 0), 0);
    const pBills = bills.filter((b) => b.projectId === p.id);
    const apOpen = pBills.filter((b) => openBill(String(b.data.st))).reduce((s, b) => s + Number(b.data.amt || 0), 0);
    const apPaid = pBills.filter((b) => !openBill(String(b.data.st))).reduce((s, b) => s + Number(b.data.amt || 0), 0);
    const netBilled = m.billed - m.retainageHeld;
    const ar = netBilled - paid;
    return { p, m, paid, committed, poCount: openPOs.length, apOpen, apPaid, netBilled, ar, billCount: pBills.length };
  });
  const T = (k: keyof (typeof M)[0]["m"]) => M.reduce((s, x) => s + Number(x.m[k] || 0), 0);
  const sum = (f: (x: (typeof M)[0]) => number) => M.reduce((s, x) => s + f(x), 0);
  const totals = { revised: T("revised"), billed: T("billed"), retain: T("retainageHeld"), ar: sum((x) => x.ar), ap: sum((x) => x.apOpen), committed: sum((x) => x.committed), cost: T("cost"), forecast: T("forecast"), budget: T("budget"), profit: M.filter((x) => x.m.hasBudget).reduce((s, x) => s + x.m.projectedProfit, 0), budgetedRevised: M.filter((x) => x.m.hasBudget).reduce((s, x) => s + x.m.revised, 0), pendingCO: T("pendingCO") };
  const overdueBills = bills.filter((b) => openBill(String(b.data.st)) && b.data.due && daysUntil(String(b.data.due)) < 0);
  const billFields = [
    { name: "projectId", label: "Project", type: "select" as const, options: projects.map((p) => p.name) },
    { name: "ven", label: "Vendor", half: true, ...(vendors.length ? { type: "select" as const, options: Array.from(new Set([...vendors.map((v) => v.name), ...bills.map((b) => String(b.data.ven ?? ""))].filter(Boolean))) } : {}) }, { name: "inv", label: "Invoice number", half: true },
    { name: "d", label: "Invoice date", type: "date" as const, half: true }, { name: "due", label: "Due date", type: "date" as const, half: true },
    { name: "amt", label: "Amount ($)", type: "number" as const, half: true }, { name: "code", label: "Cost code", half: true },
    { name: "st", label: "Status", type: "select" as const, options: ["Open", "Scheduled", "Paid"] },
    { name: "note", label: "Notes", type: "textarea" as const },
  ];
  const costLines = lines.filter((l) => String(l.projectId) === costProj);
  if (isLoading) return <Loading />;
  return (
    <>
      <PageHeader title="Accounting" subtitle="Receivables, payables, retainage and project cost across every project" />
      <div className="grid grid-cols-2 lg:grid-cols-5 gap-3 mb-6">
        <Kpi label="Revised contracts" value={money(totals.revised, true)} hint={`${money(totals.pendingCO, true)} COs pending`} />
        <Kpi label="Billed to date" value={money(totals.billed, true)} />
        <Kpi label="Receivable" value={money(totals.ar, true)} hint={`After ${money(totals.retain, true)} retainage`} tone={totals.ar > 0 ? "warn" : undefined} />
        <Kpi label="Payables open" value={money(totals.ap, true)} hint={`+ ${money(totals.committed, true)} on open POs`} />
        <Kpi label="Projected profit" value={totals.budgetedRevised ? money(totals.profit, true) : "—"} hint={totals.budgetedRevised ? `${pct(totals.profit / totals.budgetedRevised, 1)} margin on budgeted projects` : "Add a budget to see profit"} tone={!totals.budgetedRevised ? "warn" : totals.profit < 0 ? "bad" : "good"} />
      </div>
      <Tabs defaultValue="receivables">
        <TabsList className="flex-wrap h-auto">
          <TabsTrigger value="receivables" data-testid="atab-receivables">Receivables</TabsTrigger>
          <TabsTrigger value="payables" data-testid="atab-payables">Payables{overdueBills.length > 0 && <span className="ml-1.5 text-xs text-destructive">{overdueBills.length} late</span>}</TabsTrigger>
          <TabsTrigger value="payapps" data-testid="atab-payapps">Pay apps</TabsTrigger>
          <TabsTrigger value="jobcost" data-testid="atab-jobcost">Project cost</TabsTrigger>
          <TabsTrigger value="retainage" data-testid="atab-retainage">Retainage &amp; waivers</TabsTrigger>
        </TabsList>

        <TabsContent value="receivables" className="mt-4">
          <div className="rounded-lg border overflow-x-auto"><table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Project", "Client", "Revised contract", "Billed", "Retainage held", "Net billed", "Received", "Receivable", "Billed vs earned"].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody className="divide-y">{M.map(({ p, m, paid, netBilled, ar }) => (
              <tr key={p.id} data-testid={`row-ar-${p.id}`}>
                <td className="px-3 py-2"><Link href={`/projects/${p.id}`} className="text-primary hover:underline">{p.name}</Link></td>
                <td className="px-3 py-2 text-xs">{p.client || "—"}</td>
                <td className="px-3 py-2 tabular">{money(m.revised)}</td>
                <td className="px-3 py-2 tabular">{money(m.billed)}</td>
                <td className="px-3 py-2 tabular">{money(m.retainageHeld)}</td>
                <td className="px-3 py-2 tabular">{money(netBilled)}</td>
                <td className="px-3 py-2 tabular">{money(paid)}</td>
                <td className={`px-3 py-2 tabular font-medium ${ar > 0 ? "text-amber-600 dark:text-amber-400" : ""}`}>{money(ar)}</td>
                <td className={`px-3 py-2 tabular text-xs ${m.overUnder < 0 ? "text-destructive" : ""}`}>{money(m.overUnder)}</td>
              </tr>))}</tbody>
            <tfoot className="bg-muted/30 font-medium"><tr><td className="px-3 py-2" colSpan={2}>Total</td><td className="px-3 py-2 tabular">{money(totals.revised)}</td><td className="px-3 py-2 tabular">{money(totals.billed)}</td><td className="px-3 py-2 tabular">{money(totals.retain)}</td><td className="px-3 py-2 tabular">{money(totals.billed - totals.retain)}</td><td className="px-3 py-2 tabular">{money(sum((x) => x.paid))}</td><td className="px-3 py-2 tabular">{money(totals.ar)}</td><td /></tr></tfoot>
          </table></div>
          <p className="text-xs text-muted-foreground mt-2">Receivable is billings net of retainage, less payments recorded on each pay app. Enter "Amount received" on a pay app to update it.</p>
        </TabsContent>

        <TabsContent value="payables" className="mt-4">
          <div className="flex justify-between items-center mb-3"><div className="text-sm text-muted-foreground">{bills.length} supplier bills · {money(sum((x) => x.apOpen))} open · {money(sum((x) => x.apPaid))} paid</div>
            <Button size="sm" onClick={() => setEditBill({ kind: "bill", data: { d: today(), st: "Open" } })} data-testid="button-add-bill"><Plus className="h-4 w-4 mr-1" />Add supplier bill</Button></div>
          {bills.length === 0 ? <Empty title="No supplier bills yet" body="Enter vendor invoices here to track what you owe and when it's due. Each bill also shows on its project." /> : (
            <div className="rounded-lg border overflow-x-auto"><table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Vendor", "Invoice", "Project", "Invoice date", "Due", "Amount", "Cost code", "Status", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody className="divide-y">{bills.sort((a, b) => String(a.data.due).localeCompare(String(b.data.due))).map((b) => { const late = openBill(String(b.data.st)) && b.data.due && daysUntil(String(b.data.due)) < 0; return (
                <tr key={b.id} data-testid={`row-bill-${b.id}`}>
                  <td className="px-3 py-2">{b.data.ven}</td><td className="px-3 py-2 text-xs">{b.data.inv || "—"}</td>
                  <td className="px-3 py-2 text-xs">{projects.find((p) => p.id === b.projectId)?.name ?? "—"}</td>
                  <td className="px-3 py-2 text-xs tabular">{fmtDate(String(b.data.d || ""))}</td>
                  <td className={`px-3 py-2 text-xs tabular ${late ? "text-destructive font-medium" : ""}`}>{fmtDate(String(b.data.due || ""))}{late && " · late"}</td>
                  <td className="px-3 py-2 tabular">{money(Number(b.data.amt || 0))}</td>
                  <td className="px-3 py-2 text-xs">{b.data.code || "—"}</td>
                  <td className="px-3 py-2"><Tag tone={statusTone(String(b.data.st))}>{b.data.st}</Tag></td>
                  <td className="px-3 py-2 text-right whitespace-nowrap">
                    <Button size="icon" variant="ghost" onClick={() => setEditBill(b)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => confirm("Delete this bill?") && removeRec.mutate(b.id)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
                  </td></tr>); })}</tbody>
            </table></div>)}
          <div className="mt-4 rounded-lg border bg-card p-3">
            <div className="text-sm font-medium mb-2">Open purchase order commitments</div>
            {pos.filter((x) => openPo(x.status)).length === 0 ? <p className="text-sm text-muted-foreground">No open POs.</p> : (
              <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr>{["PO", "Vendor", "Project", "Need by", "Amount", "Status"].map((h) => <th key={h} className="text-left font-medium px-2 py-1">{h}</th>)}</tr></thead>
                <tbody>{pos.filter((x) => openPo(x.status)).map((x) => <tr key={x.id} className="border-t"><td className="px-2 py-1 tabular text-xs">{x.number}</td><td className="px-2 py-1">{x.vendor}</td><td className="px-2 py-1 text-xs">{projects.find((p) => p.id === x.projectId)?.name}</td><td className="px-2 py-1 text-xs tabular">{fmtDate(x.needBy)}</td><td className="px-2 py-1 tabular">{money(x.amount)}</td><td className="px-2 py-1 text-xs">{x.status}</td></tr>)}</tbody>
                <tfoot><tr className="border-t font-medium"><td className="px-2 py-1" colSpan={4}>Total committed</td><td className="px-2 py-1 tabular">{money(totals.committed)}</td><td /></tr></tfoot></table>)}
          </div>
          <RecordDialog open={!!editBill} onOpenChange={(o) => !o && setEditBill(null)} title={editBill && "id" in editBill && editBill.id ? "Edit supplier bill" : "New supplier bill"} fields={billFields} initial={{ ...(editBill?.data ?? {}), projectId: projects.find((p) => p.id === editBill?.projectId)?.name ?? "" }} pending={saveRec.isPending}
            onSubmit={(v) => { const pid = projects.find((p) => p.name === v.projectId)?.id; if (!pid) return; const { projectId, ...data } = v; saveRec.mutate({ ...(editBill ?? {}), projectId: pid, kind: "bill", data: { ...(editBill?.data ?? {}), ...data } } as any, { onSuccess: () => setEditBill(null) }); }} />
        </TabsContent>

        <TabsContent value="payapps" className="mt-4">
          <div className="rounded-lg border overflow-x-auto"><table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["App #", "Project", "Period to", "Completed + stored", "Retainage", "Current due", "Status", "Received"].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody className="divide-y">{apps.slice().sort((a, b) => b.periodTo.localeCompare(a.periodTo)).map((a) => { const p = projects.find((x) => x.id === a.projectId); const retPct = p?.retainagePct ?? 0; const total = a.workCompleted + a.storedMaterials; return (
              <tr key={a.id} data-testid={`arow-payapp-${a.id}`}>
                <td className="px-3 py-2 tabular">{a.number}</td>
                <td className="px-3 py-2 text-xs">{p?.name ?? "—"}</td>
                <td className="px-3 py-2 text-xs tabular">{fmtDate(a.periodTo)}</td>
                <td className="px-3 py-2 tabular">{money(total)}</td>
                <td className="px-3 py-2 tabular">{money(total * retPct / 100)}</td>
                <td className="px-3 py-2 tabular font-medium">{money(total * (1 - retPct / 100))}</td>
                <td className="px-3 py-2"><Tag tone={statusTone(a.status)}>{a.status}</Tag></td>
                <td className="px-3 py-2 tabular">{a.paidAmount ? `${money(a.paidAmount)}${a.paidDate ? ` · ${fmtDate(a.paidDate)}` : ""}` : "—"}</td>
              </tr>); })}</tbody>
          </table></div>
          <p className="text-xs text-muted-foreground mt-2">Open a project and its Pay apps tab to enter an application or record a payment.</p>
        </TabsContent>

        <TabsContent value="jobcost" className="mt-4">
          <div className="rounded-lg border overflow-x-auto mb-4"><table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Project", "Budget", "Cost to date", "Committed", "Forecast", "Variance", "% complete", "Margin"].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody className="divide-y">{M.map(({ p, m, committed }) => (
              <tr key={p.id} data-testid={`row-jc-${p.id}`}>
                <td className="px-3 py-2"><Link href={`/projects/${p.id}`} className="text-primary hover:underline">{p.name}</Link></td>
                <td className="px-3 py-2 tabular">{money(m.budget)}</td><td className="px-3 py-2 tabular">{money(m.cost)}</td>
                <td className="px-3 py-2 tabular">{money(committed)}</td><td className="px-3 py-2 tabular">{money(m.forecast)}</td>
                <td className={`px-3 py-2 tabular font-medium ${m.budget - m.forecast < 0 ? "text-destructive" : "text-emerald-600 dark:text-emerald-400"}`}>{money(m.budget - m.forecast)}</td>
                <td className="px-3 py-2 tabular">{pct(m.pctComplete)}</td><td className={`px-3 py-2 tabular ${m.hasBudget && m.projectedMargin < m.originalMargin - 0.02 ? "text-destructive" : ""}`}>{marginText(m)}</td>
              </tr>))}</tbody>
            <tfoot className="bg-muted/30 font-medium"><tr><td className="px-3 py-2">Total</td><td className="px-3 py-2 tabular">{money(totals.budget)}</td><td className="px-3 py-2 tabular">{money(totals.cost)}</td><td className="px-3 py-2 tabular">{money(totals.committed)}</td><td className="px-3 py-2 tabular">{money(totals.forecast)}</td><td className="px-3 py-2 tabular">{money(totals.budget - totals.forecast)}</td><td colSpan={2} /></tr></tfoot>
          </table></div>
          <div className="rounded-lg border bg-card p-3">
            <div className="flex items-center gap-3 mb-2"><div className="text-sm font-medium flex-1">Cost code detail</div>
              <Select value={costProj} onValueChange={setCostProj}><SelectTrigger className="w-64" data-testid="select-cost-project"><SelectValue placeholder="Choose a project" /></SelectTrigger><SelectContent>{projects.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.name}</SelectItem>)}</SelectContent></Select></div>
            {!costProj ? <p className="text-sm text-muted-foreground">Pick a project to see budget versus actual by cost code.</p> : (
              <table className="w-full text-sm"><thead className="text-xs text-muted-foreground"><tr>{["Code", "Description", "Category", "Budget", "Hours budget", "Actual cost", "Hours actual", "% complete", "Variance"].map((h) => <th key={h} className="text-left font-medium px-2 py-1 whitespace-nowrap">{h}</th>)}</tr></thead>
                <tbody>{costLines.map((l) => <tr key={l.id} className="border-t"><td className="px-2 py-1 tabular text-xs">{l.costCode}</td><td className="px-2 py-1">{l.description}</td><td className="px-2 py-1 text-xs">{l.category}</td><td className="px-2 py-1 tabular">{money(l.budgetAmount)}</td><td className="px-2 py-1 tabular">{l.budgetHours || "—"}</td><td className="px-2 py-1 tabular">{money(l.actualAmount)}</td><td className="px-2 py-1 tabular">{l.actualHours || "—"}</td><td className="px-2 py-1 tabular">{pct(l.percentComplete / 100)}</td><td className={`px-2 py-1 tabular ${l.budgetAmount - l.actualAmount < 0 ? "text-destructive" : ""}`}>{money(l.budgetAmount - l.actualAmount)}</td></tr>)}</tbody></table>)}
          </div>
        </TabsContent>

        <TabsContent value="retainage" className="mt-4">
          <div className="rounded-lg border overflow-x-auto mb-4"><table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Project", "Retainage %", "Billed", "Retainage held", "Released", "Balance held"].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
            <tbody className="divide-y">{M.map(({ p, m }) => (
              <tr key={p.id}><td className="px-3 py-2">{p.name}</td><td className="px-3 py-2 tabular">{p.retainagePct}%</td><td className="px-3 py-2 tabular">{money(m.billed)}</td><td className="px-3 py-2 tabular">{money(m.retainageHeld)}</td><td className="px-3 py-2 tabular">—</td><td className="px-3 py-2 tabular font-medium">{money(m.retainageHeld)}</td></tr>))}</tbody>
            <tfoot className="bg-muted/30 font-medium"><tr><td className="px-3 py-2" colSpan={3}>Total retained</td><td className="px-3 py-2 tabular">{money(totals.retain)}</td><td /><td className="px-3 py-2 tabular">{money(totals.retain)}</td></tr></tfoot>
          </table></div>
          <div className="rounded-lg border bg-card p-3">
            <div className="text-sm font-medium mb-2">Lien waivers</div>
            {waivers.length === 0 ? <p className="text-sm text-muted-foreground">No lien waivers tracked yet.</p> : (
              <ul className="divide-y text-sm">{waivers.map((w) => <li key={w.id} className="py-1.5 flex gap-2 items-center"><span className="flex-1">{w.direction} · {w.party || "—"} · {w.waiverType}</span><span className="text-xs text-muted-foreground tabular">{fmtDate(w.throughDate)}</span><span className="tabular w-28 text-right">{money(w.amount)}</span><Tag tone={statusTone(w.status)}>{w.status}</Tag></li>)}</ul>)}
          </div>
        </TabsContent>
      </Tabs>
    </>
  );
}
