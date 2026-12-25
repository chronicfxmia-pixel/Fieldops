import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Plus, Pencil, Trash2, Search, AlertTriangle, ShieldCheck, Copy, Mail } from "lucide-react";
import { useAll, useList, useSave, useRemove } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { POLICY_TYPES, policiesOf, policyState, vendorInsurance, needsAttention, coiRequestLink } from "@/lib/insurance";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { money, fmtDate, daysUntil, today } from "@/lib/calc";
import { PageHeader, Empty, Loading, RecordDialog, Tag } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Vendor, Policy } from "@shared/schema";

export const VENDOR_FIELDS = [
  { name: "name", label: "Vendor name" },
  { name: "trade", label: "Trade / supplies", half: true },
  { name: "contact", label: "Contact name", half: true },
  { name: "phone", label: "Phone", half: true },
  { name: "email", label: "Email", half: true },
  { name: "address", label: "Address" },
  { name: "terms", label: "Payment terms", half: true },
  { name: "license", label: "License #", half: true },
  { name: "insuranceExp", label: "Insurance expires", type: "date" as const, half: true },
  { name: "notes", label: "Notes", type: "textarea" as const },
];
const openPo = (st: string) => !["Draft", "Cancelled", "Closed", "Invoiced"].includes(st);

export default function Vendors() {
  const { pos, isLoading } = useAll();
  const { data: vendors } = useList("vendors");
  const { data: recs } = useList("project-records");
  const save = useSave("vendors"); const remove = useRemove("vendors");
  const [edit, setEdit] = useState<Vendor | Partial<Vendor> | null>(null);
  const [q, setQ] = useState("");
  const [ins, setIns] = useState<Vendor | null>(null);
  // Policies need migration 0009. Until it runs, the single insurance date keeps working.
  const coiCol = useQuery({ queryKey: ["vendors-coi-column"], queryFn: async () => !(await supabase.from("vendors").select("coi").limit(1)).error, staleTime: Infinity });
  const bills = recs.filter((r) => r.kind === "bill");
  const stats = (v: Vendor) => {
    const p = pos.filter((x) => x.vendor.trim().toLowerCase() === v.name.trim().toLowerCase());
    const b = bills.filter((x) => String(x.data.ven ?? "").trim().toLowerCase() === v.name.trim().toLowerCase());
    return {
      poOpen: p.filter((x) => openPo(x.status)).reduce((s, x) => s + Number(x.amount || 0), 0),
      poTotal: p.reduce((s, x) => s + Number(x.amount || 0), 0),
      billOpen: b.filter((x) => x.data.st !== "Paid").reduce((s, x) => s + Number(x.data.amt || 0), 0),
      billTotal: b.reduce((s, x) => s + Number(x.data.amt || 0), 0),
      count: p.length + b.length,
    };
  };
  if (isLoading) return <Loading />;
  const list = vendors.filter((v) => `${v.name} ${v.trade} ${v.contact} ${v.email} ${v.phone}`.toLowerCase().includes(q.toLowerCase())).sort((a, b) => a.name.localeCompare(b.name));
  const expiring = vendors.filter(needsAttention);
  const fields = coiCol.data ? VENDOR_FIELDS.filter((f) => f.name !== "insuranceExp") : VENDOR_FIELDS;
  return (
    <>
      <PageHeader title="Vendors" subtitle="One list for suppliers and subs. Purchase orders and supplier bills pull from here and roll up per vendor."
        actions={<Button onClick={() => setEdit({ active: true })} data-testid="button-new-vendor"><Plus className="h-4 w-4 mr-1" />New vendor</Button>} />
      <div className="flex items-center gap-2 mb-4">
        <div className="relative flex-1 max-w-sm"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-8" placeholder="Search vendors" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-vendor" /></div>
        <div className="text-sm text-muted-foreground ml-auto">{vendors.length} vendor{vendors.length === 1 ? "" : "s"}</div>
      </div>
      {expiring.length > 0 && <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm" data-testid="banner-insurance">
        <div className="flex items-center gap-2 font-medium mb-1.5"><AlertTriangle className="h-4 w-4" style={{ color: "#d97706" }} />Insurance to update</div>
        <ul className="space-y-1">{expiring.map((v) => { const st = vendorInsurance(v); return (
          <li key={v.id} className="flex flex-wrap items-center gap-2"><button className="font-medium hover:underline" onClick={() => setIns(v)}>{v.name}</button>
            <Tag tone={st.tone}>{st.policy && st.policy.type !== "Insurance" ? `${st.policy.type}: ` : ""}{st.label}</Tag>
            <a href={coiRequestLink(v)} className="text-xs text-primary hover:underline inline-flex items-center gap-1"><Mail className="h-3 w-3" />Request certificate</a></li>); })}</ul>
      </div>}
      {list.length === 0 ? <Empty title={vendors.length ? "No matches" : "No vendors yet"} body={vendors.length ? "Try a different search." : "Add your suppliers and subs once. Then pick them by name on purchase orders and supplier bills and their spend adds up here."} /> : (
        <div className="rounded-lg border overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Vendor", "Trade", "Contact", "Terms", "Open POs", "Open bills", "Total spend", "Insurance", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{list.map((v) => { const s = stats(v); const insSt = vendorInsurance(v); return (
            <tr key={v.id} data-testid={`row-vendor-${v.id}`}>
              <td className="px-3 py-2"><div className="font-medium">{v.name}</div>{v.email && <div className="text-xs text-muted-foreground">{v.email}</div>}</td>
              <td className="px-3 py-2 text-xs">{v.trade || "—"}</td>
              <td className="px-3 py-2 text-xs">{v.contact || "—"}{v.phone && <div className="text-muted-foreground">{v.phone}</div>}</td>
              <td className="px-3 py-2 text-xs">{v.terms || "—"}</td>
              <td className="px-3 py-2 tabular">{s.poOpen ? money(s.poOpen) : "—"}</td>
              <td className={`px-3 py-2 tabular ${s.billOpen ? "text-amber-600 dark:text-amber-400" : ""}`}>{s.billOpen ? money(s.billOpen) : "—"}</td>
              <td className="px-3 py-2 tabular">{money(s.poTotal + s.billTotal)}</td>
              <td className="px-3 py-2 text-xs"><button onClick={() => setIns(v)} className="text-left" data-testid={`button-insurance-${v.id}`}><Tag tone={insSt.tone}>{insSt.label}</Tag>{policiesOf(v).length > 1 && <div className="text-muted-foreground mt-0.5">{policiesOf(v).length} policies</div>}</button></td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <Button size="icon" variant="ghost" onClick={() => setIns(v)} aria-label="Insurance"><ShieldCheck className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => setEdit(v)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => confirm(`Delete ${v.name}? Purchase orders and bills already entered are not affected.`) && remove.mutate(v.id)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
              </td></tr>); })}</tbody>
        </table></div>)}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit && "id" in edit && edit.id ? "Edit vendor" : "New vendor"} fields={fields} initial={edit ?? {}} pending={save.isPending}
        onSubmit={(v) => { if (!String(v.name ?? "").trim()) return; save.mutate({ ...edit, ...v } as any, { onSuccess: () => setEdit(null) }); }} />
      {ins && <InsuranceDialog vendor={vendors.find((x) => x.id === ins.id) ?? ins} hasColumn={!!coiCol.data} onClose={() => setIns(null)} />}
    </>
  );
}

const BLANK: Policy = { type: "General liability", carrier: "", no: "", exp: "", limit: "", ai: "Yes" };

/** Every policy a vendor carries, with add, edit, copy, delete and a certificate request email */
function InsuranceDialog({ vendor, hasColumn, onClose }: { vendor: Vendor; hasColumn: boolean; onClose: () => void }) {
  const save = useSave("vendors");
  const [list, setList] = useState<Policy[]>(() => policiesOf(vendor).map((p) => (p.type === "Insurance" ? { ...p, type: "General liability" } : p)));
  const [form, setForm] = useState<{ i: number; p: Policy } | null>(list.length ? null : { i: -1, p: { ...BLANK } });
  const set = (k: keyof Policy, v: string) => setForm((f) => (f ? { ...f, p: { ...f.p, [k]: v } } : f));
  const commit = (next: Policy[]) => {
    setList(next);
    const soonest = next.map((p) => p.exp).filter(Boolean).sort()[0] ?? "";
    save.mutate({ id: vendor.id, insuranceExp: soonest, ...(hasColumn ? { coi: next } : {}) } as any);
  };
  const keep = () => { if (!form) return; const next = [...list]; if (form.i >= 0) next[form.i] = form.p; else next.push(form.p); commit(next); setForm(null); };
  return (
    <Dialog open onOpenChange={(o) => !o && onClose()}>
      <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>Insurance · {vendor.name}</DialogTitle></DialogHeader>
        {!hasColumn && <p className="text-xs rounded-md border border-amber-500/40 bg-amber-500/10 p-2">Only one policy can be saved until the database update 0009 is run. The earliest date is kept.</p>}
        {list.length === 0 && !form && <p className="text-sm text-muted-foreground">No certificate on file.</p>}
        <ul className="divide-y rounded-md border empty:hidden">{list.map((p, i) => { const st = policyState(p); return (
          <li key={i} className="flex items-start gap-2 p-2.5 text-sm">
            <div className="flex-1 min-w-0"><div className="font-medium">{p.type}</div>
              <div className="text-xs text-muted-foreground">{[p.carrier, p.no && `#${p.no}`, p.limit && `Limit ${p.limit}`, p.ai === "Yes" ? "Additional insured" : p.ai === "No" ? "Not additional insured" : ""].filter(Boolean).join(" · ") || "—"}</div></div>
            <Tag tone={st.tone}>{st.label}</Tag>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setForm({ i, p: { ...p } })} aria-label="Edit"><Pencil className="h-3.5 w-3.5" /></Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => setForm({ i: -1, p: { ...p, exp: "" } })} aria-label="Duplicate"><Copy className="h-3.5 w-3.5" /></Button>
            <Button size="icon" variant="ghost" className="h-7 w-7" onClick={() => confirm(`Delete the ${p.type} policy?`) && commit(list.filter((_, j) => j !== i))} aria-label="Delete"><Trash2 className="h-3.5 w-3.5" /></Button>
          </li>); })}</ul>
        {form ? (
          <div className="grid grid-cols-2 gap-3 rounded-md border p-3">
            <div className="space-y-1 col-span-2 sm:col-span-1"><Label>Policy</Label>
              <Select value={form.p.type} onValueChange={(v) => set("type", v)}><SelectTrigger data-testid="select-policy-type"><SelectValue /></SelectTrigger>
                <SelectContent>{POLICY_TYPES.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1 col-span-2 sm:col-span-1"><Label htmlFor="pol-exp">Expires</Label><Input id="pol-exp" type="date" value={form.p.exp} onChange={(e) => set("exp", e.target.value)} data-testid="input-policy-exp" /></div>
            <div className="space-y-1"><Label htmlFor="pol-car">Insurance company</Label><Input id="pol-car" value={form.p.carrier} onChange={(e) => set("carrier", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="pol-no">Policy number</Label><Input id="pol-no" value={form.p.no} onChange={(e) => set("no", e.target.value)} /></div>
            <div className="space-y-1"><Label htmlFor="pol-lim">Limit</Label><Input id="pol-lim" placeholder="$1M / $2M" value={form.p.limit} onChange={(e) => set("limit", e.target.value)} /></div>
            <div className="space-y-1"><Label>Additional insured</Label>
              <Select value={form.p.ai || "Yes"} onValueChange={(v) => set("ai", v)}><SelectTrigger><SelectValue /></SelectTrigger>
                <SelectContent>{["Yes", "No", "Not needed"].map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent></Select></div>
            <div className="col-span-2 flex justify-end gap-2">
              <Button variant="outline" size="sm" onClick={() => setForm(null)}>Cancel</Button>
              <Button size="sm" onClick={keep} disabled={!form.p.exp} data-testid="button-save-policy">{form.i >= 0 ? "Save policy" : "Add policy"}</Button>
            </div>
          </div>
        ) : <Button variant="outline" size="sm" className="justify-self-start" onClick={() => setForm({ i: -1, p: { ...BLANK, type: POLICY_TYPES.find((t) => !list.some((p) => p.type === t)) ?? "Other" } })} data-testid="button-add-policy"><Plus className="h-4 w-4 mr-1" />Add policy</Button>}
        <DialogFooter className="sm:justify-between gap-2">
          <a href={coiRequestLink({ ...vendor, coi: list })} className="inline-flex items-center gap-1.5 text-sm text-primary hover:underline self-center"><Mail className="h-4 w-4" />Email for updated certificate</a>
          <Button onClick={onClose}>Done</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
