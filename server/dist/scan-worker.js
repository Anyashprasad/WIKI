// scan-worker.js
import { randomUUID } from "crypto";
import { parentPort } from "worker_threads";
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

// scan-worker.js
var XSS_PAYLOADS = [
  '<script>alert("XSS")</script>',
  '<img src=x onerror=alert("XSS")>',
  '<svg onload=alert("XSS")>',
  `<iframe src="javascript:alert('XSS')"></iframe>`
];
var SQL_PAYLOADS = ["'", '"', "')", "\\"];
var SQL_ERROR = new RegExp([
  "mysql_fetch_array",
  "mysql_error",
  "Warning: mysqli?_",
  "valid MySQL result",
  "MySqlClient",
  "error in your SQL syntax",
  "PostgreSQL query failed",
  "syntax error at or near",
  "unterminated quoted string",
  'near "[^"]*": syntax error',
  'unrecognized token: "',
  "SQLITE_ERROR",
  "Microsoft OLE DB Provider",
  "Incorrect syntax near",
  "Unclosed quotation mark",
  "\\bORA-\\d{5}\\b"
].join("|"), "i");
function finding(name, severity, category, description, location, impact) {
  return { id: randomUUID(), name, severity, category, description, location, impact };
}
async function scanPage(pageUrl) {
  const { hostname } = new URL(pageUrl);
  const vulnerabilities = [];
  let endpointsTested = 0;
  const request = (config) => axios({ ...requestOptions(hostname), validateStatus: () => true, ...config });
  const response = await request({ url: pageUrl });
  if (response.status >= 500) throw new Error(`HTTP ${response.status}`);
  const html = typeof response.data === "string" ? response.data : "";
  const pageHasSqlError = SQL_ERROR.test(html);
  async function probe(payloads, send, isHit) {
    for (const payload of payloads) {
      endpointsTested++;
      const body = await send(payload).then((res) => res.data, () => null);
      if (typeof body === "string" && isHit(body, payload)) return true;
    }
    return false;
  }
  async function testField(field, location, send) {
    if (await probe(XSS_PAYLOADS, send, (body, payload) => body.includes(payload))) {
      vulnerabilities.push(finding(
        "Reflected XSS",
        "High",
        "XSS",
        `${field} is reflected into the page without HTML encoding.`,
        location,
        "An attacker can run scripts in a victim's browser, for example to steal their session."
      ));
    }
    if (!pageHasSqlError && await probe(SQL_PAYLOADS, send, (body) => SQL_ERROR.test(body))) {
      vulnerabilities.push(finding(
        "SQL Injection",
        "Critical",
        "SQL Injection",
        `${field} triggers a database error when it contains SQL metacharacters.`,
        location,
        "An attacker may be able to read, change or delete data in the database."
      ));
    }
  }
  const $ = cheerio.load(html);
  const forms = $("form").toArray();
  for (const element of forms) {
    const form = $(element);
    const action = form.attr("action") || pageUrl;
    if (!URL.canParse(action, pageUrl)) continue;
    const target = new URL(action, pageUrl);
    const method = (form.attr("method") || "GET").toUpperCase();
    const location = `${method} ${target.href}`;
    const sensitive = form.find('input[type="password" i], input[name*="password" i], input[name*="email" i]');
    const token = form.find('input[type="hidden" i][name*="csrf" i], input[type="hidden" i][name*="token" i]');
    if (method === "POST" && sensitive.length > 0 && token.length === 0) {
      vulnerabilities.push(finding(
        "Cross-Site Request Forgery (CSRF)",
        "Medium",
        "CSRF",
        "A form with sensitive fields has no anti-CSRF token.",
        location,
        "Another site could submit this form on behalf of a logged-in user."
      ));
    }
    if (!/^https?:$/.test(target.protocol) || !isInScope(target.hostname, hostname)) continue;
    const fields = form.find("input[name], textarea[name], select[name]").toArray().map((el) => ({
      name: $(el).attr("name"),
      value: $(el).attr("value") || "test",
      testable: !/^(hidden|submit|button|image|reset|file)$/i.test($(el).attr("type") || "")
    }));
    for (const { name } of fields.filter((field) => field.testable)) {
      await testField(`Form field "${name}"`, location, (payload) => {
        const params = new URLSearchParams(fields.map((field) => [field.name, field.value]));
        params.set(name, payload);
        if (method === "POST") return request({ url: target.href, method, data: params });
        const url = new URL(target);
        url.search = params.toString();
        return request({ url: url.href });
      });
    }
  }
  const { origin, pathname, searchParams } = new URL(pageUrl);
  for (const name of new Set(searchParams.keys())) {
    await testField(`URL parameter "${name}"`, `GET ${origin}${pathname}`, (payload) => {
      const url = new URL(pageUrl);
      url.searchParams.set(name, payload);
      return request({ url: url.href });
    });
  }
  if ($("script").toArray().some((el) => /innerHTML|document\.write/.test($(el).text()))) {
    vulnerabilities.push(finding(
      "Potential DOM XSS",
      "High",
      "XSS",
      "An inline script writes to innerHTML or document.write. Check that no user input reaches it.",
      pageUrl,
      "If user input reaches the sink, an attacker can run scripts in a victim's browser."
    ));
  }
  if (response.headers.server) {
    vulnerabilities.push(finding(
      "Server Header Disclosure",
      "Low",
      "Information Disclosure",
      `The Server header is exposed: ${response.headers.server}`,
      "HTTP response headers",
      "Version details help an attacker look up known vulnerabilities."
    ));
  }
  if (pageHasSqlError) {
    vulnerabilities.push(finding(
      "Database Error Disclosure",
      "Medium",
      "Information Disclosure",
      "The page shows a database error message.",
      pageUrl,
      "Error messages reveal the database type and query structure."
    ));
  }
  return { vulnerabilities, formsFound: forms.length, endpointsTested };
}
parentPort.on("message", async (pageUrl) => {
  try {
    parentPort.postMessage({ data: await scanPage(pageUrl) });
  } catch (err) {
    parentPort.postMessage({ error: err.message });
  }
});
