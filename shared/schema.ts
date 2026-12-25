import { sqliteTable, text, integer, real } from "drizzle-orm/sqlite-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";

export const projects = sqliteTable("projects", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  number: text("number").notNull(),
  name: text("name").notNull(),
  client: text("client").notNull().default(""),
  address: text("address").notNull().default(""),
  scope: text("scope").notNull().default("HVAC"),
  status: text("status").notNull().default("Active"), // Bidding | Active | Closeout | Complete
  contractValue: real("contract_value").notNull().default(0),
  retainagePct: real("retainage_pct").notNull().default(10),
  startDate: text("start_date").notNull().default(""),
  endDate: text("end_date").notNull().default(""),
  notes: text("notes").notNull().default(""),
  sample: integer("sample").notNull().default(0),
});

export const budgetLines = sqliteTable("budget_lines", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  costCode: text("cost_code").notNull(),
  description: text("description").notNull(),
  category: text("category").notNull().default("Labor"), // Labor | Material | Equipment | Subcontract | Other
  budgetAmount: real("budget_amount").notNull().default(0),
  budgetHours: real("budget_hours").notNull().default(0),
  actualAmount: real("actual_amount").notNull().default(0),
  actualHours: real("actual_hours").notNull().default(0),
  percentComplete: real("percent_complete").notNull().default(0),
});

// RFIs, submittals, change orders, tasks share one log table
export const logItems = sqliteTable("log_items", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  kind: text("kind").notNull(), // rfi | submittal | co | task
  number: text("number").notNull().default(""),
  title: text("title").notNull(),
  status: text("status").notNull().default("Open"),
  assignee: text("assignee").notNull().default(""),
  dueDate: text("due_date").notNull().default(""),
  amount: real("amount").notNull().default(0),
  scheduleDays: integer("schedule_days").notNull().default(0),
  notes: text("notes").notNull().default(""),
  createdDate: text("created_date").notNull().default(""),
  sourceEmailId: integer("source_email_id"),
});

export const payApps = sqliteTable("pay_apps", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  projectId: integer("project_id").notNull(),
  number: integer("number").notNull(),
  periodTo: text("period_to").notNull(),
  workCompleted: real("work_completed").notNull().default(0), // cumulative to date
  storedMaterials: real("stored_materials").notNull().default(0),
  status: text("status").notNull().default("Draft"), // Draft | Submitted | Approved | Paid
  paidAmount: real("paid_amount").notNull().default(0),
  paidDate: text("paid_date").notNull().default(""),
});

export const estimates = sqliteTable("estimates", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull(),
  client: text("client").notNull().default(""),
  bidDate: text("bid_date").notNull().default(""),
  status: text("status").notNull().default("Draft"), // Draft | Submitted | Won | Lost
  laborRate: real("labor_rate").notNull().default(48),
  burdenPct: real("burden_pct").notNull().default(35),
  overheadPct: real("overhead_pct").notNull().default(12),
  profitPct: real("profit_pct").notNull().default(10),
  taxPct: real("tax_pct").notNull().default(7),
  lines: text("lines").notNull().default("[]"), // JSON EstimateLine[]
  notes: text("notes").notNull().default(""),
});

export const laborUnits = sqliteTable("labor_units", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  item: text("item").notNull(),
  unit: text("unit").notNull().default("EA"),
  category: text("category").notNull().default("Piping"),
  hoursPerUnit: real("hours_per_unit").notNull().default(0),
  materialCost: real("material_cost").notNull().default(0),
});

export const emails = sqliteTable("emails", {
  id: integer("id").primaryKey({ autoIncrement: true }),
  fromName: text("from_name").notNull(),
  fromEmail: text("from_email").notNull().default(""),
  subject: text("subject").notNull(),
  body: text("body").notNull().default(""),
  receivedAt: text("received_at").notNull(),
  category: text("category").notNull().default("General"),
  priority: text("priority").notNull().default("Normal"), // High | Normal | Low
  projectId: integer("project_id"),
  status: text("status").notNull().default("New"), // New | Logged | Done
  suggestedAction: text("suggested_action").notNull().default(""),
});

export type EstimateLine = {
  id: string;
  description: string;
  qty: number;
  unit: string;
  hoursPerUnit: number;
  materialPerUnit: number;
  equipment: number;
  subcontract: number;
};

const omitId = { id: true } as const;
export const insertProjectSchema = createInsertSchema(projects).omit(omitId);
export const insertBudgetLineSchema = createInsertSchema(budgetLines).omit(omitId);
export const insertLogItemSchema = createInsertSchema(logItems).omit(omitId);
export const insertPayAppSchema = createInsertSchema(payApps).omit(omitId);
export const insertEstimateSchema = createInsertSchema(estimates).omit(omitId);
export const insertLaborUnitSchema = createInsertSchema(laborUnits).omit(omitId);
export const insertEmailSchema = createInsertSchema(emails).omit(omitId);

export type Project = typeof projects.$inferSelect;
export type BudgetLine = typeof budgetLines.$inferSelect;
export type LogItem = typeof logItems.$inferSelect & { question: string; answer: string; costImpact: string; ref: string; pricing: Record<string, number> };
export type PayApp = typeof payApps.$inferSelect;
export type Estimate = typeof estimates.$inferSelect;
export type LaborUnit = typeof laborUnits.$inferSelect;
export type Email = typeof emails.$inferSelect;
export type InsertProject = z.infer<typeof insertProjectSchema>;
export type InsertEmail = z.infer<typeof insertEmailSchema>;

// ---- Field features (types only; tables live in Supabase) ----
export type DailyReport = { id: number; projectId: number; reportDate: string; author: string; weather: string; crewCount: number; hours: number; workPerformed: string; delays: string; safety: string; visitors: string };
export type PurchaseOrder = { id: number; projectId: number; number: string; vendor: string; description: string; costCode: string; amount: number; status: string; issuedDate: string; needBy: string; notes: string };
export type LienWaiver = { id: number; projectId: number; direction: "Outgoing" | "Incoming"; party: string; waiverType: string; throughDate: string; amount: number; status: string; payAppNumber: number | null; notes: string };
export type CloseoutItem = { id: number; projectId: number; item: string; category: string; done: boolean; dueDate: string; notes: string; sort: number };

// ---- Blueprint takeoff ----
export type TakeoffMark = { file: number; page: number; pts: [number, number][] };
export type PlanFile = { id: number; estimateId: number; name: string; path: string; pages: number; scales: Record<string, number>; sheetNames: Record<string, string> };
export type TakeoffItem = { id: number; estimateId: number; name: string; kind: "count" | "linear" | "area"; unit: string; color: string; hoursPerUnit: number; materialPerUnit: number; wastePct: number; marks: TakeoffMark[]; manualQty: number; sort: number };

export type DrawingSet = { id: number; projectId: number; name: string; issuedDate: string; path: string; pages: number; sheetNames: Record<string, string> };
export type ProjectRecord = { id: number; projectId: number; kind: string; data: Record<string, any> };
export type Vendor = { id: number; name: string; trade: string; contact: string; phone: string; email: string; address: string; terms: string; license: string; insuranceExp: string; notes: string; active: boolean; coi?: Policy[] };
export type Policy = { type: string; carrier: string; no: string; exp: string; limit: string; ai: string };
