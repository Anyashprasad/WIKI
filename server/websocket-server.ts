import { Server as SocketIOServer, Socket } from 'socket.io';
import type { Server } from 'http';
import { ALLOWED_ORIGINS } from './allowed-origins';
import type { ScanResult } from './vulnerability-scanner';

export interface ScanProgress {
  scanId: string;
  status: 'crawling' | 'scanning' | 'completed' | 'error';
  progress: number;
  pagesScanned: number;
  totalPages: number;
  vulnerabilitiesFound: number;
  formsFound: number;
  endpointsTested: number;
  estimatedTimeRemaining: number;
  startTime: number;
  currentStage: string;
  vulnerabilities?: any[];
}

export class WebSocketServer {
  private io: SocketIOServer;
  private scanProgress: Map<string, ScanProgress> = new Map();

  constructor(server: Server) {
    this.io = new SocketIOServer(server, {
      cors: {
        origin: ALLOWED_ORIGINS,
        methods: ["GET", "POST"],
        credentials: true
      }
    });

    this.setupEventHandlers();
  }

  private setupEventHandlers(): void {
    this.io.on('connection', (socket: Socket) => {
      console.log(`Client connected: ${socket.id}`);

      // Join a scan room
      socket.on('join-scan', (scanId: string) => {
        socket.join(`scan-${scanId}`);
        console.log(`Client ${socket.id} joined scan room: ${scanId}`);

        // Send current progress if available
        const progress = this.scanProgress.get(scanId);
        if (progress) {
          socket.emit('scan-progress', progress);
        }
      });

      // Leave a scan room
      socket.on('leave-scan', (scanId: string) => {
        socket.leave(`scan-${scanId}`);
        console.log(`Client ${socket.id} left scan room: ${scanId}`);
      });

      // Disconnect handler
      socket.on('disconnect', () => {
        console.log(`Client disconnected: ${socket.id}`);
      });
    });
  }

  startScan(scanId: string): void {
    const initialProgress: ScanProgress = {
      scanId,
      status: 'crawling',
      progress: 0,
      pagesScanned: 0,
      totalPages: 0,
      vulnerabilitiesFound: 0,
      formsFound: 0,
      endpointsTested: 0,
      estimatedTimeRemaining: 0,
      startTime: Date.now(),
      currentStage: 'Crawling website...'
    };

    this.scanProgress.set(scanId, initialProgress);
    this.broadcastProgress(scanId, initialProgress);
  }

  updateCrawlingProgress(scanId: string, pagesFound: number): void {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;

    progress.pagesScanned = pagesFound;
    progress.totalPages = Math.max(progress.totalPages, pagesFound);
    progress.progress = Math.round((pagesFound / Math.max(progress.totalPages, 1)) * 30); // Crawling is 30% of total progress
    progress.currentStage = `Found ${pagesFound} pages to scan...`;
    progress.estimatedTimeRemaining = this.calculateEstimatedTime(progress.progress, progress.startTime);

    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);
  }

  updateScanningProgress(scanId: string, pagesScanned: number, vulnerabilitiesFound: number, formsFound: number, endpointsTested: number): void {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;

    progress.pagesScanned = pagesScanned;
    progress.vulnerabilitiesFound = vulnerabilitiesFound;
    progress.formsFound = formsFound;
    progress.endpointsTested = endpointsTested;

    // Scanning is 70% of total progress
    const scanningProgress = (pagesScanned / Math.max(progress.totalPages, 1)) * 70;
    progress.progress = Math.round(30 + scanningProgress); // 30% from crawling + scanning progress
    progress.currentStage = `Scanning page ${pagesScanned} of ${progress.totalPages}...`;
    progress.estimatedTimeRemaining = this.calculateEstimatedTime(progress.progress, progress.startTime);
    progress.status = 'scanning'; // completeScan() sends 'completed' together with the findings

    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);
  }

  completeScan(scanId: string, result: ScanResult): void {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;

    progress.pagesScanned = result.pagesScanned;
    progress.vulnerabilitiesFound = result.vulnerabilities.length;
    progress.formsFound = result.formsFound;
    progress.endpointsTested = result.endpointsTested;
    progress.vulnerabilities = result.vulnerabilities;
    progress.progress = 100;
    progress.estimatedTimeRemaining = 0;
    progress.status = 'completed';
    progress.currentStage = 'Scan completed!';

    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);
  }

  errorScan(scanId: string, error: string): void {
    const progress = this.scanProgress.get(scanId);
    if (!progress) return;

    progress.status = 'error';
    progress.currentStage = `Error: ${error}`;
    progress.estimatedTimeRemaining = 0;

    this.scanProgress.set(scanId, progress);
    this.broadcastProgress(scanId, progress);

    // Broadcast error to all clients
    this.io.to(`scan-${scanId}`).emit('scan-error', {
      message: error,
      scanId
    });
  }

  private calculateEstimatedTime(currentProgress: number, startTime: number): number {
    if (currentProgress <= 0) return 0;

    const elapsed = Date.now() - startTime;
    const progressPerMs = currentProgress / elapsed;
    const remainingProgress = 100 - currentProgress;

    return Math.round(remainingProgress / progressPerMs / 1000); // Return in seconds
  }

  private broadcastProgress(scanId: string, progress: ScanProgress): void {
    this.io.to(`scan-${scanId}`).emit('scan-progress', progress);
  }
}
