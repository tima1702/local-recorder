import { promises as fs } from 'fs';
import * as fsSync from 'fs';
import path from 'path';
import https from 'https';
import extractZip from 'extract-zip';
import { exec } from 'child_process';
import { promisify } from 'util';

const execAsync = promisify(exec);

export interface DiarizationModelInfo {
  id: string;
  name: string;
  type: 'segmentation' | 'embedding';
  size: number; // bytes
  downloaded: boolean;
  path?: string;
  description: string;
}

interface DiarizationModelDefinition {
  id: string;
  name: string;
  type: 'segmentation' | 'embedding';
  filename: string;
  size: number;
  url: string;
  description: string;
  // For archives that need extraction
  archiveType?: 'tar.bz2' | 'zip';
  modelFileInArchive?: string;
}

const MODELS: DiarizationModelDefinition[] = [
  {
    id: 'pyannote-segmentation-3-0',
    name: 'Pyannote Segmentation 3.0',
    type: 'segmentation',
    filename: 'sherpa-onnx-pyannote-segmentation-3-0',
    size: 6 * 1024 * 1024, // ~6 MB
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-segmentation-models/sherpa-onnx-pyannote-segmentation-3-0.tar.bz2',
    description: 'Speaker segmentation model based on pyannote 3.0',
    archiveType: 'tar.bz2',
    modelFileInArchive: 'model.onnx',
  },
  {
    id: '3dspeaker-embedding',
    name: '3D-Speaker Embedding',
    type: 'embedding',
    filename: '3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx',
    size: 35 * 1024 * 1024, // ~35 MB
    url: 'https://github.com/k2-fsa/sherpa-onnx/releases/download/speaker-recongition-models/3dspeaker_speech_eres2net_base_sv_zh-cn_3dspeaker_16k.onnx',
    description: 'Speaker embedding extraction model',
  },
];

export class DiarizationModelManager {
  private modelsDir: string;

  constructor(modelsDir: string) {
    this.modelsDir = modelsDir;
  }

  /**
   * Get list of all available diarization models with download status
   */
  async getAvailableModels(): Promise<DiarizationModelInfo[]> {
    await this.ensureModelsDir();

    const result: DiarizationModelInfo[] = [];

    for (const model of MODELS) {
      const modelPath = this.getModelFilePath(model);
      const downloaded = await this.fileExists(modelPath);

      result.push({
        id: model.id,
        name: model.name,
        type: model.type,
        size: model.size,
        downloaded,
        path: downloaded ? modelPath : undefined,
        description: model.description,
      });
    }

    return result;
  }

  /**
   * Check if all required models are downloaded
   */
  async areModelsReady(): Promise<boolean> {
    const models = await this.getAvailableModels();
    const segmentation = models.find((m) => m.type === 'segmentation');
    const embedding = models.find((m) => m.type === 'embedding');
    return !!(segmentation?.downloaded && embedding?.downloaded);
  }

  /**
   * Get paths to models for DiarizationService
   */
  async getModelPaths(): Promise<{ segmentation: string; embedding: string } | null> {
    const models = await this.getAvailableModels();
    const segmentation = models.find((m) => m.type === 'segmentation' && m.downloaded);
    const embedding = models.find((m) => m.type === 'embedding' && m.downloaded);

    if (!segmentation?.path || !embedding?.path) {
      return null;
    }

    return {
      segmentation: segmentation.path,
      embedding: embedding.path,
    };
  }

  /**
   * Download a model
   */
  async downloadModel(
    modelId: string,
    onProgress?: (percent: number) => void,
  ): Promise<string> {
    const model = MODELS.find((m) => m.id === modelId);
    if (!model) {
      throw new Error(`Unknown diarization model: ${modelId}`);
    }

    await this.ensureModelsDir();

    const modelPath = this.getModelFilePath(model);

    if (model.archiveType) {
      // Download and extract archive
      const tempArchivePath = path.join(this.modelsDir, `${model.filename}.${model.archiveType}`);
      const extractDir = path.join(this.modelsDir, model.filename);

      try {
        // Download archive
        await this.downloadFile(model.url, tempArchivePath, model.size, onProgress);

        // Extract
        if (model.archiveType === 'tar.bz2') {
          await this.extractTarBz2(tempArchivePath, this.modelsDir);
        } else if (model.archiveType === 'zip') {
          await extractZip(tempArchivePath, { dir: this.modelsDir });
        }

        // Cleanup temp archive
        await this.safeUnlink(tempArchivePath);

        // Verify model file exists
        if (!await this.fileExists(modelPath)) {
          throw new Error(`Model file not found after extraction: ${modelPath}`);
        }

        return modelPath;
      } catch (err) {
        await this.safeUnlink(tempArchivePath);
        await this.safeRmdir(extractDir);
        throw err;
      }
    } else {
      // Download directly
      const tempPath = `${modelPath}.downloading`;

      try {
        await this.downloadFile(model.url, tempPath, model.size, onProgress);
        await fs.rename(tempPath, modelPath);
        return modelPath;
      } catch (err) {
        await this.safeUnlink(tempPath);
        throw err;
      }
    }
  }

  /**
   * Delete a downloaded model
   */
  async deleteModel(modelId: string): Promise<void> {
    const model = MODELS.find((m) => m.id === modelId);
    if (!model) {
      throw new Error(`Unknown diarization model: ${modelId}`);
    }

    if (model.archiveType) {
      // Delete the extracted directory
      const extractDir = path.join(this.modelsDir, model.filename);
      await this.safeRmdir(extractDir);
    } else {
      const modelPath = path.join(this.modelsDir, model.filename);
      await this.safeUnlink(modelPath);
    }
  }

  private getModelFilePath(model: DiarizationModelDefinition): string {
    if (model.archiveType && model.modelFileInArchive) {
      return path.join(this.modelsDir, model.filename, model.modelFileInArchive);
    }
    return path.join(this.modelsDir, model.filename);
  }

  private async ensureModelsDir(): Promise<void> {
    await fs.mkdir(this.modelsDir, { recursive: true });
  }

  private async fileExists(filePath: string): Promise<boolean> {
    try {
      await fs.access(filePath);
      return true;
    } catch {
      return false;
    }
  }

  private async safeUnlink(filePath: string): Promise<void> {
    try {
      await fs.unlink(filePath);
    } catch {
      // Ignore errors
    }
  }

  private async safeRmdir(dirPath: string): Promise<void> {
    try {
      await fs.rm(dirPath, { recursive: true, force: true });
    } catch {
      // Ignore errors
    }
  }

  private async extractTarBz2(archivePath: string, destDir: string): Promise<void> {
    // Use tar command (available on macOS, Linux, and Windows with Git Bash)
    const command = process.platform === 'win32'
      ? `tar -xjf "${archivePath}" -C "${destDir}"`
      : `tar -xjf "${archivePath}" -C "${destDir}"`;

    await execAsync(command);
  }

  private async downloadFile(
    url: string,
    destPath: string,
    expectedSize: number,
    onProgress?: (percent: number) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const makeRequest = (requestUrl: string, redirectCount = 0) => {
        if (redirectCount > 10) {
          reject(new Error('Too many redirects'));
          return;
        }

        const urlObj = new URL(requestUrl);
        const protocol = urlObj.protocol === 'https:' ? https : require('http');

        protocol.get(requestUrl, (response: typeof import('http').IncomingMessage.prototype) => {
          // Handle redirects
          if (response.statusCode === 301 || response.statusCode === 302) {
            const redirectUrl = response.headers.location;
            if (redirectUrl) {
              makeRequest(redirectUrl, redirectCount + 1);
              return;
            }
          }

          if (response.statusCode !== 200) {
            reject(new Error(`Failed to download: HTTP ${response.statusCode}`));
            return;
          }

          const totalSize = parseInt(response.headers['content-length'] || '0', 10) || expectedSize;
          let downloadedSize = 0;

          const fileStream = fsSync.createWriteStream(destPath);

          response.on('data', (chunk: Buffer) => {
            downloadedSize += chunk.length;

            if (onProgress && totalSize > 0) {
              const percent = Math.round((downloadedSize / totalSize) * 100);
              onProgress(percent);
            }
          });

          response.pipe(fileStream);

          fileStream.on('finish', () => {
            fileStream.close();
            resolve();
          });

          fileStream.on('error', (err: Error) => {
            fileStream.close();
            fs.unlink(destPath).catch(() => {});
            reject(err);
          });

          response.on('error', (err: Error) => {
            fileStream.close();
            fs.unlink(destPath).catch(() => {});
            reject(err);
          });
        }).on('error', reject);
      };

      makeRequest(url);
    });
  }
}
