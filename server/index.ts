import express, { type Request, Response, NextFunction } from "express";
import cors from "cors";
import { ALLOWED_ORIGINS } from "./allowed-origins";
import { registerRoutes } from "./routes";
import { WebSocketServer } from "./websocket-server";
import path from "path";
import { fileURLToPath } from "url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));

// Create express app
const app = express();

app.use(cors({ origin: ALLOWED_ORIGINS, credentials: true }));
app.use(express.json());
app.use(express.urlencoded({ extended: false }));

(async () => {
  // returns: http.Server
  const server = await registerRoutes(app);

  // Websockets
  const wsServer = new WebSocketServer(server);
  (global as any).wsServer = wsServer;

  // Error handling
  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    res.status(status).json({ message: err.message || "Internal Server Error" });
  });

  // Serve static files in production
  if (process.env.NODE_ENV === "production") {
    const distPath = path.resolve(__dirname, "../../client/dist");
    app.use(express.static(distPath, { maxAge: '1h', index: false }));

    app.get("*", (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
      res.setHeader('Expires', '0');
      res.sendFile(path.join(distPath, "index.html"));
    });
  }

  // Start server
  const port = Number(process.env.PORT || 5000);
  server.listen({ port, host: "0.0.0.0" }, () => {
    console.log(`Server running on port ${port}`);
  });

})();
