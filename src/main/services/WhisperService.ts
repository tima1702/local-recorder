import { promises as fs } from 'fs';
import * as fsSync from 'fs';
import path from 'path';
import os from 'os';
import { spawn, ChildProcess } from 'child_process';
import https from 'https';
import extractZip from 'extract-zip';
import { app } from 'electron';
import type { ModelManager } from './ModelManager.js';
import type { AudioConverter } from './AudioConverter.js';
import type {
  TranscribeOptions,
  TranscriptResult,
  TranscriptSegment,
  TranscriptionProgressData,
} from '../../shared/types.js';
import { CHUNK_DURATION_SECONDS } from './AudioConverter.js';

interface WhisperJsonOutput {
  transcription: Array<{
    timestamps: {
      from: string;
      to: string;
    };
    offsets: {
      from: number;
      to: number;
    };
    text: string;
  }>;
}

export class WhisperService {
  private modelManager: ModelManager;
  private converter: AudioConverter;
  private binDir: string;

  constructor(modelManager: ModelManager, converter: AudioConverter) {
    this.modelManager = modelManager;
    this.converter = converter;
    this.binDir = path.join(app.getPath('userData'), 'bin');
    this.logGpuInfo();
  }

  /**
   * Log GPU/Metal information at startup
   */
  private logGpuInfo(): void {
    const isAppleSilicon = process.platform === 'darwin' && process.arch === 'arm64';
    console.log('[WhisperService] GPU Info:');
    console.log(`  Platform: ${process.platform}, Arch: ${process.arch}`);
    console.log(`  Apple Silicon: ${isAppleSilicon}`);
    console.log(`  Metal: ${isAppleSilicon ? 'Available (whisper-cpp uses by default)' : 'N/A'}`);
  }

  /**
   * Check if GPU (Metal) is available
   */
  private isGpuAvailable(): boolean {
    return process.platform === 'darwin' && process.arch === 'arm64';
  }

  /**
   * Transcribe audio file using whisper
   * Supports chunked transcription for long files
   * @param audioPath - path to audio file (any format)
   * @param modelName - whisper model name
   * @param onProgress - progress callback
   * @param preConvertedWavPath - optional pre-converted WAV file (skips conversion)
   */
  async transcribe(
    audioPath: string,
    modelName: string,
    onProgress?: (data: TranscriptionProgressData) => void,
    preConvertedWavPath?: string,
  ): Promise<TranscriptResult> {
    const startTime = Date.now();

    // Check whisper binary
    const whisperPath = this.getWhisperBinaryPath();
    if (!fsSync.existsSync(whisperPath)) {
      throw new Error('Whisper не установлен. Скачайте бинарник в настройках.');
    }

    // Check model
    const modelPath = this.modelManager.getModelPath(modelName);
    if (!modelPath) {
      throw new Error(`Модель "${modelName}" не скачана.`);
    }

    // Get audio duration to decide on chunking strategy
    const sourceForDuration = preConvertedWavPath || audioPath;
    const duration = await this.converter.getAudioDuration(sourceForDuration);
    const fileStats = fsSync.statSync(audioPath);

    console.log('[WhisperService] Transcription started:');
    console.log(`  File: ${path.basename(audioPath)}`);
    console.log(`  Size: ${(fileStats.size / 1024 / 1024).toFixed(2)} MB`);
    console.log(`  Duration: ${duration.toFixed(1)}s (${(duration / 60).toFixed(1)} minutes)`);
    console.log(`  GPU: ${this.isGpuAvailable() ? 'Metal (enabled)' : 'CPU only'}`);
    console.log(`  Pre-converted WAV: ${preConvertedWavPath ? 'yes' : 'no'}`);

    // Decide whether to use chunked transcription
    if (duration > CHUNK_DURATION_SECONDS) {
      return this.transcribeChunked(audioPath, modelName, whisperPath, modelPath, duration, startTime, onProgress, preConvertedWavPath);
    } else {
      return this.transcribeSingle(audioPath, modelName, whisperPath, modelPath, duration, startTime, onProgress, preConvertedWavPath);
    }
  }

  /**
   * Transcribe short audio file (single chunk)
   */
  private async transcribeSingle(
    audioPath: string,
    modelName: string,
    whisperPath: string,
    modelPath: string,
    duration: number,
    startTime: number,
    onProgress?: (data: TranscriptionProgressData) => void,
    preConvertedWavPath?: string,
  ): Promise<TranscriptResult> {
    const needsConversion = !preConvertedWavPath;
    const tempWavPath = preConvertedWavPath || this.converter.createTempWavPath(path.basename(audioPath, path.extname(audioPath)));

    try {
      // Convert to WAV if not pre-converted
      if (needsConversion) {
        onProgress?.({
          percent: 5,
          stage: 'converting',
          elapsedSeconds: (Date.now() - startTime) / 1000,
        });
        await this.converter.convertToWav(audioPath, tempWavPath);
      }

      // Run whisper
      onProgress?.({
        percent: 25,
        stage: 'transcribing',
        elapsedSeconds: (Date.now() - startTime) / 1000,
      });
      const result = await this.runWhisper(whisperPath, modelPath, tempWavPath);

      const totalTime = (Date.now() - startTime) / 1000;
      const realtimeFactor = duration / totalTime;

      console.log('[WhisperService] Transcription completed:');
      console.log(`  Total time: ${totalTime.toFixed(1)}s`);
      console.log(`  Audio duration: ${duration.toFixed(1)}s`);
      console.log(`  Realtime factor: ${realtimeFactor.toFixed(2)}x (1 hour audio in ${(3600 / realtimeFactor / 60).toFixed(1)} minutes)`);

      return result;
    } finally {
      // Only cleanup if we created the temp file
      if (needsConversion) {
        await this.converter.cleanupTemp(tempWavPath);
      }
      await this.safeUnlink(tempWavPath + '.json');
    }
  }

  /**
   * Transcribe long audio file using chunked approach
   */
  private async transcribeChunked(
    audioPath: string,
    modelName: string,
    whisperPath: string,
    modelPath: string,
    totalDuration: number,
    startTime: number,
    onProgress?: (data: TranscriptionProgressData) => void,
    preConvertedWavPath?: string,
  ): Promise<TranscriptResult> {
    const tempDir = path.join(os.tmpdir(), `whisper-chunks-${Date.now()}`);
    await fs.mkdir(tempDir, { recursive: true });

    const needsConversion = !preConvertedWavPath;

    try {
      // Convert to WAV first if not pre-converted
      let tempWavPath: string;
      if (preConvertedWavPath) {
        tempWavPath = preConvertedWavPath;
      } else {
        onProgress?.({
          percent: 2,
          stage: 'converting',
          elapsedSeconds: (Date.now() - startTime) / 1000,
        });
        tempWavPath = path.join(tempDir, 'full.wav');
        await this.converter.convertToWav(audioPath, tempWavPath);
      }

      // Split into chunks
      onProgress?.({
        percent: 5,
        stage: 'converting',
        elapsedSeconds: (Date.now() - startTime) / 1000,
      });

      const chunkPaths = await this.converter.splitAudio(tempWavPath, tempDir, CHUNK_DURATION_SECONDS);
      const totalChunks = chunkPaths.length;

      console.log(`[WhisperService] Split into ${totalChunks} chunks`);

      const allSegments: TranscriptSegment[] = [];
      const chunkTimes: number[] = [];
      let detectedLanguage = 'auto';

      // Process each chunk
      for (let i = 0; i < chunkPaths.length; i++) {
        const chunkStartTime = Date.now();
        const chunkOffset = i * CHUNK_DURATION_SECONDS;

        console.log(`[WhisperService] Processing chunk ${i + 1}/${totalChunks} (offset: ${chunkOffset}s)`);

        // Calculate progress: chunks take 5-90%, reserve 90-100% for finalization
        const chunkProgressBase = 5 + (i / totalChunks) * 85;

        onProgress?.({
          percent: Math.round(chunkProgressBase),
          stage: 'transcribing',
          elapsedSeconds: (Date.now() - startTime) / 1000,
          estimatedRemainingSeconds: this.estimateRemaining(chunkTimes, totalChunks - i),
          currentChunk: i + 1,
          totalChunks,
        });

        const chunkResult = await this.runWhisper(whisperPath, modelPath, chunkPaths[i]);

        // Offset timestamps for this chunk
        const offsetSegments = chunkResult.segments.map(seg => ({
          ...seg,
          start: seg.start + chunkOffset,
          end: seg.end + chunkOffset,
        }));

        allSegments.push(...offsetSegments);

        // Use language from first chunk with detected language
        if (detectedLanguage === 'auto' && chunkResult.language !== 'auto') {
          detectedLanguage = chunkResult.language;
        }

        const chunkTime = (Date.now() - chunkStartTime) / 1000;
        chunkTimes.push(chunkTime);

        console.log(`[WhisperService] Chunk ${i + 1} completed in ${chunkTime.toFixed(1)}s`);

        // Cleanup chunk JSON file
        await this.safeUnlink(chunkPaths[i] + '.json');
      }

      const totalTime = (Date.now() - startTime) / 1000;
      const realtimeFactor = totalDuration / totalTime;

      console.log('[WhisperService] Transcription completed:');
      console.log(`  Total time: ${totalTime.toFixed(1)}s`);
      console.log(`  Audio duration: ${totalDuration.toFixed(1)}s`);
      console.log(`  Realtime factor: ${realtimeFactor.toFixed(2)}x (1 hour audio in ${(3600 / realtimeFactor / 60).toFixed(1)} minutes)`);

      return {
        segments: allSegments,
        text: allSegments.map(s => s.text).join(' '),
        language: detectedLanguage,
        duration: totalDuration,
      };
    } finally {
      // Cleanup temp directory
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  }

  /**
   * Estimate remaining time based on previous chunk processing times
   */
  private estimateRemaining(chunkTimes: number[], remainingChunks: number): number {
    if (chunkTimes.length === 0) return 0;
    const avgTime = chunkTimes.reduce((a, b) => a + b, 0) / chunkTimes.length;
    return avgTime * remainingChunks;
  }

  /**
   * Check if whisper is available and ready
   */
  async isAvailable(): Promise<boolean> {
    const whisperPath = this.getWhisperBinaryPath();
    if (!fsSync.existsSync(whisperPath)) {
      return false;
    }

    // Check if at least one model is downloaded
    const defaultModel = this.modelManager.getDefaultModel();
    return defaultModel !== null;
  }

  /**
   * Check if whisper binary is installed
   */
  isWhisperInstalled(): boolean {
    return fsSync.existsSync(this.getWhisperBinaryPath());
  }

  /**
   * Download and install whisper binary
   */
  async installWhisper(onProgress?: (percent: number) => void): Promise<void> {
    const platform = process.platform;
    const arch = process.arch;

    const downloadUrl = this.getDownloadUrl(platform, arch);
    if (!downloadUrl) {
      throw new Error(this.getInstallInstructions());
    }

    // Create directories
    const whisperDir = path.join(this.binDir, 'whisper');
    await fs.mkdir(whisperDir, { recursive: true });

    const tempDir = path.join(os.tmpdir(), `whisper-download-${Date.now()}`);
    await fs.mkdir(tempDir, { recursive: true });

    const archivePath = path.join(tempDir, 'whisper.zip');

    try {
      // Download
      await this.downloadFile(downloadUrl, archivePath, onProgress);

      // Extract
      await extractZip(archivePath, { dir: tempDir });

      // Find and copy binary
      const binaryName = platform === 'win32' ? 'main.exe' : 'main';
      const foundBinary = await this.findFile(tempDir, binaryName);

      if (!foundBinary) {
        throw new Error('Бинарник whisper не найден в архиве');
      }

      const destPath = this.getWhisperBinaryPath();
      await fs.copyFile(foundBinary, destPath);

      // Make executable on Unix
      if (platform !== 'win32') {
        await fs.chmod(destPath, 0o755);
      }
    } finally {
      // Cleanup temp dir
      await fs.rm(tempDir, { recursive: true, force: true });
    }
  }

  /**
   * Get path to whisper binary
   * Checks multiple locations: bundled, Homebrew, system PATH
   */
  getWhisperBinaryPath(): string {
    // 1. Check bundled binary first
    const binaryName = process.platform === 'win32' ? 'main.exe' : 'main';
    const bundledPath = path.join(this.binDir, 'whisper', binaryName);
    if (fsSync.existsSync(bundledPath)) {
      return bundledPath;
    }

    // 2. Check Homebrew location (macOS)
    if (process.platform === 'darwin') {
      // Apple Silicon Homebrew
      const homebrewArmCli = '/opt/homebrew/bin/whisper-cli';
      if (fsSync.existsSync(homebrewArmCli)) {
        return homebrewArmCli;
      }
      // Intel Homebrew
      const homebrewIntelCli = '/usr/local/bin/whisper-cli';
      if (fsSync.existsSync(homebrewIntelCli)) {
        return homebrewIntelCli;
      }
    }

    // 3. Check common Linux locations
    if (process.platform === 'linux') {
      const linuxPaths = ['/usr/bin/whisper-cpp', '/usr/local/bin/whisper-cpp'];
      for (const p of linuxPaths) {
        if (fsSync.existsSync(p)) {
          return p;
        }
      }
    }

    // Return bundled path as default (even if doesn't exist)
    return bundledPath;
  }

  private getDownloadUrl(platform: NodeJS.Platform, arch: string): string | null {
    const baseUrl = 'https://github.com/ggerganov/whisper.cpp/releases/latest/download';

    // Only Windows has official pre-built binaries
    if (platform === 'win32' && (arch === 'x64' || arch === 'arm64')) {
      return `${baseUrl}/whisper-bin-x64.zip`;
    }

    return null;
  }

  /**
   * Get installation instructions for the current platform
   */
  getInstallInstructions(): string {
    const platform = process.platform;

    if (platform === 'darwin') {
      return 'Установите через Homebrew: brew install whisper-cpp';
    }
    if (platform === 'linux') {
      return 'Установите whisper-cpp через пакетный менеджер или соберите из исходников: https://github.com/ggerganov/whisper.cpp';
    }
    return 'Нажмите кнопку "Установить" для скачивания';
  }

  /**
   * Check if automatic installation is available for this platform
   */
  canAutoInstall(): boolean {
    return process.platform === 'win32';
  }

  private async runWhisper(
    whisperPath: string,
    modelPath: string,
    audioPath: string,
  ): Promise<TranscriptResult> {
    return new Promise((resolve, reject) => {
      const args = [
        '-m', modelPath,
        '-f', audioPath,
        '-oj',           // JSON output
        '-l', 'auto',    // Auto-detect language
      ];

      const proc: ChildProcess = spawn(whisperPath, args, {
        stdio: ['ignore', 'pipe', 'pipe'],
      });

      let stdout = '';
      let stderr = '';

      proc.stdout?.on('data', (data: Buffer) => {
        stdout += data.toString();
      });

      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      proc.on('close', (code: number | null) => {
        if (code === 0) {
          try {
            const result = this.parseOutput(stdout, audioPath);
            resolve(result);
          } catch (err) {
            reject(new Error(`Ошибка парсинга: ${err}`));
          }
        } else {
          reject(new Error(`Whisper завершился с кодом ${code}: ${stderr}`));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Не удалось запустить whisper: ${err.message}`));
      });
    });
  }

  private parseOutput(stdout: string, audioPath: string): TranscriptResult {
    // Try to parse stdout as JSON
    try {
      const json = JSON.parse(stdout) as WhisperJsonOutput;
      return this.convertJsonOutput(json);
    } catch {
      // Not JSON in stdout
    }

    // Try to read JSON file created by whisper
    const jsonPath = audioPath + '.json';
    if (fsSync.existsSync(jsonPath)) {
      try {
        const content = fsSync.readFileSync(jsonPath, 'utf-8');
        const json = JSON.parse(content) as WhisperJsonOutput;
        return this.convertJsonOutput(json);
      } catch {
        // Failed to parse JSON file
      }
    }

    // Fallback: parse text output
    return this.parseTextOutput(stdout);
  }

  private convertJsonOutput(json: WhisperJsonOutput): TranscriptResult {
    const segments: TranscriptSegment[] = json.transcription.map((item) => ({
      start: item.offsets.from / 1000,
      end: item.offsets.to / 1000,
      text: item.text.trim(),
    }));

    const text = segments.map((s) => s.text).join(' ');
    const duration = segments.length > 0 ? segments[segments.length - 1].end : 0;

    return {
      segments,
      text,
      language: 'auto',
      duration,
    };
  }

  private parseTextOutput(output: string): TranscriptResult {
    // Format: [00:00:00.000 --> 00:00:05.000]  Text here
    const segments: TranscriptSegment[] = [];
    const timeRegex = /\[(\d{2}):(\d{2}):(\d{2})\.(\d{3})\s*-->\s*(\d{2}):(\d{2}):(\d{2})\.(\d{3})\]\s*(.*)/g;

    let match;
    while ((match = timeRegex.exec(output)) !== null) {
      const start =
        parseInt(match[1]) * 3600 +
        parseInt(match[2]) * 60 +
        parseInt(match[3]) +
        parseInt(match[4]) / 1000;

      const end =
        parseInt(match[5]) * 3600 +
        parseInt(match[6]) * 60 +
        parseInt(match[7]) +
        parseInt(match[8]) / 1000;

      segments.push({
        start,
        end,
        text: match[9].trim(),
      });
    }

    const text = segments.map((s) => s.text).join(' ');
    const duration = segments.length > 0 ? segments[segments.length - 1].end : 0;

    return {
      segments,
      text,
      language: 'auto',
      duration,
    };
  }

  private async downloadFile(
    url: string,
    destPath: string,
    onProgress?: (percent: number) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const makeRequest = (requestUrl: string, redirectCount = 0) => {
        if (redirectCount > 5) {
          reject(new Error('Слишком много редиректов'));
          return;
        }

        https.get(requestUrl, (response) => {
          if (response.statusCode === 301 || response.statusCode === 302) {
            const redirectUrl = response.headers.location;
            if (redirectUrl) {
              makeRequest(redirectUrl, redirectCount + 1);
              return;
            }
          }

          if (response.statusCode !== 200) {
            reject(new Error(`HTTP ${response.statusCode}`));
            return;
          }

          const totalSize = parseInt(response.headers['content-length'] || '0', 10);
          let downloadedSize = 0;

          const fileStream = fsSync.createWriteStream(destPath);

          response.on('data', (chunk: Buffer) => {
            downloadedSize += chunk.length;
            if (onProgress && totalSize > 0) {
              onProgress(Math.round((downloadedSize / totalSize) * 100));
            }
          });

          response.pipe(fileStream);

          fileStream.on('finish', () => {
            fileStream.close();
            resolve();
          });

          fileStream.on('error', reject);
          response.on('error', reject);
        }).on('error', reject);
      };

      makeRequest(url);
    });
  }

  private async findFile(dir: string, name: string): Promise<string | null> {
    const search = async (searchDir: string): Promise<string | null> => {
      const entries = await fs.readdir(searchDir, { withFileTypes: true });

      for (const entry of entries) {
        const fullPath = path.join(searchDir, entry.name);

        if (entry.isDirectory()) {
          const found = await search(fullPath);
          if (found) return found;
        } else if (entry.name === name) {
          return fullPath;
        }
      }

      return null;
    };

    return search(dir);
  }

  private async safeUnlink(filePath: string): Promise<void> {
    try {
      await fs.unlink(filePath);
    } catch {
      // Ignore
    }
  }
}
