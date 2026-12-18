import type { LogItem } from "@shared/schema";
import { money, fmtDate } from "./calc";
import { printDoc, esc } from "./print";

export type CoPricing = { laborHours?: number; laborRate?: number; material?: number; equipment?: number; sub?: number; markupPct?: number; subMarkupPct?: number; taxPct?: number };
export const PR_KEYS = ["laborHours", "laborRate", "material", "taxPct", "equipment", "sub", "markupPct", "subMarkupPct"] as const;
export const PR_LABELS: Record<(typeof PR_KEYS)[number], string> = {
  laborHours: "Labor hours", laborRate: "Labor rate ($/hr, burdened)", material: "Material ($)", taxPct: "Sales tax on material (%)",
  equipment: "Equipment ($)", sub: "Subcontractors ($)", markupPct: "Markup on own work (%)", subMarkupPct: "Markup on subs (%)",
};
export const PR_DEFAULTS: CoPricing = { laborRate: 95, taxPct: 7, markupPct: 15, subMarkupPct: 10 };

export function coBreakdown(p: CoPricing = {}) {
  const n = (k: keyof CoPricing) => Number(p[k] || 0);
  const labor = n("laborHours") * n("laborRate");
  const material = n("material");
  const tax = material * n("taxPct") / 100;
  const equipment = n("equipment");
  const own = labor + material + tax + equipment;
  const ownMarkup = own * n("markupPct") / 100;
  const sub = n("sub");
  const subMarkup = sub * n("subMarkupPct") / 100;
  return { labor, material, tax, equipment, own, ownMarkup, sub, subMarkup, total: own + ownMarkup + sub + subMarkup };
}

export function printRfi(i: LogItem, projectName: string) {
  printDoc(`RFI ${i.number}`, projectName, `
    <table><tr><td><b>Subject</b></td><td>${esc(i.title)}</td></tr>
    <tr><td><b>Date sent</b></td><td>${fmtDate(i.createdDate)}</td><td><b>Response needed by</b></td><td>${fmtDate(i.dueDate)}</td></tr>
    <tr><td><b>To</b></td><td>${esc(i.assignee) || "—"}</td><td><b>Reference</b></td><td>${esc(i.ref) || "—"}</td></tr>
    <tr><td><b>Cost impact</b></td><td>${esc(i.costImpact) || "Unknown"}</td><td><b>Schedule impact</b></td><td>${i.scheduleDays ? `${i.scheduleDays} days` : "Unknown"}</td></tr></table>
    <h2>Question</h2><div>${esc(i.question || i.notes) || "—"}</div>
    <h2>Response</h2><div style="min-height:140px;border:1px solid #ccc;padding:8px">${esc(i.answer)}</div>
    <p style="margin-top:32px">Responded by: ______________________ &nbsp; Date: ___________</p>`);
}

export function printCo(i: LogItem, projectName: string) {
  const b = coBreakdown(i.pricing as CoPricing);
  const p = (i.pricing ?? {}) as CoPricing;
  const row = (l: string, v: number, note = "") => v ? `<tr><td>${l}${note ? ` <span style="color:#666">${note}</span>` : ""}</td><td class="num">${money(v)}</td></tr>` : "";
  const priced = b.total > 0;
  printDoc(`Change Order Request ${i.number}`, projectName, `
    <table><tr><td><b>Subject</b></td><td>${esc(i.title)}</td></tr>
    <tr><td><b>Date</b></td><td>${fmtDate(i.createdDate)}</td><td><b>Reference</b></td><td>${esc(i.ref) || "—"}</td></tr>
    <tr><td><b>Schedule impact</b></td><td>${i.scheduleDays ? `${i.scheduleDays} calendar days` : "None"}</td><td><b>Status</b></td><td>${esc(i.status)}</td></tr></table>
    <h2>Description of change</h2><div>${esc(i.notes) || "—"}</div>
    <h2>Cost</h2><table class="grid" style="max-width:520px"><tbody>
    ${priced ? row("Labor", b.labor, p.laborHours ? `(${p.laborHours} hrs × ${money(p.laborRate ?? 0)})` : "") + row("Material", b.material) + row("Sales tax", b.tax) + row("Equipment", b.equipment) + row("Overhead &amp; profit", b.ownMarkup, `(${p.markupPct ?? 0}%)`) + row("Subcontractors", b.sub) + row("Markup on subcontractors", b.subMarkup, `(${p.subMarkupPct ?? 0}%)`) : ""}
    <tr><td><b>Total this change</b></td><td class="num"><b>${money(i.amount)}</b></td></tr></tbody></table>
    <p>Please approve this change order request so work can proceed. Pricing valid 30 days.</p>
    <p style="margin-top:48px">Approved by: ______________________ &nbsp; Date: ___________</p>`);
}
