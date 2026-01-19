import { promises as fs } from 'fs';
import path from 'path';
import os from 'os';
import type { WhisperXModelInfo } from '../../shared/types.js';

// Модели faster-whisper (используемые WhisperX)
const WHISPERX_MODELS: Array<{ id: string; name: string; size: number }> = [
  { id: 'large-v3', name: 'Large V3', size: 3_000_000_000 },
  { id: 'large-v2', name: 'Large V2', size: 3_000_000_000 },
  { id: 'medium', name: 'Medium', size: 1_500_000_000 },
  { id: 'small', name: 'Small', size: 500_000_000 },
  { id: 'base', name: 'Base', size: 150_000_000 },
  { id: 'tiny', name: 'Tiny', size: 75_000_000 },
];

/**
 * Manager for WhisperX models
 * WhisperX uses HuggingFace cache for models (~/.cache/huggingface/hub/)
 * Models are downloaded automatically on first use
 */
export class WhisperXModelManager {
  private cacheDir: string;

  constructor() {
    this.cacheDir = this.getHuggingFaceCache();
  }

  /**
   * Get HuggingFace cache directory
   */
  private getHuggingFaceCache(): string {
    // Check for custom HF_HOME
    if (process.env.HF_HOME) {
      return path.join(process.env.HF_HOME, 'hub');
    }

    // Default: ~/.cache/huggingface/hub
    return path.join(os.homedir(), '.cache', 'huggingface', 'hub');
  }

  /**
   * Get all available models with download status
   */
  async getModels(): Promise<WhisperXModelInfo[]> {
    const models: WhisperXModelInfo[] = [];

    for (const model of WHISPERX_MODELS) {
      const downloaded = await this.isModelDownloaded(model.id);
      const modelPath = downloaded ? this.getModelPath(model.id) : undefined;

      models.push({
        id: model.id,
        name: model.name,
        size: model.size,
        downloaded,
        path: modelPath,
      });
    }

    return models;
  }

  /**
   * Check if a model is downloaded
   * WhisperX/faster-whisper stores models as:
   * ~/.cache/huggingface/hub/models--Systran--faster-whisper-{model}/
   */
  async isModelDownloaded(modelId: string): Promise<boolean> {
    const modelDir = this.getModelDir(modelId);

    try {
      const stat = await fs.stat(modelDir);
      if (!stat.isDirectory()) return false;

      // Check for model.bin or config.json to verify it's actually downloaded
      const files = await fs.readdir(modelDir);

      // Look for snapshots directory with actual model files
      if (files.includes('snapshots')) {
        const snapshotsDir = path.join(modelDir, 'snapshots');
        const snapshots = await fs.readdir(snapshotsDir);

        if (snapshots.length > 0) {
          const latestSnapshot = path.join(snapshotsDir, snapshots[0]);
          const snapshotFiles = await fs.readdir(latestSnapshot);
          // Check for model.bin which indicates the model is fully downloaded
          return snapshotFiles.includes('model.bin');
        }
      }

      return false;
    } catch {
      return false;
    }
  }

  /**
   * Get the model directory path
   */
  private getModelDir(modelId: string): string {
    // faster-whisper models are stored as: models--Systran--faster-whisper-{model}
    return path.join(this.cacheDir, `models--Systran--faster-whisper-${modelId}`);
  }

  /**
   * Get the model path for a downloaded model
   */
  private getModelPath(modelId: string): string {
    return this.getModelDir(modelId);
  }

  /**
   * Delete a downloaded model
   */
  async deleteModel(modelId: string): Promise<void> {
    const modelDir = this.getModelDir(modelId);

    try {
      await fs.rm(modelDir, { recursive: true, force: true });
      console.log(`[WhisperXModelManager] Deleted model: ${modelId}`);
    } catch (error) {
      console.error(`[WhisperXModelManager] Failed to delete model ${modelId}:`, error);
      throw error;
    }
  }

  /**
   * Get model info by ID
   */
  getModelById(modelId: string): { id: string; name: string; size: number } | undefined {
    return WHISPERX_MODELS.find((m) => m.id === modelId);
  }
}
