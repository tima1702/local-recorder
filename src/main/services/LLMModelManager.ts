import { promises as fs } from 'fs';
import * as fsSync from 'fs';
import path from 'path';
import https from 'https';
import type { LLMModelInfo, LLMModelDefinition } from '../../shared/types.js';

const LLM_MODELS: LLMModelDefinition[] = [
  {
    id: 'phi-3-mini',
    name: 'Phi-3 Mini 4K Instruct',
    filename: 'Phi-3-mini-4k-instruct-Q4_K_M.gguf',
    size: 2.4 * 1024 * 1024 * 1024, // 2.4 GB
    url: 'https://huggingface.co/microsoft/Phi-3-mini-4k-instruct-gguf/resolve/main/Phi-3-mini-4k-instruct-q4.gguf',
    description: 'Быстрая модель от Microsoft, хороша для английского',
    contextSize: 4096,
    languages: ['en'],
  },
  {
    id: 'llama-3.2-3b',
    name: 'Llama 3.2 3B Instruct',
    filename: 'Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    size: 2 * 1024 * 1024 * 1024, // 2 GB
    url: 'https://huggingface.co/bartowski/Llama-3.2-3B-Instruct-GGUF/resolve/main/Llama-3.2-3B-Instruct-Q4_K_M.gguf',
    description: 'Универсальная модель от Meta',
    contextSize: 8192,
    languages: ['en', 'multi'],
  },
  {
    id: 'qwen2.5-3b',
    name: 'Qwen 2.5 3B Instruct',
    filename: 'qwen2.5-3b-instruct-q4_k_m.gguf',
    size: 2 * 1024 * 1024 * 1024, // 2 GB
    url: 'https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf',
    description: 'Лучшая для русского языка',
    contextSize: 32768,
    languages: ['en', 'ru', 'multi'],
  },
  {
    id: 'mistral-7b',
    name: 'Mistral 7B Instruct v0.3',
    filename: 'Mistral-7B-Instruct-v0.3.Q4_K_M.gguf',
    size: 4.4 * 1024 * 1024 * 1024, // 4.4 GB
    url: 'https://huggingface.co/MaziyarPanahi/Mistral-7B-Instruct-v0.3-GGUF/resolve/main/Mistral-7B-Instruct-v0.3.Q4_K_M.gguf',
    description: 'Высокое качество, требует больше памяти',
    contextSize: 8192,
    languages: ['en', 'multi'],
  },
];

export class LLMModelManager {
  private modelsDir: string;

  constructor(modelsDir: string) {
    this.modelsDir = modelsDir;
  }

  /**
   * Get list of all available LLM models with download status
   */
  async getAvailableModels(): Promise<LLMModelInfo[]> {
    await this.ensureModelsDir();

    const result: LLMModelInfo[] = [];

    for (const model of LLM_MODELS) {
      const modelPath = path.join(this.modelsDir, model.filename);
      const downloaded = await this.fileExists(modelPath);

      result.push({
        id: model.id,
        name: model.name,
        size: model.size,
        downloaded,
        path: downloaded ? modelPath : undefined,
        description: model.description,
        languages: model.languages,
      });
    }

    return result;
  }

  /**
   * Download a model from Hugging Face
   */
  async downloadModel(
    modelId: string,
    onProgress?: (percent: number) => void,
  ): Promise<string> {
    const model = LLM_MODELS.find((m) => m.id === modelId);
    if (!model) {
      throw new Error(`Unknown LLM model: ${modelId}`);
    }

    await this.ensureModelsDir();

    const modelPath = path.join(this.modelsDir, model.filename);
    const tempPath = `${modelPath}.downloading`;

    try {
      await this.downloadFile(model.url, tempPath, model.size, onProgress);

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
  async deleteModel(modelId: string): Promise<void> {
    const model = LLM_MODELS.find((m) => m.id === modelId);
    if (!model) {
      throw new Error(`Unknown LLM model: ${modelId}`);
    }

    const modelPath = path.join(this.modelsDir, model.filename);
    await this.safeUnlink(modelPath);
  }

  /**
   * Get path to a model file (null if not downloaded)
   */
  getModelPath(modelId: string): string | null {
    const model = LLM_MODELS.find((m) => m.id === modelId);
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
   * Get model definition by ID
   */
  getModelDefinition(modelId: string): LLMModelDefinition | null {
    return LLM_MODELS.find((m) => m.id === modelId) || null;
  }

  /**
   * Get default model for a given language
   */
  getDefaultModelForLanguage(language: string): string | null {
    // Prefer Qwen for Russian
    if (language === 'ru' || language === 'russian') {
      const qwenPath = this.getModelPath('qwen2.5-3b');
      if (qwenPath) return 'qwen2.5-3b';
    }

    // For other languages, return first available model
    for (const model of LLM_MODELS) {
      if (this.getModelPath(model.id)) {
        return model.id;
      }
    }

    return null;
  }

  /**
   * Get the first available downloaded model
   */
  getDefaultModel(): string | null {
    for (const model of LLM_MODELS) {
      if (this.getModelPath(model.id)) {
        return model.id;
      }
    }
    return null;
  }

  /**
   * Get all model definitions (for UI)
   */
  getModelDefinitions(): LLMModelDefinition[] {
    return [...LLM_MODELS];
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

        const protocol = requestUrl.startsWith('https') ? https : https;

        protocol.get(requestUrl, (response) => {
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
