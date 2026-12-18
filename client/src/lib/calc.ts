import type { BudgetLine, LogItem, PayApp, Project, Estimate, EstimateLine } from "@shared/schema";

export const money = (n: number, compact = false): string =>
  n < 0 ? "-" + money(-n, compact) : compact && Math.abs(n) >= 10000
    ? "$" + (n / 1000).toLocaleString("en-US", { maximumFractionDigits: n >= 1e6 ? 0 : 1 }) + "k"
    : n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0 });
export const pct = (n: number, digits = 0) => `${(n * 100).toFixed(digits)}%`;
export const localDate = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
export const today = () => localDate();
export const addDays = (n: number) => { const d = new Date(); d.setDate(d.getDate() + n); return localDate(d); };
/** Next sequential number like RFI-004, based on the highest existing one */
export const nextNumber = (existing: string[], prefix: string, width = 3) => {
  const max = existing.reduce((m, s) => { const n = Number((s.match(/(\d+)\s*$/) ?? [])[1]); return Number.isFinite(n) && n > m ? n : m; }, 0);
  return `${prefix}${String(max + 1).padStart(width, "0")}`;
};
export const daysUntil = (date: string) => {
  if (!date) return Infinity;
  const a = new Date(date + "T00:00:00").getTime();
  const b = new Date(today() + "T00:00:00").getTime();
  return Math.round((a - b) / 864e5);
};
export const fmtDate = (date: string) =>
  date ? new Date(date + "T00:00:00").toLocaleDateString("en-US", { month: "short", day: "numeric" }) : "—";

export const CLOSED = ["Closed", "Answered", "Approved", "Done", "Rejected", "Void", "Paid"];
export const isOpen = (i: LogItem) => !CLOSED.includes(i.status);

export function projectMetrics(p: Project, lines: BudgetLine[], items: LogItem[], apps: PayApp[]) {
  const pl = lines.filter((l) => l.projectId === p.id);
  const budget = pl.reduce((s, l) => s + l.budgetAmount, 0);
  const cost = pl.reduce((s, l) => s + l.actualAmount, 0);
  const earnedBudget = pl.reduce((s, l) => s + l.budgetAmount * (l.percentComplete / 100), 0);
  const pctComplete = budget ? earnedBudget / budget : 0;
  const forecast = pl.reduce((s, l) => s + (l.percentComplete > 0 ? Math.max(l.actualAmount / (l.percentComplete / 100), l.actualAmount) : Math.max(l.budgetAmount, l.actualAmount)), 0);
  const cos = items.filter((i) => i.projectId === p.id && i.kind === "co");
  const approvedCO = cos.filter((c) => c.status === "Approved").reduce((s, c) => s + c.amount, 0);
  const pendingCO = cos.filter((c) => c.status === "Pending" || c.status === "Submitted").reduce((s, c) => s + c.amount, 0);
  const revised = p.contractValue + approvedCO;
  const originalMargin = p.contractValue ? (p.contractValue - budget) / p.contractValue : 0;
  const projectedProfit = revised - forecast;
  const projectedMargin = revised ? projectedProfit / revised : 0;
  const pa = apps.filter((a) => a.projectId === p.id && a.status !== "Draft").sort((a, b) => b.number - a.number);
  const billed = pa[0] ? pa[0].workCompleted + pa[0].storedMaterials : 0;
  const earnedRevenue = revised * pctComplete;
  const overUnder = billed - earnedRevenue;
  const laborLines = pl.filter((l) => l.category === "Labor" && l.budgetHours > 0);
  const earnedHours = laborLines.reduce((s, l) => s + l.budgetHours * (l.percentComplete / 100), 0);
  const actualHours = laborLines.reduce((s, l) => s + l.actualHours, 0);
  const laborFactor = earnedHours ? actualHours / earnedHours : 1;
  const open = items.filter((i) => i.projectId === p.id && isOpen(i));
  const overdue = open.filter((i) => daysUntil(i.dueDate) < 0);
  const retainageHeld = billed * (p.retainagePct / 100);
  /** No cost codes yet means profit and margin are unknown, not 100% */
  const hasBudget = budget > 0;
  return { hasBudget, budget, cost, pctComplete, forecast, approvedCO, pendingCO, revised, originalMargin, projectedProfit, projectedMargin, billed, earnedRevenue, overUnder, laborFactor, actualHours, earnedHours, open, overdue, retainageHeld };
}
export type Metrics = ReturnType<typeof projectMetrics>;

/** Margin as text, or a dash when the job has no budget to measure against */
export const marginText = (m: Metrics, which: "projected" | "bid" = "projected") =>
  !m.hasBudget ? "—" : pct(which === "bid" ? m.originalMargin : m.projectedMargin, 1);

export function health(m: Metrics): { label: string; tone: "good" | "warn" | "bad" } {
  if (!m.hasBudget) return m.overdue.length >= 2 ? { label: "At risk", tone: "bad" } : { label: "No budget", tone: "warn" };
  if (m.overdue.length >= 2 || m.projectedMargin < m.originalMargin - 0.05 || m.laborFactor > 1.15) return { label: "At risk", tone: "bad" };
  if (m.overdue.length === 1 || m.projectedMargin < m.originalMargin - 0.02 || m.laborFactor > 1.05 || m.overUnder < -25000) return { label: "Watch", tone: "warn" };
  return { label: "On track", tone: "good" };
}

// Learning: how actual labor hours compare to estimated hours, from your own jobs
export function laborHistory(lines: BudgetLine[], projects: Project[]) {
  const rows = lines.filter((l) => l.category === "Labor" && l.budgetHours > 0 && l.percentComplete >= 20);
  const groups = new Map<string, { earned: number; actual: number; jobs: Set<number> }>();
  for (const l of rows) {
    const key = /duct|sheet/i.test(l.description) ? "Ductwork / sheet metal" : /pip/i.test(l.description) ? "Piping" : /equip|set/i.test(l.description) ? "Equipment setting" : "Other labor";
    const g = groups.get(key) ?? { earned: 0, actual: 0, jobs: new Set<number>() };
    g.earned += l.budgetHours * (l.percentComplete / 100);
    g.actual += l.actualHours;
    g.jobs.add(l.projectId);
    groups.set(key, g);
  }
  const out = Array.from(groups.entries()).map(([group, g]) => ({ group, earned: g.earned, actual: g.actual, factor: g.earned ? g.actual / g.earned : 1, jobs: g.jobs.size }));
  const tE = out.reduce((s, r) => s + r.earned, 0);
  const tA = out.reduce((s, r) => s + r.actual, 0);
  return { groups: out, overall: tE ? tA / tE : 1, jobs: new Set(rows.map((r) => r.projectId)).size, completedJobs: projects.filter((p) => p.status === "Complete").length };
}

export function parseLines(e: Estimate): EstimateLine[] {
  try { return JSON.parse(e.lines) as EstimateLine[]; } catch { return []; }
}
export function estimateTotals(e: Estimate, factor = 1) {
  const lines = parseLines(e);
  const hours = lines.reduce((s, l) => s + l.qty * l.hoursPerUnit, 0) * factor;
  const labor = hours * e.laborRate * (1 + e.burdenPct / 100);
  const material = lines.reduce((s, l) => s + l.qty * l.materialPerUnit, 0);
  const tax = material * (e.taxPct / 100);
  const equipment = lines.reduce((s, l) => s + l.equipment, 0);
  const sub = lines.reduce((s, l) => s + l.subcontract, 0);
  const direct = labor + material + tax + equipment + sub;
  const overhead = direct * (e.overheadPct / 100);
  const profit = (direct + overhead) * (e.profitPct / 100);
  const bid = direct + overhead + profit;
  return { lines, hours, labor, material, tax, equipment, sub, direct, overhead, profit, bid, margin: bid ? profit / bid : 0 };
}
