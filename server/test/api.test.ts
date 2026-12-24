import assert from "node:assert/strict";
import type { Server } from "node:http";
import { after, before, test } from "node:test";
import ExcelJS from "exceljs";
import express from "express";
import type { Scan } from "../../shared";
import { registerRoutes } from "../routes";
import { createVulnerableApp, listen } from "./vulnerable-app";

const target = createVulnerableApp();
let targetOrigin: string;
let server: Server;
let api: string;

before(async () => {
  targetOrigin = await listen(target);
  const app = express();
  app.use(express.json());
  server = await registerRoutes(app);
  api = `${await listen(server)}/api`;
});
after(() => {
  server.close();
  target.close();
});

const post = (path: string, body: unknown) =>
  fetch(api + path, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });

async function scanToEnd(url: string): Promise<Scan> {
  let scan: Scan = await (await post("/scans", { url })).json();
  while (scan.status === "pending" || scan.status === "scanning") {
    await new Promise((resolve) => setTimeout(resolve, 50));
    scan = await (await fetch(`${api}/scans/${scan.id}`)).json();
  }
  return scan;
}

test("rejects anything that is not an http(s) URL", async () => {
  for (const url of [undefined, "", "not a url", "file:///etc/passwd", "javascript:alert(1)"]) {
    assert.equal((await post("/scans", { url })).status, 400, String(url));
  }
});

test("runs a scan and exports it as JSON, PDF and Excel", async () => {
  const scan = await scanToEnd(`${targetOrigin}/search`);
  assert.equal(scan.status, "completed");
  assert.equal(scan.pagesScanned, 1);
  assert.equal(scan.formsFound, 1);
  assert.ok(scan.endpointsTested > 0);
  assert.deepEqual(scan.vulnerabilities.map((vuln) => vuln.severity), ["High", "Low"]);

  const download = (format: string) => fetch(`${api}/scans/${scan.id}/export?format=${format}`);
  assert.deepEqual(await (await download("json")).json(), scan);

  const pdf = Buffer.from(await (await download("pdf")).arrayBuffer()).toString("latin1");
  assert.ok(pdf.startsWith("%PDF"));
  assert.equal(pdf.match(/\/Type \/Page\b/g)?.length, 1, "the footer must not spill onto a second page");

  const workbook = new ExcelJS.Workbook();
  await workbook.xlsx.load(await (await download("excel")).arrayBuffer());
  assert.equal(workbook.worksheets[0].rowCount, 3);

  assert.equal((await download("docx")).status, 400);
});

test("marks an unreachable target as failed, not as clean", async () => {
  const scan = await scanToEnd("http://127.0.0.1:1/");
  assert.equal(scan.status, "failed");
  assert.deepEqual(scan.vulnerabilities, []);
});

test("returns 404 for an unknown scan", async () => {
  assert.equal((await fetch(`${api}/scans/nope`)).status, 404);
  assert.equal((await fetch(`${api}/scans/nope/export?format=json`)).status, 404);
});

test("gives advice that matches the category", async () => {
  const advice = async (category: string) =>
    (await (await post("/vulnerabilities/1/fix", { vulnerability: { category } })).json()).fix;
  assert.match(await advice("SQL Injection"), /parameterized queries/);
  assert.match(await advice("CSRF"), /csrf_token/);
  assert.match(await advice("constructor"), /OWASP/);
  assert.equal((await post("/vulnerabilities/1/fix", {})).status, 400);
});
