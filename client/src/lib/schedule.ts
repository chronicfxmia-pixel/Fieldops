import type { LogItem, ProjectRecord, PurchaseOrder } from "@shared/schema";

/** One schedule bar. Stored in project_records with kind "activity". */
export type Activity = {
  id: number; projectId: number;
  code: string; name: string; area: string;
  start: string; finish: string;
  crew: number; pct: number;
  src: "Own" | "GC";
  preds: string; needs: string; notes: string;
  gcId: string; moved: number; movedOn: string;
  baseStart: string; baseFinish: string;
};

export const ACTIVITY_KIND = "activity";

export function toActivity(r: ProjectRecord): Activity {
  const d = r.data ?? {};
  return {
    id: r.id, projectId: r.projectId,
    code: String(d.code ?? ""), name: String(d.name ?? ""), area: String(d.area ?? ""),
    start: String(d.start ?? ""), finish: String(d.finish ?? d.start ?? ""),
    crew: Number(d.crew || 0), pct: Math.max(0, Math.min(100, Number(d.pct || 0))),
    src: d.src === "GC" ? "GC" : "Own",
    preds: String(d.preds ?? ""), needs: String(d.needs ?? ""), notes: String(d.notes ?? ""),
    gcId: String(d.gcId ?? ""), moved: Number(d.moved || 0), movedOn: String(d.movedOn ?? ""),
    baseStart: String(d.baseStart ?? ""), baseFinish: String(d.baseFinish ?? ""),
  };
}
export const activitiesOf = (recs: ProjectRecord[], projectId?: number) =>
  recs.filter((r) => r.kind === ACTIVITY_KIND && (projectId === undefined || r.projectId === projectId)).map(toActivity);

/* ---------- Dates (YYYY-MM-DD, Monday to Friday work week) ---------- */

const ISO = /^\d{4}-\d{2}-\d{2}$/;
export const isDate = (s: string) => ISO.test(s);
const toUtc = (s: string) => { const [y, m, d] = s.split("-").map(Number); return Date.UTC(y, m - 1, d); };
const fromUtc = (t: number) => new Date(t).toISOString().slice(0, 10);
export const addDays = (s: string, n: number) => fromUtc(toUtc(s) + n * 864e5);
export const dayOfWeek = (s: string) => new Date(toUtc(s)).getUTCDay();
export const isWorkday = (s: string) => { const w = dayOfWeek(s); return w !== 0 && w !== 6; };
export const daysBetween = (a: string, b: string) => Math.round((toUtc(b) - toUtc(a)) / 864e5);
/** Same day if it is a workday, otherwise the next Monday */
export const onWorkday = (s: string) => { let d = s; while (!isWorkday(d)) d = addDays(d, 1); return d; };
/** Move n workdays forward (or back when n is negative) */
export function addWorkdays(s: string, n: number) {
  let d = n >= 0 ? onWorkday(s) : s;
  const step = n >= 0 ? 1 : -1;
  let left = Math.abs(n);
  while (left > 0) { d = addDays(d, step); if (isWorkday(d)) left--; }
  return d;
}
/** Workdays from start to finish, both counted. A one-day task is 1. */
export function workdays(start: string, finish: string) {
  if (!isDate(start) || !isDate(finish) || finish < start) return 1;
  let n = 0;
  for (let d = start; d <= finish; d = addDays(d, 1)) if (isWorkday(d)) n++;
  return Math.max(1, n);
}
/** Signed workday difference, used for "moved by N days" */
export function workdayDiff(from: string, to: string) {
  if (from === to) return 0;
  return from < to ? workdays(addDays(from, 1), to) : -workdays(addDays(to, 1), from);
}
export const weekStart = (s: string) => addDays(s, -((dayOfWeek(s) + 6) % 7));

/** Move an activity to a new start and keep its length in workdays */
export function moveTo(a: Pick<Activity, "start" | "finish">, newStart: string) {
  const dur = workdays(a.start, a.finish);
  const start = onWorkday(newStart);
  return { start, finish: addWorkdays(start, dur - 1) };
}

/* ---------- Dependencies ---------- */

/** "A100, A110+2, A120-1" -> code and lag in workdays (finish to start) */
export function parsePreds(s: string): { code: string; lag: number }[] {
  return s.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean).map((x) => {
    const m = x.match(/^(.*?)\s*([+-]\s*\d+)\s*d?$/i);
    return m && m[1] ? { code: m[1].trim(), lag: Number(m[2].replace(/\s/g, "")) } : { code: x, lag: 0 };
  });
}
const norm = (s: string) => s.toLowerCase().replace(/[\s_]+/g, "");

/**
 * Push your own activities later when what they wait on finishes later.
 * GC activities keep the dates the GC gave. Nothing is pulled earlier.
 * Returns only the activities whose dates change.
 */
export function reschedule(acts: Activity[]): Map<number, { start: string; finish: string }> {
  const cur = new Map(acts.map((a) => [a.id, { start: a.start, finish: a.finish }]));
  const byCode = new Map(acts.filter((a) => a.code).map((a) => [norm(a.code), a]));
  for (let pass = 0; pass <= acts.length; pass++) {
    let changed = false;
    for (const a of acts) {
      if (a.src === "GC" || !a.preds || !isDate(cur.get(a.id)!.start)) continue;
      let need = "";
      for (const p of parsePreds(a.preds)) {
        const pred = byCode.get(norm(p.code));
        if (!pred || pred.id === a.id) continue;
        const f = cur.get(pred.id)!.finish;
        if (!isDate(f)) continue;
        const earliest = p.lag >= 0 ? addWorkdays(f, 1 + p.lag) : addWorkdays(addWorkdays(f, 1), p.lag);
        if (earliest > need) need = earliest;
      }
      const c = cur.get(a.id)!;
      if (need && c.start < need) { cur.set(a.id, moveTo(c, need)); changed = true; }
    }
    if (!changed) break; // a loop of links stops after one pass per activity
  }
  const out = new Map<number, { start: string; finish: string }>();
  for (const a of acts) { const c = cur.get(a.id)!; if (c.start !== a.start || c.finish !== a.finish) out.set(a.id, c); }
  return out;
}

/** Codes that point at nothing, or at the activity itself */
export function badPreds(a: Activity, acts: Activity[]) {
  const codes = new Set(acts.filter((x) => x.id !== a.id && x.code).map((x) => norm(x.code)));
  return parsePreds(a.preds).filter((p) => !codes.has(norm(p.code))).map((p) => p.code);
}

/* ---------- Status ---------- */

export const isDone = (a: Activity) => a.pct >= 100;
/** GC activities carry no progress here, so only your own can be late or not started */
export const isLate = (a: Activity, today: string) => a.src === "Own" && !isDone(a) && isDate(a.finish) && a.finish < today;
export const shouldHaveStarted = (a: Activity, today: string) => a.src === "Own" && a.pct === 0 && isDate(a.start) && a.start < today && !isLate(a, today);
export const overlaps = (a: Activity, from: string, to: string) => isDate(a.start) && a.start <= to && (a.finish || a.start) >= from;
/** Monday the lookahead starts: this week, or next week when printed Friday to Sunday */
export const lookaheadStart = (today: string) => { const w = dayOfWeek(today); return w === 5 || w === 6 || w === 0 ? addDays(weekStart(today), 7) : weekStart(today); };
export const lookahead = (acts: Activity[], today: string, weeks = 3) => {
  const from = lookaheadStart(today);
  const to = addDays(from, weeks * 7 - 1);
  return acts.filter((a) => !isDone(a) && overlaps(a, from, to)).sort((x, y) => x.start.localeCompare(y.start) || x.name.localeCompare(y.name));
};
export const nextCode = (acts: Activity[]) => {
  const n = acts.reduce((m, a) => { const k = Number((a.code.match(/(\d+)\s*$/) ?? [])[1]); return a.src === "Own" && Number.isFinite(k) && k > m ? k : m; }, 0);
  return `M${Math.floor(n / 10) * 10 + 10}`;
};

/* ---------- Crew ---------- */

/** Highest crew on any one day of each week, per project and in total */
export function crewByWeek(acts: Activity[], from: string, weeks: number) {
  const out: { week: string; total: number; byProject: Record<number, number> }[] = [];
  const live = acts.filter((a) => !isDone(a) && a.crew > 0 && isDate(a.start));
  for (let w = 0; w < weeks; w++) {
    const week = addDays(weekStart(from), w * 7);
    const byProject: Record<number, number> = {}; let total = 0;
    for (let i = 0; i < 5; i++) {
      const day = addDays(week, i);
      const per: Record<number, number> = {}; let t = 0;
      for (const a of live) if (a.start <= day && (a.finish || a.start) >= day) { per[a.projectId] = (per[a.projectId] ?? 0) + a.crew; t += a.crew; }
      for (const [p, c] of Object.entries(per)) byProject[Number(p)] = Math.max(byProject[Number(p)] ?? 0, c);
      total = Math.max(total, t);
    }
    out.push({ week, total, byProject });
  }
  return out;
}

/* ---------- What each activity is waiting on ---------- */

export type Risk = { tone: "bad" | "warn" | "muted"; text: string };
const PO_DONE = ["Received", "Invoiced", "Closed", "Cancelled"];
const SUB_OK = ["Approved", "Approved as Noted", "Closed"];
const RFI_OK = ["Answered", "Closed"];
export const needsList = (a: Activity) => a.needs.split(/[,;\n]+/).map((x) => x.trim()).filter(Boolean);

export function risks(a: Activity, pos: PurchaseOrder[], items: LogItem[], today: string): Risk[] {
  if (isDone(a) || !isDate(a.start)) return [];
  const out: Risk[] = [];
  const soon = daysBetween(today, a.start);
  const pPos = pos.filter((p) => p.projectId === a.projectId);
  const pItems = items.filter((i) => i.projectId === a.projectId);
  for (const t of needsList(a)) {
    const k = norm(t);
    const po = pPos.find((p) => p.number && norm(p.number) === k);
    if (po) {
      if (PO_DONE.includes(po.status)) continue;
      if (po.status === "Draft") out.push({ tone: soon <= 21 ? "bad" : "warn", text: `${po.number} not issued yet` });
      else if (po.needBy && po.needBy > a.start) out.push({ tone: "bad", text: `${po.number} needed by ${po.needBy.slice(5).replace("-", "/")}, after this starts` });
      else if (soon <= 7) out.push({ tone: "warn", text: `${po.number} not received yet` });
      continue;
    }
    const it = pItems.find((i) => i.number && norm(i.number) === k && (i.kind === "submittal" || i.kind === "rfi"));
    if (it) {
      const ok = it.kind === "submittal" ? SUB_OK.includes(it.status) : RFI_OK.includes(it.status);
      if (!ok) out.push({ tone: soon <= 21 ? "bad" : "warn", text: `${it.kind === "rfi" ? "RFI" : "Submittal"} ${it.number}: ${it.status}` });
      continue;
    }
    out.push({ tone: "muted", text: `${t} not found in POs, submittals or RFIs` });
  }
  return out;
}

/* ---------- GC schedule import (CSV or pasted from Excel) ---------- */

export function parseTable(text: string): string[][] {
  const first = text.split(/\r?\n/)[0] ?? "";
  const counts = { "\t": first.split("\t").length, ",": first.split(",").length, ";": first.split(";").length };
  const sep = (Object.entries(counts).sort((a, b) => b[1] - a[1])[0][0]) as string;
  const rows: string[][] = []; let row: string[] = []; let cell = ""; let q = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i];
    if (q) {
      if (ch === '"') { if (text[i + 1] === '"') { cell += '"'; i++; } else q = false; }
      else cell += ch;
    } else if (ch === '"' && cell === "") q = true;
    else if (ch === sep) { row.push(cell.trim()); cell = ""; }
    else if (ch === "\n" || ch === "\r") { if (ch === "\r" && text[i + 1] === "\n") i++; row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else cell += ch;
  }
  if (cell !== "" || row.length) { row.push(cell.trim()); rows.push(row); }
  return rows.filter((r) => r.some((c) => c !== ""));
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n: number) => String(n).padStart(2, "0");
const year = (y: number) => (y < 100 ? 2000 + y : y);
const valid = (y: number, m: number, d: number) => m >= 1 && m <= 12 && d >= 1 && d <= 31 && y >= 2000 && y <= 2100 ? `${y}-${pad(m)}-${pad(d)}` : "";

/** Reads the date formats P6, MS Project and Excel export: 2026-12-15, 12/15/26, Mon 12/15/26 8:00 AM, 15-Dec-26 A, Dec 15, 2026, Excel day numbers */
export function parseDate(raw: string): string {
  let s = String(raw ?? "").trim().replace(/\s*[A*]$/, "").trim();
  if (!s) return "";
  let m = s.match(/(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  s = s.replace(/^(mon|tue|wed|thu|fri|sat|sun)[a-z]*\.?,?\s+(?=\d)/i, ""); // weekday
  m = s.match(/^(\d{1,2})[/.](\d{1,2})[/.](\d{2,4})/);
  if (m) return valid(year(+m[3]), +m[1], +m[2]);
  m = s.match(/^(\d{1,2})[-\s]([A-Za-z]{3,9})[-\s,]+(\d{2,4})/);
  if (m) { const mo = MONTHS.indexOf(m[2].slice(0, 3).toLowerCase()); if (mo >= 0) return valid(year(+m[3]), mo + 1, +m[1]); }
  m = s.match(/^([A-Za-z]{3,9})\.?\s+(\d{1,2}),?\s+(\d{2,4})/);
  if (m) { const mo = MONTHS.indexOf(m[1].slice(0, 3).toLowerCase()); if (mo >= 0) return valid(year(+m[3]), mo + 1, +m[2]); }
  m = s.match(/^(\d{5})(\.\d+)?$/);
  if (m) { const t = Date.UTC(1899, 11, 30) + Number(m[1]) * 864e5; const d = fromUtc(t); return d >= "2000-01-01" && d <= "2100-12-31" ? d : ""; }
  return "";
}

export type GcRow = { gcId: string; name: string; start: string; finish: string };
export type Columns = { id: number; name: number; start: number; finish: number };

export function findColumns(header: string[]): Columns {
  const h = header.map((x) => x.toLowerCase().replace(/[^a-z ]/g, " ").replace(/\s+/g, " ").trim());
  const pick = (tests: ((s: string) => boolean)[]) => { for (const t of tests) { const i = h.findIndex(t); if (i >= 0) return i; } return -1; };
  const skip = (s: string) => /baseline|actual|early|late|planned|remaining|free|total float/.test(s);
  return {
    id: pick([(s) => s === "activity id" || s === "task id" || s === "id", (s) => /\b(activity|task) id\b/.test(s), (s) => s === "unique id" || s === "wbs"]),
    name: pick([(s) => /\b(activity|task) name\b/.test(s), (s) => s === "name" || s === "description" || s === "activity" || s === "task", (s) => /name|description/.test(s)]),
    start: pick([(s) => s === "start" || s === "start date", (s) => /\bstart\b/.test(s) && !skip(s), (s) => /\bstart\b/.test(s)]),
    finish: pick([(s) => s === "finish" || s === "finish date" || s === "end" || s === "end date", (s) => /\b(finish|end)\b/.test(s) && !skip(s), (s) => /\b(finish|end)\b/.test(s)]),
  };
}

/** Rows that have a name and at least one date. Optional words keep only matching rows (e.g. "hvac, duct, mechanical"). */
export function readGcSchedule(text: string, only = ""): { rows: GcRow[]; cols: Columns; skipped: number } {
  const t = parseTable(text);
  const hi = t.findIndex((r) => { const c = findColumns(r); return c.name >= 0 && (c.start >= 0 || c.finish >= 0); });
  if (hi < 0) return { rows: [], cols: { id: -1, name: -1, start: -1, finish: -1 }, skipped: t.length };
  const cols = findColumns(t[hi]);
  const words = only.split(/[,;]+/).map((w) => w.trim().toLowerCase()).filter(Boolean);
  const rows: GcRow[] = []; let skipped = 0;
  for (const r of t.slice(hi + 1)) {
    const name = (r[cols.name] ?? "").trim();
    let start = cols.start >= 0 ? parseDate(r[cols.start] ?? "") : "";
    let finish = cols.finish >= 0 ? parseDate(r[cols.finish] ?? "") : "";
    if (!start) start = finish; if (!finish) finish = start;
    if (!name || !start) { skipped++; continue; }
    if (finish < start) [start, finish] = [finish, start];
    const gcId = cols.id >= 0 ? (r[cols.id] ?? "").trim() : "";
    if (words.length && !words.some((w) => `${gcId} ${name}`.toLowerCase().includes(w))) continue;
    rows.push({ gcId, name, start, finish });
  }
  return { rows, cols, skipped };
}

/** Match new GC rows to GC activities already in the project, by ID, then by name */
export function mergeGc(existing: Activity[], incoming: GcRow[], today: string) {
  const gc = existing.filter((a) => a.src === "GC");
  const used = new Set<number>();
  const creates: Record<string, any>[] = [];
  const updates: { id: number; data: Partial<Activity>; moved: number; name: string }[] = [];
  let same = 0;
  for (const r of incoming) {
    const hit = gc.find((a) => !used.has(a.id) && ((r.gcId && a.gcId && norm(a.gcId) === norm(r.gcId)) || (!r.gcId && norm(a.name) === norm(r.name))));
    if (!hit) { creates.push({ code: r.gcId, gcId: r.gcId, name: r.name, start: r.start, finish: r.finish, src: "GC", crew: 0, pct: 0, preds: "", needs: "", notes: "", area: "", moved: 0, movedOn: "", baseStart: r.start, baseFinish: r.finish }); continue; }
    used.add(hit.id);
    if (hit.start === r.start && hit.finish === r.finish && hit.name === r.name) { same++; continue; }
    const moved = workdayDiff(hit.finish, r.finish) || workdayDiff(hit.start, r.start);
    updates.push({ id: hit.id, name: r.name, moved, data: { name: r.name, start: r.start, finish: r.finish, ...(moved ? { moved, movedOn: today } : {}) } });
  }
  const missing = gc.filter((a) => !used.has(a.id)).length;
  return { creates, updates, same, missing };
}
