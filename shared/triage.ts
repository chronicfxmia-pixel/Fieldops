import type { Project } from "./schema";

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
