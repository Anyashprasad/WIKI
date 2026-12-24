// index.ts
import express from "express";
import cors from "cors";

// allowed-origins.ts
var ALLOWED_ORIGINS = [
  "https://www.wikiscan.dev",
  "https://wikiscan.dev",
  "https://wiki-client-i978dzgi8-23051977-8870s-projects.vercel.app",
  "http://localhost:5173"
];

// routes.ts
import { createServer } from "http";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";

// ../shared/index.ts
import { z } from "zod";
var insertScanSchema = z.object({
  url: z.string().trim().url().refine((url) => /^https?:\/\//i.test(url), "Only http(s) URLs can be scanned")
});

// remediation.ts
var REMEDIATION = {
  "SQL Injection": `1. Use parameterized queries for every statement that contains user input.
2. Do not build SQL with string concatenation, including ORDER BY and table names. Map those to an allowlist.
3. Connect with a database account that has only the permissions the application needs.
4. Return a generic error page and log the database error on the server.

// Vulnerable
db.query("SELECT * FROM users WHERE id = '" + req.query.id + "'");

// Fixed
db.query("SELECT * FROM users WHERE id = $1", [req.query.id]);`,
  XSS: `1. Encode output for the place it lands in: HTML body, attribute, URL or script.
2. Prefer a template engine or framework that escapes by default (React, Jinja2, Razor).
3. In the browser, write text with textContent. If you must insert HTML, sanitize it with DOMPurify first.
4. Add a Content-Security-Policy without 'unsafe-inline' as a second layer.

// Vulnerable
results.innerHTML = "Results for " + query;

// Fixed
results.textContent = "Results for " + query;`,
  CSRF: `1. Put an unpredictable, per-session token in every state-changing form and verify it on the server.
2. Set session cookies to SameSite=Lax or Strict, plus Secure and HttpOnly.
3. Check the Origin header on state-changing requests.
4. Never change state in a GET handler.

<!-- Fixed -->
<form method="POST" action="/account/email">
  <input type="hidden" name="csrf_token" value="{{ csrf_token }}">
  <input type="email" name="email">
</form>`,
  "Information Disclosure": `1. Remove or shorten headers that name the server software and version.
2. Show users a generic error page. Send stack traces and database errors to the server log only.
3. Turn off debug mode in production.

# nginx
server_tokens off;

# Apache
ServerTokens Prod
ServerSignature Off`
};
function remediationFor(category) {
  return Object.hasOwn(REMEDIATION, category) ? REMEDIATION[category] : "No specific advice is available for this category. The OWASP Cheat Sheet Series is a good starting point: https://cheatsheetseries.owasp.org";
}

// storage.ts
import { randomUUID } from "crypto";
var MemStorage = class {
  scans;
  constructor() {
    this.scans = /* @__PURE__ */ new Map();
  }
  async createScan(insertScan) {
    const id = randomUUID();
    const scan = {
      ...insertScan,
      id,
      status: "pending",
      vulnerabilities: [],
      pagesScanned: 0,
      crawlStats: {},
      createdAt: /* @__PURE__ */ new Date(),
      completedAt: null,
      formsFound: 0,
      endpointsTested: 0
    };
    this.scans.set(id, scan);
    return scan;
  }
  async getScan(id) {
    return this.scans.get(id);
  }
  async updateScan(id, updates) {
    const scan = this.scans.get(id);
    if (!scan) return void 0;
    const updatedScan = { ...scan, ...updates };
    this.scans.set(id, updatedScan);
    return updatedScan;
  }
  async getScans() {
    return Array.from(this.scans.values());
  }
};
var storage = new MemStorage();

// web-crawler.ts
import axios from "axios";
import * as cheerio from "cheerio";

// target-policy.js
import dns from "dns/promises";
import { BlockList } from "net";
var privateRanges = new BlockList();
for (const [net, prefix] of [
  ["0.0.0.0", 8],
  ["10.0.0.0", 8],
  ["100.64.0.0", 10],
  ["127.0.0.0", 8],
  ["169.254.0.0", 16],
  ["172.16.0.0", 12],
  ["192.0.0.0", 24],
  ["192.168.0.0", 16],
  ["198.18.0.0", 15],
  ["224.0.0.0", 3]
]) privateRanges.addSubnet(net, prefix, "ipv4");
for (const [net, prefix] of [
  ["::", 127],
  ["64:ff9b::", 96],
  ["fc00::", 7],
  ["fe80::", 10],
  ["ff00::", 8]
]) privateRanges.addSubnet(net, prefix, "ipv6");
function isInScope(hostname, target) {
  const root = target.replace(/^www\./, "");
  return hostname === root || hostname.endsWith(`.${root}`);
}
async function guardedLookup(hostname) {
  const addresses = await dns.lookup(hostname.replace(/^\[|\]$/g, ""), { all: true });
  const guarded = process.env.NODE_ENV === "production" && process.env.ALLOW_PRIVATE_TARGETS !== "true";
  if (guarded && addresses.some((a) => privateRanges.check(a.address, a.family === 6 ? "ipv6" : "ipv4"))) {
    throw new Error(`${hostname} resolves to a private or reserved address`);
  }
  return [addresses];
}
function requestOptions(target) {
  return {
    timeout: 1e4,
    maxContentLength: 5 * 1024 * 1024,
    headers: { "User-Agent": "WIKI-Security-Scanner/1.0" },
    lookup: guardedLookup,
    beforeRedirect: ({ hostname }) => {
      if (!isInScope(hostname, target)) throw new Error(`redirect to out-of-scope host ${hostname}`);
    }
  };
}

// web-crawler.ts
var UNSAFE_PATH = /log[-_]?out|sign[-_]?out|unsubscribe|delete|remove|destroy/i;
var STATIC_FILE = /\.(css|m?js|json|xml|txt|jpe?g|png|gif|webp|svg|ico|pdf|zip|gz|woff2?|mp[34])$/i;
var SmartWebCrawler = class {
  constructor(options) {
    this.options = options;
  }
  pages = [];
  seen = /* @__PURE__ */ new Set();
  target = "";
  /** Rejects when the start page itself cannot be fetched; broken inner links are skipped. */
  async crawl(startUrl) {
    const start = new URL(startUrl);
    start.hash = "";
    this.target = start.hostname;
    await guardedLookup(this.target);
    const { maxDepth, maxPages } = this.options;
    const queue = [{ url: start.href, depth: 0 }];
    this.seen.add(start.href);
    for (let requests = 0; queue.length && this.pages.length < maxPages && requests < maxPages * 3; requests++) {
      const { url, depth } = queue.shift();
      let page;
      try {
        page = await this.fetchPage(url, depth);
      } catch (error) {
        if (depth === 0) throw error;
        console.warn(`Skipping ${url}: ${error.message}`);
        continue;
      }
      if (this.pages.some((p) => p.url === page.url)) continue;
      this.pages.push(page);
      if (depth === maxDepth) continue;
      for (const link of page.links) {
        if (this.seen.has(link)) continue;
        this.seen.add(link);
        queue.push({ url: link, depth: depth + 1 });
      }
    }
    return this.pages;
  }
  async fetchPage(url, depth) {
    const response = await axios.get(url, requestOptions(this.target));
    const finalUrl = response.request?.res?.responseUrl ?? url;
    const $ = cheerio.load(typeof response.data === "string" ? response.data : "");
    return { url: finalUrl, depth, links: this.extractLinks($, finalUrl), formCount: $("form").length };
  }
  extractLinks($, baseUrl) {
    const links = /* @__PURE__ */ new Set();
    $("a[href]").each((_, element) => {
      const href = $(element).attr("href");
      if (!URL.canParse(href, baseUrl)) return;
      const link = new URL(href, baseUrl);
      link.hash = "";
      if (this.shouldCrawl(link)) links.add(link.href);
    });
    return [...links];
  }
  shouldCrawl(url) {
    return /^https?:$/.test(url.protocol) && isInScope(url.hostname, this.target) && !UNSAFE_PATH.test(url.pathname + url.search) && !STATIC_FILE.test(url.pathname);
  }
  getCrawlStats() {
    return {
      totalPages: this.pages.length,
      totalForms: this.pages.reduce((sum2, page) => sum2 + page.formCount, 0),
      totalLinks: this.pages.reduce((sum2, page) => sum2 + page.links.length, 0),
      visitedUrls: this.seen.size,
      maxDepthReached: Math.max(0, ...this.pages.map((page) => page.depth))
    };
  }
};

// worker-pool.ts
import { EventEmitter } from "events";
import path from "path";
import { fileURLToPath } from "url";
import { Worker } from "worker_threads";
var WORKER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "scan-worker.js");
var WorkerPool = class extends EventEmitter {
  /** `pageDelay` is the minimum time in ms between two page starts. */
  constructor(workerCount, pageDelay) {
    super();
    this.pageDelay = pageDelay;
    for (let i = 0; i < workerCount; i++) this.startWorker(i);
  }
  workers = [];
  queue = [];
  active = /* @__PURE__ */ new Map();
  lastStart = 0;
  isProcessing = false;
  isShuttingDown = false;
  startWorker(index) {
    const worker = new Worker(WORKER_PATH);
    this.workers[index] = worker;
    worker.on("message", ({ data, error }) => this.finish(index, data, error));
    worker.on("error", (error) => console.error(`Worker ${index} crashed:`, error));
    worker.on("exit", (code) => {
      if (!this.isShuttingDown) this.startWorker(index);
      this.finish(index, void 0, `worker exited with code ${code}`);
    });
  }
  finish(index, data, error) {
    const task = this.active.get(index);
    if (!task) return;
    this.active.delete(index);
    if (data) task.resolve(data);
    else task.reject(new Error(error));
    this.emit("page", data);
    void this.processQueue();
  }
  async processQueue() {
    if (this.isProcessing) return;
    this.isProcessing = true;
    while (this.queue.length > 0 && !this.isShuttingDown) {
      const free = this.workers.findIndex((_, index) => !this.active.has(index));
      if (free === -1) break;
      const wait = this.lastStart + this.pageDelay - Date.now();
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        continue;
      }
      const task = this.queue.shift();
      this.active.set(free, task);
      this.lastStart = Date.now();
      this.workers[free].postMessage(task.url);
    }
    this.isProcessing = false;
  }
  /** Scans every URL and returns the results of the pages that succeeded. */
  async scanPages(urls) {
    const pages = urls.map(
      (url) => new Promise((resolve, reject) => this.queue.push({ url, resolve, reject }))
    );
    void this.processQueue();
    const settled = await Promise.allSettled(pages);
    return settled.flatMap((page) => page.status === "fulfilled" ? [page.value] : []);
  }
  async shutdown() {
    this.isShuttingDown = true;
    await Promise.all(this.workers.map((worker) => worker.terminate()));
  }
};

// vulnerability-scanner.ts
var WORKER_COUNT = 5;
var PAGE_DELAY_MS = 2e3;
var SEVERITY_ORDER = ["Critical", "High", "Medium", "Low"];
var VulnerabilityScanner = class {
  constructor(url, scanId, wsServer) {
    this.url = url;
    this.scanId = scanId;
    this.wsServer = wsServer;
  }
  /** Rejects when nothing could be scanned, so an unreachable site never looks clean. */
  async scan() {
    const crawler = new SmartWebCrawler({ maxDepth: 2, maxPages: 15 });
    const pages = await crawler.crawl(this.url);
    this.wsServer?.updateCrawlingProgress(this.scanId, pages.length);
    const pool = new WorkerPool(WORKER_COUNT, PAGE_DELAY_MS);
    try {
      this.reportProgress(pool);
      const results = await pool.scanPages(pages.map((page) => page.url).sort());
      if (results.length === 0) throw new Error("none of the crawled pages could be scanned");
      return {
        vulnerabilities: dedupe(results.flatMap((result) => result.vulnerabilities)).sort(
          (a, b) => SEVERITY_ORDER.indexOf(a.severity) - SEVERITY_ORDER.indexOf(b.severity)
        ),
        formsFound: sum(results, "formsFound"),
        endpointsTested: sum(results, "endpointsTested"),
        pagesScanned: results.length,
        crawlStats: crawler.getCrawlStats()
      };
    } finally {
      await pool.shutdown();
    }
  }
  reportProgress(pool) {
    const done = [];
    let finished = 0;
    pool.on("page", (result) => {
      finished++;
      if (result) done.push(result);
      this.wsServer?.updateScanningProgress(
        this.scanId,
        finished,
        dedupe(done.flatMap((page) => page.vulnerabilities)).length,
        sum(done, "formsFound"),
        sum(done, "endpointsTested")
      );
    });
  }
};
function sum(results, key) {
  return results.reduce((total, result) => total + result[key], 0);
}
function dedupe(vulnerabilities) {
  const byKey = /* @__PURE__ */ new Map();
  for (const vuln of vulnerabilities) {
    const key = [vuln.name, vuln.location, vuln.description].join("|");
    if (!byKey.has(key)) byKey.set(key, vuln);
  }
  return [...byKey.values()];
}

// routes.ts
async function runScan(scan) {
  const wsServer = global.wsServer;
  try {
    await storage.updateScan(scan.id, { status: "scanning" });
    wsServer?.startScan(scan.id);
    const result = await new VulnerabilityScanner(scan.url, scan.id, wsServer).scan();
    await storage.updateScan(scan.id, { ...result, status: "completed", completedAt: /* @__PURE__ */ new Date() });
    wsServer?.completeScan(scan.id, result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Scan of ${scan.url} failed: ${message}`);
    await storage.updateScan(scan.id, { status: "failed", completedAt: /* @__PURE__ */ new Date() });
    wsServer?.errorScan(scan.id, message);
  }
}
async function registerRoutes(app2) {
  app2.post("/api/scans", async (req, res) => {
    try {
      const validatedData = insertScanSchema.parse(req.body);
      const scan = await storage.createScan(validatedData);
      void runScan(scan);
      res.json(scan);
    } catch (error) {
      res.status(400).json({ message: "Invalid scan data", error });
    }
  });
  app2.get("/api/scans/:id", async (req, res) => {
    const scan = await storage.getScan(req.params.id);
    if (!scan) {
      return res.status(404).json({ message: "Scan not found" });
    }
    res.json(scan);
  });
  app2.get("/api/scans", async (_req, res) => {
    const scans = await storage.getScans();
    res.json(scans);
  });
  app2.get("/api/scans/:id/export", async (req, res) => {
    const { id } = req.params;
    const { format } = req.query;
    try {
      const scan = await storage.getScan(id);
      if (!scan) {
        return res.status(404).json({ message: "Scan not found" });
      }
      if (format === "json") {
        res.setHeader("Content-Disposition", `attachment; filename="scan-${id}.json"`);
        res.setHeader("Content-Type", "application/json");
        return res.json(scan);
      }
      if (format === "pdf") {
        const doc = new PDFDocument({
          margin: 50,
          size: "A4"
        });
        res.setHeader("Content-Disposition", `attachment; filename="scan-${id}.pdf"`);
        res.setHeader("Content-Type", "application/pdf");
        doc.pipe(res);
        doc.fontSize(60).font("Helvetica-Bold").fillColor("#10b981").text("WIKI", { align: "center" });
        doc.moveDown(0.5);
        doc.fontSize(24).font("Helvetica").fillColor("#000000").text("Security Vulnerability Scan Report", { align: "center" });
        doc.moveDown(2);
        doc.moveDown(2);
        doc.fontSize(12).fillColor("#000000").text("Scan Information", { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(10).text(`Target URL: ${scan.url}`, { continued: false });
        doc.text(`Scan Date: ${new Date(scan.createdAt || Date.now()).toLocaleString()}`);
        doc.text(`Status: ${scan.status}`);
        doc.text(`Pages Scanned: ${scan.pagesScanned || 0}`);
        doc.moveDown(2);
        const vulnerabilities = scan.vulnerabilities;
        const severityCounts = {
          Critical: vulnerabilities.filter((v) => v.severity === "Critical").length,
          High: vulnerabilities.filter((v) => v.severity === "High").length,
          Medium: vulnerabilities.filter((v) => v.severity === "Medium").length,
          Low: vulnerabilities.filter((v) => v.severity === "Low").length
        };
        doc.fontSize(12).fillColor("#000000").text("Vulnerability Summary", { underline: true });
        doc.moveDown(0.5);
        doc.fontSize(10);
        doc.fillColor("#dc2626").text(`Critical: ${severityCounts.Critical}`);
        doc.fillColor("#ea580c").text(`High: ${severityCounts.High}`);
        doc.fillColor("#ca8a04").text(`Medium: ${severityCounts.Medium}`);
        doc.fillColor("#16a34a").text(`Low: ${severityCounts.Low}`);
        doc.moveDown(2);
        if (vulnerabilities.length > 0) {
          doc.fontSize(12).fillColor("#000000").text("Detected Vulnerabilities", { underline: true });
          doc.moveDown();
          vulnerabilities.forEach((vuln, index) => {
            if (doc.y > 700) {
              doc.addPage();
            }
            doc.fontSize(11).fillColor("#000000").text(`${index + 1}. ${vuln.name}`, { underline: true });
            doc.moveDown(0.3);
            const severityColor = vuln.severity === "Critical" ? "#dc2626" : vuln.severity === "High" ? "#ea580c" : vuln.severity === "Medium" ? "#ca8a04" : "#16a34a";
            doc.fontSize(9).fillColor(severityColor).text(`Severity: ${vuln.severity}`, { continued: true }).fillColor("#000000").text(`  |  Category: ${vuln.category || "Unknown"}`);
            doc.moveDown(0.3);
            doc.fontSize(9).fillColor("#666666").text(`Location: ${vuln.location}`);
            doc.moveDown(0.5);
            doc.fontSize(9).fillColor("#000000").text("Description:", { underline: true });
            doc.fontSize(9).fillColor("#333333").text(vuln.description, {
              width: 500,
              align: "left"
            });
            doc.moveDown(0.5);
            doc.fontSize(9).fillColor("#000000").text("Impact:", { underline: true });
            doc.fontSize(9).fillColor("#333333").text(vuln.impact, {
              width: 500,
              align: "left"
            });
            doc.moveDown(1.5);
          });
        } else {
          doc.fontSize(10).fillColor("#16a34a").text("No vulnerabilities detected. This does not prove the target is secure.");
        }
        doc.page.margins.bottom = 0;
        doc.fontSize(8).fillColor("#999999").text(
          `Report generated on ${(/* @__PURE__ */ new Date()).toLocaleString()}`,
          50,
          doc.page.height - 50,
          { align: "center" }
        );
        doc.end();
        return;
      }
      if (format === "excel") {
        const workbook = new ExcelJS.Workbook();
        workbook.creator = "WIKI Security Scanner";
        const worksheet = workbook.addWorksheet("Vulnerabilities");
        worksheet.columns = [
          { header: "ID", key: "id", width: 30 },
          { header: "Name", key: "name", width: 30 },
          { header: "Severity", key: "severity", width: 15 },
          { header: "Location", key: "location", width: 30 },
          { header: "Description", key: "description", width: 50 },
          { header: "Impact", key: "impact", width: 40 }
        ];
        const vulnerabilities = scan.vulnerabilities;
        vulnerabilities.forEach((vuln) => {
          worksheet.addRow(vuln);
        });
        res.setHeader("Content-Type", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
        res.setHeader("Content-Disposition", `attachment; filename="scan-${id}.xlsx"`);
        await workbook.xlsx.write(res);
        res.end();
        return;
      }
      res.status(400).json({ message: "Unsupported export format" });
    } catch (error) {
      console.error("Export error:", error);
      res.status(500).json({ message: "Export failed" });
    }
  });
  app2.post("/api/vulnerabilities/:id/fix", (req, res) => {
    const { vulnerability } = req.body;
    if (!vulnerability) {
      return res.status(400).json({ message: "Vulnerability data required" });
    }
    res.json({ fix: remediationFor(vulnerability.category) });
  });
  const httpServer = createServer(app2);
  return httpServer;
}

// websocket-server.ts
import { Server as SocketIOServer } from "socket.io";
var WebSocketServer = class {
  io;
  scanProgress = /* @__PURE__ */ new Map();
  constructor(server) {
    this.io = new SocketIOServer(server, {
      cors: {
        origin: ALLOWED_ORIGINS,
        methods: ["GET", "POST"],
        credentials: true
      }
    });
    this.setupEventHandlers();
  }
  setupEventHandlers() {
    this.io.on("connection", (socket) => {
      console.log(`Client connected: ${socket.id}`);
      socket.on("join-scan", (scanId) => {
        socket.join(`scan-${scanId}`);
        console.log(`Client ${socket.id} joined scan room: ${scanId}`);
        const progress = this.scanProgress.get(scanId);
        if (progress) {
          socket.emit("scan-progress", progress);
        }
      });
      socket.on("leave-scan", (scanId) => {
        socket.leave(`scan-${scanId}`);
        console.log(`Client ${socket.id} left scan room: ${scanId}`);
      });
      socket.on("disconnect", () => {
        console.log(`Client disconnected: ${socket.id}`);
      });
    });
  }
  startScan(scanId) {
    const initialProgress = {
      scanId,
      status: "crawling",
      progress: 0,
      pagesScanned: 0,
      totalPages: 0,
      vulnerabilitiesFound: 0,
      formsFound: 0,
      endpointsTested: 0,
      estimatedTimeRemaining: 0,
      startTime: Date.now(),
      currentStage: "Crawling website..."
    };
    this.scanProgress.set(scanId, initialProgress);
    this.broadcastProgress(scanId, initialProgress);
  }
  updateCrawlingProgress(scanId, pagesFound) {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;
    progress.pagesScanned = pagesFound;
    progress.totalPages = Math.max(progress.totalPages, pagesFound);
    progress.progress = Math.round(pagesFound / Math.max(progress.totalPages, 1) * 30);
    progress.currentStage = `Found ${pagesFound} pages to scan...`;
    progress.estimatedTimeRemaining = this.calculateEstimatedTime(progress.progress, progress.startTime);
    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);
  }
  updateScanningProgress(scanId, pagesScanned, vulnerabilitiesFound, formsFound, endpointsTested) {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;
    progress.pagesScanned = pagesScanned;
    progress.vulnerabilitiesFound = vulnerabilitiesFound;
    progress.formsFound = formsFound;
    progress.endpointsTested = endpointsTested;
    const scanningProgress = pagesScanned / Math.max(progress.totalPages, 1) * 70;
    progress.progress = Math.round(30 + scanningProgress);
    progress.currentStage = `Scanning page ${pagesScanned} of ${progress.totalPages}...`;
    progress.estimatedTimeRemaining = this.calculateEstimatedTime(progress.progress, progress.startTime);
    progress.status = "scanning";
    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);
  }
  completeScan(scanId, result) {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;
    progress.pagesScanned = result.pagesScanned;
    progress.vulnerabilitiesFound = result.vulnerabilities.length;
    progress.formsFound = result.formsFound;
    progress.endpointsTested = result.endpointsTested;
    progress.vulnerabilities = result.vulnerabilities;
    progress.progress = 100;
    progress.estimatedTimeRemaining = 0;
    progress.status = "completed";
    progress.currentStage = "Scan completed!";
    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);
  }
  errorScan(scanId, error) {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;
    progress.status = "error";
    progress.currentStage = `Error: ${error}`;
    progress.estimatedTimeRemaining = 0;
    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);
    this.io.to(`scan-${scanId}`).emit("scan-error", {
      message: error,
      scanId
    });
  }
  calculateEstimatedTime(currentProgress, startTime) {
    if (currentProgress <= 0) return 0;
    const elapsed = Date.now() - startTime;
    const progressPerMs = currentProgress / elapsed;
    const remainingProgress = 100 - currentProgress;
    return Math.round(remainingProgress / progressPerMs / 1e3);
  }
  broadcastProgress(scanId, progress) {
    this.io.to(`scan-${scanId}`).emit("scan-progress", progress);
  }
};

// index.ts
import path2 from "path";
import { fileURLToPath as fileURLToPath2 } from "url";
var __dirname = path2.dirname(fileURLToPath2(import.meta.url));
var app = express();
app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));
(async () => {
  const server = await registerRoutes(app);
  const wsServer = new WebSocketServer(server);
  global.wsServer = wsServer;
  app.use((err, _req, res, _next) => {
    const status = err.status || err.statusCode || 500;
    res.status(status).json({ message: err.message || "Internal Server Error" });
  });
  if (process.env.NODE_ENV === "production") {
    const distPath = path2.resolve(__dirname, "../../client/dist");
    app.use(express.static(distPath, { maxAge: "1h", index: false }));
    app.get("*", (_req, res) => {
      res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
      res.setHeader("Pragma", "no-cache");
      res.setHeader("Expires", "0");
      res.sendFile(path2.join(distPath, "index.html"));
    });
  }
  const port = Number(process.env.PORT || 5e3);
  server.listen({ port, host: "0.0.0.0" }, () => {
    console.log(`Server running on port ${port}`);
  });
})();
