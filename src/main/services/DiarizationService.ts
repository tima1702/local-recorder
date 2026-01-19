import { DiarizationModelManager } from './DiarizationModelManager';
import { AudioConverter } from './AudioConverter';
import path from 'path';
import { promises as fs, existsSync } from 'fs';
import os from 'os';
import { spawn, ChildProcess } from 'child_process';
import { fileURLToPath } from 'url';
import { EventEmitter } from 'events';
import type { TranscriptSegment, DiarizationMetrics } from '../../shared/types.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export interface DiarizationSegment {
  start: number;
  end: number;
  speaker: string;
}

export interface DiarizationResult {
  segments: DiarizationSegment[];
  numSpeakers: number;
}

export interface DiarizationResultWithMetrics extends DiarizationResult {
  metrics: DiarizationMetrics;
}

export interface DiarizationOptions {
  numSpeakers?: number; // -1 or undefined for auto-detection
  threshold?: number; // Clustering threshold, default 0.5
}

export interface DiarizationProgress {
  stage: 'loading_models' | 'converting_audio' | 'processing' | 'done';
  percent: number;
}

interface WorkerMessage {
  type: string;
  [key: string]: unknown;
}

export class DiarizationService extends EventEmitter {
  private modelManager: DiarizationModelManager;
  private audioConverter: AudioConverter;
  private workerProcess: ChildProcess | null = null;
  private workerReady: boolean = false;
  private workerInitializing: boolean = false;
  private modelLoadTime: number = 0;
  private pendingCallbacks: Map<string, { resolve: (value: unknown) => void; reject: (error: Error) => void }> = new Map();
  private messageBuffer: string = '';
  private initPromise: Promise<void> | null = null;

  constructor(modelManager: DiarizationModelManager, audioConverter: AudioConverter) {
    super();
    this.modelManager = modelManager;
    this.audioConverter = audioConverter;
  }

  /**
   * Check if diarization is available (models downloaded)
   */
  async isAvailable(): Promise<boolean> {
    return this.modelManager.areModelsReady();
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
      path.join(__dirname, 'diarization-worker.cjs'),
      // Production: in dist directory
      path.join(__dirname, '..', '..', '..', 'src', 'main', 'services', 'diarization-worker.cjs'),
      // Alternative: relative to project root
      path.join(process.cwd(), 'src', 'main', 'services', 'diarization-worker.cjs'),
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
  async ensureWorkerReady(): Promise<void> {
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
    console.log('[DiarizationService] Initializing worker...');

    // Get model paths
    const modelPaths = await this.modelManager.getModelPaths();
    if (!modelPaths) {
      throw new Error('Модели диаризации не скачаны. Скачайте модели в настройках.');
    }

    // Verify model files exist
    try {
      await fs.access(modelPaths.segmentation);
    } catch {
      throw new Error(`Файл модели сегментации не найден: ${modelPaths.segmentation}`);
    }
    try {
      await fs.access(modelPaths.embedding);
    } catch {
      throw new Error(`Файл модели эмбеддингов не найден: ${modelPaths.embedding}`);
    }

    // Find worker script
    const workerPath = this.findWorkerPath();
    if (!workerPath) {
      throw new Error('Worker script not found');
    }

    console.log('[DiarizationService] Using worker at:', workerPath);

    // Set up environment for native addon
    // sherpa-onnx-node requires DYLD_LIBRARY_PATH on macOS
    const nodeModulesPath = path.join(process.cwd(), 'node_modules');
    const sherpaLibPath = path.join(nodeModulesPath, 'sherpa-onnx-darwin-arm64');
    const env = {
      ...process.env,
      DYLD_LIBRARY_PATH: sherpaLibPath + (process.env.DYLD_LIBRARY_PATH ? ':' + process.env.DYLD_LIBRARY_PATH : ''),
    };

    // Spawn worker process
    this.workerProcess = spawn('node', [workerPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      cwd: process.cwd(),
      env,
    });

    // Set up message handling
    this.workerProcess.stdout?.on('data', (data: Buffer) => {
      this.handleWorkerData(data.toString());
    });

    this.workerProcess.stderr?.on('data', (data: Buffer) => {
      console.log('[DiarizationWorker stderr]', data.toString().trim());
    });

    this.workerProcess.on('close', (code: number | null) => {
      console.log('[DiarizationService] Worker exited with code:', code);
      this.workerReady = false;
      this.workerProcess = null;

      // Reject any pending callbacks
      for (const [, callback] of this.pendingCallbacks) {
        callback.reject(new Error('Worker process terminated'));
      }
      this.pendingCallbacks.clear();
    });

    this.workerProcess.on('error', (err: Error) => {
      console.error('[DiarizationService] Worker error:', err);
      this.workerReady = false;
    });

    // Wait for worker_ready message
    await this.waitForMessage('worker_ready', 10000);

    // Initialize the diarizer with models
    const initResult = await this.sendCommand({
      type: 'init',
      segmentationModel: modelPaths.segmentation,
      embeddingModel: modelPaths.embedding,
      numThreads: os.cpus().length,
    }, 60000) as { type: string; modelLoadTime?: number };

    if (initResult.type === 'error') {
      throw new Error((initResult as unknown as { error: string }).error);
    }

    this.modelLoadTime = initResult.modelLoadTime || 0;
    this.workerReady = true;

    console.log('[DiarizationService] Worker initialized, model load time:', this.modelLoadTime, 'ms');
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
        console.warn('[DiarizationService] Failed to parse worker message:', line);
      }
    }
  }

  /**
   * Handle parsed message from worker
   */
  private handleWorkerMessage(msg: WorkerMessage): void {
    // Emit progress events
    if (msg.type === 'progress') {
      this.emit('progress', msg);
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
  private sendCommand(cmd: object, timeout: number = 300000): Promise<WorkerMessage> {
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
   * Uses a persistent worker process
   * @param audioPath - path to audio file (any format)
   * @param options - diarization options
   * @param onProgress - progress callback
   * @param preConvertedWavPath - optional pre-converted WAV file (skips conversion)
   */
  async diarize(
    audioPath: string,
    options: DiarizationOptions = {},
    onProgress?: (progress: DiarizationProgress) => void,
    preConvertedWavPath?: string,
  ): Promise<DiarizationResultWithMetrics> {
    onProgress?.({ stage: 'loading_models', percent: 0 });

    // Ensure worker is ready
    await this.ensureWorkerReady();

    onProgress?.({ stage: 'loading_models', percent: 10 });

    const needsConversion = !preConvertedWavPath;
    let wavPath: string;

    if (preConvertedWavPath) {
      console.log('[DiarizationService] Using pre-converted WAV:', preConvertedWavPath);
      wavPath = preConvertedWavPath;
    } else {
      onProgress?.({ stage: 'converting_audio', percent: 20 });

      // Convert audio to WAV 16kHz mono
      wavPath = path.join(
        os.tmpdir(),
        `diarization-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`,
      );

      console.log('[DiarizationService] Converting audio:', audioPath, '->', wavPath);
      await this.audioConverter.convertToWav(audioPath, wavPath);
      console.log('[DiarizationService] Audio converted successfully');
    }

    try {
      onProgress?.({ stage: 'processing', percent: 40 });

      // Set up progress listener
      const progressHandler = (msg: { percent: number; stage: string }) => {
        // Map worker progress (0-100) to our range (40-95)
        const mappedPercent = 40 + (msg.percent * 0.55);
        onProgress?.({ stage: 'processing', percent: Math.round(mappedPercent) });
      };
      this.on('progress', progressHandler);

      // Send process command
      console.log('[DiarizationService] Sending process command...');
      const result = await this.sendCommand({
        type: 'process',
        audioPath: wavPath,
        numSpeakers: options.numSpeakers,
        threshold: options.threshold,
      }) as { type: string; success?: boolean; result?: DiarizationResult; metrics?: DiarizationMetrics; error?: string };

      this.removeListener('progress', progressHandler);

      if (result.type === 'error') {
        throw new Error(result.error || 'Unknown worker error');
      }

      if (!result.success || !result.result) {
        throw new Error('Diarization failed');
      }

      console.log('[DiarizationService] Got', result.result.segments.length, 'segments');
      onProgress?.({ stage: 'done', percent: 100 });

      // Log metrics
      if (result.metrics) {
        console.log('[DiarizationService] Metrics:', {
          totalTime: `${result.metrics.totalTime}ms`,
          audioDuration: `${result.metrics.audioDuration.toFixed(1)}s`,
          realtimeFactor: `${result.metrics.realtimeFactor.toFixed(3)} (${(1 / result.metrics.realtimeFactor).toFixed(1)}x faster than realtime)`,
        });
      }

      return {
        ...result.result,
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
    } finally {
      // Only cleanup if we created the temp file
      if (needsConversion) {
        await fs.unlink(wavPath).catch(() => {});
      }
    }
  }

  /**
   * Dispose of resources - shutdown worker
   */
  dispose(): void {
    if (this.workerProcess) {
      console.log('[DiarizationService] Shutting down worker...');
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
      }, 1000);

      this.workerReady = false;
    }
  }

  /**
   * Merge transcript segments with diarization results
   * Assigns speaker labels to each transcript segment based on time overlap
   */
  static mergeWithTranscript(
    transcriptSegments: TranscriptSegment[],
    diarizationResult: DiarizationResult,
  ): TranscriptSegment[] {
    return transcriptSegments.map((segment) => {
      // Find the speaker segment that overlaps most with this transcript segment
      const midpoint = (segment.start + segment.end) / 2;

      // Find speaker segment that contains the midpoint
      const speakerSegment = diarizationResult.segments.find(
        (d) => d.start <= midpoint && d.end >= midpoint,
      );

      // If no exact match, find the closest one
      let speaker = speakerSegment?.speaker;
      if (!speaker && diarizationResult.segments.length > 0) {
        // Find segment with maximum overlap
        let maxOverlap = 0;
        for (const d of diarizationResult.segments) {
          const overlapStart = Math.max(segment.start, d.start);
          const overlapEnd = Math.min(segment.end, d.end);
          const overlap = Math.max(0, overlapEnd - overlapStart);
          if (overlap > maxOverlap) {
            maxOverlap = overlap;
            speaker = d.speaker;
          }
        }
      }

      return {
        ...segment,
        speaker: speaker || 'Unknown',
      };
    });
  }
}
