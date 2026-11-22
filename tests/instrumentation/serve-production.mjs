import express from "express";
import { readdirSync } from "node:fs";
const root = "/tmp/pulse-production-verification";
const probe = readdirSync(`${root}/assets`).find(name => /^probe-.*\.js$/.test(name));
if (!probe) throw new Error("Build production verification assets first");
const app = express();
app.get("/verification-entry", (_req, res) => res.json({ path: `/assets/${probe}` }));
app.use("/api", (_req, res) => res.status(503).json({ message: "Test fixture required" }));
app.use(express.static(root));
app.get("*", (req, res) => {
  if (req.path.startsWith("/src/") || req.path.startsWith("/@")) return res.sendStatus(404);
  res.sendFile(`${root}/index.html`);
});
app.listen(4173, "127.0.0.1");
