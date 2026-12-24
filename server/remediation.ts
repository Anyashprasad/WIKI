import type { Vulnerability } from "../shared";

const REMEDIATION: Record<Vulnerability["category"], string> = {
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
ServerSignature Off`,
};

export function remediationFor(category: string): string {
  return Object.hasOwn(REMEDIATION, category)
    ? REMEDIATION[category as Vulnerability["category"]]
    : "No specific advice is available for this category. The OWASP Cheat Sheet Series is a good starting point: https://cheatsheetseries.owasp.org";
}
