import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import { spawn, ChildProcess } from 'child_process';
import ffmpegPath from 'ffmpeg-static';

// Константа для разбиения на чанки
export const CHUNK_DURATION_MINUTES = 5;
export const CHUNK_DURATION_SECONDS = CHUNK_DURATION_MINUTES * 60; // 300

export class AudioConverter {
  /**
   * Convert audio file to WAV 16kHz mono (required by whisper)
   */
  async convertToWav(inputPath: string, outputPath: string): Promise<void> {
    const ffmpeg = this.getFfmpegPath();
    if (!ffmpeg) {
      throw new Error('ffmpeg-static binary not found');
    }

    return new Promise((resolve, reject) => {
      const args = [
        '-i', inputPath,
        '-ar', '16000',      // Sample rate 16kHz
        '-ac', '1',          // Mono
        '-f', 'wav',         // Output format
        '-y',                // Overwrite output
        outputPath,
      ];

      const proc: ChildProcess = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });

      let stderr = '';
      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      proc.on('close', (code: number | null) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`FFmpeg failed with code ${code}: ${stderr}`));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Failed to run FFmpeg: ${err.message}`));
      });
    });
  }

  /**
   * Check if ffmpeg is available
   */
  isInstalled(): boolean {
    return ffmpegPath !== null;
  }

  /**
   * Get path to ffmpeg binary
   */
  getFfmpegPath(): string | null {
    return ffmpegPath;
  }

  /**
   * Create a temporary WAV file path
   */
  createTempWavPath(recordingId: string): string {
    return path.join(os.tmpdir(), `whisper-${recordingId}-${Date.now()}.wav`);
  }

  /**
   * Clean up temporary file
   */
  async cleanupTemp(filePath: string): Promise<void> {
    try {
      await fs.unlink(filePath);
    } catch {
      // Ignore errors during cleanup
    }
  }

  /**
   * Get audio duration in seconds using FFmpeg
   */
  async getAudioDuration(inputPath: string): Promise<number> {
    const ffmpeg = this.getFfmpegPath();
    if (!ffmpeg) {
      throw new Error('ffmpeg-static binary not found');
    }

    return new Promise((resolve, reject) => {
      const args = [
        '-i', inputPath,
        '-f', 'null',
        '-',
      ];

      const proc: ChildProcess = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });

      let stderr = '';
      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      proc.on('close', () => {
        // Parse duration from FFmpeg output: "Duration: 00:05:30.00" or "Duration: 01:30:45.50"
        const match = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})\.(\d{2})/);
        if (match) {
          const hours = parseInt(match[1], 10);
          const minutes = parseInt(match[2], 10);
          const seconds = parseInt(match[3], 10);
          const centiseconds = parseInt(match[4], 10);
          resolve(hours * 3600 + minutes * 60 + seconds + centiseconds / 100);
        } else {
          reject(new Error('Could not determine audio duration'));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Failed to run FFmpeg: ${err.message}`));
      });
    });
  }

  /**
   * Split audio file into chunks of specified duration
   * Returns array of paths to chunk files
   */
  async splitAudio(
    inputPath: string,
    outputDir: string,
    chunkDurationSeconds: number,
  ): Promise<string[]> {
    const duration = await this.getAudioDuration(inputPath);
    const numChunks = Math.ceil(duration / chunkDurationSeconds);
    const chunkPaths: string[] = [];

    console.log(`[AudioConverter] Splitting audio into ${numChunks} chunks (duration: ${duration.toFixed(1)}s)`);

    for (let i = 0; i < numChunks; i++) {
      const startTime = i * chunkDurationSeconds;
      const chunkPath = path.join(outputDir, `chunk_${i.toString().padStart(3, '0')}.wav`);

      await this.extractChunk(inputPath, chunkPath, startTime, chunkDurationSeconds);
      chunkPaths.push(chunkPath);
    }

    return chunkPaths;
  }

  /**
   * Extract a single chunk from audio file
   */
  private async extractChunk(
    inputPath: string,
    outputPath: string,
    startSeconds: number,
    durationSeconds: number,
  ): Promise<void> {
    const ffmpeg = this.getFfmpegPath();
    if (!ffmpeg) {
      throw new Error('ffmpeg-static binary not found');
    }

    return new Promise((resolve, reject) => {
      const args = [
        '-ss', startSeconds.toString(),
        '-i', inputPath,
        '-t', durationSeconds.toString(),
        '-ar', '16000',      // Sample rate 16kHz
        '-ac', '1',          // Mono
        '-f', 'wav',         // Output format
        '-y',                // Overwrite output
        outputPath,
      ];

      const proc: ChildProcess = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });

      let stderr = '';
      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      proc.on('close', (code: number | null) => {
        if (code === 0) {
          resolve();
        } else {
          reject(new Error(`FFmpeg chunk extraction failed with code ${code}: ${stderr}`));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Failed to run FFmpeg: ${err.message}`));
      });
    });
  }
}
