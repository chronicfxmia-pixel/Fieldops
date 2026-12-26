import { useState } from "react";
import { Plus, Pencil, Trash2, Sparkles } from "lucide-react";
import { useAll, useSave, useRemove } from "@/lib/data";
import { laborHistory, pct, money } from "@/lib/calc";
import { PageHeader, RecordDialog, Loading, Tag } from "@/components/common";
import { Button } from "@/components/ui/button";
import type { LaborUnit } from "@shared/schema";

export default function Library() {
  const { units, lines, projects, isLoading } = useAll();
  const save = useSave("labor-units");
  const remove = useRemove("labor-units");
  const [edit, setEdit] = useState<Partial<LaborUnit> | null>(null);
  if (isLoading) return <Loading />;
  const hist = laborHistory(lines, projects);
  const cats = Array.from(new Set(units.map((u) => u.category)));
  return (
    <>
      <PageHeader title="Cost library" subtitle="Your labor units and material prices. Every estimate draws from here."
        actions={<Button onClick={() => setEdit({ unit: "EA", category: "Piping", hoursPerUnit: 0, materialCost: 0 })} data-testid="button-add-unit"><Plus className="h-4 w-4 mr-1" />Add item</Button>} />
      <section className="rounded-lg border bg-card p-4 mb-6">
        <div className="flex items-center gap-2 font-semibold text-sm"><Sparkles className="h-4 w-4 text-primary" />What your projects are teaching you</div>
        <p className="text-sm text-muted-foreground mt-1 mb-3">Compares hours your crews actually used against hours earned on projects at least 20% complete. More projects means better numbers.</p>
        {hist.groups.length === 0 ? <p className="text-sm text-muted-foreground">No labor history yet.</p> : (
          <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-3">
            {hist.groups.map((g) => (
              <div key={g.group} className="rounded-md border p-3" data-testid={`card-history-${g.group}`}>
                <div className="text-xs text-muted-foreground">{g.group}</div>
                <div className={`text-lg font-semibold tabular ${g.factor > 1.05 ? "text-destructive" : g.factor < 0.97 ? "text-good" : ""}`}>{g.factor.toFixed(2)}×</div>
                <div className="text-xs text-muted-foreground">{Math.round(g.actual)} actual vs {Math.round(g.earned)} planned hrs · {g.jobs} project{g.jobs === 1 ? "" : "s"}</div>
                <div className="text-xs mt-1">{g.factor > 1.03 ? `Raise these units ~${pct(g.factor - 1)}` : g.factor < 0.97 ? `Room to sharpen ~${pct(1 - g.factor)}` : "Units are accurate"}</div>
              </div>))}
          </div>)}
      </section>
      {cats.map((c) => (
        <section key={c} className="mb-6">
          <h2 className="font-semibold text-sm mb-2">{c}</h2>
          <div className="rounded-lg border bg-card overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-muted/50 text-xs text-muted-foreground"><tr>{["Item", "Unit", "Hours / unit", "Material $ / unit", ""].map((h) => <th key={h} className="text-left font-medium px-4 py-2">{h}</th>)}</tr></thead>
              <tbody className="divide-y">{units.filter((u) => u.category === c).map((u) => (
                <tr key={u.id} data-testid={`row-unit-${u.id}`}>
                  <td className="px-4 py-2 min-w-[220px]">{u.item}</td><td className="px-4 py-2"><Tag>{u.unit}</Tag></td>
                  <td className="px-4 py-2 tabular">{u.hoursPerUnit}</td><td className="px-4 py-2 tabular">{u.materialCost ? money(u.materialCost).replace(/\.00$/, "") : "—"}</td>
                  <td className="px-4 py-2 text-right whitespace-nowrap"><Button size="icon" variant="ghost" onClick={() => setEdit(u)} aria-label="Edit"><Pencil className="h-4 w-4" /></Button><Button size="icon" variant="ghost" onClick={() => confirm(`Delete "${u.item}" from the cost library?`) && remove.mutate(u.id)} aria-label="Delete"><Trash2 className="h-4 w-4" /></Button></td>
                </tr>))}</tbody>
            </table>
          </div>
        </section>))}
      <p className="text-xs text-muted-foreground">Starter units are typical industry ranges. Replace them with your own numbers and supplier pricing.</p>
      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit item" : "Add item"} initial={edit ?? {}} pending={save.isPending}
        fields={[{ name: "item", label: "Item" }, { name: "category", label: "Category", type: "select", options: ["Piping", "Sheet Metal", "Air Distribution", "Equipment", "Insulation", "Controls", "Plumbing"], half: true }, { name: "unit", label: "Unit", type: "select", options: ["EA", "LF", "LB", "SF", "LS", "HR"], half: true }, { name: "hoursPerUnit", label: "Labor hours per unit", type: "number", half: true }, { name: "materialCost", label: "Material $ per unit", type: "number", half: true }]}
        onSubmit={(v) => save.mutate({ ...edit, ...v } as any, { onSuccess: () => setEdit(null) })} />
    </>
  );
}
