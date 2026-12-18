import { storage, triage } from "./storage";
import type { Project } from "@shared/schema";

const d = (offset: number) => {
  const x = new Date();
  x.setDate(x.getDate() + offset);
  return x.toISOString().slice(0, 10);
};
const dt = (offsetHours: number) => new Date(Date.now() - offsetHours * 3600e3).toISOString();

export function seedLaborUnits() {
  const units: [string, string, string, number, number][] = [
    ["Copper pipe 1/2\" type L, soldered", "LF", "Piping", 0.09, 4.1],
    ["Copper pipe 3/4\" type L, soldered", "LF", "Piping", 0.11, 6.3],
    ["Copper pipe 1\" type L, soldered", "LF", "Piping", 0.14, 9.2],
    ["Black steel 2\" sch 40, threaded", "LF", "Piping", 0.32, 11.5],
    ["Black steel 4\" sch 40, welded", "LF", "Piping", 0.62, 24.0],
    ["Refrigerant line set, 3/8 x 7/8", "LF", "Piping", 0.12, 7.8],
    ["Condensate drain, PVC 1\"", "LF", "Piping", 0.07, 1.6],
    ["Galvanized rectangular duct", "LB", "Sheet Metal", 0.085, 1.95],
    ["Spiral duct 12\"", "LF", "Sheet Metal", 0.18, 8.4],
    ["Flex duct 8\" with connection", "EA", "Sheet Metal", 0.5, 22.0],
    ["Supply diffuser 24x24", "EA", "Air Distribution", 0.75, 65.0],
    ["Return grille 24x24", "EA", "Air Distribution", 0.6, 48.0],
    ["Fire/smoke damper", "EA", "Air Distribution", 2.5, 620.0],
    ["Rooftop unit 5-10 ton, set and connect", "EA", "Equipment", 16, 0],
    ["Split system 3 ton, complete", "EA", "Equipment", 14, 0],
    ["VRF indoor unit, ducted", "EA", "Equipment", 6, 0],
    ["Exhaust fan, inline", "EA", "Equipment", 4, 450.0],
    ["Pipe insulation 1\" fiberglass", "LF", "Insulation", 0.06, 3.2],
    ["Duct wrap 2\" FSK", "SF", "Insulation", 0.025, 0.95],
    ["Thermostat / controls point", "EA", "Controls", 1.5, 180.0],
  ];
  for (const [item, unit, category, hoursPerUnit, materialCost] of units)
    storage.create("labor-units", { item, unit, category, hoursPerUnit, materialCost });
}

export function seedSample() {
  const p1 = storage.create("projects", { number: "25-101", name: "Miramar Medical Office Building", client: "Coastal Builders Group", address: "Miramar Pkwy, Miramar FL", scope: "HVAC", status: "Active", contractValue: 1185000, retainagePct: 10, startDate: d(-95), endDate: d(120), notes: "4 RTUs, VAV system, BAS controls.", sample: 1 }) as Project;
  const p2 = storage.create("projects", { number: "25-102", name: "Pembroke Pines Charter School", client: "Atlantic GC", address: "Pines Blvd, Pembroke Pines FL", scope: "HVAC + Plumbing", status: "Active", contractValue: 742500, retainagePct: 10, startDate: d(-40), endDate: d(160), notes: "Split systems and DOAS. Occupied campus, after-hours work.", sample: 1 }) as Project;
  const p3 = storage.create("projects", { number: "25-090", name: "Hollywood Retail Fit-Out", client: "Sunbelt Construction", address: "Hollywood Blvd, Hollywood FL", scope: "HVAC", status: "Complete", contractValue: 268000, retainagePct: 5, startDate: d(-210), endDate: d(-30), notes: "Completed job used for estimate learning.", sample: 1 }) as Project;

  const lines: [number, string, string, string, number, number, number, number, number][] = [
    [p1.id, "15-100", "Ductwork labor", "Labor", 182000, 2800, 121000, 1960, 62],
    [p1.id, "15-110", "Ductwork material", "Material", 164000, 0, 118500, 0, 70],
    [p1.id, "15-200", "Piping labor", "Labor", 96000, 1480, 71200, 1150, 68],
    [p1.id, "15-210", "Piping material", "Material", 58000, 0, 39800, 0, 66],
    [p1.id, "15-300", "RTUs and equipment", "Equipment", 288000, 0, 264000, 0, 92],
    [p1.id, "15-400", "Controls (sub)", "Subcontract", 112000, 0, 33600, 0, 30],
    [p1.id, "15-500", "Test and balance (sub)", "Subcontract", 24000, 0, 0, 0, 0],
    [p1.id, "15-900", "General conditions", "Other", 61000, 0, 32000, 0, 52],
    [p2.id, "15-100", "Ductwork labor", "Labor", 104000, 1600, 30500, 520, 26],
    [p2.id, "15-110", "Ductwork material", "Material", 88000, 0, 36000, 0, 40],
    [p2.id, "15-200", "Piping labor", "Labor", 72000, 1100, 19800, 330, 22],
    [p2.id, "15-210", "Piping material", "Material", 41000, 0, 11200, 0, 25],
    [p2.id, "15-300", "Split systems and DOAS", "Equipment", 186000, 0, 92000, 0, 50],
    [p2.id, "22-100", "Plumbing (sub)", "Subcontract", 98000, 0, 14700, 0, 15],
    [p3.id, "15-100", "Ductwork labor", "Labor", 52000, 820, 57800, 905, 100],
    [p3.id, "15-110", "Ductwork material", "Material", 41000, 0, 39200, 0, 100],
    [p3.id, "15-200", "Piping labor", "Labor", 21000, 330, 22600, 352, 100],
    [p3.id, "15-300", "Equipment", "Equipment", 76000, 0, 74100, 0, 100],
  ];
  for (const [projectId, costCode, description, category, budgetAmount, budgetHours, actualAmount, actualHours, percentComplete] of lines)
    storage.create("budget-lines", { projectId, costCode, description, category, budgetAmount, budgetHours, actualAmount, actualHours, percentComplete });

  const items: any[] = [
    { projectId: p1.id, kind: "rfi", number: "RFI-007", title: "RTU-3 curb conflicts with roof joist at grid C/4", status: "Open", assignee: "Architect", dueDate: d(-2), createdDate: d(-9), notes: "Need relocation or structural detail." },
    { projectId: p1.id, kind: "rfi", number: "RFI-008", title: "Confirm VAV box sizes on 2nd floor (M-201 vs schedule)", status: "Open", assignee: "MEP Engineer", dueDate: d(4), createdDate: d(-3) },
    { projectId: p1.id, kind: "rfi", number: "RFI-005", title: "Condensate routing at exam rooms", status: "Answered", assignee: "MEP Engineer", dueDate: d(-12), createdDate: d(-20) },
    { projectId: p1.id, kind: "submittal", number: "23 31 00-01", title: "Ductwork shop drawings, Level 2", status: "Revise & Resubmit", assignee: "Detailer", dueDate: d(3), createdDate: d(-14) },
    { projectId: p1.id, kind: "submittal", number: "23 09 00-01", title: "BAS controls product data and sequences", status: "Submitted", assignee: "Controls sub", dueDate: d(6), createdDate: d(-5) },
    { projectId: p1.id, kind: "submittal", number: "23 74 13-01", title: "Packaged RTUs", status: "Approved", assignee: "", dueDate: d(-45), createdDate: d(-70) },
    { projectId: p1.id, kind: "co", number: "COR-003", title: "Add exhaust fans at new janitor closets (ASI-02)", status: "Pending", amount: 18650, scheduleDays: 2, dueDate: d(5), createdDate: d(-6) },
    { projectId: p1.id, kind: "co", number: "COR-002", title: "Relocate ductwork for added structural beam", status: "Approved", amount: 9420, scheduleDays: 0, dueDate: d(-15), createdDate: d(-30) },
    { projectId: p1.id, kind: "task", number: "", title: "Order test and balance sub contract", status: "Open", assignee: "PM", dueDate: d(1), createdDate: d(-4) },
    { projectId: p2.id, kind: "rfi", number: "RFI-002", title: "DOAS unit weight vs existing roof capacity", status: "Open", assignee: "Structural", dueDate: d(2), createdDate: d(-6) },
    { projectId: p2.id, kind: "submittal", number: "23 81 26-01", title: "Split system equipment", status: "Submitted", assignee: "", dueDate: d(-1), createdDate: d(-12) },
    { projectId: p2.id, kind: "co", number: "COR-001", title: "After-hours premium time, weeks 6-8", status: "Pending", amount: 12800, scheduleDays: 0, dueDate: d(7), createdDate: d(-2) },
    { projectId: p2.id, kind: "task", number: "", title: "Schedule underground plumbing inspection", status: "Open", assignee: "Foreman", dueDate: d(0), createdDate: d(-1) },
  ];
  for (const it of items) storage.create("log-items", it);

  storage.create("pay-apps", { projectId: p1.id, number: 3, periodTo: d(-50), workCompleted: 412000, storedMaterials: 0, status: "Paid" });
  storage.create("pay-apps", { projectId: p1.id, number: 4, periodTo: d(-20), workCompleted: 638000, storedMaterials: 42000, status: "Approved" });
  storage.create("pay-apps", { projectId: p2.id, number: 1, periodTo: d(-20), workCompleted: 168000, storedMaterials: 24000, status: "Submitted" });
  storage.create("pay-apps", { projectId: p3.id, number: 6, periodTo: d(-30), workCompleted: 268000, storedMaterials: 0, status: "Approved" });

  storage.create("estimates", {
    name: "Davie Fire Station 112 - HVAC", client: "Broward County / Keystone GC", bidDate: d(9), status: "Draft",
    laborRate: 48, burdenPct: 35, overheadPct: 12, profitPct: 10, taxPct: 7,
    lines: JSON.stringify([
      { id: "a", description: "Rooftop unit 5-10 ton, set and connect", qty: 3, unit: "EA", hoursPerUnit: 16, materialPerUnit: 0, equipment: 61500, subcontract: 0 },
      { id: "b", description: "Galvanized rectangular duct", qty: 9800, unit: "LB", hoursPerUnit: 0.085, materialPerUnit: 1.95, equipment: 0, subcontract: 0 },
      { id: "c", description: "Supply diffuser 24x24", qty: 46, unit: "EA", hoursPerUnit: 0.75, materialPerUnit: 65, equipment: 0, subcontract: 0 },
      { id: "d", description: "Refrigerant line set, 3/8 x 7/8", qty: 220, unit: "LF", hoursPerUnit: 0.12, materialPerUnit: 7.8, equipment: 0, subcontract: 0 },
      { id: "e", description: "Controls (sub quote)", qty: 1, unit: "LS", hoursPerUnit: 0, materialPerUnit: 0, equipment: 0, subcontract: 38500 },
      { id: "f", description: "Test and balance (sub quote)", qty: 1, unit: "LS", hoursPerUnit: 0, materialPerUnit: 0, equipment: 0, subcontract: 8200 },
    ]),
    notes: "Bid includes crane day. Excludes roof patching and electrical.",
  });

  const projects = [p1, p2, p3];
  const mail = [
    { fromName: "Dana Ruiz, Coastal Builders", fromEmail: "druiz@coastalbuilders.com", subject: "25-101 RFI-007 response needed ASAP - RTU-3 curb", body: "We still need your proposed solution for the RTU-3 curb conflict. Roofer is scheduled Monday. Please respond today.", receivedAt: dt(2) },
    { fromName: "Atlantic GC Project Team", fromEmail: "pm@atlanticgc.com", subject: "Pembroke Pines Charter School - Request for pricing, added classroom units", body: "Owner is adding two portable classrooms. Please provide pricing for HVAC to serve both. ASI-04 attached.", receivedAt: dt(5) },
    { fromName: "Ferguson HVAC", fromEmail: "quotes@ferguson.com", subject: "Quote and lead time - Carrier RTUs for Davie Fire Station", body: "Attached quote for 3 RTUs. Current lead time is 14-16 weeks from approved submittals.", receivedAt: dt(9) },
    { fromName: "MEP Engineers Inc.", fromEmail: "review@mepeng.com", subject: "Submittal 23 31 00-01 returned - Revise and Resubmit", body: "Ductwork shop drawings for Miramar Medical Office Building Level 2 returned. See comments on sheets 3 and 7.", receivedAt: dt(20) },
    { fromName: "Coastal Builders AP", fromEmail: "ap@coastalbuilders.com", subject: "Pay App 4 approved - lien waiver required for release", body: "Pay app 4 for job 25-101 is approved. Please send a conditional lien waiver to release payment.", receivedAt: dt(26) },
    { fromName: "Keystone GC Estimating", fromEmail: "bids@keystonegc.com", subject: "Invitation to Bid - Coral Springs Library Renovation", body: "You are invited to bid mechanical scope. Bid due January 15. Pre-bid meeting December 18 at 10am. Plans and specs on the portal.", receivedAt: dt(30) },
    { fromName: "Atlantic GC Superintendent", fromEmail: "super@atlanticgc.com", subject: "Updated 3-week look ahead - Pembroke Pines Charter School", body: "Ceiling close-in moved up to the 22nd. Need your rough-in complete and inspected by the 19th.", receivedAt: dt(34) },
    { fromName: "Johnstone Supply", fromEmail: "news@johnstone.com", subject: "December promotions", body: "Save on tools and accessories this month.", receivedAt: dt(50) },
  ];
  for (const m of mail) storage.create("emails", { ...m, ...triage(m, projects) });
}

export function ensureSeed() {
  if (storage.list("labor-units").length === 0) seedLaborUnits();
  if (storage.list("projects").length === 0 && storage.list("emails").length === 0) seedSample();
}
