import { useState } from "react";
import { useQuery, useMutation } from "@tanstack/react-query";
import { Wand2, Download, Trash2, Loader2 } from "lucide-react";
import { supabase } from "@/lib/supabase";
import { queryClient } from "@/lib/queryClient";
import { Button } from "@/components/ui/button";
import { Tag } from "@/components/common";
import { useToast } from "@/hooks/use-toast";
import type { PlanFile } from "@shared/schema";

type Question = { id: string; text: string; options: string[] };
type Summary = {
  duct_lf?: number; duct_sf?: number; duct_lb?: number; low_lf?: number; removal_lf?: number;
  labels_read?: number; labels_traced?: number; fittings?: number; fittings_lb?: number;
  air_devices_new?: number; equipment?: number; plan_pages?: number;
};
type Run = {
  id: number; estimate_id: number; plan_file_id: number;
  status: "queued" | "scanning" | "needs_answers" | "answered" | "running" | "done" | "failed";
  questions: Question[]; summary: Summary; excel_path: string | null; viewer_path: string | null;
  error: string; created_at: string;
};

const ACTIVE = ["queued", "scanning", "answered", "running"];
const LABEL: Record<Run["status"], [string, string]> = {
  queued: ["Waiting to start", "muted"], scanning: ["Reading plans…", "info"], needs_answers: ["Needs your answers", "warn"],
  answered: ["Starting takeoff…", "info"], running: ["Measuring duct…", "info"], done: ["Done", "good"], failed: ["Failed", "bad"],
};
const num = (n: number | undefined, d = 0) => (n == null ? "—" : n.toLocaleString(undefined, { maximumFractionDigits: d }));

/** Auto takeoff: runs on the worker server; the portal only queues it and shows the result. */
export function AutoTakeoffPanel({ estimateId, files, fileId }: { estimateId: number; files: PlanFile[]; fileId: number | null }) {
  const { toast } = useToast();
  const qk = ["auto-takeoffs", estimateId];
  const runs = useQuery<Run[]>({
    queryKey: qk,
    queryFn: async () => {
      const { data, error } = await supabase.from("auto_takeoffs").select("*").eq("estimate_id", estimateId).order("id", { ascending: false }).limit(10);
      if (error) throw new Error(error.message);
      return (data ?? []) as Run[];
    },
    refetchInterval: (q) => ((q.state.data ?? []).some((r) => ACTIVE.includes(r.status)) ? 4000 : false),
  });

  const start = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.from("auto_takeoffs").insert({ estimate_id: estimateId, plan_file_id: fileId });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk }),
    onError: (e: any) => toast({ title: "Couldn't start auto takeoff", description: e.message, variant: "destructive" }),
  });

  const remove = useMutation({
    mutationFn: async (id: number) => {
      const { error } = await supabase.from("auto_takeoffs").delete().eq("id", id);
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: qk }),
  });

  const list = runs.data ?? [];
  const busy = list.some((r) => r.plan_file_id === fileId && ACTIVE.includes(r.status));

  return (
    <div className="rounded-lg border bg-card">
      <div className="px-3 py-2 border-b flex items-center justify-between">
        <span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Auto takeoff <span className="normal-case">(beta)</span></span>
        <Button size="sm" className="h-7 px-2 text-xs" disabled={!fileId || busy || start.isPending} onClick={() => start.mutate()} data-testid="button-auto-takeoff">
          {start.isPending ? <Loader2 className="h-3.5 w-3.5 mr-1 animate-spin" /> : <Wand2 className="h-3.5 w-3.5 mr-1" />}Run on this plan
        </Button>
      </div>
      {list.length === 0 ? (
        <p className="p-3 text-sm text-muted-foreground">Measures duct from the size labels on the drawings and builds an Excel takeoff. Works on vector PDFs, not scans. Check the numbers before you bid.</p>
      ) : (
        <ul className="divide-y max-h-[22rem] overflow-y-auto">
          {list.map((r) => <RunRow key={r.id} run={r} file={files.find((f) => f.id === r.plan_file_id)} onDelete={() => remove.mutate(r.id)} />)}
        </ul>
      )}
    </div>
  );
}

function RunRow({ run, file, onDelete }: { run: Run; file?: PlanFile; onDelete: () => void }) {
  const [label, tone] = LABEL[run.status];
  const s = run.summary ?? {};
  return (
    <li className="px-3 py-2 text-sm space-y-2" data-testid={`auto-takeoff-${run.id}`}>
      <div className="flex items-center gap-2">
        <span className="flex-1 min-w-0 truncate font-medium">{file?.name ?? "Plan set"}</span>
        <Tag tone={tone}>{ACTIVE.includes(run.status) && <Loader2 className="h-3 w-3 mr-1 animate-spin" />}{label}</Tag>
        {!ACTIVE.includes(run.status) && <Button size="icon" variant="ghost" className="h-6 w-6" onClick={onDelete} aria-label="Delete run"><Trash2 className="h-3.5 w-3.5" /></Button>}
      </div>
      {run.status === "needs_answers" && <Questions run={run} />}
      {run.status === "failed" && <p className="text-xs text-destructive">{run.error || "Something went wrong."}</p>}
      {run.status === "done" && (
        <>
          <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs tabular">
            <dt className="text-muted-foreground">New duct</dt><dd className="text-right font-medium">{num(s.duct_lf)} LF</dd>
            <dt className="text-muted-foreground">Sheet metal</dt><dd className="text-right font-medium">{num(s.duct_lb)} lb</dd>
            <dt className="text-muted-foreground">Duct surface</dt><dd className="text-right">{num(s.duct_sf)} SF</dd>
            <dt className="text-muted-foreground">New air devices</dt><dd className="text-right">{num(s.air_devices_new)}</dd>
            <dt className="text-muted-foreground">Equipment</dt><dd className="text-right">{num(s.equipment)}</dd>
            <dt className="text-muted-foreground">Fittings found</dt><dd className="text-right">{num(s.fittings)}</dd>
            <dt className="text-muted-foreground">Labels traced</dt><dd className="text-right">{s.labels_read ? `${num(s.labels_traced)} of ${num(s.labels_read)}` : "—"}</dd>
          </dl>
          <p className="text-xs text-muted-foreground">
            {s.low_lf ? `${num(s.low_lf)} LF is low confidence. ` : ""}Gauge is assumed from duct width. Flex, hangers, dampers and risers are not included.
          </p>
          <div className="flex gap-2">
            {run.excel_path && <DownloadButton path={run.excel_path} name={`${(file?.name ?? "takeoff").replace(/\.pdf$/i, "")} takeoff.xlsx`} label="Excel" />}
            {run.viewer_path && <DownloadButton path={run.viewer_path} name={`${(file?.name ?? "takeoff").replace(/\.pdf$/i, "")} review.html`} label="Review page" />}
          </div>
        </>
      )}
    </li>
  );
}

function Questions({ run }: { run: Run }) {
  const { toast } = useToast();
  const [ans, setAns] = useState<Record<string, string>>(() => Object.fromEntries(run.questions.map((q) => [q.id, q.options[0]])));
  const send = useMutation({
    mutationFn: async () => {
      const { error } = await supabase.rpc("answer_auto_takeoff", { p_id: run.id, p_answers: ans });
      if (error) throw new Error(error.message);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ["auto-takeoffs", run.estimate_id] }),
    onError: (e: any) => toast({ title: "Couldn't send answers", description: e.message, variant: "destructive" }),
  });
  return (
    <div className="space-y-3 rounded-md bg-muted/50 p-2">
      {run.questions.map((q) => (
        <fieldset key={q.id} className="space-y-1">
          <legend className="text-xs font-medium mb-1">{q.text}</legend>
          {q.options.map((o) => (
            <label key={o} className="flex items-start gap-2 text-xs cursor-pointer">
              <input type="radio" className="mt-0.5" name={`q-${run.id}-${q.id}`} checked={ans[q.id] === o} onChange={() => setAns((a) => ({ ...a, [q.id]: o }))} />
              <span>{o}</span>
            </label>
          ))}
        </fieldset>
      ))}
      <Button size="sm" className="h-8 w-full" disabled={send.isPending} onClick={() => send.mutate()} data-testid={`button-answer-${run.id}`}>
        {send.isPending ? "Sending…" : "Continue takeoff"}
      </Button>
    </div>
  );
}

function DownloadButton({ path, name, label }: { path: string; name: string; label: string }) {
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  const go = async () => {
    setBusy(true);
    try {
      // Signed link that downloads the file (the review page opens from the user's computer, not inside the portal)
      const { data, error } = await supabase.storage.from("takeoff-results").createSignedUrl(path, 120, { download: name });
      if (error) throw error;
      window.location.assign(data.signedUrl);
    } catch (e: any) {
      toast({ title: "Couldn't download", description: e.message, variant: "destructive" });
    } finally { setBusy(false); }
  };
  return <Button size="sm" variant="outline" className="h-8 flex-1 text-xs" onClick={go} disabled={busy}><Download className="h-3.5 w-3.5 mr-1" />{label}</Button>;
}
