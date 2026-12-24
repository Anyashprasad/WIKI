import axios from "axios";
import * as cheerio from "cheerio";
import { guardedLookup, isInScope, requestOptions } from "./target-policy.js";

export interface CrawledPage {
  url: string;
  depth: number;
  links: string[];
  formCount: number;
}

// Following these could log the scanner out or change data on the target.
const UNSAFE_PATH = /log[-_]?out|sign[-_]?out|unsubscribe|delete|remove|destroy/i;
const STATIC_FILE = /\.(css|m?js|json|xml|txt|jpe?g|png|gif|webp|svg|ico|pdf|zip|gz|woff2?|mp[34])$/i;

/** Breadth-first crawler that never leaves the target host and its subdomains. */
export class SmartWebCrawler {
  private pages: CrawledPage[] = [];
  private seen = new Set<string>();
  private target = "";

  constructor(private options: { maxDepth: number; maxPages: number }) {}

  /** Rejects when the start page itself cannot be fetched; broken inner links are skipped. */
  async crawl(startUrl: string): Promise<CrawledPage[]> {
    const start = new URL(startUrl);
    start.hash = "";
    this.target = start.hostname;
    await guardedLookup(this.target); // sockets skip DNS for literal IPs, so check up front

    const { maxDepth, maxPages } = this.options;
    const queue = [{ url: start.href, depth: 0 }];
    this.seen.add(start.href);

    // The request budget stops a site full of dead links from stalling the crawl.
    for (let requests = 0; queue.length && this.pages.length < maxPages && requests < maxPages * 3; requests++) {
      const { url, depth } = queue.shift()!;
      let page: CrawledPage;
      try {
        page = await this.fetchPage(url, depth);
      } catch (error: any) {
        if (depth === 0) throw error;
        console.warn(`Skipping ${url}: ${error.message}`);
        continue;
      }

      if (this.pages.some((p) => p.url === page.url)) continue; // redirected to a known page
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

  private async fetchPage(url: string, depth: number): Promise<CrawledPage> {
    const response = await axios.get(url, requestOptions(this.target));
    const finalUrl: string = response.request?.res?.responseUrl ?? url;
    const $ = cheerio.load(typeof response.data === "string" ? response.data : "");
    return { url: finalUrl, depth, links: this.extractLinks($, finalUrl), formCount: $("form").length };
  }

  private extractLinks($: cheerio.CheerioAPI, baseUrl: string): string[] {
    const links = new Set<string>();
    $("a[href]").each((_, element) => {
      const href = $(element).attr("href")!;
      if (!URL.canParse(href, baseUrl)) return;
      const link = new URL(href, baseUrl);
      link.hash = "";
      if (this.shouldCrawl(link)) links.add(link.href);
    });
    return [...links];
  }

  private shouldCrawl(url: URL): boolean {
    return (
      /^https?:$/.test(url.protocol) &&
      isInScope(url.hostname, this.target) &&
      !UNSAFE_PATH.test(url.pathname + url.search) &&
      !STATIC_FILE.test(url.pathname)
    );
  }

  getCrawlStats() {
    return {
      totalPages: this.pages.length,
      totalForms: this.pages.reduce((sum, page) => sum + page.formCount, 0),
      totalLinks: this.pages.reduce((sum, page) => sum + page.links.length, 0),
      visitedUrls: this.seen.size,
      maxDepthReached: Math.max(0, ...this.pages.map((page) => page.depth)),
    };
  }
}
