import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { WorkerPool } from "../worker-pool";
import { createVulnerableApp, listen } from "./vulnerable-app";

const hits: string[] = [];
const app = createVulnerableApp(hits);
let origin: string;
let pool: WorkerPool;

before(async () => {
  origin = await listen(app);
  pool = new WorkerPool(2, 0);
});
beforeEach(() => { hits.length = 0; });
after(async () => {
  await pool.shutdown();
  app.close();
});

async function findings(path: string) {
  const [result] = await pool.scanPages([origin + path]);
  return result.vulnerabilities.map((vuln) => vuln.name).filter((name) => name !== "Server Header Disclosure");
}

test("finds reflected XSS in a form", async () => {
  assert.deepEqual(await findings("/search"), ["Reflected XSS"]);
});

test("finds reflected XSS in a URL parameter", async () => {
  assert.deepEqual(await findings("/search?q=mug"), ["Reflected XSS", "Reflected XSS"]);
});

test("finds SQL injection", async () => {
  assert.deepEqual(await findings("/product?id=1"), ["SQL Injection"]);
});

test("finds a sensitive form without a CSRF token", async () => {
  assert.deepEqual(await findings("/login"), ["Cross-Site Request Forgery (CSRF)"]);
});

test("reports nothing on a page that escapes input and has a token", async () => {
  assert.deepEqual(await findings("/safe?q=mug"), []);
});

test("never submits a form that points to another host", async () => {
  await findings("/offsite-form");
  assert.deepEqual(hits, ["GET /offsite-form"]);
});

test("leaves failed pages out of the results", async () => {
  const results = await pool.scanPages(["http://127.0.0.1:1/", `${origin}/login`]);
  assert.equal(results.length, 1);
});

test("replaces a crashed worker and keeps scanning", async () => {
  const [worker] = (pool as any).workers;
  const interrupted = pool.scanPages([`${origin}/search`]);
  await worker.terminate();
  assert.deepEqual(await interrupted, []);

  const results = await pool.scanPages(Array(4).fill(`${origin}/login`));
  assert.equal(results.length, 4);
});
