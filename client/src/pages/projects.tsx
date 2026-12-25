import { useState } from "react";
import { Link, useLocation } from "wouter";
import { Plus } from "lucide-react";
import { useAll, useSave } from "@/lib/data";
import { projectMetrics, health, marginText, money, pct, nextNumber } from "@/lib/calc";
import { PageHeader, Tag, statusTone, RecordDialog, Empty, Loading, type Field } from "@/components/common";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

export const PROJECT_FIELDS: Field[] = [
  { name: "number", label: "Project number", half: true },
  { name: "status", label: "Status", type: "select", options: ["Bidding", "Active", "Closeout", "Complete"], half: true },
  { name: "name", label: "Project name" },
  { name: "client", label: "General contractor / owner", half: true },
  { name: "scope", label: "Scope", type: "select", options: ["HVAC", "Plumbing", "HVAC + Plumbing", "Piping", "Service"], half: true },
  { name: "address", label: "Address" },
  { name: "contractValue", label: "Contract value ($)", type: "number", half: true },
  { name: "retainagePct", label: "Retainage %", type: "number", half: true },
  { name: "startDate", label: "Start", type: "date", half: true },
  { name: "endDate", label: "Substantial completion", type: "date", half: true },
  { name: "notes", label: "Notes", type: "textarea" },
];

export default function Projects() {
  const { projects, lines, items, apps, isLoading } = useAll();
  const save = useSave("projects");
  const [open, setOpen] = useState(false);
  const [, nav] = useLocation();
  const { toast } = useToast();
  if (isLoading) return <Loading />;
  const yy = String(new Date().getFullYear()).slice(2);
  const mine = projects.map((p) => p.number).filter((n) => n.startsWith(`${yy}-`));
  const nextNo = mine.length ? nextNumber(mine, `${yy}-`) : `${yy}-101`;
  const order = ["Active", "Closeout", "Bidding", "Complete"];
  const sorted = [...projects].sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
  return (
    <>
      <PageHeader title="Projects" subtitle="Every project, its money and its paperwork in one place"
        actions={<Button onClick={() => setOpen(true)} data-testid="button-new-project"><Plus className="h-4 w-4 mr-1" />New project</Button>} />
      {projects.length === 0 ? <Empty title="No projects yet" body="Add a project to start tracking budget, RFIs, submittals, change orders and billing." /> : (
        <div className="grid sm:grid-cols-2 xl:grid-cols-3 gap-4">
          {sorted.map((p) => { const m = projectMetrics(p, lines, items, apps); const h = health(m); return (
            <Link key={p.id} href={`/projects/${p.id}`} className="rounded-lg border bg-card p-4 hover-elevate block min-w-0" data-testid={`card-project-${p.id}`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0"><div className="text-xs text-muted-foreground tabular">{p.number} · {p.scope}</div><div className="font-semibold break-words">{p.name}</div><div className="text-xs text-muted-foreground break-words">{p.client}</div></div>
                <div className="flex flex-col items-end gap-1"><Tag tone={statusTone(p.status)}>{p.status}</Tag>{p.status !== "Complete" && p.status !== "Bidding" && <Tag tone={h.tone}>{h.label}</Tag>}</div>
              </div>
              <div className="h-1.5 rounded bg-muted mt-4 overflow-hidden"><div className="h-full bg-primary" style={{ width: `${Math.min(100, m.pctComplete * 100)}%` }} /></div>
              <div className="grid grid-cols-3 gap-2 mt-3 text-xs">
                <div><div className="text-muted-foreground">Complete</div><div className="font-medium tabular text-sm">{pct(m.pctComplete)}</div></div>
                <div><div className="text-muted-foreground">Contract</div><div className="font-medium tabular text-sm">{money(m.revised, true)}</div></div>
                <div><div className="text-muted-foreground">Margin</div><div className="font-medium tabular text-sm">{marginText(m)}</div></div>
              </div>
              {p.sample === 1 && <div className="text-xs text-muted-foreground mt-3">Sample project</div>}
            </Link>); })}
        </div>
      )}
      <RecordDialog open={open} onOpenChange={setOpen} title="New project" fields={PROJECT_FIELDS} pending={save.isPending}
        initial={{ number: nextNo, status: "Active", scope: "HVAC", retainagePct: 10, contractValue: 0 }}
        onSubmit={(v) => save.mutate(v as any, { onSuccess: (r) => { setOpen(false); toast({ title: "Project created" }); nav(`/projects/${r.id}`); } })} />
    </>
  );
}
