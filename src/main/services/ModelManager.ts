import { promises as fs } from 'fs';
import * as fsSync from 'fs';
import path from 'path';
import https from 'https';

export interface ModelInfo {
  name: string;
  size: number; // bytes
  downloaded: boolean;
  path?: string;
}

interface ModelDefinition {
  name: string;
  filename: string;
  size: number; // bytes
  description: string;
}

const MODELS: ModelDefinition[] = [
  {
    name: 'tiny',
    filename: 'ggml-tiny.bin',
    size: 75 * 1024 * 1024, // 75 MB
    description: 'Быстрая, низкое качество',
  },
  {
    name: 'base',
    filename: 'ggml-base.bin',
    size: 142 * 1024 * 1024, // 142 MB
    description: 'Баланс для коротких записей',
  },
  {
    name: 'small',
    filename: 'ggml-small.bin',
    size: 466 * 1024 * 1024, // 466 MB
    description: 'Хорошее качество',
  },
  {
    name: 'medium',
    filename: 'ggml-medium.bin',
    size: 1536 * 1024 * 1024, // 1.5 GB
    description: 'Высокое качество',
  },
];

const BASE_URL = 'https://huggingface.co/ggerganov/whisper.cpp/resolve/main';

export class ModelManager {
  private modelsDir: string;

  constructor(modelsDir: string) {
    this.modelsDir = modelsDir;
  }

  /**
   * Get list of all available models with download status
   */
  async getAvailableModels(): Promise<ModelInfo[]> {
    await this.ensureModelsDir();

    const result: ModelInfo[] = [];

    for (const model of MODELS) {
      const modelPath = path.join(this.modelsDir, model.filename);
      const downloaded = await this.fileExists(modelPath);

      result.push({
        name: model.name,
        size: model.size,
        downloaded,
        path: downloaded ? modelPath : undefined,
      });
    }

    return result;
  }

  /**
   * Get list of downloaded models only
   */
  async getDownloadedModels(): Promise<ModelInfo[]> {
    const allModels = await this.getAvailableModels();
    return allModels.filter((m) => m.downloaded);
  }

  /**
   * Download a model from Hugging Face
   */
  async downloadModel(
    modelName: string,
    onProgress?: (percent: number) => void,
  ): Promise<string> {
    const model = MODELS.find((m) => m.name === modelName);
    if (!model) {
      throw new Error(`Unknown model: ${modelName}`);
    }

    await this.ensureModelsDir();

    const modelPath = path.join(this.modelsDir, model.filename);
    const tempPath = `${modelPath}.downloading`;
    const url = `${BASE_URL}/${model.filename}`;

    try {
      await this.downloadFile(url, tempPath, model.size, onProgress);

      // Rename temp file to final path
      await fs.rename(tempPath, modelPath);

      return modelPath;
    } catch (err) {
      // Cleanup temp file on error
      await this.safeUnlink(tempPath);
      throw err;
    }
  }

  /**
   * Delete a downloaded model
   */
  async deleteModel(modelName: string): Promise<void> {
    const model = MODELS.find((m) => m.name === modelName);
    if (!model) {
      throw new Error(`Unknown model: ${modelName}`);
    }

    const modelPath = path.join(this.modelsDir, model.filename);
    await this.safeUnlink(modelPath);
  }

  /**
   * Get path to a model file (null if not downloaded)
   */
  getModelPath(modelName: string): string | null {
    const model = MODELS.find((m) => m.name === modelName);
    if (!model) {
      return null;
    }

    const modelPath = path.join(this.modelsDir, model.filename);

    // Synchronous check for simplicity
    if (fsSync.existsSync(modelPath)) {
      return modelPath;
    }

    return null;
  }

  /**
   * Get the first available downloaded model
   */
  getDefaultModel(): string | null {
    for (const model of MODELS) {
      const modelPath = this.getModelPath(model.name);
      if (modelPath) {
        return model.name;
      }
    }
    return null;
  }

  /**
   * Get model definitions (for UI)
   */
  getModelDefinitions(): ModelDefinition[] {
    return [...MODELS];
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

  private async downloadFile(
    url: string,
    destPath: string,
    expectedSize: number,
    onProgress?: (percent: number) => void,
  ): Promise<void> {
    return new Promise((resolve, reject) => {
      const makeRequest = (requestUrl: string, redirectCount = 0) => {
        if (redirectCount > 5) {
          reject(new Error('Too many redirects'));
          return;
        }

        https.get(requestUrl, (response) => {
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
