import { promises as fs } from 'fs';
import path from 'path';
import type { Recording, RecordingMetadata, TranscriptResult, SummaryType, DiarizationMetrics, DiarizationEngine } from '../../shared/types.js';

export class RecordingsService {
  private userDataPath: string;

  constructor(userDataPath: string) {
    this.userDataPath = userDataPath;
  }

  private getRecordingsDir(): string {
    return path.join(this.userDataPath, 'recordings');
  }

  async getRecordings(): Promise<Recording[]> {
    const recordingsDir = this.getRecordingsDir();
    const recordings: Recording[] = [];

    try {
      // Check if recordings directory exists
      await fs.access(recordingsDir);
    } catch {
      // Directory doesn't exist, return empty array
      return [];
    }

    // Get all date folders
    const dateFolders = await fs.readdir(recordingsDir);

    for (const dateFolder of dateFolders) {
      const dateFolderPath = path.join(recordingsDir, dateFolder);
      const stat = await fs.stat(dateFolderPath);

      if (!stat.isDirectory()) continue;

      // Get all JSON files in this folder
      const files = await fs.readdir(dateFolderPath);
      // Filter only metadata JSON files (exclude .transcript.json and .summary.json)
      const jsonFiles = files.filter((f) =>
        f.endsWith('.json') && !f.includes('.transcript.') && !f.includes('.summary.')
      );

      for (const jsonFile of jsonFiles) {
        try {
          const jsonPath = path.join(dateFolderPath, jsonFile);
          const content = await fs.readFile(jsonPath, 'utf-8');
          const metadata: RecordingMetadata = JSON.parse(content);

          // Skip files without required fields
          if (!metadata.id || !metadata.filename) {
            console.error(`Invalid metadata file (missing id or filename): ${jsonFile}`);
            continue;
          }

          // Convert metadata to Recording
          const recording: Recording = {
            id: metadata.id,
            filename: metadata.filename,
            duration: metadata.duration,
            createdAt: new Date(metadata.createdAt),
            hasTranscript: metadata.hasTranscript,
            speakerNames: metadata.speakerNames,
            imported: metadata.imported,
            transcriptionTime: metadata.transcriptionTime,
            diarizationTime: metadata.diarizationTime,
            summarizationTimes: metadata.summarizationTimes,
          };

          recordings.push(recording);
        } catch (err) {
          // Skip invalid JSON files
          console.error(`Failed to read metadata: ${jsonFile}`, err);
        }
      }
    }

    // Sort by createdAt descending (newest first)
    recordings.sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime());

    return recordings;
  }

  private async findRecordingById(id: string): Promise<{ metadata: RecordingMetadata; folderPath: string; jsonPath: string } | null> {
    const recordingsDir = this.getRecordingsDir();

    try {
      await fs.access(recordingsDir);
    } catch {
      return null;
    }

    const dateFolders = await fs.readdir(recordingsDir);

    for (const dateFolder of dateFolders) {
      const dateFolderPath = path.join(recordingsDir, dateFolder);
      const stat = await fs.stat(dateFolderPath);

      if (!stat.isDirectory()) continue;

      const files = await fs.readdir(dateFolderPath);
      // Filter only metadata JSON files (exclude .transcript.json and .summary.json)
      const jsonFiles = files.filter((f) =>
        f.endsWith('.json') && !f.includes('.transcript.') && !f.includes('.summary.')
      );

      for (const jsonFile of jsonFiles) {
        const jsonPath = path.join(dateFolderPath, jsonFile);

        try {
          const content = await fs.readFile(jsonPath, 'utf-8');
          const metadata: RecordingMetadata = JSON.parse(content);

          if (metadata.id === id) {
            // Validate required fields
            if (!metadata.filename) {
              console.error(`Recording ${id} has no filename in metadata`);
              return null;
            }
            return { metadata, folderPath: dateFolderPath, jsonPath };
          }
        } catch {
          // Skip invalid files
        }
      }
    }

    return null;
  }

  async getRecordingById(id: string): Promise<Recording | null> {
    const result = await this.findRecordingById(id);
    if (!result) return null;

    const { metadata } = result;
    return {
      id: metadata.id,
      filename: metadata.filename,
      duration: metadata.duration,
      createdAt: new Date(metadata.createdAt),
      hasTranscript: metadata.hasTranscript,
      speakerNames: metadata.speakerNames,
      imported: metadata.imported,
      transcriptionTime: metadata.transcriptionTime,
      diarizationTime: metadata.diarizationTime,
      summarizationTimes: metadata.summarizationTimes,
    };
  }

  async getRecordingAudio(id: string): Promise<string> {
    const result = await this.findRecordingById(id);
    if (!result) {
      throw new Error(`Recording not found: ${id}`);
    }

    const { metadata, folderPath } = result;
    const audioPath = path.join(folderPath, metadata.filename);

    const audioBuffer = await fs.readFile(audioPath);
    const base64 = audioBuffer.toString('base64');

    return `data:audio/webm;codecs=opus;base64,${base64}`;
  }

  async getRecordingPath(id: string): Promise<string | null> {
    const result = await this.findRecordingById(id);
    if (!result) return null;

    const { metadata, folderPath } = result;
    return path.join(folderPath, metadata.filename);
  }

  async deleteRecording(id: string): Promise<void> {
    const result = await this.findRecordingById(id);
    if (!result) {
      throw new Error(`Recording not found: ${id}`);
    }

    const { metadata, folderPath, jsonPath } = result;
    const webmPath = path.join(folderPath, metadata.filename);

    // Delete JSON
    await fs.unlink(jsonPath);

    // Delete WebM
    try {
      await fs.unlink(webmPath);
    } catch {
      // WebM file might not exist
    }

    // Delete transcript if exists
    if (metadata.transcriptPath) {
      try {
        await fs.unlink(metadata.transcriptPath);
      } catch {
        // Transcript file might not exist
      }
    }

    // Try to remove empty date folder
    try {
      const remainingFiles = await fs.readdir(folderPath);
      if (remainingFiles.length === 0) {
        await fs.rmdir(folderPath);
      }
    } catch {
      // Folder not empty or other error
    }
  }

  async saveTranscript(id: string, transcript: TranscriptResult): Promise<void> {
    const result = await this.findRecordingById(id);
    if (!result) {
      throw new Error(`Recording not found: ${id}`);
    }

    const { metadata, folderPath, jsonPath } = result;

    // Save transcript JSON next to audio file
    const transcriptFilename = metadata.filename.replace(/\.[^.]+$/, '.transcript.json');
    const transcriptPath = path.join(folderPath, transcriptFilename);
    await fs.writeFile(transcriptPath, JSON.stringify(transcript, null, 2), 'utf-8');

    // Update metadata
    metadata.hasTranscript = true;
    metadata.transcriptPath = transcriptPath;
    await fs.writeFile(jsonPath, JSON.stringify(metadata, null, 2), 'utf-8');
  }

  async getTranscript(id: string): Promise<TranscriptResult | null> {
    const result = await this.findRecordingById(id);
    if (!result) return null;

    const { metadata } = result;
    if (!metadata.transcriptPath) return null;

    try {
      const content = await fs.readFile(metadata.transcriptPath, 'utf-8');
      return JSON.parse(content) as TranscriptResult;
    } catch {
      return null;
    }
  }

  async saveSpeakerNames(id: string, speakerNames: Record<string, string>): Promise<void> {
    const result = await this.findRecordingById(id);
    if (!result) {
      throw new Error(`Recording not found: ${id}`);
    }

    const { metadata, jsonPath } = result;
    metadata.speakerNames = speakerNames;
    await fs.writeFile(jsonPath, JSON.stringify(metadata, null, 2), 'utf-8');
  }

  /**
   * Update time metrics for a recording
   */
  async updateTimeMetrics(
    id: string,
    metrics: {
      transcriptionTime?: number;
      diarizationTime?: number;
      summarizationTime?: { type: SummaryType; time: number };
      diarizationMetrics?: DiarizationMetrics;
      diarizationEngine?: DiarizationEngine;
    },
  ): Promise<void> {
    const result = await this.findRecordingById(id);
    if (!result) {
      throw new Error(`Recording not found: ${id}`);
    }

    const { metadata, jsonPath } = result;

    // Update transcription time
    if (metrics.transcriptionTime !== undefined) {
      metadata.transcriptionTime = metrics.transcriptionTime;
    }

    // Update diarization time
    if (metrics.diarizationTime !== undefined) {
      metadata.diarizationTime = metrics.diarizationTime;
    }

    // Update detailed diarization metrics
    if (metrics.diarizationMetrics !== undefined) {
      metadata.diarizationMetrics = metrics.diarizationMetrics;
    }

    // Update diarization engine used
    if (metrics.diarizationEngine !== undefined) {
      metadata.diarizationEngine = metrics.diarizationEngine;
    }

    // Update summarization time for specific type
    if (metrics.summarizationTime) {
      const existingTimes = metadata.summarizationTimes || {};
      existingTimes[metrics.summarizationTime.type] = metrics.summarizationTime.time;
      metadata.summarizationTimes = existingTimes;
    }

    await fs.writeFile(jsonPath, JSON.stringify(metadata, null, 2), 'utf-8');
  }
}
