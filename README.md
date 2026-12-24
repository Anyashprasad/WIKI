<div align="center">

<img src="client/public/logo.svg" alt="WIKI" height="72">

# WIKI Security Scanner

**Enter a URL. WIKI crawls the site, tests its forms and parameters, and explains how to fix what it finds.**

[![Live demo](https://img.shields.io/badge/live_demo-open-4ade80?style=flat-square)](https://wiki-scanner-07c94b203146.herokuapp.com)
[![Node](https://img.shields.io/badge/node-%E2%89%A5_20-4ade80?style=flat-square&logo=nodedotjs&logoColor=white)](package.json)
[![TypeScript](https://img.shields.io/badge/TypeScript-3178c6?style=flat-square&logo=typescript&logoColor=white)](server)
[![React](https://img.shields.io/badge/React_18-20232a?style=flat-square&logo=react)](client)
[![License](https://img.shields.io/badge/license-MITNC--1.0-8b949e?style=flat-square)](LICENSE)

[Quickstart](#quickstart) · [What it checks](#what-it-checks) · [Architecture](#architecture) · [Limits](#limits)

<img src="assets/results.webp" alt="Scan results: one critical, one high, one medium and one low finding, with a severity chart" width="820">

</div>

> [!WARNING]
> WIKI sends real test payloads and submits forms. Only scan sites you own or have written permission to test.

## Highlights

- **Live progress.** Pages, forms and findings stream to the browser over Socket.IO while the scan runs.
- **Parallel by design.** Five worker threads test pages at the same time. A crashed worker is replaced and the scan carries on.
- **Stays in scope.** Links, redirects and form targets outside the domain you entered are never requested.
- **Non-destructive payloads.** SQL probes only break syntax to trigger an error. There is no `DROP` and no `OR 1=1`.
- **Useful output.** Every finding has a severity, a location and a fix with example code. Export as PDF, Excel or JSON.

## Quickstart

You need Node.js 20 or newer. There is no database, API key or GPU to set up.

```bash
git clone https://github.com/Anyashprasad/WIKI.git
cd WIKI
npm install
npm run dev
```

Open <http://localhost:5173>.

**Try it safely.** The repo includes a small, deliberately vulnerable site. Start it in a second terminal, then scan `http://localhost:8088`:

```bash
npm run demo:target
```

<details>
<summary><b>Docker</b></summary>

```bash
docker build -t wiki-scanner .
docker run --rm -p 5000:5000 wiki-scanner
```

Open <http://localhost:5000>. The image runs in production mode, so it refuses private and loopback targets.

</details>

<details>
<summary><b>Configuration and scripts</b></summary>

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `5000` | API port |
| `VITE_API_URL` | `http://localhost:5000` in dev, same origin in production | API address used by the client |
| `NODE_ENV` | unset | `production` serves the built client and blocks private targets |
| `ALLOW_PRIVATE_TARGETS` | unset | `true` allows private targets in production |

If port 5000 is taken (AirPlay uses it on macOS): `PORT=5001 VITE_API_URL=http://localhost:5001 npm run dev`

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the client and the API |
| `npm test` | Runs the test suite |
| `npm run typecheck` | Type-checks the client and the server |
| `npm run build:all` | Builds both into `client/dist` and `server/dist` |

</details>

## What it checks

| Finding | Severity | How it is detected |
| --- | --- | --- |
| SQL injection | Critical | A form field or URL parameter triggers a database error that the normal page does not show |
| Reflected XSS | High | An HTML payload comes back without encoding |
| Potential DOM XSS | High | An inline script uses `innerHTML` or `document.write` |
| CSRF | Medium | A POST form with an email or password field has no token |
| Database error disclosure | Medium | The page shows a database error message |
| Server header disclosure | Low | The response has a `Server` header |

<table>
<tr>
<td width="50%"><img src="assets/home.webp" alt="Home page with the URL field"></td>
<td width="50%"><img src="assets/fix.webp" alt="Fix page for a SQL injection finding"></td>
</tr>
</table>

## Architecture

```mermaid
flowchart LR
    UI["React client"] -->|"POST /api/scans"| API["Express API"]
    API --> Crawler["Crawler<br/>breadth-first, in scope"]
    Crawler -->|"up to 15 pages"| Pool["Worker pool<br/>5 threads"]
    Pool --> Target(["Target site"])
    Crawler --> Target
    Pool -->|"merge, dedupe, sort"| Store[("In-memory store")]
    Pool -.->|"Socket.IO progress"| UI
    Store -->|"PDF, Excel, JSON"| UI
```

| Path | Role |
| --- | --- |
| [`server/web-crawler.ts`](server/web-crawler.ts) | Finds pages up to two links deep; skips logout and delete links |
| [`server/worker-pool.ts`](server/worker-pool.ts) | Hands pages to workers, at most one new page every two seconds |
| [`server/scan-worker.js`](server/scan-worker.js) | The checks |
| [`server/target-policy.js`](server/target-policy.js) | Scope rules and the SSRF guard for public deployments |
| [`server/remediation.ts`](server/remediation.ts) | Fix advice for each category |
| [`client/src/pages`](client/src/pages) | Home, live results, fix details |

**Stack:** React 18, Vite, Tailwind CSS, TanStack Query, Chart.js · Node.js, Express, Socket.IO, worker threads, Cheerio

## Measured results

These come from the bundled demo site, which has one planted issue at each severity level. They show that the checks work, not how the scanner performs on real sites.

| | |
| --- | --- |
| Planted issues found | 4 of 4 |
| False positives | 0, including a page written to provoke them |
| Pages and test requests | 5 pages, 34 requests |
| Scan time | about 8 seconds, almost all of it the deliberate delay between pages |
| Test suite | 22 tests in about 3 seconds, no network access needed |

## Limits

- **No findings does not mean secure.** WIKI does not detect blind SQL injection, stored XSS, broken access control or business logic flaws.
- **No JavaScript rendering and no login.** Pages that only exist in the browser or behind authentication are not tested.
- **Findings are leads.** Confirm them by hand, "Potential DOM XSS" in particular.
- **Scans live in memory.** A restart clears them, and anyone who can reach the API can list them.

## License

[MITNC-1.0](LICENSE): MIT terms with an added exclusion clause. Read it before you reuse the code.

<div align="center">
<br>
Built by <a href="https://github.com/Anyashprasad">Anyash Prasad</a> · <a href="https://www.linkedin.com/in/anyash-prasad-03699a284/">LinkedIn</a>
</div>
