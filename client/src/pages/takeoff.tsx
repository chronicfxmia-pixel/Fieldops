import { useEffect, useMemo, useRef, useState, useCallback } from "react";
import { Link, useRoute } from "wouter";
import * as pdfjs from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { ArrowLeft, Upload, Hash, Ruler, Square, Move, ZoomIn, ZoomOut, Maximize, Undo2, Plus, Pencil, Trash2, ChevronLeft, ChevronRight, Send, FileText, Crosshair, Check, X } from "lucide-react";
import { useList, db } from "@/lib/data";
import { supabase } from "@/lib/supabase";
import { useAuth } from "@/lib/auth";
import { queryClient } from "@/lib/queryClient";
import { parseLines, money } from "@/lib/calc";
import { SCALE_PRESETS, COLORS, parseFeet, measure, kindForUnit, mergeIntoLines, polyLen, detectSheet, scaleName } from "@/lib/takeoff";
import { Empty, Loading, RecordDialog, type Field } from "@/components/common";
import { AutoTakeoffPanel } from "@/components/auto-takeoff";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import { cn } from "@/lib/utils";
import type { PlanFile, TakeoffItem, TakeoffMark } from "@shared/schema";

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;

type Tool = "pan" | "count" | "linear" | "area" | "scale";
type Pt = [number, number];
const MAX_MB = 50;
const MAX_PIXELS = 14_000_000; // keeps iPad/iPhone canvases under their memory limit

const ITEM_FIELDS: Field[] = [
  { name: "name", label: "Item (what you are counting or measuring)" },
  { name: "kind", label: "Measure by", type: "select", options: ["count", "linear", "area"], half: true },
  { name: "unit", label: "Unit (EA, LF, SF, LB…)", half: true },
  { name: "hoursPerUnit", label: "Labor hrs / unit", type: "number", half: true },
  { name: "materialPerUnit", label: "Material $ / unit", type: "number", half: true },
  { name: "wastePct", label: "Waste / fittings %", type: "number", half: true },
  { name: "manualQty", label: "Extra qty (added by hand)", type: "number", half: true },
];

export default function Takeoff() {
  const [, params] = useRoute("/estimates/:id/takeoff");
  const estimateId = Number(params?.id);
  const { member } = useAuth();
  const { toast } = useToast();
  const estimates = useList("estimates");
  const units = useList("labor-units");
  const filesQ = useList("plan-files");
  const itemsQ = useList("takeoff-items");
  const est = estimates.data.find((e) => e.id === estimateId);
  const files = useMemo(() => filesQ.data.filter((f) => f.estimateId === estimateId), [filesQ.data, estimateId]);

  // Local, authoritative copy of takeoff items; saved in the background (debounced)
  const [items, setItems] = useState<TakeoffItem[] | null>(null);
  useEffect(() => { if (items === null && !itemsQ.isLoading) setItems(itemsQ.data.filter((i) => i.estimateId === estimateId)); }, [itemsQ.isLoading, itemsQ.data, estimateId, items]);
  const pending = useRef<Record<number, Partial<TakeoffItem>>>({});
  const timer = useRef<number | undefined>(undefined);
  const [saving, setSaving] = useState(false);
  const flush = useCallback(async () => {
    const batch = pending.current; pending.current = {};
    const ids = Object.keys(batch);
    if (!ids.length) return;
    setSaving(true);
    try { await Promise.all(ids.map((id) => db.update("takeoff-items", Number(id), batch[Number(id)]))); }
    catch (e: any) { toast({ title: "Couldn't save takeoff", description: e.message, variant: "destructive" }); }
    finally { setSaving(false); queryClient.invalidateQueries({ queryKey: ["/api/takeoff-items"] }); }
  }, [toast]);
  const patchItem = (id: number, patch: Partial<TakeoffItem>) => {
    setItems((xs) => xs && xs.map((x) => (x.id === id ? { ...x, ...patch } : x)));
    pending.current[id] = { ...pending.current[id], ...patch };
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 700);
  };
  useEffect(() => {
    const h = () => { if (Object.keys(pending.current).length) flush(); };
    window.addEventListener("beforeunload", h);
    return () => { window.removeEventListener("beforeunload", h); h(); };
  }, [flush]);

  const [fileId, setFileId] = useState<number | null>(null);
  const [page, setPage] = useState(1);
  const [activeId, setActiveId] = useState<number | null>(null);
  const [tool, setTool] = useState<Tool>("pan");
  const [draft, setDraft] = useState<Pt[]>([]);
  const [hover, setHover] = useState<Pt | null>(null);
  const [zoom, setZoom] = useState(0); // 0 = fit width on first render
  const [doc, setDoc] = useState<pdfjs.PDFDocumentProxy | null>(null);
  const [size, setSize] = useState<{ w: number; h: number } | null>(null);
  const [loadingPdf, setLoadingPdf] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [edit, setEdit] = useState<Partial<TakeoffItem> | null>(null);
  const [pickUnit, setPickUnit] = useState("");

  const file = files.find((f) => f.id === fileId) ?? null;
  const active = items?.find((i) => i.id === activeId) ?? null;
  const pageScale = file?.scales?.[String(page)] ?? 0;

  useEffect(() => { if (!fileId && files.length) setFileId(files[0].id); }, [files, fileId]);

  // Load the PDF for the selected plan file
  useEffect(() => {
    if (!file) { setDoc(null); return; }
    let cancelled = false; let loaded: pdfjs.PDFDocumentProxy | null = null;
    setLoadingPdf(true); setDoc(null);
    (async () => {
      try {
        const { data, error } = await supabase.storage.from("plans").download(file.path);
        if (error) throw error;
        const buf = await data.arrayBuffer();
        loaded = await pdfjs.getDocument({ data: buf }).promise;
        if (!cancelled) { setDoc(loaded); setPage((p) => Math.min(Math.max(1, p), loaded!.numPages)); }
      } catch (e: any) { if (!cancelled) toast({ title: "Couldn't open plan", description: e.message, variant: "destructive" }); }
      finally { if (!cancelled) setLoadingPdf(false); }
    })();
    return () => { cancelled = true; loaded?.destroy(); };
  }, [file?.id]); // eslint-disable-line

  // Render the page
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!doc) return;
    let task: any; let cancelled = false;
    (async () => {
      const pg = await doc.getPage(page);
      const v1 = pg.getViewport({ scale: 1 });
      if (cancelled) return;
      setSize({ w: v1.width, h: v1.height });
      let z = zoom;
      if (!z) { const cw = (scrollRef.current?.clientWidth ?? 900) - 16; z = Math.max(0.1, cw / v1.width); setZoom(z); return; }
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const rs = Math.min(z * dpr, Math.sqrt(MAX_PIXELS / (v1.width * v1.height)));
      const vp = pg.getViewport({ scale: rs });
      const c = canvasRef.current; if (!c) return;
      c.width = Math.floor(vp.width); c.height = Math.floor(vp.height);
      c.style.width = `${v1.width * z}px`; c.style.height = `${v1.height * z}px`;
      task = pg.render({ canvasContext: c.getContext("2d")!, viewport: vp });
      try { await task.promise; } catch { /* cancelled */ }
    })();
    return () => { cancelled = true; task?.cancel?.(); };
  }, [doc, page, zoom]);

  const toPt = (ev: React.MouseEvent): Pt => {
    const r = (ev.currentTarget as SVGSVGElement).getBoundingClientRect();
    return [(ev.clientX - r.left) / zoom, (ev.clientY - r.top) / zoom];
  };

  const marksHere = (it: TakeoffItem) => (it.marks ?? []).filter((m) => m.file === fileId && m.page === page);
  const setMarks = (it: TakeoffItem, marks: TakeoffMark[]) => patchItem(it.id, { marks });

  const finishShape = () => {
    if (!active || !fileId) return setDraft([]);
    const need = tool === "area" ? 3 : 2;
    // a double-click also fires two clicks; drop points that land on top of the previous one
    const pts = draft.filter((p, i) => i === 0 || Math.hypot(p[0] - draft[i - 1][0], p[1] - draft[i - 1][1]) > 2 / zoom);
    if (pts.length >= need) setMarks(active, [...(active.marks ?? []), { file: fileId, page, pts }]);
    setDraft([]);
  };

  const onClick = (ev: React.MouseEvent) => {
    if (tool === "pan" || !fileId) return;
    const p = toPt(ev);
    if (tool === "scale") {
      const next = [...draft, p];
      if (next.length < 2) return setDraft(next);
      setDraft([]);
      const pts = polyLen(next);
      const ans = window.prompt("How long is that line in real life? (examples: 25'  or  12'6\"  or  30)", "");
      if (ans == null) return;
      const ft = parseFeet(ans);
      if (!ft || ft <= 0 || !pts) return toast({ title: "Scale not set", description: "Enter a distance like 25' or 12'6\".", variant: "destructive" });
      saveScale(ft / pts, `Calibrated: ${ans.trim()}`);
      setTool("pan");
      return;
    }
    if (!active) return toast({ title: "Pick an item first", description: "Choose or add an item on the left, then click the plan." });
    if (active.kind !== tool) setTool(active.kind);
    if (active.kind === "count") {
      const here = marksHere(active);
      const others = (active.marks ?? []).filter((m) => !(m.file === fileId && m.page === page));
      const pts = [...(here[0]?.pts ?? []), ...here.slice(1).flatMap((m) => m.pts), p];
      setMarks(active, [...others, { file: fileId, page, pts }]);
    } else setDraft([...draft, p]);
  };

  const saveScale = async (ftPerPt: number, label: string) => {
    if (!file) return;
    const scales = { ...(file.scales ?? {}), [String(page)]: ftPerPt };
    queryClient.setQueryData<PlanFile[]>(["/api/plan-files"], (xs) => xs?.map((f) => (f.id === file.id ? { ...f, scales } : f)));
    try { await db.update("plan-files", file.id, { scales }); toast({ title: "Scale set for this sheet", description: label }); }
    catch (e: any) { toast({ title: "Couldn't save scale", description: e.message, variant: "destructive" }); }
    queryClient.invalidateQueries({ queryKey: ["/api/plan-files"] });
  };
  const applyScaleAll = async () => {
    if (!file || !doc || !pageScale) return;
    const scales: Record<string, number> = {};
    for (let i = 1; i <= doc.numPages; i++) scales[String(i)] = file.scales?.[String(i)] || pageScale;
    await db.update("plan-files", file.id, { scales });
    queryClient.invalidateQueries({ queryKey: ["/api/plan-files"] });
    toast({ title: "Scale copied to every sheet that didn't have one" });
  };

  // Keyboard: Enter finishes, Esc cancels, Ctrl+Z undo
  useEffect(() => {
    const h = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest("input, textarea, [role=dialog]")) return;
      if (e.key === "Enter") finishShape();
      else if (e.key === "Escape") setDraft([]);
      else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); undo(); }
    };
    window.addEventListener("keydown", h);
    return () => window.removeEventListener("keydown", h);
  });

  const undo = () => {
    if (draft.length) return setDraft(draft.slice(0, -1));
    if (!active) return;
    const here = marksHere(active); if (!here.length) return;
    const last = here[here.length - 1];
    const rest = (active.marks ?? []).filter((m) => m !== last);
    if (active.kind === "count" && last.pts.length > 1) setMarks(active, [...rest, { ...last, pts: last.pts.slice(0, -1) }]);
    else setMarks(active, rest);
  };

  const removePoint = (it: TakeoffItem, mark: TakeoffMark, idx?: number) => {
    const rest = (it.marks ?? []).filter((m) => m !== mark);
    if (it.kind === "count" && idx != null && mark.pts.length > 1) setMarks(it, [...rest, { ...mark, pts: mark.pts.filter((_, i) => i !== idx) }]);
    else setMarks(it, rest);
  };

  // Pan by dragging
  const drag = useRef<{ x: number; y: number; sl: number; st: number } | null>(null);
  const onDown = (e: React.MouseEvent) => { if (tool !== "pan" || !scrollRef.current) return; drag.current = { x: e.clientX, y: e.clientY, sl: scrollRef.current.scrollLeft, st: scrollRef.current.scrollTop }; };
  const onMove = (e: React.MouseEvent) => {
    if (drag.current && scrollRef.current) { scrollRef.current.scrollLeft = drag.current.sl - (e.clientX - drag.current.x); scrollRef.current.scrollTop = drag.current.st - (e.clientY - drag.current.y); }
    if (tool !== "pan" && (draft.length || tool === "scale")) setHover(toPt(e as any));
  };
  const zoomBy = (f: number) => setZoom((z) => Math.min(6, Math.max(0.05, (z || 1) * f)));
  const fit = () => { if (!size || !scrollRef.current) return; setZoom(Math.max(0.05, (scrollRef.current.clientWidth - 16) / size.w)); };

  // Upload
  const onUpload = async (fl: FileList | null) => {
    if (!fl?.length || !member) return;
    for (const f of Array.from(fl)) {
      if (f.type !== "application/pdf" && !f.name.toLowerCase().endsWith(".pdf")) { toast({ title: `${f.name} is not a PDF`, variant: "destructive" }); continue; }
      if (f.size > MAX_MB * 1024 * 1024) { toast({ title: `${f.name} is over ${MAX_MB} MB`, description: "Split the set into smaller PDFs (for example, just the M sheets), or upgrade Supabase to raise the limit.", variant: "destructive" }); continue; }
      setUploading(f.name);
      try {
        const buf = await f.arrayBuffer();
        const pd = await pdfjs.getDocument({ data: buf.slice(0) }).promise;
        const pages = pd.numPages;
        const scales: Record<string, number> = {}, sheetNames: Record<string, string> = {};
        for (let i = 1; i <= Math.min(pages, 300); i++) {
          try {
            const tc = await (await pd.getPage(i)).getTextContent();
            const d = detectSheet(tc.items.map((x: any) => x.str ?? "").join(" "));
            if (d.name) sheetNames[String(i)] = d.name;
            if (d.ftPerPt) scales[String(i)] = d.ftPerPt;
          } catch { /* scanned sheet with no text */ }
        }
        await pd.destroy();
        const path = `${member.companyId}/${estimateId}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, "_")}`;
        const { error } = await supabase.storage.from("plans").upload(path, f, { contentType: "application/pdf", upsert: false });
        if (error) throw error;
        const row = await db.create("plan-files", { estimateId, name: f.name, path, pages, scales, sheetNames } as any);
        await queryClient.invalidateQueries({ queryKey: ["/api/plan-files"] });
        setFileId(row.id); setPage(1); setZoom(0);
        const found = Object.keys(scales).length;
        toast({ title: "Plans uploaded", description: `${f.name} · ${pages} sheet${pages === 1 ? "" : "s"}. ${found ? `Scale read from ${found} sheet${found === 1 ? "" : "s"}. Check one known dimension with Calibrate, because half-size prints change the scale.` : "Set the scale on each sheet before measuring."}` });
      } catch (e: any) { toast({ title: `Couldn't upload ${f.name}`, description: e.message, variant: "destructive" }); }
    }
    setUploading(null);
  };
  const deleteFile = async (f: PlanFile) => {
    if (!confirm(`Delete plan "${f.name}" and every mark made on it?`)) return;
    try {
      await supabase.storage.from("plans").remove([f.path]);
      await db.remove("plan-files", f.id);
      for (const it of items ?? []) if ((it.marks ?? []).some((m) => m.file === f.id)) patchItem(it.id, { marks: it.marks.filter((m) => m.file !== f.id) });
      if (fileId === f.id) { setFileId(null); setDoc(null); }
      queryClient.invalidateQueries({ queryKey: ["/api/plan-files"] });
    } catch (e: any) { toast({ title: "Couldn't delete plan", description: e.message, variant: "destructive" }); }
  };
  const renameSheet = async () => {
    if (!file) return;
    const cur = file.sheetNames?.[String(page)] ?? "";
    const n = window.prompt("Sheet number / name (for example M-101 Level 1 HVAC)", cur);
    if (n == null) return;
    const sheetNames = { ...(file.sheetNames ?? {}), [String(page)]: n.trim() };
    await db.update("plan-files", file.id, { sheetNames });
    queryClient.invalidateQueries({ queryKey: ["/api/plan-files"] });
  };

  // Items
  const addItem = async (unitId?: string) => {
    setPickUnit("");
    const u = units.data.find((x) => String(x.id) === unitId);
    const n = items?.length ?? 0;
    const v: Partial<TakeoffItem> = u
      ? { estimateId, name: u.item, unit: u.unit, kind: kindForUnit(u.unit), hoursPerUnit: u.hoursPerUnit, materialPerUnit: u.materialCost, wastePct: kindForUnit(u.unit) === "linear" ? 10 : 0, color: COLORS[n % COLORS.length], marks: [], manualQty: 0, sort: n }
      : { estimateId, name: "", unit: "EA", kind: "count", hoursPerUnit: 0, materialPerUnit: 0, wastePct: 0, color: COLORS[n % COLORS.length], marks: [], manualQty: 0, sort: n };
    if (!u) return setEdit(v);
    await createItem(v);
  };
  const createItem = async (v: Partial<TakeoffItem>) => {
    try {
      const row = await db.create("takeoff-items", v as any);
      setItems((xs) => [...(xs ?? []), row]); setActiveId(row.id); setTool(row.kind);
      queryClient.invalidateQueries({ queryKey: ["/api/takeoff-items"] });
    } catch (e: any) { toast({ title: "Couldn't add item", description: e.message, variant: "destructive" }); }
  };
  const deleteItem = async (it: TakeoffItem) => {
    if (!confirm(`Delete "${it.name}" and its marks?`)) return;
    delete pending.current[it.id];
    await db.remove("takeoff-items", it.id);
    setItems((xs) => xs && xs.filter((x) => x.id !== it.id));
    if (activeId === it.id) setActiveId(null);
    queryClient.invalidateQueries({ queryKey: ["/api/takeoff-items"] });
  };

  const [sending, setSending] = useState(false);
  const sendToEstimate = async () => {
    if (!est || !items || sending) return;
    setSending(true);
    try {
      await flush();
      const r = mergeIntoLines(parseLines(est), items, files);
      await db.update("estimates", est.id, { lines: JSON.stringify(r.lines) });
      await queryClient.invalidateQueries({ queryKey: ["/api/estimates"] });
      toast({ title: "Estimate updated from takeoff", description: `${r.added} added · ${r.updated} updated${r.removed ? ` · ${r.removed} removed` : ""}` });
    } catch (e: any) { toast({ title: "Couldn't update estimate", description: e.message, variant: "destructive" }); }
    setSending(false);
  };

  if (estimates.isLoading || filesQ.isLoading || items === null) return <Loading />;
  if (!est) return <Empty title="Estimate not found" body="It may have been deleted." />;

  const unscaledWarn = items.some((i) => measure(i, files).unscaled > 0);
  const totalHours = items.reduce((s, i) => s + measure(i, files).total * Number(i.hoursPerUnit || 0), 0);
  const totalMat = items.reduce((s, i) => s + measure(i, files).total * Number(i.materialPerUnit || 0), 0);
  const sheetLabel = (p: number) => file?.sheetNames?.[String(p)] || `Sheet ${p}`;
  const toolBtn = (t: Tool, Icon: any, label: string) => (
    <Button size="sm" variant={tool === t ? "default" : "outline"} onClick={() => { setTool(t); setDraft([]); }} title={label} data-testid={`tool-${t}`} className="h-8 px-2"><Icon className="h-4 w-4 2xl:mr-1" /><span className="hidden 2xl:inline">{label}</span></Button>
  );
  const stroke = 2 / zoom, r = 7 / zoom;

  return (
    <div className="flex flex-col lg:h-[calc(100dvh-4rem)]">
      <div className="flex flex-wrap items-center gap-2 mb-3">
        <Link href={`/estimates/${est.id}`} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4 mr-1" />{est.name}</Link>
        <span className="text-muted-foreground">/</span><h1 className="font-semibold" data-testid="text-page-title">Blueprint takeoff</h1>
        <span className="text-xs text-muted-foreground ml-1">{saving ? "Saving…" : "Saved"}</span>
        <div className="ml-auto flex gap-2">
          <label className="inline-flex"><input type="file" accept="application/pdf,.pdf" multiple className="hidden" onChange={(e) => { onUpload(e.target.files); e.target.value = ""; }} data-testid="input-upload-plan" />
            <span className="inline-flex items-center h-9 px-3 rounded-md border text-sm cursor-pointer hover-elevate"><Upload className="h-4 w-4 mr-1" />{uploading ? `Uploading ${uploading.slice(0, 18)}…` : "Upload plans (PDF)"}</span></label>
          <Button size="sm" className="h-9" onClick={sendToEstimate} disabled={sending || !items.length} data-testid="button-send-estimate"><Send className="h-4 w-4 mr-1" />{sending ? "Updating…" : "Send to estimate"}</Button>
        </div>
      </div>

      <div className="grid lg:grid-cols-[300px_1fr] gap-3 flex-1 min-h-0">
        {/* Left: plans + items */}
        <aside className="flex flex-col gap-3 min-h-0 order-2 lg:order-1 max-h-[80dvh] lg:max-h-none">
          <div className="rounded-lg border bg-card">
            <div className="px-3 py-2 border-b text-xs font-medium text-muted-foreground uppercase tracking-wide">Plan sets</div>
            {files.length === 0 ? <p className="p-3 text-sm text-muted-foreground">Upload the mechanical sheets as a PDF to start.</p> : (
              <ul className="divide-y max-h-36 overflow-y-auto">{files.map((f) => (
                <li key={f.id} className={cn("flex items-center gap-2 px-3 py-1.5 text-sm", f.id === fileId && "bg-muted/60")}>
                  <button className="flex-1 min-w-0 text-left truncate flex items-center gap-1.5" onClick={() => { setFileId(f.id); setPage(1); setZoom(0); setDraft([]); }} data-testid={`plan-${f.id}`}><FileText className="h-3.5 w-3.5 shrink-0" />{f.name}<span className="text-xs text-muted-foreground">({f.pages})</span></button>
                  <Button size="icon" variant="ghost" className="h-6 w-6" onClick={() => deleteFile(f)} aria-label="Delete plan"><Trash2 className="h-3.5 w-3.5" /></Button>
                </li>))}</ul>)}
          </div>

          <AutoTakeoffPanel estimateId={estimateId} files={files} fileId={fileId} />

          <div className="rounded-lg border bg-card flex flex-col min-h-0 flex-1">
            <div className="px-3 py-2 border-b flex items-center justify-between"><span className="text-xs font-medium text-muted-foreground uppercase tracking-wide">Takeoff items</span><span className="text-xs text-muted-foreground">{items.length}</span></div>
            <div className="p-2 border-b flex gap-2">
              <Select value={pickUnit} onValueChange={(v) => addItem(v)}><SelectTrigger className="h-8 text-xs flex-1" data-testid="select-takeoff-unit"><SelectValue placeholder="Add from cost library…" /></SelectTrigger>
                <SelectContent>{units.data.map((u) => <SelectItem key={u.id} value={String(u.id)}>{u.item} ({u.unit})</SelectItem>)}</SelectContent></Select>
              <Button size="sm" variant="outline" className="h-8 px-2" onClick={() => addItem()} title="Custom item" data-testid="button-add-takeoff"><Plus className="h-4 w-4" /></Button>
            </div>
            <ul className="divide-y overflow-y-auto flex-1">
              {items.length === 0 && <li className="p-3 text-sm text-muted-foreground">Add what you need to count or measure, such as supply diffusers (count), refrigerant line set (linear) or duct wrap (area).</li>}
              {items.map((it) => { const m = measure(it, files); const here = marksHere(it).reduce((s, mk) => s + (it.kind === "count" ? mk.pts.length : 1), 0); return (
                <li key={it.id} className={cn("px-3 py-2 cursor-pointer", it.id === activeId ? "bg-primary/10" : "hover:bg-muted/40")} onClick={() => { setActiveId(it.id); setTool(it.kind); setDraft([]); }} data-testid={`takeoff-item-${it.id}`}>
                  <div className="flex items-center gap-2">
                    <span className="h-3 w-3 rounded-full shrink-0 border border-black/10" style={{ background: it.color }} />
                    <span className="text-sm font-medium flex-1 min-w-0 truncate">{it.name}</span>
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); setEdit(it); }} aria-label="Edit item"><Pencil className="h-3.5 w-3.5" /></Button>
                    <Button size="icon" variant="ghost" className="h-6 w-6" onClick={(e) => { e.stopPropagation(); deleteItem(it); }} aria-label="Delete item"><Trash2 className="h-3.5 w-3.5" /></Button>
                  </div>
                  <div className="text-xs text-muted-foreground pl-5 tabular" data-testid={`takeoff-qty-${it.id}`}>
                    {m.total.toLocaleString(undefined, { maximumFractionDigits: it.kind === "count" ? 0 : 1 })} {it.unit}{Number(it.wastePct) ? ` (incl. ${it.wastePct}% waste)` : ""} · {it.kind}{here ? ` · ${here} on this sheet` : ""}
                    {m.unscaled > 0 && <div className="text-destructive">{m.unscaled} run{m.unscaled > 1 ? "s" : ""} on a sheet with no scale</div>}
                  </div>
                </li>); })}
            </ul>
            {items.length > 0 && <div className="px-3 py-2 border-t text-xs text-muted-foreground tabular">{Math.round(totalHours).toLocaleString()} labor hrs · {money(totalMat)} material (before tax, overhead and profit)</div>}
          </div>
        </aside>

        {/* Right: viewer */}
        <section className="rounded-lg border bg-card flex flex-col min-h-[420px] min-w-0 order-1 lg:order-2">
          <div className="flex flex-wrap items-center gap-1.5 p-2 border-b">
            {toolBtn("pan", Move, "Pan")}{toolBtn("count", Hash, "Count")}{toolBtn("linear", Ruler, "Linear")}{toolBtn("area", Square, "Area")}
            <span className="w-px h-6 bg-border mx-1" />
            {toolBtn("scale", Crosshair, "Calibrate")}
            <Select value="" onValueChange={(v) => saveScale(SCALE_PRESETS[Number(v)].ftPerPt, SCALE_PRESETS[Number(v)].label)}>
              <SelectTrigger className={cn("h-8 w-[178px] text-xs", !pageScale && file && "border-destructive text-destructive")} disabled={!file} data-testid="select-scale"><SelectValue placeholder={pageScale ? scaleName(pageScale) : "Set scale…"} /></SelectTrigger>
              <SelectContent>{SCALE_PRESETS.map((s, i) => <SelectItem key={s.label} value={String(i)}>{s.label}</SelectItem>)}</SelectContent>
            </Select>
            <span className="w-px h-6 bg-border mx-1" />
            <Button size="icon" variant="outline" className="h-8 w-8" onClick={undo} title="Undo (Ctrl+Z)" aria-label="Undo"><Undo2 className="h-4 w-4" /></Button>
            {draft.length > 0 && tool !== "scale" && <><Button size="sm" className="h-8" onClick={finishShape} data-testid="button-finish"><Check className="h-4 w-4 mr-1" />Finish</Button><Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => setDraft([])} aria-label="Cancel"><X className="h-4 w-4" /></Button></>}
            <div className="ml-auto flex items-center gap-1">
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => zoomBy(1 / 1.25)} aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></Button>
              <span className="text-xs tabular w-10 text-center">{Math.round(zoom * 100)}%</span>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={() => zoomBy(1.25)} aria-label="Zoom in"><ZoomIn className="h-4 w-4" /></Button>
              <Button size="icon" variant="ghost" className="h-8 w-8" onClick={fit} aria-label="Fit width"><Maximize className="h-4 w-4" /></Button>
            </div>
          </div>
          {file && doc && (
            <div className="flex items-center gap-2 px-2 py-1.5 border-b text-xs">
              <Button size="icon" variant="ghost" className="h-7 w-7" disabled={page <= 1} onClick={() => { setPage(page - 1); setDraft([]); }} aria-label="Previous sheet"><ChevronLeft className="h-4 w-4" /></Button>
              <Select value={String(page)} onValueChange={(v) => { setPage(Number(v)); setDraft([]); }}><SelectTrigger className="h-7 w-[200px] text-xs" data-testid="select-page"><SelectValue /></SelectTrigger>
                <SelectContent>{Array.from({ length: doc.numPages }, (_, i) => i + 1).map((p) => <SelectItem key={p} value={String(p)}>{p}. {sheetLabel(p)}{file.scales?.[String(p)] ? "" : " (no scale)"}</SelectItem>)}</SelectContent></Select>
              <Button size="icon" variant="ghost" className="h-7 w-7" disabled={page >= doc.numPages} onClick={() => { setPage(page + 1); setDraft([]); }} aria-label="Next sheet"><ChevronRight className="h-4 w-4" /></Button>
              <button className="text-muted-foreground hover:text-foreground underline-offset-2 hover:underline whitespace-nowrap" onClick={renameSheet}>Name sheet</button>
              {pageScale > 0 && doc.numPages > 1 && <button className="text-muted-foreground hover:text-foreground underline-offset-2 hover:underline whitespace-nowrap" onClick={applyScaleAll}>Copy scale to all sheets</button>}
              <span className="ml-auto text-muted-foreground hidden md:inline truncate min-w-0">
                {tool === "scale" ? (draft.length ? "Click the other end of a known dimension" : "Click one end of a known dimension (a dimension string or a grid line spacing)")
                  : tool === "count" ? "Click each symbol. Right-click a dot to remove it."
                  : tool === "linear" || tool === "area" ? "Click points along the run. Double-click or press Enter to finish." : "Drag to move around the sheet"}
              </span>
            </div>
          )}
          {!pageScale && file && doc && (tool === "linear" || tool === "area") && <div className="px-3 py-1.5 text-xs bg-destructive/10 text-destructive border-b">This sheet has no scale yet. Pick the plan scale above, or use Calibrate on a known dimension, before measuring.</div>}
          {unscaledWarn && pageScale > 0 && <div className="px-3 py-1.5 text-xs bg-warn/10 text-warn border-b">Some runs are on sheets with no scale and are not counted yet.</div>}

          <div ref={scrollRef} className={cn("relative h-[65dvh] lg:h-auto lg:flex-1 overflow-auto bg-muted/40 touch-pan-x touch-pan-y", tool === "pan" ? "cursor-grab active:cursor-grabbing" : "cursor-crosshair")}
            onMouseDown={onDown} onMouseUp={() => (drag.current = null)} onMouseLeave={() => (drag.current = null)}>
            {files.length === 0 ? <div className="p-8"><Empty title="No plans yet" body="Upload the bid set (mechanical sheets are enough). Then set the scale, add items from your cost library, and click on the plans to count and measure." /></div>
              : (loadingPdf || !doc || !size) ? <div className="p-8 text-sm text-muted-foreground">Opening plans…</div>
              : (
              <div className="relative m-2 inline-block shadow-sm" style={{ width: size.w * zoom, height: size.h * zoom }}>
                <canvas ref={canvasRef} className="block bg-white" />
                <svg className="absolute inset-0" width={size.w * zoom} height={size.h * zoom} viewBox={`0 0 ${size.w} ${size.h}`}
                  onMouseMove={onMove} onClick={onClick} onDoubleClick={(e) => { e.preventDefault(); finishShape(); }} data-testid="plan-overlay">
                  {items.map((it) => marksHere(it).map((mk, mi) => {
                    const dim = activeId && it.id !== activeId ? 0.45 : 1;
                    if (it.kind === "count") return <g key={`${it.id}-${mi}`} opacity={dim}>{mk.pts.map((p, i) => (
                      <circle key={i} cx={p[0]} cy={p[1]} r={r} fill={it.color} fillOpacity={0.55} stroke={it.color} strokeWidth={stroke}
                        onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); removePoint(it, mk, i); }} />))}</g>;
                    const d = mk.pts.map((p) => p.join(",")).join(" ");
                    return <g key={`${it.id}-${mi}`} opacity={dim} onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); if (confirm(`Remove this ${it.kind === "area" ? "area" : "run"}?`)) removePoint(it, mk); }}>
                      {it.kind === "area" ? <polygon points={d} fill={it.color} fillOpacity={0.2} stroke={it.color} strokeWidth={stroke} /> : <polyline points={d} fill="none" stroke={it.color} strokeOpacity={0.85} strokeWidth={stroke * 2.5} strokeLinejoin="round" strokeLinecap="round" />}
                    </g>;
                  }))}
                  {draft.length > 0 && (() => {
                    const pts = hover ? [...draft, hover] : draft;
                    const color = tool === "scale" ? "#0ea5e9" : active?.color ?? "#e11d48";
                    const len = polyLen(pts) * (pageScale || 0);
                    const last = pts[pts.length - 1];
                    return <g pointerEvents="none">
                      <polyline points={pts.map((p) => p.join(",")).join(" ")} fill="none" stroke={color} strokeWidth={stroke * 2} strokeDasharray={`${6 / zoom} ${4 / zoom}`} />
                      {draft.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={r * 0.6} fill={color} />)}
                      {tool !== "scale" && pageScale > 0 && <text x={last[0] + 10 / zoom} y={last[1] - 10 / zoom} fontSize={14 / zoom} fill={color} stroke="white" strokeWidth={3 / zoom} paintOrder="stroke">{len.toFixed(1)} ft</text>}
                    </g>;
                  })()}
                </svg>
              </div>
            )}
          </div>
        </section>
      </div>

      <RecordDialog open={!!edit} onOpenChange={(o) => !o && setEdit(null)} title={edit?.id ? "Edit takeoff item" : "New takeoff item"} fields={ITEM_FIELDS} initial={edit ?? {}}
        extra={<div className="col-span-2 flex flex-wrap gap-1.5 items-center"><span className="text-xs text-muted-foreground mr-1">Color</span>{COLORS.map((c) => (
          <button type="button" key={c} onClick={() => setEdit((x) => ({ ...x, color: c }))} className={cn("h-6 w-6 rounded-full border-2", edit?.color === c ? "border-foreground" : "border-transparent")} style={{ background: c }} aria-label={`Color ${c}`} />))}</div>}
        onSubmit={async (v) => {
          if (!String(v.name ?? "").trim()) return toast({ title: "Give the item a name", variant: "destructive" });
          const merged = { ...edit, ...v, color: edit?.color ?? v.color } as TakeoffItem;
          if (edit?.id) { const { id, ...rest } = merged; patchItem(edit.id, { name: rest.name, kind: rest.kind, unit: rest.unit, hoursPerUnit: rest.hoursPerUnit, materialPerUnit: rest.materialPerUnit, wastePct: rest.wastePct, manualQty: rest.manualQty, color: rest.color }); if (activeId === edit.id) setTool(rest.kind); }
          else await createItem(merged);
          setEdit(null);
        }} />
    </div>
  );
}
