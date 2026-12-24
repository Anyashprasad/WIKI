import assert from "node:assert/strict";
import { after, before, beforeEach, test } from "node:test";
import { SmartWebCrawler } from "../web-crawler";
import { createVulnerableApp, listen } from "./vulnerable-app";

const hits: string[] = [];
const app = createVulnerableApp(hits);
let origin: string;

before(async () => { origin = await listen(app); });
beforeEach(() => { hits.length = 0; });
after(() => app.close());

const crawl = (path: string, options = { maxDepth: 2, maxPages: 15 }) =>
  new SmartWebCrawler(options).crawl(origin + path);

test("visits each in-scope page once and skips assets, unsafe links and other hosts", async () => {
  const pages = await crawl("/#intro");
  assert.deepEqual(pages.map((page) => page.url.slice(origin.length)), ["/", "/search", "/product?id=1", "/login", "/safe"]);
  assert.equal(hits.length, 5);
});

test("respects the page and depth limits", async () => {
  assert.equal((await crawl("/", { maxDepth: 2, maxPages: 3 })).length, 3);
  assert.equal((await crawl("/", { maxDepth: 0, maxPages: 15 })).length, 1);
});

test("rejects when the start page is missing", async () => {
  await assert.rejects(crawl("/missing"), /404/);
});

test("does not follow a redirect to another host", async () => {
  await assert.rejects(crawl("/redirect-offsite"), /out-of-scope/);
  assert.deepEqual(hits, ["GET /redirect-offsite"]);
});
