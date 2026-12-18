import type { Express } from "express";
import type { Server } from "node:http";
import { storage, tables, triage, type TableKey } from "./storage";
import { ensureSeed, seedLaborUnits, seedSample } from "./seed";
import type { Project } from "@shared/schema";

export async function registerRoutes(httpServer: Server, app: Express): Promise<Server> {
  ensureSeed();

  app.post("/api/reset", (req, res) => {
    const mode = req.body?.mode === "sample" ? "sample" : "blank";
    storage.wipe();
    seedLaborUnits();
    if (mode === "sample") seedSample();
    res.json({ ok: true, mode });
  });

  app.post("/api/emails/ingest", (req, res) => {
    const { fromName, fromEmail = "", subject, body = "" } = req.body ?? {};
    if (!fromName || !subject) return res.status(400).json({ message: "fromName and subject are required" });
    const projects = storage.list("projects") as Project[];
    const row = storage.create("emails", { fromName, fromEmail, subject, body, receivedAt: new Date().toISOString(), status: "New", ...triage({ subject, body }, projects) });
    res.json(row);
  });

  for (const key of Object.keys(tables) as TableKey[]) {
    const schema = tables[key].insert as any;
    app.get(`/api/${key}`, (_req, res) => res.json(storage.list(key)));
    app.post(`/api/${key}`, (req, res) => {
      const parsed = schema.safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", issues: parsed.error.issues });
      res.json(storage.create(key, parsed.data));
    });
    app.patch(`/api/${key}/:id`, (req, res) => {
      const parsed = schema.partial().safeParse(req.body);
      if (!parsed.success) return res.status(400).json({ message: "Invalid data", issues: parsed.error.issues });
      const row = storage.update(key, Number(req.params.id), parsed.data);
      if (!row) return res.status(404).json({ message: "Not found" });
      res.json(row);
    });
    app.delete(`/api/${key}/:id`, (req, res) => {
      storage.remove(key, Number(req.params.id));
      res.json({ ok: true });
    });
  }
  return httpServer;
}
