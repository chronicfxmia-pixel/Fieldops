import type { Policy, Vendor } from "@shared/schema";
import { daysUntil, fmtDate } from "./calc";

export const POLICY_TYPES = ["General liability", "Auto", "Workers comp", "Umbrella", "Professional", "Pollution", "Other"];
export const WARN_DAYS = 30;

/** Policies on file. Vendors saved before policies existed fall back to the single insurance date. */
export function policiesOf(v: Vendor): Policy[] {
  if (Array.isArray(v.coi) && v.coi.length) return v.coi;
  return v.insuranceExp ? [{ type: "Insurance", carrier: "", no: "", exp: v.insuranceExp, limit: "", ai: "" }] : [];
}

export type InsState = { tone: "bad" | "warn" | "good" | "muted"; label: string; days: number | null; policy?: Policy };
export function policyState(p: Policy): InsState {
  if (!p.exp) return { tone: "muted", label: "No date", days: null, policy: p };
  const d = daysUntil(p.exp);
  if (d < 0) return { tone: "bad", label: `Expired ${fmtDate(p.exp)}`, days: d, policy: p };
  if (d <= WARN_DAYS) return { tone: "warn", label: `Expires ${fmtDate(p.exp)}`, days: d, policy: p };
  return { tone: "good", label: `Good to ${fmtDate(p.exp)}`, days: d, policy: p };
}
/** The policy that needs attention first */
export function vendorInsurance(v: Vendor): InsState {
  const ps = policiesOf(v).filter((p) => p.exp);
  if (!ps.length) return { tone: "muted", label: "No certificate", days: null };
  return ps.map(policyState).sort((a, b) => (a.days ?? 1e9) - (b.days ?? 1e9))[0];
}
export const needsAttention = (v: Vendor) => { const s = vendorInsurance(v); return v.active !== false && (s.tone === "bad" || s.tone === "warn"); };

/** Email asking for an updated certificate */
export function coiRequestLink(v: Vendor, company = "Don Mechanical") {
  const list = policiesOf(v).filter((p) => { const s = policyState(p); return s.tone === "bad" || s.tone === "warn"; });
  const lines = (list.length ? list : policiesOf(v)).map((p) => `- ${p.type}${p.exp ? ` (on file through ${fmtDate(p.exp)})` : ""}`).join("\n");
  const body = `Hi${v.contact ? ` ${v.contact.split(" ")[0]}` : ""},\n\nPlease send an updated certificate of insurance for ${v.name}.\n${lines ? `\n${lines}\n` : ""}\nPlease list ${company} as certificate holder and as additional insured where the contract requires it.\n\nThank you,\n${company}`;
  return `mailto:${(v.email || "").replace(/[^\w.@+-]/g, "")}?subject=${encodeURIComponent(`Certificate of insurance - ${v.name}`)}&body=${encodeURIComponent(body)}`;
}
