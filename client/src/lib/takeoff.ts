import type { TakeoffItem, PlanFile, TakeoffMark, EstimateLine } from "@shared/schema";

/** PDF user space is 72 points per inch at the sheet's printed size. */
export const SCALE_PRESETS: { label: string; ftPerPt: number }[] = [
  ...([["1/16", 1 / 16], ["3/32", 3 / 32], ["1/8", 1 / 8], ["3/16", 3 / 16], ["1/4", 1 / 4], ["3/8", 3 / 8], ["1/2", 1 / 2], ["3/4", 3 / 4], ["1", 1], ["1-1/2", 1.5], ["3", 3]] as [string, number][])
    .map(([l, inch]) => ({ label: `${l}" = 1'-0"`, ftPerPt: 1 / 72 / inch })),
  ...[10, 20, 30, 40, 50, 60, 100].map((n) => ({ label: `1" = ${n}'`, ftPerPt: n / 72 })),
];

export const COLORS = ["#e11d48", "#2563eb", "#16a34a", "#d97706", "#9333ea", "#0891b2", "#db2777", "#65a30d", "#ea580c", "#4f46e5"];

/** Parse 12'6", 12' 6, 12.5, 12-6, 150 into feet. */
export function parseFeet(s: string): number {
  const t = s.trim().replace(/[″”]/g, '"').replace(/[′’]/g, "'");
  const m = t.match(/^(\d+(?:\.\d+)?)\s*(?:'|ft|-|\s)\s*(\d+(?:\.\d+)?)?\s*(?:"|in)?$/i);
  if (m) return Number(m[1]) + (m[2] ? Number(m[2]) / 12 : 0);
  const inch = t.match(/^(\d+(?:\.\d+)?)\s*(?:"|in)$/i);
  if (inch) return Number(inch[1]) / 12;
  const n = Number(t);
  return Number.isFinite(n) ? n : NaN;
}

const dist = (a: [number, number], b: [number, number]) => Math.hypot(a[0] - b[0], a[1] - b[1]);
export const polyLen = (pts: [number, number][]) => pts.slice(1).reduce((s, p, i) => s + dist(pts[i], p), 0);
export const polyArea = (pts: [number, number][]) => Math.abs(pts.reduce((s, p, i) => { const q = pts[(i + 1) % pts.length]; return s + p[0] * q[1] - q[0] * p[1]; }, 0)) / 2;

export function scaleFor(files: PlanFile[], m: TakeoffMark) {
  const f = files.find((x) => x.id === m.file);
  return f?.scales?.[String(m.page)] ?? 0;
}

/** Measured quantity (before waste) and whether any marks are on unscaled pages. */
export function measure(item: TakeoffItem, files: PlanFile[]) {
  let q = 0, unscaled = 0;
  const marks = (item.marks ?? []).filter((m) => files.some((f) => f.id === m.file));
  for (const m of marks) {
    if (item.kind === "count") { q += m.pts.length; continue; }
    const s = scaleFor(files, m);
    if (!s) { unscaled++; continue; }
    q += item.kind === "linear" ? polyLen(m.pts) * s : polyArea(m.pts) * s * s;
  }
  q += Number(item.manualQty || 0);
  return { measured: q, total: q * (1 + Number(item.wastePct || 0) / 100), unscaled, marks: marks.length };
}

export const kindForUnit = (u: string): TakeoffItem["kind"] => (/^(LF|FT)$/i.test(u) ? "linear" : /^(SF|SQFT|SY)$/i.test(u) ? "area" : "count");

/** Merge takeoff items into estimate lines (lines from takeoff have id "tk-<itemId>"). */
export function mergeIntoLines(lines: EstimateLine[], items: TakeoffItem[], files: PlanFile[]): { lines: EstimateLine[]; added: number; updated: number; removed: number } {
  const ids = new Set(items.map((i) => `tk-${i.id}`));
  let added = 0, updated = 0;
  const kept = lines.filter((l) => !l.id.startsWith("tk-") || ids.has(l.id));
  const removed = lines.length - kept.length;
  const out = [...kept];
  for (const it of items) {
    const qty = Math.round(measure(it, files).total * 100) / 100;
    const i = out.findIndex((l) => l.id === `tk-${it.id}`);
    const base = { description: `${it.name} (takeoff)`, qty, unit: it.unit, hoursPerUnit: Number(it.hoursPerUnit) || 0, materialPerUnit: Number(it.materialPerUnit) || 0 };
    if (i >= 0) { out[i] = { ...out[i], ...base }; updated++; }
    else { out.push({ id: `tk-${it.id}`, equipment: 0, subcontract: 0, ...base }); added++; }
  }
  return { lines: out, added, updated, removed };
}

const frac = (s: string) => s.split(/[-\s]+/).reduce((t, p) => t + (p.includes("/") ? Number(p.split("/")[0]) / Number(p.split("/")[1]) : Number(p)), 0);

/** Read the sheet number and the printed plan scale from a sheet's text layer. */
export function detectSheet(text: string): { name?: string; ftPerPt?: number; scaleLabel?: string } {
  const t = text.replace(/[″”]/g, '"').replace(/[′’]/g, "'").replace(/\s+/g, " ");
  const out: { name?: string; ftPerPt?: number; scaleLabel?: string } = {};
  const sheets = t.match(/\b(?:M|H|MH|HVAC|P|PL|FP|ME|MP|MD)[-.]?\d{1,3}(?:\.\d{1,2})?[A-Z]?\b/g);
  if (sheets?.length) out.name = sheets[sheets.length - 1];
  const arch = Array.from(t.matchAll(/(\d+(?:[-\s]\d+\/\d+)?|\d+\/\d+)\s*"\s*=\s*1\s*'\s*-?\s*0?\s*"?/g)).map((m) => frac(m[1])).filter((n) => n > 0 && n <= 3);
  const eng = Array.from(t.matchAll(/1\s*"\s*=\s*(\d{1,3})\s*'(?!\s*-?\s*0)/g)).map((m) => Number(m[1])).filter((n) => n >= 5);
  const uniq = Array.from(new Set(arch.map((n) => n.toFixed(4))));
  if (uniq.length === 1 && !eng.length) { out.ftPerPt = 1 / 72 / Number(uniq[0]); out.scaleLabel = SCALE_PRESETS.find((p) => Math.abs(p.ftPerPt - out.ftPerPt!) / out.ftPerPt! < 0.01)?.label; }
  else if (!uniq.length && new Set(eng).size === 1) { out.ftPerPt = eng[0] / 72; out.scaleLabel = `1" = ${eng[0]}'`; }
  return out;
}

export function scaleName(ftPerPt: number) {
  if (!ftPerPt) return "";
  const p = SCALE_PRESETS.find((x) => Math.abs(x.ftPerPt - ftPerPt) / ftPerPt < 0.015);
  return p ? p.label : `Calibrated (1" = ${(ftPerPt * 72).toFixed(2)}')`;
}
