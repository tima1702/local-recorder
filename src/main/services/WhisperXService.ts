import { spawn, execSync } from 'child_process';
import { promises as fs, existsSync } from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import type {
  WhisperXStatus,
  WhisperXSettings,
  WhisperXProgressData,
  WhisperXInstallProgress,
  TranscriptResult,
} from '../../shared/types.js';
import type { WhisperXModelManager } from './WhisperXModelManager.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const DEFAULT_SETTINGS: WhisperXSettings = {
  hfToken: null,
  pythonPath: null,
  computeType: 'int8',
  device: 'cpu',
};

interface WorkerArgs {
  audioPath: string;
  modelId: string;
  hfToken?: string | null;
  device: string;
  computeType: string;
  batchSize?: number;
}

interface WorkerProgress {
  type: 'progress';
  percent: number;
  stage: string;
}

interface WorkerWarning {
  type: 'warning';
  message: string;
}

interface WorkerResult {
  success: boolean;
  result?: {
    segments: Array<{
      start: number;
      end: number;
      text: string;
      speaker?: string;
    }>;
    text: string;
    language: string;
    duration: number;
  };
  error?: string;
}

/**
 * Service for WhisperX transcription with diarization
 */
export class WhisperXService {
  private modelManager: WhisperXModelManager;
  private settingsPath: string;
  private cachedPythonPath: string | null = null;
  private cachedWhisperXInstalled: boolean | null = null;

  constructor(modelManager: WhisperXModelManager, userDataPath: string) {
    this.modelManager = modelManager;
    this.settingsPath = path.join(userDataPath, 'whisperx-settings.json');
  }

  /**
   * Get WhisperX status
   */
  async getStatus(): Promise<WhisperXStatus> {
    const pythonPath = await this.findPython();
    const whisperxInstalled = pythonPath ? await this.checkWhisperXInstalled(pythonPath) : false;

    // Detect GPU availability
    let cudaAvailable = false;
    let mpsAvailable = false;

    if (pythonPath && whisperxInstalled) {
      try {
        const result = execSync(
          `"${pythonPath}" -c "import torch; print('cuda' if torch.cuda.is_available() else '', 'mps' if torch.backends.mps.is_available() else '')"`,
          { encoding: 'utf-8', timeout: 10000 }
        );
        cudaAvailable = result.includes('cuda');
        mpsAvailable = result.includes('mps');
      } catch {
        // Ignore detection errors
      }
    }

    // Determine best device
    let device: 'cuda' | 'mps' | 'cpu' = 'cpu';
    if (cudaAvailable) {
      device = 'cuda';
    } else if (mpsAvailable) {
      device = 'mps';
    }

    return {
      available: whisperxInstalled,
      pythonFound: pythonPath !== null,
      pythonPath,
      whisperxInstalled,
      cudaAvailable,
      mpsAvailable,
      device,
    };
  }

  /**
   * Check if WhisperX is available
   */
  async isAvailable(): Promise<boolean> {
    const status = await this.getStatus();
    return status.available;
  }

  /**
   * Find Python executable
   */
  async findPython(): Promise<string | null> {
    if (this.cachedPythonPath) {
      return this.cachedPythonPath;
    }

    // Check settings first
    const settings = await this.getSettings();
    if (settings.pythonPath) {
      try {
        execSync(`"${settings.pythonPath}" --version`, { stdio: 'ignore' });
        this.cachedPythonPath = settings.pythonPath;
        return settings.pythonPath;
      } catch {
        // Invalid path in settings, continue searching
      }
    }

    // Try common Python paths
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
            this.cachedPythonPath = pythonPath;
            console.log(`[WhisperXService] Found Python: ${pythonPath} (${version.trim()})`);
            return pythonPath;
          }
        }
      } catch {
        // Continue to next path
      }
    }

    console.log('[WhisperXService] Python 3.10+ not found');
    return null;
  }

  /**
   * Check if WhisperX is installed
   */
  private async checkWhisperXInstalled(pythonPath: string): Promise<boolean> {
    if (this.cachedWhisperXInstalled !== null) {
      return this.cachedWhisperXInstalled;
    }

    try {
      execSync(`"${pythonPath}" -c "import whisperx"`, {
        stdio: 'ignore',
        timeout: 10000,
      });
      this.cachedWhisperXInstalled = true;
      console.log('[WhisperXService] WhisperX is installed');
      return true;
    } catch {
      this.cachedWhisperXInstalled = false;
      console.log('[WhisperXService] WhisperX is not installed');
      return false;
    }
  }

  /**
   * Install WhisperX using pip
   */
  async install(onProgress?: (progress: WhisperXInstallProgress) => void): Promise<void> {
    const pythonPath = await this.findPython();
    if (!pythonPath) {
      throw new Error('Python 3.10+ не найден. Установите Python: brew install python@3.11');
    }

    onProgress?.({ percent: 10, stage: 'checking', message: 'Проверка pip...' });

    return new Promise((resolve, reject) => {
      const proc = spawn(pythonPath, ['-m', 'pip', 'install', 'whisperx'], {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';

      proc.stdout?.on('data', (data: Buffer) => {
        stdout += data.toString();
        onProgress?.({ percent: 50, stage: 'installing', message: 'Устанавливаю whisperx...' });
      });

      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      proc.on('close', (code: number | null) => {
        if (code === 0) {
          this.cachedWhisperXInstalled = true;
          onProgress?.({ percent: 100, stage: 'done', message: 'Установка завершена' });
          console.log('[WhisperXService] WhisperX installed successfully');
          resolve();
        } else {
          console.error('[WhisperXService] Install failed:', stderr || stdout);
          reject(new Error(`Не удалось установить whisperx: ${stderr || stdout}`));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Ошибка запуска pip: ${err.message}`));
      });
    });
  }

  /**
   * Get settings
   */
  async getSettings(): Promise<WhisperXSettings> {
    try {
      const content = await fs.readFile(this.settingsPath, 'utf-8');
      const saved = JSON.parse(content);
      return { ...DEFAULT_SETTINGS, ...saved };
    } catch {
      return { ...DEFAULT_SETTINGS };
    }
  }

  /**
   * Update settings
   */
  async setSettings(settings: Partial<WhisperXSettings>): Promise<void> {
    const current = await this.getSettings();
    const updated = { ...current, ...settings };
    await fs.writeFile(this.settingsPath, JSON.stringify(updated, null, 2), 'utf-8');

    // Clear cache if pythonPath changed
    if (settings.pythonPath !== undefined) {
      this.cachedPythonPath = null;
      this.cachedWhisperXInstalled = null;
    }
  }

  /**
   * Transcribe audio with WhisperX
   */
  async transcribe(
    audioPath: string,
    modelId: string,
    onProgress?: (data: WhisperXProgressData) => void,
  ): Promise<TranscriptResult> {
    const startTime = Date.now();

    // Check availability
    const status = await this.getStatus();
    if (!status.available) {
      throw new Error('WhisperX не доступен. Установите его в настройках.');
    }

    // Get settings
    const settings = await this.getSettings();

    // Get worker path
    const workerPath = this.getWorkerPath();
    if (!workerPath) {
      throw new Error('Worker script не найден');
    }

    // Use detected device, or override from settings
    const device = settings.device || status.device;
    // Use float16 for GPU, int8 for CPU
    const computeType = device === 'cpu' ? 'int8' : (settings.computeType || 'float16');

    // Prepare worker args
    const args: WorkerArgs = {
      audioPath,
      modelId,
      hfToken: settings.hfToken,
      device,
      computeType,
      batchSize: device === 'cpu' ? 16 : 32, // Larger batch for GPU
    };

    console.log('[WhisperXService] Starting transcription:');
    console.log(`  Audio: ${path.basename(audioPath)}`);
    console.log(`  Model: ${modelId}`);
    console.log(`  Device: ${device} (compute: ${computeType})`);
    console.log(`  Diarization: ${settings.hfToken ? 'enabled' : 'disabled'}`);

    // Run worker
    const result = await this.runWorker(status.pythonPath!, workerPath, args, (progress) => {
      const elapsed = (Date.now() - startTime) / 1000;
      onProgress?.({
        percent: progress.percent,
        stage: progress.stage as WhisperXProgressData['stage'],
        elapsedSeconds: elapsed,
      });
    });

    const totalTime = (Date.now() - startTime) / 1000;
    console.log(`[WhisperXService] Transcription completed in ${totalTime.toFixed(1)}s`);

    return result;
  }

  /**
   * Get worker script path
   */
  private getWorkerPath(): string | null {
    const workerPaths = [
      // Development: in src directory
      path.join(__dirname, 'whisperx-worker.py'),
      // Production: relative to dist
      path.join(__dirname, '..', '..', '..', 'src', 'main', 'services', 'whisperx-worker.py'),
      // Alternative: relative to project root
      path.join(process.cwd(), 'src', 'main', 'services', 'whisperx-worker.py'),
    ];

    for (const p of workerPaths) {
      if (existsSync(p)) {
        return p;
      }
    }

    console.error('[WhisperXService] Worker not found. Tried:', workerPaths);
    return null;
  }

  /**
   * Run Python worker process
   */
  private runWorker(
    pythonPath: string,
    workerPath: string,
    args: WorkerArgs,
    onProgress?: (progress: WorkerProgress) => void,
  ): Promise<TranscriptResult> {
    return new Promise((resolve, reject) => {
      console.log(`[WhisperXService] Running worker: ${pythonPath} ${workerPath}`);

      const proc = spawn(pythonPath, [workerPath], {
        stdio: ['pipe', 'pipe', 'pipe'],
        cwd: process.cwd(),
      });

      let stdout = '';
      let stderr = '';

      proc.stdout?.on('data', (data: Buffer) => {
        const text = data.toString();
        stdout += text;

        // Parse progress updates line by line
        const lines = text.split('\n').filter((l) => l.trim());
        for (const line of lines) {
          try {
            const parsed = JSON.parse(line);
            if (parsed.type === 'progress') {
              onProgress?.(parsed as WorkerProgress);
            } else if (parsed.type === 'warning') {
              console.warn('[WhisperXService] Worker warning:', (parsed as WorkerWarning).message);
            }
          } catch {
            // Not JSON, ignore
          }
        }
      });

      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
        // Log stderr for debugging
        console.log('[WhisperX Worker]', data.toString().trim());
      });

      proc.on('close', (code: number | null) => {
        console.log('[WhisperXService] Worker exited with code:', code);

        // Parse the final result from stdout
        const lines = stdout.trim().split('\n');
        let result: WorkerResult | null = null;

        for (let i = lines.length - 1; i >= 0; i--) {
          try {
            const parsed = JSON.parse(lines[i]) as WorkerResult;
            if ('success' in parsed) {
              result = parsed;
              break;
            }
          } catch {
            // Not the result line, continue
          }
        }

        if (result && result.success && result.result) {
          resolve({
            segments: result.result.segments.map((seg) => ({
              start: seg.start,
              end: seg.end,
              text: seg.text,
              speaker: seg.speaker,
            })),
            text: result.result.text,
            language: result.result.language,
            duration: result.result.duration,
          });
        } else if (result && !result.success) {
          reject(new Error(result.error || 'Unknown worker error'));
        } else {
          reject(new Error(`Worker failed with code ${code}: ${stderr || stdout}`));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Failed to start worker: ${err.message}`));
      });

      // Send args to worker via stdin
      proc.stdin?.write(JSON.stringify(args));
      proc.stdin?.end();
    });
  }
}
