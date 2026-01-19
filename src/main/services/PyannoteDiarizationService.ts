import { spawn, ChildProcess, execSync } from 'child_process';
import { existsSync } from 'fs';
import path from 'path';
import os from 'os';
import { fileURLToPath } from 'url';
import { EventEmitter } from 'events';
import type { DiarizationMetrics, DiarizationProgress } from '../../shared/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface PyannoteDiarizationResult {
  segments: Array<{
    start: number;
    end: number;
    speaker: string;
  }>;
  numSpeakers: number;
  metrics: DiarizationMetrics;
}

export interface PyannoteDiarizationOptions {
  numSpeakers?: number;
  minSpeakers?: number;
  maxSpeakers?: number;
}

interface WorkerMessage {
  type: string;
  [key: string]: unknown;
}

/**
 * Service for pyannote.audio speaker diarization
 * Uses a persistent Python worker process
 */
export class PyannoteDiarizationService extends EventEmitter {
  private workerProcess: ChildProcess | null = null;
  private workerReady: boolean = false;
  private modelLoadTime: number = 0;
  private messageBuffer: string = '';
  private initPromise: Promise<void> | null = null;
  private pythonPath: string | null = null;
  private hfToken: string | null = null;

  /**
   * Check if Python is available and meets requirements
   */
  async findPython(): Promise<string | null> {
    const pythonPaths = [
      'python3',
      'python',
      '/usr/bin/python3',
      '/usr/local/bin/python3',
      '/opt/homebrew/bin/python3',
      '/opt/homebrew/bin/python3.11',
      '/opt/homebrew/bin/python3.12',
    ];

    for (const pythonPath of pythonPaths) {
      try {
        const version = execSync(`"${pythonPath}" --version`, {
          encoding: 'utf-8',
          stdio: ['pipe', 'pipe', 'ignore'],
        });

        // Check Python version >= 3.10
        const match = version.match(/Python (\d+)\.(\d+)/);
        if (match) {
          const major = parseInt(match[1], 10);
          const minor = parseInt(match[2], 10);
          if (major >= 3 && minor >= 10) {
            console.log(`[PyannoteDiarizationService] Found Python: ${pythonPath} (${version.trim()})`);
            return pythonPath;
          }
        }
      } catch {
        // Continue to next path
      }
    }

    console.log('[PyannoteDiarizationService] Python 3.10+ not found');
    return null;
  }

  /**
   * Check if pyannote.audio is installed
   */
  async checkPyannoteInstalled(pythonPath: string): Promise<boolean> {
    try {
      execSync(`"${pythonPath}" -c "import pyannote.audio"`, {
        stdio: 'ignore',
        timeout: 10000,
      });
      console.log('[PyannoteDiarizationService] pyannote.audio is installed');
      return true;
    } catch {
      console.log('[PyannoteDiarizationService] pyannote.audio is not installed');
      return false;
    }
  }

  /**
   * Check if service is available
   */
  async isAvailable(): Promise<boolean> {
    const pythonPath = await this.findPython();
    if (!pythonPath) return false;

    return this.checkPyannoteInstalled(pythonPath);
  }

  /**
   * Get model load time from the last initialization
   */
  getModelLoadTime(): number {
    return this.modelLoadTime;
  }

  /**
   * Find the worker script path
   */
  private findWorkerPath(): string | null {
    const workerPaths = [
      // Development: in src directory
      path.join(__dirname, 'pyannote-diarization-worker.py'),
      // Production: in dist directory
      path.join(__dirname, '..', '..', '..', 'src', 'main', 'services', 'pyannote-diarization-worker.py'),
      // Alternative: relative to project root
      path.join(process.cwd(), 'src', 'main', 'services', 'pyannote-diarization-worker.py'),
    ];

    for (const p of workerPaths) {
      if (existsSync(p)) {
        return p;
      }
    }
    return null;
  }

  /**
   * Ensure the worker is running and initialized
   */
  async ensureWorkerReady(hfToken: string | null = null): Promise<void> {
    // Update token if provided
    if (hfToken !== null) {
      this.hfToken = hfToken;
    }

    // If already ready, return immediately
    if (this.workerReady && this.workerProcess) {
      return;
    }

    // If initialization is in progress, wait for it
    if (this.initPromise) {
      return this.initPromise;
    }

    // Start initialization
    this.initPromise = this.initializeWorker();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  /**
   * Initialize the worker process
   */
  private async initializeWorker(): Promise<void> {
    console.log('[PyannoteDiarizationService] Initializing worker...');

    // Find Python
    this.pythonPath = await this.findPython();
    if (!this.pythonPath) {
      throw new Error('Python 3.10+ не найден. Установите Python: brew install python@3.11');
    }

    // Check if pyannote is installed
    const installed = await this.checkPyannoteInstalled(this.pythonPath);
    if (!installed) {
      throw new Error('pyannote.audio не установлен. Выполните: pip install pyannote.audio');
    }

    // Find worker script
    const workerPath = this.findWorkerPath();
    if (!workerPath) {
      throw new Error('Worker script not found');
    }

    console.log('[PyannoteDiarizationService] Using worker at:', workerPath);

    // Spawn worker process
    this.workerProcess = spawn(this.pythonPath, [workerPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: process.cwd(),
    });

    // Set up message handling
    this.workerProcess.stdout?.on('data', (data: Buffer) => {
      this.handleWorkerData(data.toString());
    });

    this.workerProcess.stderr?.on('data', (data: Buffer) => {
      console.log('[PyannoteDiarizationWorker stderr]', data.toString().trim());
    });

    this.workerProcess.on('close', (code: number | null) => {
      console.log('[PyannoteDiarizationService] Worker exited with code:', code);
      this.workerReady = false;
      this.workerProcess = null;
    });

    this.workerProcess.on('error', (err: Error) => {
      console.error('[PyannoteDiarizationService] Worker error:', err);
      this.workerReady = false;
    });

    // Wait for worker_ready message
    await this.waitForMessage('worker_ready', 10000);

    // Initialize the pipeline with HF token
    const initResult = await this.sendCommand({
      type: 'init',
      hfToken: this.hfToken,
      device: 'cpu', // MPS has bugs, force CPU
      numThreads: os.cpus().length,
    }, 120000) as { type: string; modelLoadTime?: number; error?: string };

    if (initResult.type === 'error') {
      throw new Error(initResult.error || 'Failed to initialize pyannote');
    }

    this.modelLoadTime = initResult.modelLoadTime || 0;
    this.workerReady = true;

    console.log('[PyannoteDiarizationService] Worker initialized, model load time:', this.modelLoadTime, 'ms');
  }

  /**
   * Handle data from worker stdout
   */
  private handleWorkerData(data: string): void {
    this.messageBuffer += data;

    // Process complete lines
    const lines = this.messageBuffer.split('\n');
    this.messageBuffer = lines.pop() || '';

    for (const line of lines) {
      if (!line.trim()) continue;

      try {
        const msg = JSON.parse(line) as WorkerMessage;
        this.handleWorkerMessage(msg);
      } catch (err) {
        console.warn('[PyannoteDiarizationService] Failed to parse worker message:', line);
      }
    }
  }

  /**
   * Handle parsed message from worker
   */
  private handleWorkerMessage(msg: WorkerMessage): void {
    // Emit progress events
    if (msg.type === 'progress') {
      this.emit('progress', msg as unknown as DiarizationProgress);
      return;
    }

    // Emit all messages for waiting listeners
    this.emit('message', msg);
  }

  /**
   * Wait for a specific message type
   */
  private waitForMessage(type: string, timeout: number = 30000): Promise<WorkerMessage> {
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.removeListener('message', handler);
        reject(new Error(`Timeout waiting for ${type} message`));
      }, timeout);

      const handler = (msg: WorkerMessage) => {
        if (msg.type === type || msg.type === 'error') {
          clearTimeout(timer);
          this.removeListener('message', handler);
          if (msg.type === 'error') {
            reject(new Error((msg as unknown as { error: string }).error));
          } else {
            resolve(msg);
          }
        }
      };

      this.on('message', handler);
    });
  }

  /**
   * Send command to worker and wait for response
   */
  private sendCommand(cmd: object, timeout: number = 600000): Promise<WorkerMessage> {
    return new Promise((resolve, reject) => {
      if (!this.workerProcess?.stdin) {
        reject(new Error('Worker not running'));
        return;
      }

      const timer = setTimeout(() => {
        this.removeListener('message', handler);
        reject(new Error('Command timeout'));
      }, timeout);

      const handler = (msg: WorkerMessage) => {
        // Wait for result, init_complete, or error
        if (msg.type === 'result' || msg.type === 'init_complete' || msg.type === 'error') {
          clearTimeout(timer);
          this.removeListener('message', handler);
          resolve(msg);
        }
      };

      this.on('message', handler);

      // Send command
      this.workerProcess.stdin.write(JSON.stringify(cmd) + '\n');
    });
  }

  /**
   * Run speaker diarization on an audio file
   * @param audioPath - path to audio file (any format supported by torchaudio)
   * @param options - diarization options
   * @param onProgress - progress callback
   */
  async diarize(
    audioPath: string,
    options: PyannoteDiarizationOptions = {},
    onProgress?: (progress: DiarizationProgress) => void,
  ): Promise<PyannoteDiarizationResult> {
    onProgress?.({ stage: 'loading_models', percent: 0 });

    // Ensure worker is ready
    await this.ensureWorkerReady();

    onProgress?.({ stage: 'loading_models', percent: 10 });

    // Set up progress listener
    const progressHandler = (msg: { percent: number; stage: string }) => {
      // Map worker progress (0-100) to our range (10-95)
      const mappedPercent = 10 + (msg.percent * 0.85);
      onProgress?.({ stage: 'processing', percent: Math.round(mappedPercent) });
    };
    this.on('progress', progressHandler);

    try {
      // Send process command
      console.log('[PyannoteDiarizationService] Sending process command...');
      const result = await this.sendCommand({
        type: 'process',
        audioPath: audioPath,
        numSpeakers: options.numSpeakers,
        minSpeakers: options.minSpeakers,
        maxSpeakers: options.maxSpeakers,
      }) as {
        type: string;
        success?: boolean;
        result?: { segments: Array<{ start: number; end: number; speaker: string }>; numSpeakers: number };
        metrics?: DiarizationMetrics;
        error?: string;
      };

      this.removeListener('progress', progressHandler);

      if (result.type === 'error') {
        throw new Error(result.error || 'Unknown worker error');
      }

      if (!result.success || !result.result) {
        throw new Error('Diarization failed');
      }

      console.log('[PyannoteDiarizationService] Got', result.result.segments.length, 'segments');
      onProgress?.({ stage: 'done', percent: 100 });

      // Log metrics
      if (result.metrics) {
        console.log('[PyannoteDiarizationService] Metrics:', {
          totalTime: `${result.metrics.totalTime}ms`,
          audioDuration: `${result.metrics.audioDuration.toFixed(1)}s`,
          realtimeFactor: `${result.metrics.realtimeFactor.toFixed(3)} (${(1 / result.metrics.realtimeFactor).toFixed(1)}x faster than realtime)`,
        });
      }

      return {
        segments: result.result.segments,
        numSpeakers: result.result.numSpeakers,
        metrics: result.metrics || {
          modelLoadTime: this.modelLoadTime,
          vadTime: 0,
          embeddingTime: 0,
          clusteringTime: 0,
          totalTime: 0,
          audioDuration: 0,
          realtimeFactor: 0,
        },
      };
    } catch (error) {
      this.removeListener('progress', progressHandler);
      throw error;
    }
  }

  /**
   * Dispose of resources - shutdown worker
   */
  dispose(): void {
    if (this.workerProcess) {
      console.log('[PyannoteDiarizationService] Shutting down worker...');
      try {
        this.workerProcess.stdin?.write(JSON.stringify({ type: 'shutdown' }) + '\n');
      } catch {
        // Ignore write errors
      }

      // Give it a moment to shutdown gracefully, then kill
      setTimeout(() => {
        if (this.workerProcess) {
          this.workerProcess.kill();
          this.workerProcess = null;
        }
      }, 2000);

      this.workerReady = false;
    }
  }
}
