import logo from "@/assets/logo.png";

export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!)).replace(/\n/g, "<br>");

/** Open a branded print window (Save as PDF from the print dialog). */
export function printDoc(title: string, subtitle: string, body: string) {
  const w = window.open("", "_blank"); if (!w) return;
  const src = new URL(logo, window.location.href).href;
  w.document.write(`<html><head><title>${esc(title)}</title><style>
  body{font:14px system-ui,sans-serif;margin:40px;color:#111}
  .hd{display:flex;justify-content:space-between;align-items:flex-end;border-bottom:3px solid #1d4ed8;padding-bottom:12px;margin-bottom:20px}
  .hd img{height:64px}.hd .r{text-align:right}h1{font-size:20px;margin:0}
  h2{font-size:13px;text-transform:uppercase;color:#555;margin:20px 0 4px}
  table{border-collapse:collapse}td,th{padding:4px 16px 4px 0;text-align:left;vertical-align:top}
  table.grid{width:100%}table.grid th,table.grid td{border-bottom:1px solid #ddd;padding:6px 8px}
  .num{text-align:right;font-variant-numeric:tabular-nums}.ft{margin-top:40px;font-size:11px;color:#666;border-top:1px solid #ddd;padding-top:8px}
  @media print{body{margin:0.5in}}</style></head><body>
  <div class="hd"><img src="${src}" alt="Don Mechanical"><div class="r"><h1>${esc(title)}</h1><div>${esc(subtitle)}</div></div></div>
  ${body}
  <div class="ft">Don Mechanical</div>
  <script>var i=document.images[0];function go(){setTimeout(function(){print()},100)}if(i.complete)go();else{i.onload=go;i.onerror=go}</script></body></html>`);
  w.document.close();
}
