import { promises as fs, createReadStream, createWriteStream } from 'fs';
import path from 'path';
import crypto from 'crypto';
import { spawn, type ChildProcess } from 'child_process';
import ffmpegPath from 'ffmpeg-static';
import type { Recording, RecordingMetadata } from '../../shared/types.js';

export interface ImportResult {
  success: boolean;
  recording?: Recording;
  error?: string;
}

export interface ImportProgress {
  stage: 'copying' | 'converting' | 'analyzing' | 'saving';
  percent: number;
}

const SUPPORTED_AUDIO_EXTENSIONS = ['.mp3', '.wav', '.m4a', '.ogg', '.webm', '.flac'];
const SUPPORTED_VIDEO_EXTENSIONS = ['.mp4', '.mkv', '.avi'];
const ALL_SUPPORTED_EXTENSIONS = [...SUPPORTED_AUDIO_EXTENSIONS, ...SUPPORTED_VIDEO_EXTENSIONS];

// Размер файла для показа прогресса копирования (100MB)
const LARGE_FILE_THRESHOLD = 100 * 1024 * 1024;

export class ImportService {
  private userDataPath: string;

  constructor(userDataPath: string) {
    this.userDataPath = userDataPath;
  }

  /**
   * Проверяет, поддерживается ли формат файла
   */
  isSupportedFormat(filePath: string): boolean {
    const ext = path.extname(filePath).toLowerCase();
    return ALL_SUPPORTED_EXTENSIONS.includes(ext);
  }

  /**
   * Возвращает список поддерживаемых расширений
   */
  getSupportedExtensions(): string[] {
    return ALL_SUPPORTED_EXTENSIONS;
  }

  /**
   * Получает длительность аудио/видео файла через FFmpeg
   */
  async getDuration(filePath: string): Promise<number> {
    const ffmpeg = ffmpegPath;
    if (!ffmpeg) {
      throw new Error('FFmpeg не найден');
    }

    return new Promise((resolve, reject) => {
      // Используем ffmpeg с -i для получения информации о файле
      const args = [
        '-i', filePath,
        '-f', 'null',
        '-'
      ];

      const proc: ChildProcess = spawn(ffmpeg, args, { stdio: ['ignore', 'pipe', 'pipe'] });

      let stderr = '';

      proc.stderr?.on('data', (data: Buffer) => {
        stderr += data.toString();
      });

      proc.on('close', () => {
        // FFmpeg выводит информацию о длительности в stderr
        // Формат: Duration: HH:MM:SS.ms или time=HH:MM:SS.ms
        const durationMatch = stderr.match(/Duration:\s*(\d{2}):(\d{2}):(\d{2})\.(\d+)/);
        if (durationMatch) {
          const hours = parseInt(durationMatch[1], 10);
          const minutes = parseInt(durationMatch[2], 10);
          const seconds = parseInt(durationMatch[3], 10);
          const duration = hours * 3600 + minutes * 60 + seconds;
          resolve(duration);
        } else {
          // Попробуем найти time= в выводе (используется при конвертации)
          const timeMatch = stderr.match(/time=(\d{2}):(\d{2}):(\d{2})\.(\d+)/g);
          if (timeMatch && timeMatch.length > 0) {
            const lastTime = timeMatch[timeMatch.length - 1];
            const match = lastTime.match(/time=(\d{2}):(\d{2}):(\d{2})\.(\d+)/);
            if (match) {
              const hours = parseInt(match[1], 10);
              const minutes = parseInt(match[2], 10);
              const seconds = parseInt(match[3], 10);
              const duration = hours * 3600 + minutes * 60 + seconds;
              resolve(duration);
              return;
            }
          }
          reject(new Error('Не удалось определить длительность файла'));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Ошибка FFmpeg: ${err.message}`));
      });
    });
  }

  /**
   * Конвертирует аудио/видео в WebM (извлекает аудио)
   */
  async convertToWebm(inputPath: string, outputPath: string): Promise<void> {
    const ffmpeg = ffmpegPath;
    if (!ffmpeg) {
      throw new Error('FFmpeg не найден');
    }

    return new Promise((resolve, reject) => {
      const args = [
        '-i', inputPath,
        '-vn',                // Без видео
        '-acodec', 'libopus',
        '-b:a', '128k',
        '-y',                 // Перезаписать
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
          reject(new Error(`Конвертация не удалась: ${stderr}`));
        }
      });

      proc.on('error', (err: Error) => {
        reject(new Error(`Ошибка FFmpeg: ${err.message}`));
      });
    });
  }

  /**
   * Импортирует внешний аудиофайл
   */
  async importAudioFile(
    sourcePath: string,
    onProgress?: (progress: ImportProgress) => void
  ): Promise<ImportResult> {
    try {
      // Проверяем формат
      if (!this.isSupportedFormat(sourcePath)) {
        return { success: false, error: 'Неподдерживаемый формат файла' };
      }

      const ext = path.extname(sourcePath).toLowerCase();

      // Используем текущее время как timestamp импорта
      const importDate = new Date();
      const dateStr = this.formatDate(importDate);
      const timeStr = this.formatTime(importDate);

      const recordingsDir = path.join(this.userDataPath, 'recordings');
      const dateFolderPath = path.join(recordingsDir, dateStr);

      // Создаем папку если нужно
      await fs.mkdir(dateFolderPath, { recursive: true });

      const targetFilename = `${timeStr}.webm`;
      const targetPath = path.join(dateFolderPath, targetFilename);
      const jsonPath = path.join(dateFolderPath, `${timeStr}.json`);

      // Шаг 1: Копирование или конвертация
      if (ext === '.webm') {
        // WebM можно просто скопировать
        onProgress?.({ stage: 'copying', percent: 0 });
        await this.copyFileWithProgress(sourcePath, targetPath, (copyPercent) => {
          // Копирование занимает 0-50% общего прогресса
          onProgress?.({ stage: 'copying', percent: Math.round(copyPercent * 0.5) });
        });
      } else {
        // Все остальные форматы конвертируем
        onProgress?.({ stage: 'converting', percent: 10 });
        await this.convertToWebm(sourcePath, targetPath);
      }

      onProgress?.({ stage: 'analyzing', percent: 60 });

      // Шаг 2: Получаем длительность
      const duration = await this.getDuration(targetPath);

      onProgress?.({ stage: 'saving', percent: 80 });

      // Шаг 3: Создаем метаданные
      const id = crypto.randomUUID();
      const metadata: RecordingMetadata = {
        id,
        filename: targetFilename,
        duration,
        createdAt: importDate.toISOString(),
        hasTranscript: false,
        transcriptPath: null,
        imported: true,
      };

      await fs.writeFile(jsonPath, JSON.stringify(metadata, null, 2), 'utf-8');

      onProgress?.({ stage: 'saving', percent: 100 });

      const recording: Recording = {
        id,
        filename: targetFilename,
        duration,
        createdAt: importDate,
        hasTranscript: false,
        imported: true,
      };

      return { success: true, recording };
    } catch (error) {
      return {
        success: false,
        error: error instanceof Error ? error.message : 'Неизвестная ошибка импорта',
      };
    }
  }

  private formatDate(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private formatTime(date: Date): string {
    const hours = String(date.getHours()).padStart(2, '0');
    const minutes = String(date.getMinutes()).padStart(2, '0');
    const seconds = String(date.getSeconds()).padStart(2, '0');
    return `${hours}-${minutes}-${seconds}`;
  }

  /**
   * Копирует файл с отслеживанием прогресса для больших файлов
   */
  private async copyFileWithProgress(
    sourcePath: string,
    targetPath: string,
    onProgress?: (percent: number) => void
  ): Promise<void> {
    const stats = await fs.stat(sourcePath);
    const totalSize = stats.size;

    // Для маленьких файлов используем обычное копирование
    if (totalSize < LARGE_FILE_THRESHOLD) {
      await fs.copyFile(sourcePath, targetPath);
      return;
    }

    // Для больших файлов используем потоковое копирование с прогрессом
    return new Promise((resolve, reject) => {
      const readStream = createReadStream(sourcePath);
      const writeStream = createWriteStream(targetPath);

      let copiedSize = 0;
      let lastReportedPercent = 0;

      readStream.on('data', (chunk: Buffer | string) => {
        copiedSize += Buffer.isBuffer(chunk) ? chunk.length : Buffer.byteLength(chunk);
        const percent = Math.round((copiedSize / totalSize) * 100);

        // Сообщаем о прогрессе каждые 5%
        if (percent >= lastReportedPercent + 5) {
          lastReportedPercent = percent;
          onProgress?.(percent);
        }
      });

      readStream.on('error', (err) => {
        writeStream.destroy();
        reject(err);
      });

      writeStream.on('error', (err) => {
        readStream.destroy();
        reject(err);
      });

      writeStream.on('finish', () => {
        onProgress?.(100);
        resolve();
      });

      readStream.pipe(writeStream);
    });
  }
}
