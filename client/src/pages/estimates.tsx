import { useState } from "react";
import { Link, useRoute, useLocation } from "wouter";
import { ArrowLeft, Plus, Trash2, Sparkles, Hammer, Trophy, DraftingCompass, Printer } from "lucide-react";
import { printDoc, esc } from "@/lib/print";
import { useAll, useSave, useRemove, db } from "@/lib/data";
import { queryClient } from "@/lib/queryClient";
import { estimateTotals, laborHistory, money, pct, fmtDate, parseLines, nextNumber } from "@/lib/calc";
import { PageHeader, Kpi, Tag, statusTone, Empty, Loading, RecordDialog, type Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import type { Estimate, EstimateLine } from "@shared/schema";
import { useToast } from "@/hooks/use-toast";

const NEW_ESTIMATE_FIELDS: Field[] = [
  { name: "name", label: "Bid / project name" },
  { name: "client", label: "Client (GC)", half: true },
  { name: "bidDate", label: "Bid due date", type: "date", half: true },
];

export function EstimatesList() {
  const { estimates, isLoading } = useAll();
  const save = useSave("estimates");
  const remove = useRemove("estimates");
  const [creating, setCreating] = useState(false);
  const [, nav] = useLocation();
  const { toast } = useToast();
  if (isLoading) return <Loading />;
  /** Drafts that were opened but never filled in */
  const emptyDrafts = estimates.filter((e) => e.status === "Draft" && parseLines(e).length === 0 && !e.client && (!e.name || e.name === "New estimate"));
  const clearEmpty = () => {
    if (!confirm(`Delete ${emptyDrafts.length} empty draft estimate${emptyDrafts.length > 1 ? "s" : ""}? They have no name, client or line items.`)) return;
    emptyDrafts.forEach((e) => remove.mutate(e.id));
    toast({ title: "Empty drafts deleted" });
  };
  const create = (v: Record<string, any>) => {
    const name = String(v.name ?? "").trim();
    if (!name) { toast({ title: "Give the bid a name first", variant: "destructive" }); return; }
    save.mutate({ name, client: String(v.client ?? "").trim(), bidDate: v.bidDate ?? "", status: "Draft", lines: "[]" } as any,
      { onSuccess: (r) => { setCreating(false); nav(`/estimates/${r.id}`); } });
  };
  const won = estimates.filter((e) => e.status === "Won").length, lost = estimates.filter((e) => e.status === "Lost").length;
  const pipeline = estimates.filter((e) => e.status === "Draft" || e.status === "Submitted").reduce((s, e) => s + estimateTotals(e).bid, 0);
  return (
    <>
      <PageHeader title="Estimating" subtitle="Bids built from your labor units and adjusted by your real project history"
        actions={<>{emptyDrafts.length > 0 && <Button variant="outline" onClick={clearEmpty} data-testid="button-clear-empty-estimates"><Trash2 className="h-4 w-4 mr-1" />Delete {emptyDrafts.length} empty draft{emptyDrafts.length > 1 ? "s" : ""}</Button>}
          <Button onClick={() => setCreating(true)} data-testid="button-new-estimate"><Plus className="h-4 w-4 mr-1" />New estimate</Button></>} />
      <RecordDialog open={creating} onOpenChange={setCreating} title="New estimate" fields={NEW_ESTIMATE_FIELDS} pending={save.isPending}
        initial={{ name: "", client: "", bidDate: "" }} onSubmit={create} />
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 mb-6">
        <Kpi label="Open bids" value={String(estimates.filter((e) => e.status === "Draft" || e.status === "Submitted").length)} />
        <Kpi label="Pipeline value" value={money(pipeline, true)} />
        <Kpi label="Won" value={String(won)} />
        <Kpi label="Hit rate" value={won + lost ? pct(won / (won + lost)) : "—"} hint="Won ÷ decided bids" />
      </div>
      {estimates.length === 0 ? <Empty title="No estimates yet" body="Start one here, or from a bid invitation in the Inbox." /> : (
        <div className="rounded-lg border bg-card overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Bid", "Client", "Bid date", "Labor hrs", "Bid total", "Status"].map((h) => <th key={h} className="text-left font-medium px-4 py-2">{h}</th>)}</tr></thead>
            <tbody className="divide-y">{estimates.map((e) => { const t = estimateTotals(e); return (
              <tr key={e.id} className="hover:bg-muted/30 cursor-pointer" onClick={() => nav(`/estimates/${e.id}`)} data-testid={`row-estimate-${e.id}`}>
                <td className="px-4 py-3 min-w-[200px]"><Link href={`/estimates/${e.id}`} className="font-medium hover:underline">{e.name}</Link></td>
                <td className="px-4 py-3">{e.client || "—"}</td><td className="px-4 py-3 tabular">{fmtDate(e.bidDate)}</td>
                <td className="px-4 py-3 tabular">{Math.round(t.hours).toLocaleString()}</td><td className="px-4 py-3 tabular font-medium">{money(t.bid)}</td>
                <td className="px-4 py-3"><Tag tone={statusTone(e.status)}>{e.status}</Tag></td>
              </tr>); })}</tbody>
          </table>
        </div>)}
    </>
  );
}

export function EstimateDetail() {
  const [, params] = useRoute("/estimates/:id");
  const { estimates, units, lines: budgetLines, projects, isLoading } = useAll();
  const save = useSave("estimates");
  const remove = useRemove("estimates");
  const [factor, setFactor] = useState(1);
  const [pick, setPick] = useState("");
  const [converting, setConverting] = useState(false);
  const [, nav] = useLocation();
  const { toast } = useToast();
  if (isLoading) return <Loading />;
  const e = estimates.find((x) => x.id === Number(params?.id));
  if (!e) return <Empty title="Estimate not found" body="It may have been deleted." />;
  const t = estimateTotals(e, factor);
  const hist = laborHistory(budgetLines, projects);
  const setField = (k: keyof Estimate, v: any) => save.mutate({ id: e.id, [k]: v } as any);
  const setLines = (ls: EstimateLine[]) => save.mutate({ id: e.id, lines: JSON.stringify(ls) } as any);
  const ls = parseLines(e);
  const updLine = (id: string, k: keyof EstimateLine, v: string) => setLines(ls.map((l) => l.id === id ? { ...l, [k]: k === "description" || k === "unit" ? v : Number(v) || 0 } : l));
  const addLine = (unitId?: string) => {
    const u = units.find((x) => String(x.id) === unitId);
    setLines([...ls, { id: Math.random().toString(36).slice(2, 8), description: u?.item ?? "New item", qty: 1, unit: u?.unit ?? "EA", hoursPerUnit: u?.hoursPerUnit ?? 0, materialPerUnit: u?.materialCost ?? 0, equipment: 0, subcontract: 0 }]);
    setPick("");
  };
  const proposal = () => printDoc("Bid Proposal", `${e.name}${e.client ? ` · ${e.client}` : ""}`, `
    <table><tr><td><b>To</b></td><td>${esc(e.client) || "—"}</td></tr><tr><td><b>Project</b></td><td>${esc(e.name)}</td></tr><tr><td><b>Bid date</b></td><td>${fmtDate(e.bidDate)}</td></tr></table>
    <h2>Scope of work</h2><table class="grid"><thead><tr><th>Item</th><th class="num">Qty</th><th>Unit</th></tr></thead><tbody>
    ${ls.map((l) => `<tr><td>${esc(l.description)}</td><td class="num">${l.qty.toLocaleString()}</td><td>${esc(l.unit)}</td></tr>`).join("")}</tbody></table>
    <h2>Base bid</h2><div style="font-size:22px;font-weight:700">${money(t.bid)}</div>
    <p>Price includes labor, material, sales tax, equipment and subcontracts listed above. Excludes permit fees, controls, electrical, patching and painting unless noted. Valid 30 days.</p>
    <p style="margin-top:48px">Accepted by: ______________________ &nbsp; Date: ___________</p>`);
  const convert = async () => {
    if (converting) return;
    const already = projects.find((x) => x.name === e.name && x.client === e.client);
    if (already && !confirm(`A project named "${e.name}" already exists. Create another one?`)) return;
    setConverting(true);
    try {
    const tt = estimateTotals(e, factor);
    const yy = String(new Date().getFullYear()).slice(2);
    const mine = projects.map((x) => x.number).filter((n) => n.startsWith(`${yy}-`));
    const p = await db.create("projects", { number: mine.length ? nextNumber(mine, `${yy}-`) : `${yy}-101`, name: e.name, client: e.client, status: "Active", contractValue: Math.round(tt.bid), retainagePct: 10, notes: e.notes, scope: "HVAC" });
    const rows = [
      ["15-100", "Labor", "Labor", tt.labor, tt.hours], ["15-110", "Material (incl. tax)", "Material", tt.material + tt.tax, 0],
      ["15-300", "Equipment", "Equipment", tt.equipment, 0], ["15-400", "Subcontracts", "Subcontract", tt.sub, 0], ["15-900", "Overhead / general conditions", "Other", tt.overhead, 0],
    ] as const;
    for (const [costCode, description, category, amt, hrs] of rows) if (amt > 0) await db.create("budget-lines", { projectId: p.id, costCode, description, category, budgetAmount: Math.round(amt), budgetHours: Math.round(hrs) });
    await db.update("estimates", e.id, { status: "Won" });
    await queryClient.invalidateQueries();
    toast({ title: "Project created from estimate", description: "Budget was built from the bid." });
    nav(`/projects/${p.id}`);
    } catch (err: any) { toast({ title: "Couldn't create the project", description: err.message }); }
    setConverting(false);
  };
  const num = (k: keyof Estimate, label: string) => (
    <div className="space-y-1"><Label className="text-xs">{label}</Label><Input key={`${k}${e[k]}`} type="number" step="any" className="h-9 tabular" defaultValue={e[k] as number} onBlur={(ev) => Number(ev.target.value) !== e[k] && setField(k, Number(ev.target.value))} data-testid={`input-est-${k}`} /></div>
  );
  return (
    <>
      <Link href="/estimates" className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-3"><ArrowLeft className="h-4 w-4 mr-1" />Estimating</Link>
      <PageHeader title={e.name} subtitle={`${e.client || "No client"} · Bid ${fmtDate(e.bidDate)}`}
        actions={<>
          <Select value={e.status} onValueChange={(v) => setField("status", v)}><SelectTrigger className="h-9 w-36" data-testid="select-est-status"><SelectValue /></SelectTrigger><SelectContent>{["Draft", "Submitted", "Won", "Lost"].map((s) => <SelectItem key={s} value={s}>{s}</SelectItem>)}</SelectContent></Select>
          <Link href={`/estimates/${e.id}/takeoff`}><Button size="sm" variant="outline" data-testid="button-takeoff"><DraftingCompass className="h-4 w-4 mr-1" />Blueprint takeoff</Button></Link>
          <Button size="sm" variant="outline" onClick={proposal} data-testid="button-print-proposal"><Printer className="h-4 w-4 mr-1" />Proposal PDF</Button>
          <Button size="sm" onClick={convert} disabled={converting} data-testid="button-convert"><Trophy className="h-4 w-4 mr-1" />Won: create project</Button>
          <Button size="sm" variant="ghost" onClick={() => confirm(`Delete estimate "${e.name}"?`) && remove.mutate(e.id, { onSuccess: () => nav("/estimates") })} aria-label="Delete estimate"><Trash2 className="h-4 w-4" /></Button></>} />
      <div className="grid sm:grid-cols-3 gap-3 mb-4">
        <div className="space-y-1"><Label className="text-xs">Bid name</Label><Input key={`n${e.name}`} defaultValue={e.name} onBlur={(ev) => ev.target.value !== e.name && setField("name", ev.target.value)} data-testid="input-est-name" /></div>
        <div className="space-y-1"><Label className="text-xs">Client / GC</Label><Input key={`c${e.client}`} defaultValue={e.client} onBlur={(ev) => ev.target.value !== e.client && setField("client", ev.target.value)} /></div>
        <div className="space-y-1"><Label className="text-xs">Bid date</Label><Input key={`d${e.bidDate}`} type="date" defaultValue={e.bidDate} onBlur={(ev) => ev.target.value !== e.bidDate && setField("bidDate", ev.target.value)} /></div>
      </div>
      <div className="grid xl:grid-cols-[1fr_320px] gap-6">
        <div className="min-w-0 space-y-4">
          <div className="rounded-lg border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Item", "Qty", "Unit", "Hrs/unit", "Mat $/unit", "Equip $", "Sub $", "Line total", ""].map((h) => <th key={h} className="text-left font-medium px-2 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
              <tbody className="divide-y">{ls.map((l) => { const lt = l.qty * l.hoursPerUnit * factor * e.laborRate * (1 + e.burdenPct / 100) + l.qty * l.materialPerUnit * (1 + e.taxPct / 100) + l.equipment + l.subcontract; return (
                <tr key={l.id} data-testid={`row-line-${l.id}`}>
                  <td className="px-2 py-1.5 min-w-[200px]"><Input key={`d${l.description}`} className="h-8" defaultValue={l.description} onBlur={(ev) => ev.target.value !== l.description && updLine(l.id, "description", ev.target.value)} /></td>
                  {(["qty", "unit", "hoursPerUnit", "materialPerUnit", "equipment", "subcontract"] as const).map((k) => (
                    <td key={k} className="px-2 py-1.5"><Input key={`${k}${l[k]}`} className={`h-8 tabular ${k === "unit" ? "w-14" : "w-[84px]"}`} type={k === "unit" ? "text" : "number"} step="any" defaultValue={l[k] as any} onBlur={(ev) => String(l[k]) !== ev.target.value && updLine(l.id, k, ev.target.value)} data-testid={`input-line-${k}-${l.id}`} /></td>))}
                  <td className="px-2 py-1.5 tabular whitespace-nowrap">{money(lt)}</td>
                  <td className="px-2 py-1.5"><Button size="icon" variant="ghost" onClick={() => setLines(ls.filter((x) => x.id !== l.id))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></Button></td>
                </tr>); })}</tbody>
            </table>
            {ls.length === 0 && <p className="p-4 text-sm text-muted-foreground">Add items from your cost library or a blank line, or open <Link href={`/estimates/${e.id}/takeoff`} className="text-primary hover:underline">Blueprint takeoff</Link> to count and measure from the plans.</p>}
          </div>
          <div className="flex flex-wrap gap-2">
            <Select value={pick} onValueChange={(v) => addLine(v)}><SelectTrigger className="w-[320px] max-w-full" data-testid="select-add-unit"><SelectValue placeholder="Add from cost library…" /></SelectTrigger><SelectContent>{units.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.item} ({u.hoursPerUnit} hr/{u.unit})</SelectItem>)}</SelectContent></Select>
            <Button variant="outline" onClick={() => addLine()} data-testid="button-add-line"><Plus className="h-4 w-4 mr-1" />Blank line</Button>
          </div>
          <div className="rounded-lg border bg-card p-4">
            <div className="flex items-center gap-2 font-medium text-sm mb-1"><Sparkles className="h-4 w-4 text-primary" />Learned from your projects</div>
            {hist.groups.length === 0 ? <p className="text-sm text-muted-foreground">Once projects report labor hours, this suggests how much to adjust your labor units.</p> : (<>
              <p className="text-sm text-muted-foreground">Across {hist.jobs} project{hist.jobs === 1 ? "" : "s"}, your crews used <b className="text-foreground">{pct(Math.abs(hist.overall - 1))} {hist.overall >= 1 ? "more" : "fewer"}</b> hours than estimated.</p>
              <div className="flex flex-wrap items-center gap-2 mt-3">
                <Button size="sm" variant={factor !== 1 ? "default" : "outline"} onClick={() => setFactor(factor === 1 ? Number(hist.overall.toFixed(2)) : 1)} data-testid="button-apply-factor"><Hammer className="h-4 w-4 mr-1" />{factor === 1 ? `Apply ${hist.overall.toFixed(2)}× labor factor` : "Remove labor factor"}</Button>
                {factor !== 1 && <span className="text-xs text-muted-foreground">Labor hours adjusted by {factor}×</span>}
              </div></>)}
          </div>
        </div>
        <aside className="space-y-4">
          <div className="rounded-lg border bg-card p-4 space-y-2 text-sm" data-testid="panel-recap">
            <h2 className="font-semibold text-sm mb-2">Bid recap</h2>
            {[["Labor hours", Math.round(t.hours).toLocaleString()], ["Labor (burdened)", money(t.labor)], ["Material", money(t.material)], ["Sales tax", money(t.tax)], ["Equipment", money(t.equipment)], ["Subcontracts", money(t.sub)], ["Direct cost", money(t.direct)], [`Overhead ${e.overheadPct}%`, money(t.overhead)], [`Profit ${e.profitPct}%`, money(t.profit)]].map(([k, v]) => (
              <div key={k} className="flex justify-between"><span className="text-muted-foreground">{k}</span><span className="tabular">{v}</span></div>))}
            <div className="flex justify-between border-t pt-2 font-semibold text-base"><span>Bid price</span><span className="tabular" data-testid="text-bid-total">{money(t.bid)}</span></div>
            <div className="text-xs text-muted-foreground">Net margin {pct(t.margin, 1)}</div>
          </div>
          <div className="rounded-lg border bg-card p-4 grid grid-cols-2 gap-3">
            {num("laborRate", "Labor rate $/hr")}{num("burdenPct", "Burden %")}{num("overheadPct", "Overhead %")}{num("profitPct", "Profit %")}{num("taxPct", "Material tax %")}
          </div>
        </aside>
      </div>
    </>
  );
}
