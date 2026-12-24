// A deliberately vulnerable site: fixture for the tests and offline demo target
// (`npm run demo:target`). Binds to loopback only. Never deploy it.
import { createServer, type Server } from "http";
import { fileURLToPath } from "url";

const escape = (text: string) => text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

const page = (body: string) => `<!doctype html><title>Demo shop</title>${body}`;

/** Every request is appended to `hits` as "METHOD /path?query". */
export function createVulnerableApp(hits: string[] = []): Server {
  return createServer((req, res) => {
    hits.push(`${req.method} ${req.url}`);
    const { pathname, searchParams } = new URL(req.url!, "http://demo");
    const query = searchParams.get("q") ?? "";
    const send = (status: number, body: string) =>
      res.writeHead(status, { "Content-Type": "text/html", Server: "DemoShop/1.0" }).end(page(body));

    switch (pathname) {
      case "/":
        return send(200, `
          <a href="/#top">Top</a> <a href="/search">Search</a> <a href="/product?id=1">Product</a>
          <a href="/login">Login</a> <a href="/safe">Safe page</a> <a href="/style.css">Asset</a>
          <a href="/logout">Log out</a> <a href="/account/delete?id=1">Delete</a>
          <a href="http://localhost:1/">Another host</a> <a href="mailto:a@example.com">Mail</a>`);
      case "/search": // reflected XSS
        return send(200, `<form action="/search"><input name="q"></form><p>Results for ${query}</p>`);
      case "/product": // error-based SQL injection
        return /['"\\]/.test(searchParams.get("id") ?? "")
          ? send(500, "You have an error in your SQL syntax near ''1'''")
          : send(200, "<h1>Coffee mug</h1>");
      case "/login": // no CSRF token
        return send(200, `<form method="POST"><input name="email"><input name="password" type="password"></form>`);
      case "/safe": // escapes its input, has a token, and mentions error-like words
        return send(200, `
          <form method="POST" action="/safe"><input type="hidden" name="__RequestVerificationToken" value="x">
          <input name="email" value="${escape(query)}"></form>
          <p>${escape(query)} An aurora-12 poster. A syntax error is a grammar mistake.</p>`);
      case "/offsite-form":
        return send(200, `<form action="http://localhost:${req.socket.localPort}/collect"><input name="q"></form>`);
      case "/redirect-offsite":
        return res.writeHead(302, { Location: `http://localhost:${req.socket.localPort}/collect` }).end();
      default:
        return send(404, "Not found");
    }
  });
}

/** Starts the app on a random loopback port and returns its origin. */
export async function listen(app: Server, port = 0): Promise<string> {
  await new Promise<void>((resolve) => app.listen(port, "127.0.0.1", resolve));
  return `http://127.0.0.1:${(app.address() as { port: number }).port}`;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  console.log(`Vulnerable demo target: ${await listen(createVulnerableApp(), 8088)}`);
}
