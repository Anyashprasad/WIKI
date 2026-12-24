import { z } from "zod";

export interface Vulnerability {
  id: string;
  name: string;
  severity: "Critical" | "High" | "Medium" | "Low";
  description: string;
  location: string;
  impact: string;
  category: "SQL Injection" | "XSS" | "CSRF" | "Information Disclosure";
}

export interface Scan {
  id: string;
  url: string;
  status: "pending" | "scanning" | "completed" | "failed";
  vulnerabilities: Vulnerability[];
  pagesScanned: number;
  formsFound: number;
  endpointsTested: number;
  crawlStats: object;
  createdAt: Date;
  completedAt: Date | null;
}

export const insertScanSchema = z.object({
  url: z
    .string()
    .trim()
    .url()
    .refine((url) => /^https?:\/\//i.test(url), "Only http(s) URLs can be scanned"),
});

export type InsertScan = z.infer<typeof insertScanSchema>;
