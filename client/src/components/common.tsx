import { useEffect, useState, type ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { LayoutDashboard, FolderKanban, Inbox, Calculator, BookOpen, Settings, CalendarDays, CalendarRange, Landmark, Truck, type LucideIcon } from "lucide-react";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { useAll } from "@/lib/data";
import { useAuth } from "@/lib/auth";
import { ThemeToggle } from "@/lib/theme";

const NAV: { href: string; label: string; icon: LucideIcon; badge?: "emails" }[] = [
  { href: "/", label: "Command center", icon: LayoutDashboard },
  { href: "/inbox", label: "Inbox", icon: Inbox, badge: "emails" },
  { href: "/projects", label: "Projects", icon: FolderKanban },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
  { href: "/schedule", label: "Schedule", icon: CalendarRange },
  { href: "/accounting", label: "Accounting", icon: Landmark },
  { href: "/vendors", label: "Vendors", icon: Truck },
  { href: "/estimates", label: "Estimating", icon: Calculator },
  { href: "/library", label: "Cost library", icon: BookOpen },
  { href: "/settings", label: "Settings", icon: Settings },
];

import logoLight from "@/assets/logo.png";
import logoDark from "@/assets/logo-dark.png";
export function Logo({ className = "h-8" }: { className?: string }) {
  return (<>
    <img src={logoLight} alt="Don Mechanical" className={cn(className, "w-auto shrink-0 dark:hidden")} />
    <img src={logoDark} alt="Don Mechanical" className={cn(className, "w-auto shrink-0 hidden dark:block")} />
  </>);
}

export function Shell({ children }: { children: ReactNode }) {
  const [loc] = useLocation();
  const { emails } = useAll();
  const { session, signOut } = useAuth();
  const newMail = emails.filter((e) => e.status === "New").length;
  const active = (h: string) => (h === "/" ? loc === "/" : loc.startsWith(h));
  return (
    <div className="min-h-dvh md:grid md:grid-cols-[232px_1fr]">
      <aside className="hidden md:flex flex-col border-r bg-sidebar sticky top-0 h-dvh">
        <div className="flex items-center gap-2 px-4 h-14 border-b">
          <Logo className="h-9" />
          <div className="text-xs text-muted-foreground border-l pl-2">FieldOps</div>
        </div>
        <nav className="flex-1 p-2 space-y-1">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} data-testid={`link-nav-${n.label.toLowerCase().replace(/\s/g, "-")}`}
              className={cn("flex items-center gap-3 rounded-md px-3 py-2 text-sm hover-elevate", active(n.href) ? "bg-sidebar-accent font-medium text-foreground" : "text-muted-foreground")}>
              <n.icon className="h-4 w-4" />
              <span className="flex-1">{n.label}</span>
              {n.badge && newMail > 0 && <span className="rounded-full bg-primary text-primary-foreground text-xs px-2 tabular">{newMail}</span>}
            </Link>
          ))}
        </nav>
        <div className="p-4 text-xs text-muted-foreground border-t space-y-2"><div className="truncate" title={session.user.email}>{session.user.email}</div><div className="flex items-center justify-between"><ThemeToggle /><button onClick={signOut} className="hover:text-foreground underline-offset-2 hover:underline" data-testid="button-sidebar-signout">Sign out</button></div></div>
      </aside>
      <div className="min-w-0 flex flex-col">
        <header className="md:hidden sticky top-0 z-20 bg-background/95 backdrop-blur border-b">
          <div className="flex items-center gap-2 px-4 h-12"><Logo className="h-7" /><span className="text-xs text-muted-foreground flex-1">FieldOps</span><ThemeToggle /></div>
          <nav className="flex overflow-x-auto gap-1 px-2 pb-2">
            {NAV.map((n) => (
              <Link key={n.href} href={n.href} className={cn("whitespace-nowrap rounded-md px-3 py-1.5 text-sm", active(n.href) ? "bg-secondary font-medium" : "text-muted-foreground")}>
                {n.label}{n.badge && newMail > 0 ? ` (${newMail})` : ""}
              </Link>
            ))}
          </nav>
        </header>
        <main className="flex-1 p-4 md:p-8 max-w-[1400px] w-full mx-auto">{children}</main>
      </div>
    </div>
  );
}

export function PageHeader({ title, subtitle, actions }: { title: string; subtitle?: string; actions?: ReactNode }) {
  return (
    <div className="flex flex-wrap items-end justify-between gap-4 mb-6">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight" data-testid="text-page-title">{title}</h1>
        {subtitle && <p className="text-sm text-muted-foreground mt-1">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Kpi({ label, value, hint, tone }: { label: string; value: string; hint?: string; tone?: "good" | "warn" | "bad" }) {
  return (
    <div className="rounded-lg border bg-card p-4 min-w-0" data-testid={`kpi-${label.toLowerCase().replace(/\s/g, "-")}`}>
      <div className="text-xs text-muted-foreground uppercase tracking-wide">{label}</div>
      <div className={cn("text-xl font-semibold mt-1 tabular", tone === "bad" && "text-destructive", tone === "warn" && "text-warn", tone === "good" && "text-good")}>{value}</div>
      {hint && <div className="text-xs text-muted-foreground mt-1">{hint}</div>}
    </div>
  );
}

const TONES: Record<string, string> = {
  good: "bg-good/10 text-good border-good/30",
  warn: "bg-warn/10 text-warn border-warn/30",
  bad: "bg-destructive/10 text-destructive border-destructive/30",
  info: "bg-primary/10 text-primary border-primary/30",
  muted: "bg-muted text-muted-foreground border-border",
};
export function Tag({ tone = "muted", children, testId }: { tone?: keyof typeof TONES | string; children: ReactNode; testId?: string }) {
  return <span data-testid={testId} className={cn("inline-flex items-center rounded border px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", TONES[tone] ?? TONES.muted)}>{children}</span>;
}
export function statusTone(s: string) {
  if (["Approved", "Answered", "Closed", "Done", "Paid", "Won", "Complete", "On track", "Received", "Invoiced", "Executed", "Returned"].includes(s)) return "good";
  if (["Revise & Resubmit", "Rejected", "Lost", "High", "At risk"].includes(s)) return "bad";
  if (["Pending", "Submitted", "Watch", "Closeout", "Bidding", "Issued", "Partially received", "Requested", "Needed", "On rent"].includes(s)) return "warn";
  if (["Open", "Active", "Draft", "New", "Called off"].includes(s)) return "info";
  return "muted";
}

export type Field = { name: string; label: string; type?: "text" | "number" | "date" | "textarea" | "select"; options?: string[]; half?: boolean };

export function RecordDialog({ open, onOpenChange, title, fields, initial, onSubmit, pending, extra }: {
  open: boolean; onOpenChange: (o: boolean) => void; title: string; fields: Field[]; initial: Record<string, any>; onSubmit: (v: Record<string, any>) => void; pending?: boolean; extra?: ReactNode;
}) {
  const [v, setV] = useState<Record<string, any>>(initial);
  useEffect(() => { if (open) setV(initial); }, [open]); // eslint-disable-line
  const set = (k: string, val: any) => setV((p) => ({ ...p, [k]: val }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg max-h-[90dvh] overflow-y-auto">
        <DialogHeader><DialogTitle>{title}</DialogTitle></DialogHeader>
        <form className="grid grid-cols-2 gap-3" onSubmit={(e) => { e.preventDefault(); const out: Record<string, any> = { ...v }; fields.forEach((f) => { if (f.type === "number") out[f.name] = Number(out[f.name] || 0); }); onSubmit(out); }}>
          {fields.map((f) => (
            <div key={f.name} className={cn("space-y-1 min-w-0", f.half ? "col-span-1" : "col-span-2")}>
              <Label htmlFor={`f-${f.name}`} className="text-xs">{f.label}</Label>
              {f.type === "textarea" ? (
                <Textarea id={`f-${f.name}`} data-testid={`input-${f.name}`} value={v[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)} rows={4} />
              ) : f.type === "select" ? (
                <Select value={String(v[f.name] ?? "")} onValueChange={(x) => set(f.name, x)}>
                  <SelectTrigger id={`f-${f.name}`} data-testid={`select-${f.name}`}><SelectValue placeholder="Select" /></SelectTrigger>
                  <SelectContent>{f.options!.map((o) => <SelectItem key={o} value={o}>{o}</SelectItem>)}</SelectContent>
                </Select>
              ) : (
                <Input id={`f-${f.name}`} data-testid={`input-${f.name}`} type={f.type ?? "text"} step="any" value={v[f.name] ?? ""} onChange={(e) => set(f.name, e.target.value)} />
              )}
            </div>
          ))}
          {extra && <div className="col-span-2">{extra}</div>}
          <DialogFooter className="col-span-2 mt-2">
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>Cancel</Button>
            <Button type="submit" disabled={pending} data-testid="button-save">{pending ? "Saving…" : "Save"}</Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function Empty({ title, body, action }: { title: string; body: string; action?: ReactNode }) {
  return (
    <div className="rounded-lg border border-dashed p-8 text-center">
      <div className="font-medium">{title}</div>
      <p className="text-sm text-muted-foreground mt-1 max-w-md mx-auto">{body}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function Loading() {
  return <div className="space-y-3">{[0, 1, 2].map((i) => <div key={i} className="h-20 rounded-lg bg-muted animate-pulse" />)}</div>;
}
