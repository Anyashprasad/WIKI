import { EventEmitter } from "events";
import path from "path";
import { fileURLToPath } from "url";
import { Worker } from "worker_threads";
import type { Vulnerability } from "../shared";

const WORKER_PATH = path.join(path.dirname(fileURLToPath(import.meta.url)), "scan-worker.js");

export interface PageResult {
  vulnerabilities: Vulnerability[];
  formsFound: number;
  endpointsTested: number;
}

interface WorkerMessage {
  data?: PageResult;
  error?: string;
}

interface Task {
  url: string;
  resolve: (result: PageResult) => void;
  reject: (reason: Error) => void;
}

/**
 * Fixed-size pool of scan workers. Emits "page" after every page, with its
 * PageResult or undefined when the page failed.
 */
export class WorkerPool extends EventEmitter {
  private workers: Worker[] = [];
  private queue: Task[] = [];
  private active = new Map<number, Task>();
  private lastStart = 0;
  private isProcessing = false;
  private isShuttingDown = false;

  /** `pageDelay` is the minimum time in ms between two page starts. */
  constructor(workerCount: number, private pageDelay: number) {
    super();
    for (let i = 0; i < workerCount; i++) this.startWorker(i);
  }

  private startWorker(index: number) {
    const worker = new Worker(WORKER_PATH);
    this.workers[index] = worker;

    worker.on("message", ({ data, error }: WorkerMessage) => this.finish(index, data, error));
    worker.on("error", (error) => console.error(`Worker ${index} crashed:`, error));
    worker.on("exit", (code) => {
      if (!this.isShuttingDown) this.startWorker(index);
      this.finish(index, undefined, `worker exited with code ${code}`);
    });
  }

  private finish(index: number, data?: PageResult, error?: string) {
    const task = this.active.get(index);
    if (!task) return;
    this.active.delete(index);

    if (data) task.resolve(data);
    else task.reject(new Error(error));
    this.emit("page", data);
    void this.processQueue();
  }

  private async processQueue() {
    if (this.isProcessing) return;
    this.isProcessing = true;

    while (this.queue.length > 0 && !this.isShuttingDown) {
      const free = this.workers.findIndex((_, index) => !this.active.has(index));
      if (free === -1) break; // finish() resumes the queue

      const wait = this.lastStart + this.pageDelay - Date.now();
      if (wait > 0) {
        await new Promise((resolve) => setTimeout(resolve, wait));
        continue;
      }

      const task = this.queue.shift()!;
      this.active.set(free, task);
      this.lastStart = Date.now();
      this.workers[free].postMessage(task.url);
    }

    this.isProcessing = false;
  }

  /** Scans every URL and returns the results of the pages that succeeded. */
  async scanPages(urls: string[]): Promise<PageResult[]> {
    const pages = urls.map(
      (url) => new Promise<PageResult>((resolve, reject) => this.queue.push({ url, resolve, reject })),
    );
    void this.processQueue();

    const settled = await Promise.allSettled(pages);
    return settled.flatMap((page) => (page.status === "fulfilled" ? [page.value] : []));
  }

  async shutdown() {
    this.isShuttingDown = true;
    await Promise.all(this.workers.map((worker) => worker.terminate()));
  }
}
