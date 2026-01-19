import { getLlama, Llama, LlamaModel, LlamaContext, LlamaChatSession, LlamaContextSequence } from 'node-llama-cpp';
import type { LLMModelManager } from './LLMModelManager.js';
import type { LLMStatus, GenerateOptions } from '../../shared/types.js';

interface InternalGenerateOptions extends GenerateOptions {
  onToken?: (token: string) => void;
}

export class LLMService {
  private modelManager: LLMModelManager;
  private llama: Llama | null = null;
  private loadedModel: LlamaModel | null = null;
  private loadedModelId: string | null = null;
  private context: LlamaContext | null = null;
  private sequence: LlamaContextSequence | null = null;

  constructor(modelManager: LLMModelManager) {
    this.modelManager = modelManager;
  }

  /**
   * Initialize llama.cpp runtime
   */
  async initialize(): Promise<void> {
    if (!this.llama) {
      this.llama = await getLlama();
    }
  }

  /**
   * Load a model (reuses if already loaded)
   */
  async loadModel(modelId: string): Promise<void> {
    // Reuse if same model already loaded
    if (this.loadedModelId === modelId && this.loadedModel) {
      return;
    }

    // Unload previous model
    await this.unloadModel();

    const modelPath = this.modelManager.getModelPath(modelId);
    if (!modelPath) {
      throw new Error(`Model not downloaded: ${modelId}`);
    }

    await this.initialize();

    try {
      this.loadedModel = await this.llama!.loadModel({
        modelPath,
      });
      this.loadedModelId = modelId;

      // Create context and sequence
      this.context = await this.loadedModel.createContext();
      this.sequence = this.context.getSequence();
    } catch (err) {
      // Handle memory errors gracefully
      const errorMessage = err instanceof Error ? err.message : String(err);

      if (
        errorMessage.includes('memory') ||
        errorMessage.includes('alloc') ||
        errorMessage.includes('CUDA') ||
        errorMessage.includes('Metal')
      ) {
        throw new Error(
          `Недостаточно памяти для загрузки модели. Попробуйте:\n` +
          `1. Закрыть другие приложения\n` +
          `2. Выбрать модель меньшего размера (например, Phi-3 или Llama 3.2 3B)`
        );
      }

      throw err;
    }
  }

  /**
   * Generate text completion
   */
  async generate(
    systemPrompt: string,
    userPrompt: string,
    options: InternalGenerateOptions = {},
  ): Promise<string> {
    if (!this.loadedModel || !this.context || !this.sequence) {
      throw new Error('No model loaded');
    }

    // Clear sequence history before new generation
    this.sequence.clearHistory();

    const session = new LlamaChatSession({
      contextSequence: this.sequence,
      systemPrompt,
    });

    try {
      const response = await session.prompt(userPrompt, {
        maxTokens: options.maxTokens ?? 2048,
        temperature: options.temperature ?? 0.7,
        onTextChunk: options.onToken,
      });

      return response;
    } finally {
      // Dispose session but keep context for reuse
    }
  }

  /**
   * Generate text with streaming (async generator)
   */
  async *generateStream(
    systemPrompt: string,
    userPrompt: string,
    options: Omit<GenerateOptions, 'onToken'> = {},
  ): AsyncGenerator<string, string, unknown> {
    if (!this.loadedModel || !this.context || !this.sequence) {
      throw new Error('No model loaded');
    }

    // Clear sequence history before new generation
    this.sequence.clearHistory();

    const session = new LlamaChatSession({
      contextSequence: this.sequence,
      systemPrompt,
    });

    let fullResponse = '';
    const tokenQueue: string[] = [];
    let resolveToken: (() => void) | null = null;
    let isComplete = false;

    // Start generation in background
    const generationPromise = session.prompt(userPrompt, {
      maxTokens: options.maxTokens ?? 2048,
      temperature: options.temperature ?? 0.7,
      onTextChunk: (token: string) => {
        tokenQueue.push(token);
        fullResponse += token;
        if (resolveToken) {
          resolveToken();
          resolveToken = null;
        }
      },
    }).then(() => {
      isComplete = true;
      if (resolveToken) {
        resolveToken();
        resolveToken = null;
      }
    });

    // Yield tokens as they arrive
    while (!isComplete || tokenQueue.length > 0) {
      if (tokenQueue.length > 0) {
        yield tokenQueue.shift()!;
      } else if (!isComplete) {
        // Wait for next token
        await new Promise<void>((resolve) => {
          resolveToken = resolve;
        });
      }
    }

    await generationPromise;
    return fullResponse;
  }

  /**
   * Unload current model to free memory
   */
  async unloadModel(): Promise<void> {
    if (this.sequence) {
      this.sequence.dispose();
      this.sequence = null;
    }

    if (this.context) {
      await this.context.dispose();
      this.context = null;
    }

    if (this.loadedModel) {
      await this.loadedModel.dispose();
      this.loadedModel = null;
      this.loadedModelId = null;
    }
  }

  /**
   * Check if a specific model is loaded
   */
  isModelLoaded(modelId: string): boolean {
    return this.loadedModelId === modelId && this.loadedModel !== null;
  }

  /**
   * Get current LLM status
   */
  getStatus(): LLMStatus {
    let memoryUsed: number | null = null;

    // Use process memory as approximation when model is loaded
    if (this.loadedModel) {
      const usage = process.memoryUsage();
      memoryUsed = usage.heapUsed + usage.external;
    }

    const modelDef = this.loadedModelId
      ? this.modelManager.getModelDefinition(this.loadedModelId)
      : null;

    return {
      loadedModelId: this.loadedModelId,
      loadedModelName: modelDef?.name || null,
      memoryUsed,
    };
  }

  /**
   * Get context size for loaded model
   */
  getContextSize(): number | null {
    if (!this.loadedModelId) return null;

    const modelDef = this.modelManager.getModelDefinition(this.loadedModelId);
    return modelDef?.contextSize || null;
  }

  /**
   * Estimate token count for text
   * Uses model's tokenizer if available, otherwise approximates
   */
  async estimateTokenCount(text: string): Promise<number> {
    if (this.loadedModel) {
      try {
        // Use the model's actual tokenizer
        const tokens = this.loadedModel.tokenize(text);
        return tokens.length;
      } catch {
        // Fall through to approximation
      }
    }

    // Approximate: ~4 characters per token for English
    // ~2-3 characters per token for Russian/Chinese
    // Use conservative estimate of 3 chars per token
    return Math.ceil(text.length / 3);
  }

  /**
   * Check if text fits in model context
   */
  async fitsInContext(text: string, reserveTokens: number = 512): Promise<boolean> {
    const contextSize = this.getContextSize();
    if (!contextSize) return true; // Assume it fits if we don't know

    const tokenCount = await this.estimateTokenCount(text);
    return tokenCount + reserveTokens <= contextSize;
  }

  /**
   * Cleanup all resources
   */
  async dispose(): Promise<void> {
    await this.unloadModel();
    this.llama = null;
  }
}
