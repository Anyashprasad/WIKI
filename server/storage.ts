import type { Scan, InsertScan } from "../shared";
import { randomUUID } from "crypto";

export interface IStorage {
  createScan(scan: InsertScan): Promise<Scan>;
  getScan(id: string): Promise<Scan | undefined>;
  updateScan(id: string, updates: Partial<Scan>): Promise<Scan | undefined>;
  getScans(): Promise<Scan[]>;
}

// shortcut: scans live in memory and are lost on restart; implement IStorage on a database to keep them
export class MemStorage implements IStorage {
  private scans: Map<string, Scan>;

  constructor() {
    this.scans = new Map();
  }

  async createScan(insertScan: InsertScan): Promise<Scan> {
    const id = randomUUID();
    const scan: Scan = {
      ...insertScan,
      id,
      status: "pending",
      vulnerabilities: [],
      pagesScanned: 0,
      crawlStats: {},
      createdAt: new Date(),
      completedAt: null,
      formsFound: 0,
      endpointsTested: 0,
    };
    this.scans.set(id, scan);
    return scan;
  }

  async getScan(id: string): Promise<Scan | undefined> {
    return this.scans.get(id);
  }

  async updateScan(id: string, updates: Partial<Scan>): Promise<Scan | undefined> {
    const scan = this.scans.get(id);
    if (!scan) return undefined;

    const updatedScan = { ...scan, ...updates };
    this.scans.set(id, updatedScan);
    return updatedScan;
  }

  async getScans(): Promise<Scan[]> {
    return Array.from(this.scans.values());
  }
}

export const storage = new MemStorage();
