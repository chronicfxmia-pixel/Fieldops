import { db } from "./data";
import { triage } from "@shared/triage";
import { onWorkday, addWorkdays } from "./schedule";

const d = (offset: number) => {
  const x = new Date();
  x.setDate(x.getDate() + offset);
  return `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(x.getDate()).padStart(2, "0")}`;
};
const dt = (offsetHours: number) => new Date(Date.now() - offsetHours * 3600e3).toISOString();

export async function loadSampleData() {
  const p1 = await db.create("projects", { number: "25-101", name: "Miramar Medical Office Building", client: "Coastal Builders Group", address: "Miramar Pkwy, Miramar FL", scope: "HVAC", status: "Active", contractValue: 1185000, retainagePct: 10, startDate: d(-95), endDate: d(120), notes: "4 RTUs, VAV system, BAS controls.", sample: 1 });
  const p2 = await db.create("projects", { number: "25-102", name: "Pembroke Pines Charter School", client: "Atlantic GC", address: "Pines Blvd, Pembroke Pines FL", scope: "HVAC + Plumbing", status: "Active", contractValue: 742500, retainagePct: 10, startDate: d(-40), endDate: d(160), notes: "Split systems and DOAS. Occupied campus, after-hours work.", sample: 1 });
  const p3 = await db.create("projects", { number: "25-090", name: "Hollywood Retail Fit-Out", client: "Sunbelt Construction", address: "Hollywood Blvd, Hollywood FL", scope: "HVAC", status: "Complete", contractValue: 268000, retainagePct: 5, startDate: d(-210), endDate: d(-30), notes: "Completed job used for estimate learning.", sample: 1 });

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
  await db.createMany("budget-lines", lines.map(([projectId, costCode, description, category, budgetAmount, budgetHours, actualAmount, actualHours, percentComplete]) => ({ projectId, costCode, description, category, budgetAmount, budgetHours, actualAmount, actualHours, percentComplete })));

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
  await db.createMany("log-items", items);

  await db.create("pay-apps", { projectId: p1.id, number: 3, periodTo: d(-50), workCompleted: 412000, storedMaterials: 0, status: "Paid" });
  await db.create("pay-apps", { projectId: p1.id, number: 4, periodTo: d(-20), workCompleted: 638000, storedMaterials: 42000, status: "Approved" });
  await db.create("pay-apps", { projectId: p2.id, number: 1, periodTo: d(-20), workCompleted: 168000, storedMaterials: 24000, status: "Submitted" });
  await db.create("pay-apps", { projectId: p3.id, number: 6, periodTo: d(-30), workCompleted: 268000, storedMaterials: 0, status: "Approved" });

  await db.create("estimates", {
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
  await db.createMany("emails", mail.map((m) => ({ ...m, status: "New", ...triage(m, projects) })) as any);

  await db.createMany("daily-reports", [
    { projectId: p1.id, reportDate: d(-1), author: "Luis M. (foreman)", weather: "Thunderstorms", crewCount: 6, hours: 42, workPerformed: "Hung Level 2 trunk duct grid lines C-F. Set VAV boxes 2-04 through 2-09.", delays: "Lost 2 hours to lightning stop-work 1:30-3:30pm.", safety: "Toolbox talk: ladder safety. No incidents.", visitors: "GC super walk-through" },
    { projectId: p1.id, reportDate: d(-2), author: "Luis M. (foreman)", weather: "Sunny", crewCount: 6, hours: 48, workPerformed: "Level 2 duct hangers and trunk lines A-C. Refrigerant piping to RTU-2.", delays: "", safety: "No incidents.", visitors: "" },
    { projectId: p2.id, reportDate: d(-1), author: "Andre P. (foreman)", weather: "Partly cloudy", crewCount: 4, hours: 32, workPerformed: "Classroom wing B rough-in, condensate piping.", delays: "Ceiling grid installer working in our area; resequenced to wing C.", safety: "Toolbox talk: heat stress.", visitors: "City mechanical rough-in inspection: passed" },
  ] as any);
  await db.createMany("purchase-orders", [
    { projectId: p1.id, number: "25-101-PO-001", vendor: "Ferguson HVAC", description: "4 Carrier RTUs with curbs", costCode: "15-300", amount: 264000, status: "Received", issuedDate: d(-80), needBy: d(-25), notes: "" },
    { projectId: p1.id, number: "25-101-PO-002", vendor: "Johnstone Supply", description: "VAV boxes (24) and diffusers", costCode: "15-110", amount: 38400, status: "Issued", issuedDate: d(-30), needBy: d(-3), notes: "Vendor says 1 week slip" },
    { projectId: p2.id, number: "25-102-PO-001", vendor: "Gemaire", description: "Split systems and DOAS unit", costCode: "15-300", amount: 92000, status: "Partially received", issuedDate: d(-35), needBy: d(10), notes: "" },
  ] as any);
  await db.createMany("lien-waivers", [
    { projectId: p1.id, direction: "Outgoing", party: "Coastal Builders Group", waiverType: "Conditional Progress", throughDate: d(-20), amount: 612000, status: "Needed", payAppNumber: 4, notes: "Required to release pay app 4" },
    { projectId: p1.id, direction: "Incoming", party: "Ferguson HVAC", waiverType: "Conditional Progress", throughDate: d(-20), amount: 264000, status: "Requested", payAppNumber: 4, notes: "" },
    { projectId: p1.id, direction: "Outgoing", party: "Coastal Builders Group", waiverType: "Unconditional Progress", throughDate: d(-50), amount: 370800, status: "Sent", payAppNumber: 3, notes: "" },
  ] as any);
  await db.createMany("closeout-items", [
    ["Documents", "O&M manuals submitted (bound + PDF)", true], ["Documents", "As-built drawings / redlines submitted", true], ["Testing", "Test, adjust & balance (TAB) report approved", true],
    ["Inspections", "Final mechanical inspection passed (permit closed)", true], ["Turnover", "Owner training completed (sign-in sheet)", false], ["Financial", "Final lien waivers from all subs & suppliers", false], ["Financial", "Retainage billed and collected", false],
  ].map(([category, item, done], n) => ({ projectId: p3.id, category, item, done, dueDate: done ? "" : d(14), notes: "", sort: n })) as any);

  // Schedule: GC activities (gray) with our activities linked to them
  const w = (off: number) => onWorkday(d(off));
  const act = (projectId: number, code: string, name: string, s0: number, days: number, o: Record<string, any> = {}) => {
    const start = w(s0), finish = addWorkdays(start, Math.max(0, days - 1));
    return { projectId, kind: "activity", data: { code, name, start, finish, crew: 0, pct: 0, src: "Own", preds: "", needs: "", notes: "", area: "", gcId: "", moved: 0, movedOn: "", baseStart: start, baseFinish: finish, ...o } };
  };
  const gc = (projectId: number, code: string, name: string, s0: number, days: number, o: Record<string, any> = {}) => act(projectId, code, name, s0, days, { src: "GC", gcId: code, ...o });
  await db.createMany("project-records", [
    gc(p1.id, "A2100", "Level 2 framing and top track", -20, 15, { pct: 100 }),
    gc(p1.id, "A2150", "Level 2 overhead MEP rough-in window", -10, 25, { moved: 3, movedOn: d(-2) }),
    gc(p1.id, "A2200", "Level 2 ceiling grid", 18, 10),
    gc(p1.id, "A3000", "Roof dry-in complete", 4, 1),
    act(p1.id, "M10", "L2 duct mains and hangers", -10, 12, { crew: 6, pct: 70, area: "Level 2", preds: "A2100" }),
    act(p1.id, "M20", "L2 VAV boxes and branch duct", 0, 10, { crew: 6, pct: 10, area: "Level 2", preds: "M10-2", needs: "25-101-PO-002, 23 31 00-01" }),
    act(p1.id, "M30", "RTU-3 curb and set", 6, 3, { crew: 4, area: "Roof", preds: "A3000", needs: "RFI-007" }),
    act(p1.id, "M40", "L2 duct insulation", 9, 8, { crew: 3, area: "Level 2", preds: "M20-3" }),
    act(p1.id, "M50", "BAS controls rough-in", 12, 10, { crew: 2, preds: "M20", needs: "23 09 00-01" }),
    gc(p2.id, "B1400", "Wing B ceilings close-in", 8, 10),
    act(p2.id, "M10", "Wing B rough-in and condensate", -6, 10, { crew: 4, pct: 60, area: "Wing B" }),
    act(p2.id, "M20", "Wing C rough-in", 4, 10, { crew: 4, area: "Wing C", preds: "M10" }),
    act(p2.id, "M30", "DOAS unit set", 11, 2, { crew: 5, area: "Roof", needs: "RFI-002, 25-102-PO-001" }),
    { projectId: p1.id, kind: "rental", data: { item: "19' scissor lift (2)", ven: "Sunbelt Rentals", no: "SB-448120", on: d(-40), off: d(-1), st: "On rent", pickup: "", rate: 950, per: "4 weeks", note: "Level 2 duct" } },
    { projectId: p1.id, kind: "rental", data: { item: "Boom lift 45'", ven: "United Rentals", no: "UR-77310", on: d(-12), off: d(9), st: "On rent", pickup: "", rate: 1850, per: "4 weeks", note: "RTU work" } },
  ] as any);
}

