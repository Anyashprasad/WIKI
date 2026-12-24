import type { Express } from "express";
import { createServer, type Server } from "http";
import ExcelJS from "exceljs";
import PDFDocument from "pdfkit";
import { insertScanSchema, type Scan } from "../shared";
import { remediationFor } from "./remediation";
import { storage } from "./storage";
import { VulnerabilityScanner } from "./vulnerability-scanner";
import type { WebSocketServer } from "./websocket-server";

/** Runs a scan in the background; the outcome lands in storage and on the scan's socket room. */
async function runScan(scan: Scan) {
  const wsServer = (global as any).wsServer as WebSocketServer | undefined;
  try {
    await storage.updateScan(scan.id, { status: "scanning" });
    wsServer?.startScan(scan.id);

    const result = await new VulnerabilityScanner(scan.url, scan.id, wsServer).scan();

    await storage.updateScan(scan.id, { ...result, status: "completed", completedAt: new Date() });
    wsServer?.completeScan(scan.id, result);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    console.error(`Scan of ${scan.url} failed: ${message}`);
    await storage.updateScan(scan.id, { status: "failed", completedAt: new Date() });
    wsServer?.errorScan(scan.id, message);
  }
}

/**
 * Registers all API routes for the application.
 * Handles scan creation, retrieval, export, and remediation advice.
 * 
 * @param app - The Express application instance.
 * @returns A promise that resolves to the HTTP server instance.
 */
export async function registerRoutes(app: Express): Promise<Server> {
  // Create a new scan
  app.post("/api/scans", async (req, res) => {
    try {
      const validatedData = insertScanSchema.parse(req.body);
      const scan = await storage.createScan(validatedData);

      void runScan(scan);
      res.json(scan);
    } catch (error) {
      res.status(400).json({ message: "Invalid scan data", error });
    }
  });

  // Get scan by ID
  app.get("/api/scans/:id", async (req, res) => {
    const scan = await storage.getScan(req.params.id);
    if (!scan) {
      return res.status(404).json({ message: "Scan not found" });
    }
    res.json(scan);
  });

  // Get all scans
  app.get("/api/scans", async (_req, res) => {
    const scans = await storage.getScans();
    res.json(scans);
  });

  // Export scan results
  app.get("/api/scans/:id/export", async (req, res) => {
    const { id } = req.params;
    const { format } = req.query;

    try {
      const scan = await storage.getScan(id);
      if (!scan) {
        return res.status(404).json({ message: "Scan not found" });
      }

      if (format === "json") {
        res.setHeader('Content-Disposition', `attachment; filename="scan-${id}.json"`);
        res.setHeader('Content-Type', 'application/json');
        return res.json(scan);
      }

      if (format === "pdf") {
        const doc = new PDFDocument({
          margin: 50,
          size: 'A4'
        });

        res.setHeader('Content-Disposition', `attachment; filename="scan-${id}.pdf"`);
        res.setHeader('Content-Type', 'application/pdf');

        doc.pipe(res);

        doc.fontSize(60)
          .font('Helvetica-Bold')
          .fillColor('#10b981') // Green color for the logo
          .text('WIKI', { align: 'center' });

        doc.moveDown(0.5);

        doc.fontSize(24)
          .font('Helvetica')
          .fillColor('#000000') // Black color for the title
          .text('Security Vulnerability Scan Report', { align: 'center' });

        doc.moveDown(2);

        doc.moveDown(2);

        // Scan Information
        doc.fontSize(12)
          .fillColor('#000000')
          .text('Scan Information', { underline: true });
        doc.moveDown(0.5);

        doc.fontSize(10)
          .text(`Target URL: ${scan.url}`, { continued: false });
        doc.text(`Scan Date: ${new Date(scan.createdAt || Date.now()).toLocaleString()}`);
        doc.text(`Status: ${scan.status}`);
        doc.text(`Pages Scanned: ${scan.pagesScanned || 0}`);

        doc.moveDown(2);

        // Summary
        const vulnerabilities = scan.vulnerabilities;
        const severityCounts = {
          Critical: vulnerabilities.filter((v) => v.severity === 'Critical').length,
          High: vulnerabilities.filter((v) => v.severity === 'High').length,
          Medium: vulnerabilities.filter((v) => v.severity === 'Medium').length,
          Low: vulnerabilities.filter((v) => v.severity === 'Low').length
        };

        doc.fontSize(12)
          .fillColor('#000000')
          .text('Vulnerability Summary', { underline: true });
        doc.moveDown(0.5);

        doc.fontSize(10);
        doc.fillColor('#dc2626').text(`Critical: ${severityCounts.Critical}`);
        doc.fillColor('#ea580c').text(`High: ${severityCounts.High}`);
        doc.fillColor('#ca8a04').text(`Medium: ${severityCounts.Medium}`);
        doc.fillColor('#16a34a').text(`Low: ${severityCounts.Low}`);

        doc.moveDown(2);

        // Vulnerabilities Detail
        if (vulnerabilities.length > 0) {
          doc.fontSize(12)
            .fillColor('#000000')
            .text('Detected Vulnerabilities', { underline: true });
          doc.moveDown();

          vulnerabilities.forEach((vuln, index) => {
            // Check if we need a new page
            if (doc.y > 700) {
              doc.addPage();
            }

            // Vulnerability number and name
            doc.fontSize(11)
              .fillColor('#000000')
              .text(`${index + 1}. ${vuln.name}`, { underline: true });

            doc.moveDown(0.3);

            // Severity with color
            const severityColor = vuln.severity === 'Critical' ? '#dc2626' :
              vuln.severity === 'High' ? '#ea580c' :
                vuln.severity === 'Medium' ? '#ca8a04' : '#16a34a';

            doc.fontSize(9)
              .fillColor(severityColor)
              .text(`Severity: ${vuln.severity}`, { continued: true })
              .fillColor('#000000')
              .text(`  |  Category: ${vuln.category || 'Unknown'}`);

            doc.moveDown(0.3);

            // Location
            doc.fontSize(9)
              .fillColor('#666666')
              .text(`Location: ${vuln.location}`);

            doc.moveDown(0.5);

            // Description
            doc.fontSize(9)
              .fillColor('#000000')
              .text('Description:', { underline: true });
            doc.fontSize(9)
              .fillColor('#333333')
              .text(vuln.description, {
                width: 500,
                align: 'left'
              });

            doc.moveDown(0.5);

            // Impact
            doc.fontSize(9)
              .fillColor('#000000')
              .text('Impact:', { underline: true });
            doc.fontSize(9)
              .fillColor('#333333')
              .text(vuln.impact, {
                width: 500,
                align: 'left'
              });

            doc.moveDown(1.5);
          });
        } else {
          doc.fontSize(10)
            .fillColor('#16a34a')
            .text('No vulnerabilities detected. This does not prove the target is secure.');
        }

        // Footer: sits inside the bottom margin, which would otherwise start a new page
        doc.page.margins.bottom = 0;
        doc.fontSize(8)
          .fillColor('#999999')
          .text(
            `Report generated on ${new Date().toLocaleString()}`,
            50,
            doc.page.height - 50,
            { align: 'center' }
          );

        doc.end();
        return;
      }

      if (format === "excel") {
        // Excel export implementation
        const workbook = new ExcelJS.Workbook();
        workbook.creator = 'WIKI Security Scanner';

        const worksheet = workbook.addWorksheet('Vulnerabilities');
        worksheet.columns = [
          { header: 'ID', key: 'id', width: 30 },
          { header: 'Name', key: 'name', width: 30 },
          { header: 'Severity', key: 'severity', width: 15 },
          { header: 'Location', key: 'location', width: 30 },
          { header: 'Description', key: 'description', width: 50 },
          { header: 'Impact', key: 'impact', width: 40 }
        ];

        const vulnerabilities = scan.vulnerabilities;
        vulnerabilities.forEach((vuln) => {
          worksheet.addRow(vuln);
        });

        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', `attachment; filename="scan-${id}.xlsx"`);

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

  // Remediation advice for a finding
  app.post("/api/vulnerabilities/:id/fix", (req, res) => {
    const { vulnerability } = req.body;
    if (!vulnerability) {
      return res.status(400).json({ message: "Vulnerability data required" });
    }
    res.json({ fix: remediationFor(vulnerability.category) });
  });

  const httpServer = createServer(app);
  return httpServer;
}
