import { useState } from "react";
import { Pencil, Plus, Trash2, Printer } from "lucide-react";
import { useList, useSave, useRemove } from "@/lib/data";
import { money, fmtDate, today, daysUntil } from "@/lib/calc";
import { printDoc, esc } from "@/lib/print";
import { RecordDialog, Empty, Tag, statusTone, type Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import type { ProjectRecord } from "@shared/schema";

type F = Field & { list?: boolean; money?: boolean };
type Kind = { label: string; single: string; fields: F[]; status?: string; hint?: string; total?: (d: any) => number; print?: string };
const t = (name: string, label: string, list = true, half = true): F => ({ name, label, half, list });
const d = (name: string, label: string): F => ({ name, label, type: "date", half: true, list: true });
const n = (name: string, label: string, list = true): F => ({ name, label, type: "number", half: true, list });
const c = (name: string, label: string, options: string[]): F => ({ name, label, type: "select", options, half: true, list: true });
const l = (name: string, label: string): F => ({ name, label, type: "textarea" });

export const RECORD_KINDS: Record<string, Kind> = {
  delivery: { label: "Deliveries", single: "Delivery", status: "cond", fields: [d("d", "Date"), t("item", "What arrived", true, false), t("tag", "Equipment tag"), n("qty", "Quantity"), t("po", "PO number"), c("cond", "Condition", ["Good", "Damaged", "Short", "Wrong item"]), l("note", "Notes")], hint: "Note damage on the delivery ticket before the driver leaves." },
  rental: { label: "Rentals", single: "Rental", status: "st", fields: [t("item", "Equipment (lift, crane, generator…)", true, false), t("ven", "Rental company"), t("no", "Contract number"), d("on", "On rent"), d("off", "Planned off rent"), c("st", "Status", ["On rent", "Called off", "Returned"]), t("pickup", "Call-off / pickup number", false), n("rate", "Rate ($)", false), c("per", "Rate per", ["Day", "Week", "4 weeks"]), l("note", "Notes")],
    hint: "Call it off rent in writing and save the pickup number. Most rental companies stop billing when you call it off, not when they pick it up." },
  inspection: { label: "Inspections", single: "Inspection", status: "st", fields: [t("type", "Inspection", true, false), d("d", "Date"), t("by", "Inspector"), c("st", "Result", ["Scheduled", "Passed", "Failed", "Partial"]), l("note", "Notes / corrections")] },
  safety: { label: "Safety", single: "Safety entry", status: "kind", fields: [d("d", "Date"), c("kind", "Type", ["Toolbox talk", "Near miss", "Incident"]), t("topic", "Topic or what happened", true, false), t("who", "Who attended / involved"), l("note", "Notes")], hint: "Report incidents to the GC and your insurer the same day, in writing." },
  punch: { label: "Punch list", single: "Punch item", status: "st", fields: [t("item", "Item to fix", true, false), t("loc", "Room or area"), t("tag", "Tag"), d("due", "Due"), c("st", "Status", ["Open", "Done"]), l("note", "Notes")] },
  labor: { label: "Labor hours", single: "Labor entry", fields: [d("d", "Date"), t("who", "Worker or crew"), n("hrs", "Hours"), t("code", "Cost code"), t("note", "Notes", true, false)], total: (x) => Number(x.hrs || 0) },
  tm: { label: "T&M tickets", single: "T&M ticket", status: "st", print: "TIME & MATERIAL TICKET", fields: [t("no", "Ticket number"), d("d", "Date"), t("desc", "Work performed", true, false), t("auth", "Authorized by (GC)"), n("workers", "Workers", false), n("hrs", "Hours each", false), n("rate", "Labor rate $/hr", false), n("mat", "Material $", false), c("st", "Status", ["Open", "Signed", "Billed"]), l("note", "Notes")],
    total: (x) => Number(x.workers || 0) * Number(x.hrs || 0) * Number(x.rate || 0) + Number(x.mat || 0) },
  delay: { label: "Delays", single: "Delay", status: "notice", fields: [d("d", "Date"), c("by", "Caused by", ["GC", "Other trade", "Owner or architect", "Engineer", "Weather", "Material late", "Other"]), t("what", "What happened", true, false), n("hrs", "Hours lost"), n("men", "Workers affected", false), c("notice", "Written notice sent", ["No", "Yes"]), l("note", "Notes")], hint: "Most contracts require written notice within a few days. Send it, then mark Yes." },
  meeting: { label: "Meetings", single: "Meeting", print: "MEETING NOTES", fields: [d("d", "Date"), t("kind", "Meeting"), t("who", "Who was there", true, false), l("notes", "Decisions and action items")] },
  permit: { label: "Permits", single: "Permit", status: "st", fields: [t("type", "Permit"), t("no", "Permit number"), c("st", "Status", ["Applied", "Issued", "Closed"]), d("exp", "Expires"), l("note", "Notes")] },
  warranty: { label: "Warranty", single: "Warranty call", status: "st", fields: [d("d", "Date reported"), t("issue", "Issue", true, false), t("tag", "Equipment tag"), c("st", "Status", ["Open", "Scheduled", "Fixed"]), d("ends", "Warranty ends"), l("note", "Notes")] },
  bill: { label: "Supplier bills", single: "Bill", status: "st", fields: [t("ven", "Vendor"), t("inv", "Invoice number"), d("d", "Invoice date"), d("due", "Due"), n("amt", "Amount ($)"), t("code", "Cost code"), c("st", "Status", ["Open", "Scheduled", "Paid"]), l("note", "Notes")], total: (x) => Number(x.amt || 0) },
  contact: { label: "Contacts", single: "Contact", fields: [t("name", "Name"), c("kind", "Type", ["GC", "Vendor", "Subcontractor", "Engineer", "Inspector", "Owner", "Other"]), t("co", "Company"), t("role", "Role"), t("ph", "Phone"), t("em", "Email")] },
};

/** Still on rent past the planned off-rent date, or within 2 days of it */
export const rentalDue = (d: Record<string, any>) => d.st === "On rent" && /^\d{4}-\d{2}-\d{2}/.test(String(d.off ?? "")) ? daysUntil(String(d.off)) : null;

const show = (f: F, v: any) => v === undefined || v === "" ? "—" : f.type === "date" ? fmtDate(v) : String(v);

export function RecordsTab({ projectId, projectName, kind }: { projectId: number; projectName: string; kind: string }) {
  const k = RECORD_KINDS[kind];
  const { data } = useList("project-records");
  const save = useSave("project-records"); const remove = useRemove("project-records");
  const [edit, setEdit] = useState<ProjectRecord | Partial<ProjectRecord> | null>(null);
  const rows = data.filter((r) => r.projectId === projectId && r.kind === kind).sort((a, b) => b.id - a.id);
  const cols = k.fields.filter((f) => f.list);
  const tot = k.total ? rows.reduce((s, r) => s + k.total!(r.data), 0) : 0;
  const pdf = (r: ProjectRecord) => printDoc(k.print!, projectName, `<table>${k.fields.filter((f) => f.type !== "textarea").map((f) => `<tr><td><b>${esc(f.label)}</b></td><td>${esc(show(f, r.data[f.name]))}</td></tr>`).join("")}
    ${k.total ? `<tr><td><b>Total</b></td><td><b>${money(k.total(r.data))}</b></td></tr>` : ""}</table>
    ${k.fields.filter((f) => f.type === "textarea").map((f) => `<h2>${esc(f.label)}</h2><div>${esc(r.data[f.name]) || "—"}</div>`).join("")}
    ${kind === "tm" ? `<p style="margin-top:48px">GC signature: ______________________ &nbsp; Date: ___________</p>` : ""}`);
  return (
    <div>
      <div className="flex justify-between items-center mb-3 gap-2">
        <div className="text-sm text-muted-foreground">{rows.length} total{k.total ? ` · ${kind === "labor" ? `${tot.toLocaleString()} hrs` : money(tot)}` : ""}{k.hint && <span className="block text-xs">{k.hint}</span>}</div>
        <Button size="sm" onClick={() => setEdit({ projectId, kind, data: Object.fromEntries(k.fields.map((f) => [f.name, f.type === "date" && (f.name === "d") ? today() : f.options ? f.options[0] : ""])) })} data-testid={`button-add-${kind}`}><Plus className="h-4 w-4 mr-1" />Add {k.single.toLowerCase()}</Button>
      </div>
      {rows.length === 0 ? <Empty title={`No ${k.label.toLowerCase()} yet`} body={`Add the first ${k.single.toLowerCase()} for this project.`} /> : (
        <div className="rounded-lg border overflow-x-auto"><table className="w-full text-sm">
          <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{cols.map((f) => <th key={f.name} className="text-left font-medium px-3 py-2 whitespace-nowrap">{f.label}</th>)}{k.total && kind !== "labor" && <th className="text-left font-medium px-3 py-2">Total</th>}<th /></tr></thead>
          <tbody className="divide-y">{rows.map((r) => (
            <tr key={r.id} data-testid={`row-${kind}-${r.id}`}>
              {cols.map((f) => <td key={f.name} className="px-3 py-2 align-top">{f.name === k.status ? <Tag tone={statusTone(String(r.data[f.name] ?? ""))}>{show(f, r.data[f.name])}</Tag> : show(f, r.data[f.name])}</td>)}
              {k.total && kind !== "labor" && <td className="px-3 py-2 tabular">{money(k.total(r.data))}</td>}
              <td className="px-3 py-2 whitespace-nowrap text-right">
                {k.print && <Button size="icon" variant="ghost" onClick={() => pdf(r)} aria-label="PDF"><Printer className="h-4 w-4" /></Button>}
                <Button size="icon" variant="ghost" onClick={() => setEdit(r)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button>
                <Button size="icon" variant="ghost" onClick={() => confirm(`Delete this ${k.single.toLowerCase()}?`) && remove.mutate(r.id)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button>
              </td>
            </tr>))}</tbody>
        </table></div>)}
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit && "id" in edit && edit.id ? `Edit ${k.single.toLowerCase()}` : `New ${k.single.toLowerCase()}`} fields={k.fields} initial={edit?.data ?? {}} pending={save.isPending}
        onSubmit={(v) => save.mutate({ ...edit, data: { ...(edit?.data ?? {}), ...v } } as any, { onSuccess: () => setEdit(null) })} />
    </div>
  );
}
