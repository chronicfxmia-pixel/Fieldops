import { useMemo, useState } from "react";
import { useLocation } from "wouter";
import { Mail, Plus, PlugZap, CheckCircle2, FileQuestion, FileCheck2, DollarSign, ListTodo, Calculator, Sparkles } from "lucide-react";
import { useAll, useSave, db } from "@/lib/data";
import { triage } from "@shared/triage";
import { queryClient } from "@/lib/queryClient";
import { PageHeader, Tag, statusTone, RecordDialog, Empty, Loading } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { today, addDays, nextNumber } from "@/lib/calc";
import { useToast } from "@/hooks/use-toast";
import type { Email } from "@shared/schema";

const CATS = ["All", "Needs action", "RFI", "Change Order", "Submittal", "Billing", "Schedule", "Procurement", "Bid Invite", "General"];
const ago = (iso: string) => { const h = Math.round((Date.now() - new Date(iso).getTime()) / 36e5); return h < 1 ? "now" : h < 24 ? `${h}h` : `${Math.round(h / 24)}d`; };

export default function InboxPage() {
  const { emails, projects, items, isLoading } = useAll();
  const saveEmail = useSave("emails");
  const saveItem = useSave("log-items");
  const saveEst = useSave("estimates");
  const [filter, setFilter] = useState("Needs action");
  const [sel, setSel] = useState<number | null>(null);
  const [adding, setAdding] = useState(false);
  const [, nav] = useLocation();
  const { toast } = useToast();

  const list = useMemo(() => [...emails].sort((a, b) => b.receivedAt.localeCompare(a.receivedAt)).filter((e) => filter === "All" ? true : filter === "Needs action" ? e.status === "New" : e.category === filter), [emails, filter]);
  if (isLoading) return <Loading />;
  const cur = emails.find((e) => e.id === sel) ?? list[0];
  const proj = cur?.projectId ? projects.find((p) => p.id === cur.projectId) : undefined;

  const logAs = (e: Email, kind: "rfi" | "submittal" | "co" | "task") => {
    if (!e.projectId) return toast({ title: "Pick a project first", description: "Choose which project this email belongs to." });
    const prefix = kind === "rfi" ? "RFI-" : kind === "co" ? "COR-" : "";
    const existing = items.filter((i) => i.projectId === e.projectId && i.kind === kind).map((i) => i.number);
    saveItem.mutate({ projectId: e.projectId, kind, number: prefix ? nextNumber(existing, prefix) : "", title: e.subject.replace(/^(re|fw|fwd):\s*/i, ""), status: kind === "co" ? "Pending" : "Open", assignee: e.fromName, dueDate: addDays(kind === "task" ? 2 : 7), createdDate: today(), notes: `From email: ${e.body.slice(0, 400)}`, sourceEmailId: e.id } as any, {
      onSuccess: () => { saveEmail.mutate({ id: e.id, status: "Logged" }); toast({ title: "Logged to project", description: `${kind.toUpperCase()} added to ${proj?.name ?? "project"}` }); },
    });
  };
  const toBid = (e: Email) => saveEst.mutate({ name: e.subject.replace(/invitation to bid\s*-\s*/i, ""), client: e.fromName, status: "Draft", lines: "[]", notes: e.body } as any, {
    onSuccess: (r) => { saveEmail.mutate({ id: e.id, status: "Logged" }); nav(`/estimates/${r.id}`); },
  });

  return (
    <>
      <PageHeader title="Inbox" subtitle="Every email sorted, matched to a project, and turned into action"
        actions={<Button variant="outline" onClick={() => setAdding(true)} data-testid="button-add-email"><Plus className="h-4 w-4 mr-1" />Add email</Button>} />
      <div className="rounded-lg border bg-card p-4 mb-4 flex flex-wrap items-center gap-3">
        <PlugZap className="h-5 w-5 text-primary" />
        <div className="flex-1 min-w-[220px]"><div className="text-sm font-medium">Email not connected yet</div><div className="text-xs text-muted-foreground">Once your Outlook mailbox is connected, new mail is sorted here automatically. For now, paste emails with "Add email" to see how it works.</div></div>
      </div>
      <div className="flex gap-1 overflow-x-auto pb-2 mb-3">
        {CATS.map((c) => { const n = c === "All" ? emails.length : c === "Needs action" ? emails.filter((e) => e.status === "New").length : emails.filter((e) => e.category === c).length; return (
          <button key={c} onClick={() => { setFilter(c); setSel(null); }} data-testid={`filter-${c}`} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm border", filter === c ? "bg-foreground text-background border-foreground" : "bg-card hover-elevate")}>{c} <span className="opacity-60 tabular">{n}</span></button>); })}
      </div>
      {list.length === 0 ? <Empty title="Inbox zero" body="Nothing in this view. Nice work." /> : (
        <div className="grid lg:grid-cols-[380px_1fr] gap-4">
          <ul className="rounded-lg border bg-card divide-y overflow-hidden h-fit">
            {list.map((e) => (
              <li key={e.id}>
                <button onClick={() => setSel(e.id)} data-testid={`email-${e.id}`} className={cn("w-full text-left px-4 py-3 hover-elevate", cur?.id === e.id && "bg-accent")}>
                  <div className="flex items-center gap-2"><span className={cn("text-sm flex-1 truncate", e.status === "New" && "font-semibold")}>{e.fromName}</span><span className="text-xs text-muted-foreground tabular">{ago(e.receivedAt)}</span></div>
                  <div className="text-sm truncate">{e.subject}</div>
                  <div className="flex gap-1 mt-1.5 flex-wrap"><Tag tone="info">{e.category}</Tag>{e.priority === "High" && <Tag tone="bad">Urgent</Tag>}{e.status !== "New" && <Tag tone="good">{e.status}</Tag>}{e.projectId && <Tag>{projects.find((p) => p.id === e.projectId)?.number}</Tag>}</div>
                </button>
              </li>
            ))}
          </ul>
          {cur && (
            <article className="rounded-lg border bg-card p-5 min-w-0" data-testid="email-detail">
              <div className="flex items-start gap-3"><Mail className="h-5 w-5 mt-0.5 text-muted-foreground" /><div className="min-w-0 flex-1"><h2 className="font-semibold break-words">{cur.subject}</h2><div className="text-xs text-muted-foreground break-words">{cur.fromName} {cur.fromEmail && `<${cur.fromEmail}>`} · {new Date(cur.receivedAt).toLocaleString()}</div></div><Tag tone={statusTone(cur.status)}>{cur.status}</Tag></div>
              <p className="text-sm mt-4 whitespace-pre-wrap leading-relaxed">{cur.body}</p>
              <div className="rounded-md border bg-background p-4 mt-5 space-y-3">
                <div className="flex items-center gap-2 text-sm font-medium"><Sparkles className="h-4 w-4 text-primary" />Assistant read this</div>
                <div className="grid sm:grid-cols-3 gap-3 text-sm">
                  <div><div className="text-xs text-muted-foreground">Type</div><Tag tone="info" testId="text-email-category">{cur.category}</Tag></div>
                  <div><div className="text-xs text-muted-foreground">Priority</div><Tag tone={cur.priority === "High" ? "bad" : "muted"}>{cur.priority}</Tag></div>
                  <div className="min-w-0"><div className="text-xs text-muted-foreground mb-1">Project</div>
                    <Select value={cur.projectId ? String(cur.projectId) : ""} onValueChange={(v) => saveEmail.mutate({ id: cur.id, projectId: Number(v) })}>
                      <SelectTrigger className="h-8" data-testid="select-email-project"><SelectValue placeholder="Not matched" /></SelectTrigger>
                      <SelectContent>{projects.map((p) => <SelectItem key={p.id} value={String(p.id)}>{p.number} · {p.name}</SelectItem>)}</SelectContent>
                    </Select>
                  </div>
                </div>
                <div className="text-sm"><span className="text-muted-foreground">Next step: </span>{cur.suggestedAction}</div>
              </div>
              <div className="flex flex-wrap gap-2 mt-4">
                <Button size="sm" variant={cur.category === "RFI" ? "default" : "outline"} onClick={() => logAs(cur, "rfi")} data-testid="button-log-rfi"><FileQuestion className="h-4 w-4 mr-1" />Log RFI</Button>
                <Button size="sm" variant={cur.category === "Change Order" ? "default" : "outline"} onClick={() => logAs(cur, "co")} data-testid="button-log-co"><DollarSign className="h-4 w-4 mr-1" />Log change order</Button>
                <Button size="sm" variant={cur.category === "Submittal" ? "default" : "outline"} onClick={() => logAs(cur, "submittal")} data-testid="button-log-submittal"><FileCheck2 className="h-4 w-4 mr-1" />Log submittal</Button>
                <Button size="sm" variant="outline" onClick={() => logAs(cur, "task")} data-testid="button-log-task"><ListTodo className="h-4 w-4 mr-1" />Create task</Button>
                <Button size="sm" variant={cur.category === "Bid Invite" ? "default" : "outline"} onClick={() => toBid(cur)} data-testid="button-to-bid"><Calculator className="h-4 w-4 mr-1" />Start estimate</Button>
                <Button size="sm" variant="ghost" onClick={() => saveEmail.mutate({ id: cur.id, status: "Done" })} data-testid="button-mark-done"><CheckCircle2 className="h-4 w-4 mr-1" />Done</Button>
              </div>
            </article>
          )}
        </div>
      )}
      <RecordDialog open={adding} onOpenChange={setAdding} title="Add an email" initial={{}}
        fields={[{ name: "fromName", label: "From", half: true }, { name: "fromEmail", label: "Email address", half: true }, { name: "subject", label: "Subject" }, { name: "body", label: "Message", type: "textarea" }]}
        onSubmit={async (v) => { const m = { fromName: String(v.fromName ?? "").trim(), fromEmail: String(v.fromEmail ?? ""), subject: String(v.subject ?? "").trim(), body: String(v.body ?? "") }; if (!m.fromName || !m.subject) return toast({ title: "From and subject are required" }); const row = await db.create("emails", { ...m, receivedAt: new Date().toISOString(), status: "New", ...triage(m, projects) }); await queryClient.invalidateQueries({ queryKey: ["/api/emails"] }); setAdding(false); setFilter("All"); setSel(row.id); toast({ title: `Sorted as ${row.category}` }); }} />
    </>
  );
}
