import { useEffect, useMemo, useRef, useState } from "react";
import { Link, useRoute, useLocation } from "wouter";
import { ArrowLeft, Upload, Trash2, GitCompare, Loader2, ZoomIn, ZoomOut, FilePlus2, FileMinus2, CheckCircle2, AlertTriangle, Calculator, HelpCircle } from "lucide-react";
import * as pdfjs from "pdfjs-dist";
import workerSrc from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import { useAll, useList, db } from "@/lib/data";
import { queryClient } from "@/lib/queryClient";
import { useAuth } from "@/lib/auth";
import { supabase } from "@/lib/supabase";
import { detectSheet } from "@/lib/takeoff";
import { fmtDate, today, nextNumber } from "@/lib/calc";
import { PR_DEFAULTS } from "@/lib/changes";
import { PageHeader, Empty, Loading } from "@/components/common";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { Checkbox } from "@/components/ui/checkbox";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { useToast } from "@/hooks/use-toast";
import type { DrawingSet } from "@shared/schema";

pdfjs.GlobalWorkerOptions.workerSrc = workerSrc;
const MAX_MB = 50;
const RENDER_W = 2200; // px width used for comparison
const CELL = 20;

type Pair = { key: string; label: string; oldPage: number | null; newPage: number | null };
type Box = { x: number; y: number; w: number; h: number; px: number };
type Result = { boxes: Box[]; canvas: HTMLCanvasElement; width: number; height: number };

const docCache = new Map<number, Promise<pdfjs.PDFDocumentProxy>>();
function loadDoc(set: DrawingSet) {
  if (!docCache.has(set.id)) docCache.set(set.id, (async () => {
    const { data, error } = await supabase.storage.from("plans").download(set.path);
    if (error || !data) throw new Error(error?.message ?? "Couldn't download the drawing set");
    return pdfjs.getDocument({ data: await data.arrayBuffer() }).promise;
  })());
  return docCache.get(set.id)!;
}

async function renderPage(doc: pdfjs.PDFDocumentProxy, n: number, width: number) {
  const page = await doc.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / vp1.width });
  const c = document.createElement("canvas");
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: ctx, viewport: vp }).promise;
  return c;
}

function inkMask(c: HTMLCanvasElement, w: number, h: number) {
  const d = c.getContext("2d")!.getImageData(0, 0, w, h).data;
  const m = new Uint8Array(w * h);
  for (let i = 0; i < w * h; i++) { const j = i * 4; if (d[j] * 0.3 + d[j + 1] * 0.59 + d[j + 2] * 0.11 < 200) m[i] = 1; }
  return m;
}
function dilate(m: Uint8Array, w: number, h: number, r: number) {
  const t = new Uint8Array(w * h), o = new Uint8Array(w * h);
  for (let y = 0; y < h; y++) { let run = -1e9; for (let x = 0; x < w; x++) { if (m[y * w + x]) run = x; if (x - run <= r) t[y * w + x] = 1; } run = 1e9; for (let x = w - 1; x >= 0; x--) { if (m[y * w + x]) run = x; if (run - x <= r) t[y * w + x] = 1; } }
  for (let x = 0; x < w; x++) { let run = -1e9; for (let y = 0; y < h; y++) { if (t[y * w + x]) run = y; if (y - run <= r) o[y * w + x] = 1; } run = 1e9; for (let y = h - 1; y >= 0; y--) { if (t[y * w + x]) run = y; if (run - y <= r) o[y * w + x] = 1; } }
  return o;
}

/** Compare two sheets. Red = added in the new set, blue = removed. Small shifts (≤3 px) are ignored. */
async function compare(oldDoc: pdfjs.PDFDocumentProxy | null, oldPage: number | null, newDoc: pdfjs.PDFDocumentProxy | null, newPage: number | null): Promise<Result> {
  const nc = newDoc && newPage ? await renderPage(newDoc, newPage, RENDER_W) : null;
  const oc = oldDoc && oldPage ? await renderPage(oldDoc, oldPage, RENDER_W) : null;
  const w = RENDER_W, h = Math.max(nc?.height ?? 0, oc?.height ?? 0);
  const blank = () => { const c = document.createElement("canvas"); c.width = w; c.height = h; const x = c.getContext("2d")!; x.fillStyle = "#fff"; x.fillRect(0, 0, w, h); return c; };
  const N = inkMask(nc ?? blank(), w, h), O = inkMask(oc ?? blank(), w, h);
  const dN = dilate(N, w, h, 3), dO = dilate(O, w, h, 3);
  const out = document.createElement("canvas"); out.width = w; out.height = h;
  const ctx = out.getContext("2d")!;
  const img = ctx.createImageData(w, h); const p = img.data;
  const cw = Math.ceil(w / CELL), ch = Math.ceil(h / CELL);
  const cells = new Uint32Array(cw * ch);
  for (let i = 0; i < w * h; i++) {
    const j = i * 4, add = N[i] && !dO[i], rem = O[i] && !dN[i];
    if (add) { p[j] = 225; p[j + 1] = 29; p[j + 2] = 72; }
    else if (rem) { p[j] = 37; p[j + 1] = 99; p[j + 2] = 235; }
    else if (N[i] || O[i]) { p[j] = p[j + 1] = p[j + 2] = 175; }
    else { p[j] = p[j + 1] = p[j + 2] = 255; }
    p[j + 3] = 255;
    if (add || rem) cells[Math.floor((i / w) / CELL) * cw + Math.floor((i % w) / CELL)]++;
  }
  ctx.putImageData(img, 0, 0);
  // group neighbouring changed cells (1-cell gap allowed) into change areas
  const hot = (k: number) => cells[k] >= 8;
  const seen = new Uint8Array(cw * ch); const boxes: Box[] = [];
  for (let k = 0; k < cw * ch; k++) {
    if (!hot(k) || seen[k]) continue;
    let x0 = 1e9, y0 = 1e9, x1 = -1, y1 = -1, px = 0; const st = [k]; seen[k] = 1;
    while (st.length) {
      const q = st.pop()!; const cx = q % cw, cy = Math.floor(q / cw);
      x0 = Math.min(x0, cx); y0 = Math.min(y0, cy); x1 = Math.max(x1, cx); y1 = Math.max(y1, cy); px += cells[q];
      for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) {
        const nx = cx + dx, ny = cy + dy; if (nx < 0 || ny < 0 || nx >= cw || ny >= ch) continue;
        const nk = ny * cw + nx; if (!seen[nk] && hot(nk)) { seen[nk] = 1; st.push(nk); }
      }
    }
    if (px >= 40) boxes.push({ x: x0 * CELL, y: y0 * CELL, w: (x1 - x0 + 1) * CELL, h: (y1 - y0 + 1) * CELL, px });
  }
  boxes.sort((a, b) => b.px - a.px);
  ctx.lineWidth = 4; ctx.font = "bold 28px system-ui";
  boxes.forEach((b, i) => {
    ctx.strokeStyle = "#f59e0b"; ctx.strokeRect(b.x - 6, b.y - 6, b.w + 12, b.h + 12);
    ctx.fillStyle = "#f59e0b"; ctx.fillRect(b.x - 6, b.y - 40, 44, 34); ctx.fillStyle = "#fff"; ctx.fillText(String(i + 1), b.x + 2, b.y - 13);
  });
  return { boxes, canvas: out, width: w, height: h };
}

function pairSheets(oldSet: DrawingSet, newSet: DrawingSet): Pair[] {
  const byName = (s: DrawingSet) => { const m = new Map<string, number>(); for (let i = 1; i <= s.pages; i++) { const n = s.sheetNames?.[String(i)]; if (n && !m.has(n.toUpperCase())) m.set(n.toUpperCase(), i); } return m; };
  const on = byName(oldSet), nn = byName(newSet);
  const named = on.size >= Math.min(oldSet.pages, 2) * 0.5 && nn.size >= Math.min(newSet.pages, 2) * 0.5 && (on.size || nn.size);
  const pairs: Pair[] = [];
  if (named) {
    const usedOld = new Set<number>();
    for (let i = 1; i <= newSet.pages; i++) {
      const n = newSet.sheetNames?.[String(i)]?.toUpperCase();
      const o = n ? on.get(n) ?? null : null;
      if (o) usedOld.add(o);
      pairs.push({ key: `n${i}`, label: newSet.sheetNames?.[String(i)] ?? `Page ${i}`, oldPage: o, newPage: i });
    }
    for (let i = 1; i <= oldSet.pages; i++) if (!usedOld.has(i)) pairs.push({ key: `o${i}`, label: oldSet.sheetNames?.[String(i)] ?? `Old page ${i}`, oldPage: i, newPage: null });
  } else {
    for (let i = 1; i <= Math.max(oldSet.pages, newSet.pages); i++) pairs.push({ key: `p${i}`, label: newSet.sheetNames?.[String(i)] ?? oldSet.sheetNames?.[String(i)] ?? `Page ${i}`, oldPage: i <= oldSet.pages ? i : null, newPage: i <= newSet.pages ? i : null });
  }
  return pairs;
}

export default function DrawingsPage() {
  const [, params] = useRoute("/projects/:id/drawings");
  const projectId = Number(params?.id);
  const { projects, items, isLoading } = useAll();
  const { data: sets, isLoading: setsLoading } = useList("drawing-sets");
  const { member } = useAuth();
  const { toast } = useToast();
  const [, nav] = useLocation();
  const p = projects.find((x) => x.id === projectId);
  const mine = useMemo(() => sets.filter((s) => s.projectId === projectId).sort((a, b) => (a.issuedDate || "").localeCompare(b.issuedDate || "") || a.id - b.id), [sets, projectId]);

  const [setName, setSetName] = useState("");
  const [issued, setIssued] = useState(today());
  const [uploading, setUploading] = useState<string | null>(null);
  const [oldId, setOldId] = useState<string>(""); const [newId, setNewId] = useState<string>("");
  useEffect(() => { if (mine.length >= 2 && !oldId && !newId) { setOldId(String(mine[mine.length - 2].id)); setNewId(String(mine[mine.length - 1].id)); } }, [mine.length]); // eslint-disable-line
  const oldSet = mine.find((s) => String(s.id) === oldId), newSet = mine.find((s) => String(s.id) === newId);
  const pairs = useMemo(() => oldSet && newSet && oldSet.id !== newSet.id ? pairSheets(oldSet, newSet) : [], [oldSet, newSet]);

  const [results, setResults] = useState<Record<string, Result | "error">>({});
  const [sel, setSel] = useState<string | null>(null);
  const [scanning, setScanning] = useState<number | null>(null);
  const [zoom, setZoom] = useState(1);
  const [notes, setNotes] = useState<Record<string, string>>({});
  const [pick, setPick] = useState<Record<string, boolean>>({});
  const viewRef = useRef<HTMLDivElement>(null);
  useEffect(() => { setResults({}); setSel(null); setNotes({}); setPick({}); }, [oldId, newId]);

  const run = async (pr: Pair) => {
    if (!oldSet || !newSet) return;
    try {
      const [od, nd] = await Promise.all([pr.oldPage ? loadDoc(oldSet) : null, pr.newPage ? loadDoc(newSet) : null]);
      const r = await compare(od, pr.oldPage, nd, pr.newPage);
      setResults((x) => ({ ...x, [pr.key]: r }));
      if (r.boxes.length || !pr.oldPage || !pr.newPage) setPick((x) => (pr.key in x ? x : { ...x, [pr.key]: true }));
      return r;
    } catch (e: any) { console.error("compare " + (e?.stack || e)); setResults((x) => ({ ...x, [pr.key]: "error" })); toast({ title: `Couldn't compare ${pr.label}`, description: e.message, variant: "destructive" }); }
  };
  const scanAll = async () => {
    for (let i = 0; i < pairs.length; i++) { setScanning(i + 1); if (!results[pairs[i].key]) await run(pairs[i]); }
    setScanning(null);
    const first = pairs.find((pr) => { const r = resultsRef.current[pr.key]; return r && r !== "error" && r.boxes.length; });
    if (first) setSel(first.key);
  };
  const resultsRef = useRef(results); resultsRef.current = results;
  const open = async (pr: Pair) => { setSel(pr.key); if (!results[pr.key]) await run(pr); };

  const cur = sel ? results[sel] : undefined;
  useEffect(() => {
    const host = viewRef.current; if (!host) return;
    host.innerHTML = "";
    if (cur && cur !== "error") { const c = cur.canvas; c.style.width = `${zoom * 100}%`; c.style.height = "auto"; c.style.display = "block"; host.appendChild(c); }
  }, [cur, zoom]);

  const onUpload = async (fl: FileList | null) => {
    const f = fl?.[0]; if (!f || !member) return;
    if (!f.name.toLowerCase().endsWith(".pdf")) return toast({ title: "Upload a PDF drawing set", variant: "destructive" });
    if (f.size > MAX_MB * 1024 * 1024) return toast({ title: `${f.name} is over ${MAX_MB} MB`, description: "Split the set (for example, just the M and P sheets).", variant: "destructive" });
    setUploading(f.name);
    try {
      const pd = await pdfjs.getDocument({ data: (await f.arrayBuffer()).slice(0) }).promise;
      const sheetNames: Record<string, string> = {};
      for (let i = 1; i <= Math.min(pd.numPages, 300); i++) {
        try { const d = detectSheet((await (await pd.getPage(i)).getTextContent()).items.map((x: any) => x.str ?? "").join(" ")); if (d.name) sheetNames[String(i)] = d.name; } catch { /* scanned */ }
      }
      const pages = pd.numPages; await pd.destroy();
      const path = `${member.companyId}/project-${projectId}/${Date.now()}-${f.name.replace(/[^\w.\-]+/g, "_")}`;
      const { error } = await supabase.storage.from("plans").upload(path, f, { contentType: "application/pdf" });
      if (error) throw error;
      const row = await db.create("drawing-sets", { projectId, name: setName.trim() || f.name.replace(/\.pdf$/i, ""), issuedDate: issued, path, pages, sheetNames } as any);
      await queryClient.invalidateQueries({ queryKey: ["/api/drawing-sets"] });
      if (mine.length) { setOldId(String(mine[mine.length - 1].id)); setNewId(String(row.id)); }
      setSetName("");
      toast({ title: "Drawing set uploaded", description: `${pages} sheet${pages === 1 ? "" : "s"}, ${Object.keys(sheetNames).length} sheet numbers read.${mine.length ? " Compared against the previous set below." : " Upload the next revision to compare."}` });
    } catch (e: any) { toast({ title: "Upload failed", description: e.message, variant: "destructive" }); }
    setUploading(null);
  };
  const del = async (s: DrawingSet) => {
    if (!confirm(`Delete drawing set "${s.name}"?`)) return;
    try { await supabase.storage.from("plans").remove([s.path]); await db.remove("drawing-sets", s.id); docCache.delete(s.id); queryClient.invalidateQueries({ queryKey: ["/api/drawing-sets"] }); }
    catch (e: any) { toast({ title: "Couldn't delete", description: e.message, variant: "destructive" }); }
  };

  const changed = pairs.filter((pr) => { const r = results[pr.key]; return (!pr.oldPage || !pr.newPage) || (r && r !== "error" && r.boxes.length); });
  const chosen = pairs.filter((pr) => pick[pr.key]);
  const summary = () => chosen.map((pr) => {
    const r = results[pr.key]; const kind = !pr.oldPage ? "new sheet" : !pr.newPage ? "sheet removed" : r && r !== "error" ? `${r.boxes.length} changed area${r.boxes.length === 1 ? "" : "s"}` : "changed";
    return `• ${pr.label} (${kind})${notes[pr.key] ? `: ${notes[pr.key]}` : ""}`;
  }).join("\n");
  const createLog = async (kind: "co" | "rfi") => {
    if (!oldSet || !newSet || !chosen.length) return;
    const ref = `${oldSet.name} → ${newSet.name}`;
    const prefix = kind === "co" ? "COR-" : "RFI-";
    const number = nextNumber(items.filter((x) => x.kind === kind && x.projectId === projectId).map((x) => x.number), prefix);
    const body = `Drawing revision ${newSet.name}${newSet.issuedDate ? ` dated ${fmtDate(newSet.issuedDate)}` : ""} changes the work compared with ${oldSet.name}:\n${summary()}`;
    try {
      await db.create("log-items", kind === "co"
        ? { kind, projectId, number, status: "Pending", title: `Revisions per ${newSet.name}`, ref, notes: body, createdDate: today(), pricing: { ...PR_DEFAULTS } } as any
        : { kind, projectId, number, status: "Open", title: `Clarify changes in ${newSet.name}`, ref, question: body, costImpact: "Unknown", createdDate: today() } as any);
      await queryClient.invalidateQueries({ queryKey: ["/api/log-items"] });
      toast({ title: `${number} created`, description: kind === "co" ? "Add labor, material and markup in the Change orders tab, then print the PDF." : "Edit it in the RFIs tab, then print the PDF." });
      nav(`/projects/${projectId}`);
    } catch (e: any) { toast({ title: "Couldn't create it", description: e.message, variant: "destructive" }); }
  };

  if (isLoading || setsLoading) return <Loading />;
  if (!p) return <Empty title="Project not found" body="It may have been deleted." />;
  const curPair = pairs.find((x) => x.key === sel);
  return (
    <>
      <Link href={`/projects/${p.id}`} className="inline-flex items-center text-sm text-muted-foreground hover:text-foreground mb-3"><ArrowLeft className="h-4 w-4 mr-1" />{p.name}</Link>
      <PageHeader title="Drawings & revisions" subtitle="Upload each new drawing set, see what changed from the last one, and turn the changes into a priced change order" />

      <div className="grid lg:grid-cols-[1fr_1fr] gap-4 mb-6">
        <div className="rounded-lg border bg-card p-4 space-y-3">
          <div className="font-medium text-sm">Upload a drawing set</div>
          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1"><Label className="text-xs">Set name</Label><Input placeholder="e.g. Bulletin 2, Rev 3, IFC" value={setName} onChange={(e) => setSetName(e.target.value)} data-testid="input-set-name" /></div>
            <div className="space-y-1"><Label className="text-xs">Issue date</Label><Input type="date" value={issued} onChange={(e) => setIssued(e.target.value)} /></div>
          </div>
          <label className="inline-flex">
            <input type="file" accept="application/pdf,.pdf" className="hidden" onChange={(e) => { onUpload(e.target.files); e.target.value = ""; }} disabled={!!uploading} data-testid="input-upload-set" />
            <span className="inline-flex items-center rounded-md bg-primary text-primary-foreground text-sm px-3 h-9 cursor-pointer hover:opacity-90">{uploading ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" />Reading {uploading}…</> : <><Upload className="h-4 w-4 mr-1" />Choose PDF</>}</span>
          </label>
          <p className="text-xs text-muted-foreground">Up to {MAX_MB} MB. Sheet numbers (M-101, P-201…) are read automatically so sheets match even if the order changes.</p>
        </div>
        <div className="rounded-lg border bg-card p-4">
          <div className="font-medium text-sm mb-2">Sets on this project</div>
          {mine.length === 0 ? <p className="text-sm text-muted-foreground">None yet. Upload the bid set first, then each revision as it comes out.</p> : (
            <ul className="divide-y text-sm">{mine.map((s) => (
              <li key={s.id} className="flex items-center gap-2 py-1.5" data-testid={`row-set-${s.id}`}>
                <span className="flex-1 min-w-0 truncate">{s.name}</span>
                <span className="text-xs text-muted-foreground tabular">{fmtDate(s.issuedDate)} · {s.pages} sh</span>
                <Button size="icon" variant="ghost" onClick={() => del(s)} aria-label="Delete set"><Trash2 className="h-4 w-4" /></Button>
              </li>))}</ul>)}
        </div>
      </div>

      {mine.length >= 2 && (
        <div className="rounded-lg border bg-card p-4 mb-4">
          <div className="flex flex-wrap items-end gap-3">
            <div className="space-y-1"><Label className="text-xs">Old set</Label><Select value={oldId} onValueChange={setOldId}><SelectTrigger className="w-56" data-testid="select-old"><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{mine.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}</SelectContent></Select></div>
            <div className="space-y-1"><Label className="text-xs">New set</Label><Select value={newId} onValueChange={setNewId}><SelectTrigger className="w-56" data-testid="select-new"><SelectValue placeholder="Choose" /></SelectTrigger><SelectContent>{mine.map((s) => <SelectItem key={s.id} value={String(s.id)}>{s.name}</SelectItem>)}</SelectContent></Select></div>
            <Button onClick={scanAll} disabled={!pairs.length || scanning !== null} data-testid="button-compare">{scanning ? <><Loader2 className="h-4 w-4 mr-1 animate-spin" />Sheet {scanning} of {pairs.length}</> : <><GitCompare className="h-4 w-4 mr-1" />Compare all sheets</>}</Button>
            <div className="text-xs text-muted-foreground flex items-center gap-3 ml-auto"><span><span className="inline-block w-3 h-3 rounded-sm align-middle mr-1" style={{ background: "#e11d48" }} />Added</span><span><span className="inline-block w-3 h-3 rounded-sm align-middle mr-1" style={{ background: "#2563eb" }} />Removed</span><span><span className="inline-block w-3 h-3 rounded-sm align-middle mr-1 border-2" style={{ borderColor: "#f59e0b" }} />Change area</span></div>
          </div>
          {oldSet && newSet && oldSet.id === newSet.id && <p className="text-sm text-destructive mt-2">Pick two different sets.</p>}
        </div>
      )}

      {pairs.length > 0 && (
        <div className="grid xl:grid-cols-[300px_1fr] gap-4">
          <div className="rounded-lg border bg-card overflow-hidden">
            <div className="px-3 py-2 text-xs text-muted-foreground border-b">{pairs.length} sheets · {Object.keys(results).length ? `${changed.length} changed` : "not compared yet"}</div>
            <ul className="max-h-[60vh] overflow-y-auto divide-y text-sm">
              {pairs.map((pr) => { const r = results[pr.key]; const st = !pr.oldPage ? "new" : !pr.newPage ? "gone" : !r ? "" : r === "error" ? "err" : r.boxes.length ? "chg" : "same"; return (
                <li key={pr.key} className={`flex items-center gap-2 px-3 py-2 cursor-pointer hover-elevate ${sel === pr.key ? "bg-muted" : ""}`} onClick={() => open(pr)} data-testid={`row-sheet-${pr.key}`}>
                  <Checkbox checked={!!pick[pr.key]} onCheckedChange={(v) => setPick((x) => ({ ...x, [pr.key]: !!v }))} onClick={(e) => e.stopPropagation()} aria-label="Include in change order" />
                  <span className="flex-1 min-w-0 truncate">{pr.label}</span>
                  {st === "new" && <span className="text-xs text-primary inline-flex items-center"><FilePlus2 className="h-3.5 w-3.5 mr-0.5" />New</span>}
                  {st === "gone" && <span className="text-xs text-muted-foreground inline-flex items-center"><FileMinus2 className="h-3.5 w-3.5 mr-0.5" />Removed</span>}
                  {st === "chg" && <span className="text-xs text-amber-600 dark:text-amber-400 inline-flex items-center"><AlertTriangle className="h-3.5 w-3.5 mr-0.5" />{(r as Result).boxes.length}</span>}
                  {st === "same" && <CheckCircle2 className="h-4 w-4 text-muted-foreground" aria-label="No change" />}
                </li>); })}
            </ul>
            <div className="border-t p-3 space-y-2">
              <div className="text-xs text-muted-foreground">{chosen.length} sheet{chosen.length === 1 ? "" : "s"} checked</div>
              <Button className="w-full" size="sm" disabled={!chosen.length} onClick={() => createLog("co")} data-testid="button-create-cor"><Calculator className="h-4 w-4 mr-1" />Create change order</Button>
              <Button className="w-full" size="sm" variant="outline" disabled={!chosen.length} onClick={() => createLog("rfi")} data-testid="button-create-rfi"><HelpCircle className="h-4 w-4 mr-1" />Create RFI instead</Button>
            </div>
          </div>
          <div className="min-w-0 rounded-lg border bg-card">
            {!curPair ? <div className="p-8 text-sm text-muted-foreground text-center">Click "Compare all sheets", or pick a sheet on the left.</div> : (
              <>
                <div className="flex flex-wrap items-center gap-2 px-3 py-2 border-b">
                  <div className="font-medium text-sm">{curPair.label}</div>
                  <div className="text-xs text-muted-foreground">{curPair.oldPage ? `old p.${curPair.oldPage}` : "not in old set"} · {curPair.newPage ? `new p.${curPair.newPage}` : "not in new set"}</div>
                  <div className="ml-auto flex gap-1">
                    <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.max(1, z / 1.5))} aria-label="Zoom out"><ZoomOut className="h-4 w-4" /></Button>
                    <Button size="icon" variant="ghost" onClick={() => setZoom((z) => Math.min(6, z * 1.5))} aria-label="Zoom in"><ZoomIn className="h-4 w-4" /></Button>
                  </div>
                </div>
                {!cur ? <div className="p-8 flex justify-center"><Loader2 className="h-6 w-6 animate-spin text-muted-foreground" /></div>
                  : cur === "error" ? <div className="p-8 text-sm text-destructive">Couldn't compare this sheet.</div>
                  : <div ref={viewRef} className="overflow-auto max-h-[65vh] bg-white" data-testid="compare-view" />}
                <div className="p-3 border-t space-y-1">
                  <Label className="text-xs">What changed on this sheet (goes into the change order)</Label>
                  <Textarea rows={2} placeholder="e.g. 3 added VAV boxes on level 2, duct rerouted at grid C-4" value={notes[curPair.key] ?? ""} onChange={(e) => { setNotes((x) => ({ ...x, [curPair.key]: e.target.value })); setPick((x) => ({ ...x, [curPair.key]: true })); }} data-testid="input-sheet-note" />
                </div>
              </>)}
          </div>
        </div>
      )}
      {mine.length === 1 && <Empty title="One set uploaded" body="Upload the next revision to see what changed." />}
    </>
  );
}
