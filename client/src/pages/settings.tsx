import { useEffect, useState } from "react";
import { Mail, Calculator, HardHat, Database, Users, Trash2 } from "lucide-react";
import { queryClient } from "@/lib/queryClient";
import { PageHeader, Tag } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useToast } from "@/hooks/use-toast";
import { useAll } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { loadSampleData } from "@/lib/sample";
import { useAuth } from "@/lib/auth";

type Row = { email: string; role: string; user_id?: string; id?: number };

function Team() {
  const { member, session } = useAuth();
  const { toast } = useToast();
  const isAdmin = member.role === "owner" || member.role === "admin";
  const [members, setMembers] = useState<Row[]>([]);
  const [invites, setInvites] = useState<Row[]>([]);
  const [email, setEmail] = useState("");
  const load = async () => {
    const m = await supabase.from("company_members").select("user_id, email, role").order("created_at");
    setMembers((m.data as Row[]) ?? []);
    if (isAdmin) { const i = await supabase.from("company_invites").select("id, email, role").order("created_at"); setInvites((i.data as Row[]) ?? []); }
  };
  useEffect(() => { load(); }, []);
  const invite = async () => {
    const e = email.trim().toLowerCase();
    if (!/^\S+@\S+\.\S+$/.test(e)) return toast({ title: "Enter a valid email address" });
    const { error } = await supabase.from("company_invites").insert({ company_id: member.companyId, email: e, role: "member" });
    if (error) return toast({ title: "Couldn't add invite", description: error.message });
    setEmail(""); load(); toast({ title: "Invite added", description: `${e} can now create an account at this address.` });
  };
  return (
    <section className="mb-8">
      <h2 className="font-semibold text-sm mb-3">Team</h2>
      <div className="rounded-lg border bg-card p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm"><Users className="h-4 w-4 text-muted-foreground" />{member.companyName} · signed in as {session.user.email} ({member.role})</div>
        <ul className="divide-y text-sm">
          {members.map((m) => (
            <li key={m.user_id} className="py-2 flex items-center justify-between gap-2">
              <span>{m.email || "(no email)"}</span><Tag>{m.role}</Tag>
            </li>))}
          {invites.map((i) => (
            <li key={`i${i.id}`} className="py-2 flex items-center justify-between gap-2">
              <span className="text-muted-foreground">{i.email}</span>
              <span className="flex items-center gap-2"><Tag>invited</Tag>
                <Button size="icon" variant="ghost" aria-label="Remove invite" onClick={async () => { await supabase.from("company_invites").delete().eq("id", i.id!); load(); }}><Trash2 className="h-4 w-4" /></Button></span>
            </li>))}
        </ul>
        {isAdmin && (
          <div className="flex flex-wrap gap-2">
            <Input type="email" placeholder="teammate@donmechanical.com" value={email} onChange={(e) => setEmail(e.target.value)} className="h-9 max-w-xs" data-testid="input-invite-email" />
            <Button size="sm" onClick={invite} data-testid="button-invite">Invite</Button>
          </div>)}
        <p className="text-xs text-muted-foreground">Invited people go to this portal, choose "Create account" and use the invited email address.</p>
      </div>
    </section>
  );
}

export default function SettingsPage() {
  const { toast } = useToast();
  const { member, signOut } = useAuth();
  const isAdmin = member.role === "owner" || member.role === "admin";
  const { projects } = useAll();
  const [busy, setBusy] = useState(false);
  const hasSample = projects.some((p) => p.sample === 1);
  const reset = async (mode: "blank" | "sample") => {
    if (mode === "blank" && !confirm("Delete all projects, emails and estimates? Your cost library stays.")) return;
    setBusy(true);
    try {
      const { error } = await supabase.rpc("clear_workspace");
      if (error) throw error;
      if (mode === "sample") await loadSampleData();
      await queryClient.invalidateQueries();
      toast({ title: mode === "blank" ? "Cleared. Ready for your real projects." : "Sample data loaded" });
    } catch (e: any) { toast({ title: "Something went wrong", description: e.message }); }
    setBusy(false);
  };
  const conns = [
    { icon: Mail, name: "Email (Outlook)", desc: "Sorts every incoming email by project and type, and drafts replies.", status: "Not connected" },
    { icon: Calculator, name: "Accounting (QuickBooks Online)", desc: "Pulls real project costs and invoices so budgets update themselves.", status: "Not connected" },
    { icon: HardHat, name: "Field time tracking", desc: "Crew hours by cost code feed labor productivity and learning.", status: "Not connected" },
  ];
  return (
    <>
      <PageHeader title="Settings" subtitle="Team, connections and data" actions={<Button variant="outline" size="sm" onClick={signOut} data-testid="button-signout">Sign out</Button>} />
      <Team />
      <section className="mb-8">
        <h2 className="font-semibold text-sm mb-3">Connections</h2>
        <div className="grid md:grid-cols-3 gap-3">
          {conns.map((c) => (
            <div key={c.name} className="rounded-lg border bg-card p-4">
              <c.icon className="h-5 w-5 text-primary" />
              <div className="font-medium text-sm mt-2">{c.name}</div>
              <p className="text-xs text-muted-foreground mt-1">{c.desc}</p>
              <div className="mt-3"><Tag>{c.status}</Tag></div>
            </div>))}
        </div>
      </section>
      {isAdmin && (
        <section>
          <h2 className="font-semibold text-sm mb-3">Data</h2>
          <div className="rounded-lg border bg-card p-4 flex flex-wrap items-center gap-4">
            <Database className="h-5 w-5 text-muted-foreground" />
            <div className="flex-1 min-w-[220px]"><div className="text-sm font-medium">{hasSample ? "You're looking at sample projects" : "Your workspace"}</div><div className="text-xs text-muted-foreground">Data is saved permanently in your database. Clearing removes projects, emails and bids; your cost library stays.</div></div>
            <Button variant="outline" disabled={busy} onClick={() => reset("sample")} data-testid="button-load-sample">Load sample data</Button>
            <Button variant="destructive" disabled={busy} onClick={() => reset("blank")} data-testid="button-clear-sample">Clear and start fresh</Button>
          </div>
        </section>)}
    </>
  );
}
