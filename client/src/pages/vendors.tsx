import { useState } from "react";
import { Plus, Pencil, Trash2, Search, AlertTriangle } from "lucide-react";
import { useAll, useList, useSave, useRemove } from "@/lib/data";
import { money, fmtDate, daysUntil, today } from "@/lib/calc";
import { PageHeader, Empty, Loading, RecordDialog, Tag } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Vendor } from "@shared/schema";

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
  const expiring = vendors.filter((v) => v.insuranceExp && daysUntil(v.insuranceExp) < 30);
  return (
    <>
      <PageHeader title="Vendors" subtitle="One list for suppliers and subs. Purchase orders and supplier bills pull from here and roll up per vendor."
        actions={<Button onClick={() => setEdit({ active: true })} data-testid="button-new-vendor"><Plus className="h-4 w-4 mr-1" />New vendor</Button>} />
      <div className="flex items-center gap-2 mb-4">
        <div className="relative flex-1 max-w-sm"><Search className="absolute left-2.5 top-2.5 h-4 w-4 text-muted-foreground" /><Input className="pl-8" placeholder="Search vendors" value={q} onChange={(e) => setQ(e.target.value)} data-testid="input-search-vendor" /></div>
        <div className="text-sm text-muted-foreground ml-auto">{vendors.length} vendors</div>
      </div>
      {expiring.length > 0 && <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 p-3 text-sm flex items-center gap-2"><AlertTriangle className="h-4 w-4" style={{ color: "#d97706" }} />Insurance expiring soon: {expiring.map((v) => v.name).join(", ")}</div>}
      {list.length === 0 ? <Empty title={vendors.length ? "No matches" : "No vendors yet"} body={vendors.length ? "Try a different search." : "Add your suppliers and subs once. Then pick them by name on purchase orders and supplier bills and their spend adds up here."} /> : (
        <div className="rounded-lg border overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Vendor", "Trade", "Contact", "Terms", "Open POs", "Open bills", "Total spend", "Insurance", ""].map((h) => <th key={h} className="text-left font-medium px-3 py-2 whitespace-nowrap">{h}</th>)}</tr></thead>
          <tbody className="divide-y">{list.map((v) => { const s = stats(v); const ins = v.insuranceExp ? daysUntil(v.insuranceExp) : null; return (
            <tr key={v.id} data-testid={`row-vendor-${v.id}`}>
              <td className="px-3 py-2"><div className="font-medium">{v.name}</div>{v.email && <div className="text-xs text-muted-foreground">{v.email}</div>}</td>
              <td className="px-3 py-2 text-xs">{v.trade || "—"}</td>
              <td className="px-3 py-2 text-xs">{v.contact || "—"}{v.phone && <div className="text-muted-foreground">{v.phone}</div>}</td>
              <td className="px-3 py-2 text-xs">{v.terms || "—"}</td>
              <td className="px-3 py-2 tabular">{s.poOpen ? money(s.poOpen) : "—"}</td>
              <td className={`px-3 py-2 tabular ${s.billOpen ? "text-amber-600 dark:text-amber-400" : ""}`}>{s.billOpen ? money(s.billOpen) : "—"}</td>
              <td className="px-3 py-2 tabular">{money(s.poTotal + s.billTotal)}</td>
              <td className="px-3 py-2 text-xs">{v.insuranceExp ? <span className={ins !== null && ins < 0 ? "text-destructive font-medium" : ins !== null && ins < 30 ? "text-amber-600 dark:text-amber-400" : ""}>{fmtDate(v.insuranceExp)}{ins !== null && ins < 0 && " · expired"}</span> : "—"}</td>
              <td className="px-3 py-2 text-right whitespace-nowrap">
                <Button size="icon" variant="ghost" onClick={() => setEdit(v)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => confirm(`Delete ${v.name}? Purchase orders and bills already entered are not affected.`) && remove.mutate(v.id)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
              </td></tr>); })}</tbody>
        </table></div>)}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit && "id" in edit && edit.id ? "Edit vendor" : "New vendor"} fields={VENDOR_FIELDS} initial={edit ?? {}} pending={save.isPending}
        onSubmit={(v) => { if (!String(v.name ?? "").trim()) return; save.mutate({ ...edit, ...v } as any, { onSuccess: () => setEdit(null) }); }} />
    </>
  );
}
