import * as s from "@shared/schema";
import type { Project, Email } from "@shared/schema";
import { drizzle } from "drizzle-orm/better-sqlite3";
import Database from "better-sqlite3";
import { eq } from "drizzle-orm";

const sqlite = new Database("data.db");
sqlite.pragma("journal_mode = WAL");
export const db = drizzle(sqlite);

sqlite.exec(`
CREATE TABLE IF NOT EXISTS projects (id INTEGER PRIMARY KEY AUTOINCREMENT, number TEXT NOT NULL, name TEXT NOT NULL, client TEXT NOT NULL DEFAULT '', address TEXT NOT NULL DEFAULT '', scope TEXT NOT NULL DEFAULT 'HVAC', status TEXT NOT NULL DEFAULT 'Active', contract_value REAL NOT NULL DEFAULT 0, retainage_pct REAL NOT NULL DEFAULT 10, start_date TEXT NOT NULL DEFAULT '', end_date TEXT NOT NULL DEFAULT '', notes TEXT NOT NULL DEFAULT '', sample INTEGER NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS budget_lines (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, cost_code TEXT NOT NULL, description TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'Labor', budget_amount REAL NOT NULL DEFAULT 0, budget_hours REAL NOT NULL DEFAULT 0, actual_amount REAL NOT NULL DEFAULT 0, actual_hours REAL NOT NULL DEFAULT 0, percent_complete REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS log_items (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, kind TEXT NOT NULL, number TEXT NOT NULL DEFAULT '', title TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'Open', assignee TEXT NOT NULL DEFAULT '', due_date TEXT NOT NULL DEFAULT '', amount REAL NOT NULL DEFAULT 0, schedule_days INTEGER NOT NULL DEFAULT 0, notes TEXT NOT NULL DEFAULT '', created_date TEXT NOT NULL DEFAULT '', source_email_id INTEGER);
CREATE TABLE IF NOT EXISTS pay_apps (id INTEGER PRIMARY KEY AUTOINCREMENT, project_id INTEGER NOT NULL, number INTEGER NOT NULL, period_to TEXT NOT NULL, work_completed REAL NOT NULL DEFAULT 0, stored_materials REAL NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'Draft');
CREATE TABLE IF NOT EXISTS estimates (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, client TEXT NOT NULL DEFAULT '', bid_date TEXT NOT NULL DEFAULT '', status TEXT NOT NULL DEFAULT 'Draft', labor_rate REAL NOT NULL DEFAULT 48, burden_pct REAL NOT NULL DEFAULT 35, overhead_pct REAL NOT NULL DEFAULT 12, profit_pct REAL NOT NULL DEFAULT 10, tax_pct REAL NOT NULL DEFAULT 7, lines TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '');
CREATE TABLE IF NOT EXISTS labor_units (id INTEGER PRIMARY KEY AUTOINCREMENT, item TEXT NOT NULL, unit TEXT NOT NULL DEFAULT 'EA', category TEXT NOT NULL DEFAULT 'Piping', hours_per_unit REAL NOT NULL DEFAULT 0, material_cost REAL NOT NULL DEFAULT 0);
CREATE TABLE IF NOT EXISTS emails (id INTEGER PRIMARY KEY AUTOINCREMENT, from_name TEXT NOT NULL, from_email TEXT NOT NULL DEFAULT '', subject TEXT NOT NULL, body TEXT NOT NULL DEFAULT '', received_at TEXT NOT NULL, category TEXT NOT NULL DEFAULT 'General', priority TEXT NOT NULL DEFAULT 'Normal', project_id INTEGER, status TEXT NOT NULL DEFAULT 'New', suggested_action TEXT NOT NULL DEFAULT '');
`);

export const tables = {
  projects: { table: s.projects, insert: s.insertProjectSchema },
  "budget-lines": { table: s.budgetLines, insert: s.insertBudgetLineSchema },
  "log-items": { table: s.logItems, insert: s.insertLogItemSchema },
  "pay-apps": { table: s.payApps, insert: s.insertPayAppSchema },
  estimates: { table: s.estimates, insert: s.insertEstimateSchema },
  "labor-units": { table: s.laborUnits, insert: s.insertLaborUnitSchema },
  emails: { table: s.emails, insert: s.insertEmailSchema },
} as const;
export type TableKey = keyof typeof tables;

export const storage = {
  list(key: TableKey) {
    const t = tables[key].table as any;
    return db.select().from(t).all();
  },
  create(key: TableKey, data: any) {
    const t = tables[key].table as any;
    return db.insert(t).values(data).returning().get();
  },
  update(key: TableKey, id: number, data: any) {
    const t = tables[key].table as any;
    return db.update(t).set(data).where(eq(t.id, id)).returning().get();
  },
  remove(key: TableKey, id: number) {
    const t = tables[key].table as any;
    if (key === "projects") {
      db.delete(s.budgetLines).where(eq(s.budgetLines.projectId, id)).run();
      db.delete(s.logItems).where(eq(s.logItems.projectId, id)).run();
      db.delete(s.payApps).where(eq(s.payApps.projectId, id)).run();
    }
    return db.delete(t).where(eq(t.id, id)).run();
  },
  wipe() {
    for (const k of Object.keys(tables) as TableKey[]) db.delete(tables[k].table as any).run();
  },
  count(key: TableKey) {
    return (sqlite.prepare(`SELECT COUNT(*) as c FROM ${String((tables[key].table as any)[Symbol.for("drizzle:Name")])}`).get() as any).c as number;
  },
};

// ---------- Email triage (rule-based; swaps to AI classification once connected) ----------
const RULES: { cat: string; re: RegExp; action: string }[] = [
  { cat: "Change Order", re: /change order|\bP?COR?\b|\bPCO\b|added scope|extra work|pricing request|request for pricing|provide pricing|request for proposal|\bRFP\b|t&m|time and material/i, action: "Price it and log a change order before doing the work" },
  { cat: "Procurement", re: /\bquote\b|lead time|backorder|purchase order|\bPO\b|shipping|delivery date/i, action: "Confirm pricing, lead time and delivery date" },
  { cat: "RFI", re: /\bRFI\b|request for information|clarif|conflict|discrepanc/i, action: "Log as RFI and track the response date" },
  { cat: "Submittal", re: /submittal|shop drawing|product data|approved as noted|revise and resubmit|resubmit/i, action: "Update the submittal log and release or resubmit" },
  { cat: "Billing", re: /invoice|pay ?app|payment|billing|remit|lien waiver|retainage|g702|g703/i, action: "Review against job costs and schedule of values" },
  { cat: "Bid Invite", re: /invitation to bid|\bITB\b|bid due|bid invite|bidders|plans and specs|pre-bid/i, action: "Review scope, add to estimating, note bid date" },
  { cat: "Schedule", re: /schedule|look ?ahead|delay|mobiliz|inspection|walkthrough|meeting|start date/i, action: "Update look-ahead and notify the field" },
];
const URGENT = /urgent|asap|immediately|today|tomorrow|stop work|leak|failed|overdue|final notice|past due/i;

export function triage(e: { subject: string; body: string }, projects: Project[]) {
  const text = `${e.subject}\n${e.body}`;
  const rule = RULES.find((r) => r.re.test(text));
  let projectId: number | null = null;
  for (const p of projects) {
    const keyWords = p.name.split(/\s+/).filter((w) => w.length > 4).slice(0, 2);
    if ((p.number && text.includes(p.number)) || (keyWords.length && keyWords.every((w) => text.toLowerCase().includes(w.toLowerCase())))) {
      projectId = p.id;
      break;
    }
  }
  return {
    category: rule?.cat ?? "General",
    suggestedAction: rule?.action ?? "Read and file",
    priority: URGENT.test(text) ? "High" : rule ? "Normal" : "Low",
    projectId,
  };
}
