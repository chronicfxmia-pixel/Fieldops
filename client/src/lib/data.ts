import { useQuery, useMutation } from "@tanstack/react-query";
import { queryClient } from "./queryClient";
import { supabase } from "./supabase";
import type { Project, BudgetLine, LogItem, PayApp, Estimate, LaborUnit, Email, DailyReport, PurchaseOrder, LienWaiver, CloseoutItem, PlanFile, TakeoffItem, DrawingSet, ProjectRecord, Vendor } from "@shared/schema";

type Map = { projects: Project; "budget-lines": BudgetLine; "log-items": LogItem; "pay-apps": PayApp; estimates: Estimate; "labor-units": LaborUnit; emails: Email;
  "daily-reports": DailyReport; "purchase-orders": PurchaseOrder; "lien-waivers": LienWaiver; "closeout-items": CloseoutItem;
  "plan-files": PlanFile; "takeoff-items": TakeoffItem; "drawing-sets": DrawingSet; "project-records": ProjectRecord; vendors: Vendor };
export type Key = keyof Map;

const TABLE: Record<Key, string> = {
  projects: "projects", "budget-lines": "budget_lines", "log-items": "log_items", "pay-apps": "pay_apps",
  estimates: "estimates", "labor-units": "labor_units", emails: "emails",
  "daily-reports": "daily_reports", "purchase-orders": "purchase_orders", "lien-waivers": "lien_waivers", "closeout-items": "closeout_items",
  "plan-files": "plan_files", "takeoff-items": "takeoff_items", "drawing-sets": "drawing_sets", "project-records": "project_records", vendors: "vendors",
};

const snake = (s: string) => s.replace(/[A-Z]/g, (m) => "_" + m.toLowerCase());
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const SERVER_ONLY = new Set(["id", "companyId", "createdAt"]);

export function toDb(v: Record<string, any>) {
  const out: Record<string, any> = {};
  for (const [k, val] of Object.entries(v)) if (!SERVER_ONLY.has(k) && val !== undefined) out[snake(k)] = val;
  return out;
}
export function fromDb<T>(row: Record<string, any>): T {
  const out: Record<string, any> = {};
  for (const [k, val] of Object.entries(row)) out[camel(k)] = typeof val === "string" && /^-?\d+(\.\d+)?$/.test(val) && NUMERIC.has(k) ? Number(val) : val;
  return out as T;
}
// numeric columns, in case the API returns them as strings
const NUMERIC = new Set(["contract_value", "retainage_pct", "paid_amount", "budget_amount", "budget_hours", "actual_amount", "actual_hours", "percent_complete", "amount", "work_completed", "stored_materials", "labor_rate", "burden_pct", "overhead_pct", "profit_pct", "tax_pct", "hours_per_unit", "material_cost", "hours", "material_per_unit", "waste_pct", "manual_qty"]);

function check<T>(r: { data: T | null; error: any }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data as T;
}

export const db = {
  async list<K extends Key>(key: K): Promise<Map[K][]> {
    const rows = check(await supabase.from(TABLE[key]).select("*").order("id"));
    return (rows as any[]).map((r) => fromDb<Map[K]>(r));
  },
  async create<K extends Key>(key: K, v: Partial<Map[K]>): Promise<Map[K]> {
    const row = check(await supabase.from(TABLE[key]).insert(toDb(v as any)).select().single());
    return fromDb<Map[K]>(row as any);
  },
  async createMany<K extends Key>(key: K, vs: Partial<Map[K]>[]): Promise<Map[K][]> {
    if (!vs.length) return [];
    const rows = check(await supabase.from(TABLE[key]).insert(vs.map((v) => toDb(v as any)), { defaultToNull: false }).select());
    return (rows as any[]).map((r) => fromDb<Map[K]>(r));
  },
  async update<K extends Key>(key: K, id: number, v: Partial<Map[K]>): Promise<Map[K]> {
    const row = check(await supabase.from(TABLE[key]).update(toDb(v as any)).eq("id", id).select().single());
    return fromDb<Map[K]>(row as any);
  },
  async remove(key: Key, id: number) {
    check(await supabase.from(TABLE[key]).delete().eq("id", id));
  },
};

export function useList<K extends Key>(key: K) {
  const q = useQuery<Map[K][]>({ queryKey: [`/api/${key}`], queryFn: () => db.list(key) });
  return { ...q, data: q.data ?? [] };
}

export function useAll() {
  const projects = useList("projects");
  const lines = useList("budget-lines");
  const items = useList("log-items");
  const apps = useList("pay-apps");
  const emails = useList("emails");
  const estimates = useList("estimates");
  const units = useList("labor-units");
  const reports = useList("daily-reports");
  const pos = useList("purchase-orders");
  const waivers = useList("lien-waivers");
  const closeout = useList("closeout-items");
  const isLoading = [projects, lines, items, apps, emails, estimates, units, reports, pos, waivers, closeout].some((q) => q.isLoading);
  return { projects: projects.data, lines: lines.data, items: items.data, apps: apps.data, emails: emails.data, estimates: estimates.data, units: units.data, reports: reports.data, pos: pos.data, waivers: waivers.data, closeout: closeout.data, isLoading };
}

export function useSave<K extends Key>(key: K) {
  const qk = [`/api/${key}`];
  return useMutation({
    mutationFn: async (v: Partial<Map[K]> & { id?: number }) => {
      const { id, ...rest } = v as any;
      return id ? db.update(key, id, rest) : db.create(key, rest);
    },
    // Show edits instantly; roll back if the save fails
    onMutate: async (v: any) => {
      if (!v.id) return;
      await queryClient.cancelQueries({ queryKey: qk });
      const prev = queryClient.getQueryData<Map[K][]>(qk);
      if (prev) queryClient.setQueryData<Map[K][]>(qk, prev.map((r: any) => (r.id === v.id ? { ...r, ...v } : r)));
      return { prev };
    },
    onError: (_e, _v, ctx: any) => { if (ctx?.prev) queryClient.setQueryData(qk, ctx.prev); },
    onSettled: () => queryClient.invalidateQueries({ queryKey: qk }),
  });
}

export function useRemove(key: Key) {
  return useMutation({
    mutationFn: async (id: number) => db.remove(key, id),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
