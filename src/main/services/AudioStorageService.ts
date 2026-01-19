import { promises as fs } from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { Recording, RecordingMetadata } from '../../shared/types.js';

export class AudioStorageService {
  private chunks: Buffer[] = [];
  private startTime: Date | null = null;
  private userDataPath: string;

  constructor(userDataPath: string) {
    this.userDataPath = userDataPath;
  }

  startRecording(filename?: string): void {
    this.chunks = [];
    this.startTime = new Date();
  }

  addChunk(chunk: Buffer): void {
    this.chunks.push(chunk);
  }

  async stopRecording(): Promise<Recording> {
    if (!this.startTime) {
      throw new Error('Recording not started');
    }

    const endTime = new Date();
    const duration = Math.round((endTime.getTime() - this.startTime.getTime()) / 1000);

    // Concatenate all chunks
    const audioBuffer = Buffer.concat(this.chunks);

    // Generate paths
    const dateStr = this.formatDate(this.startTime);
    const timeStr = this.formatTime(this.startTime);
    const recordingDir = path.join(this.getRecordingsDir(), dateStr);
    const filename = `${timeStr}.webm`;
    const webmPath = path.join(recordingDir, filename);
    const jsonPath = path.join(recordingDir, `${timeStr}.json`);

    // Ensure directory exists
    await fs.mkdir(recordingDir, { recursive: true });

    // Save audio file
    await fs.writeFile(webmPath, audioBuffer);

    // Generate ID and create metadata
    const id = crypto.randomUUID();
    const metadata: RecordingMetadata = {
      id,
      filename,
      duration,
      createdAt: this.startTime.toISOString(),
      hasTranscript: false,
      transcriptPath: null,
    };

    // Save metadata JSON
    await fs.writeFile(jsonPath, JSON.stringify(metadata, null, 2));

    // Create Recording object to return
    const recording: Recording = {
      id,
      filename,
      duration,
      createdAt: this.startTime,
      hasTranscript: false,
    };

    // Reset state
    this.chunks = [];
    this.startTime = null;

    return recording;
  }

  getRecordingsDir(): string {
    return path.join(this.userDataPath, 'recordings');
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
}
