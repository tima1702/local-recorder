import { v4 as uuidv4 } from 'uuid';
import { promises as fs } from 'fs';
import path from 'path';
import type { LLMService } from './LLMService.js';
import type { LLMModelManager } from './LLMModelManager.js';
import type { RecordingsService } from './RecordingsService.js';
import type {
  SummaryType,
  SummaryResult,
  SummaryRequest,
  SummarizationProgress,
} from '../../shared/types.js';

interface PromptTemplate {
  system: string;
  user: (text: string) => string;
}

const PROMPTS: Record<string, Record<SummaryType, PromptTemplate>> = {
  en: {
    brief: {
      system: 'You are a professional meeting summarizer. Create concise summaries.',
      user: (text) =>
        `Summarize the following meeting transcript in 3-5 sentences. Focus on the main topics discussed and key outcomes.\n\nTranscript:\n${text}`,
    },
    action_items: {
      system: 'You are a professional meeting assistant. Extract action items from meetings.',
      user: (text) =>
        `Extract all action items from the following meeting transcript. Format as a numbered list with the responsible person (if mentioned) and deadline (if mentioned).\n\nTranscript:\n${text}`,
    },
    key_decisions: {
      system: 'You are a professional meeting analyst. Identify key decisions made.',
      user: (text) =>
        `Identify all key decisions made in the following meeting transcript. Format as a bulleted list.\n\nTranscript:\n${text}`,
    },
    full_notes: {
      system: 'You are a professional meeting note-taker. Create structured meeting notes.',
      user: (text) =>
        `Create comprehensive meeting notes from the following transcript. Include:\n- Summary\n- Main topics discussed\n- Key decisions\n- Action items\n- Next steps\n\nTranscript:\n${text}`,
    },
  },
  ru: {
    brief: {
      system: 'Ты профессиональный помощник для создания кратких резюме встреч.',
      user: (text) =>
        `Создай краткое резюме следующего транскрипта встречи в 3-5 предложениях. Сфокусируйся на основных темах и ключевых результатах.\n\nТранскрипт:\n${text}`,
    },
    action_items: {
      system: 'Ты профессиональный помощник для извлечения задач из встреч.',
      user: (text) =>
        `Извлеки все задачи из следующего транскрипта встречи. Оформи как нумерованный список с указанием ответственного (если упомянут) и срока (если упомянут).\n\nТранскрипт:\n${text}`,
    },
    key_decisions: {
      system: 'Ты профессиональный аналитик встреч. Определяй ключевые решения.',
      user: (text) =>
        `Определи все ключевые решения, принятые на встрече по следующему транскрипту. Оформи как маркированный список.\n\nТранскрипт:\n${text}`,
    },
    full_notes: {
      system: 'Ты профессиональный протоколист встреч. Создавай структурированные заметки.',
      user: (text) =>
        `Создай подробный протокол встречи по следующему транскрипту. Включи:\n- Краткое резюме\n- Основные темы обсуждения\n- Ключевые решения\n- Задачи\n- Следующие шаги\n\nТранскрипт:\n${text}`,
    },
  },
};

const MERGE_PROMPTS: Record<string, PromptTemplate> = {
  en: {
    system: 'You are a professional editor. Combine multiple summaries into one coherent summary.',
    user: (text) =>
      `Combine the following partial summaries into one coherent summary. Remove any redundancy and ensure smooth flow.\n\nPartial summaries:\n${text}`,
  },
  ru: {
    system: 'Ты профессиональный редактор. Объединяй несколько резюме в одно связное резюме.',
    user: (text) =>
      `Объедини следующие частичные резюме в одно связное резюме. Убери повторения и обеспечь плавный переход между частями.\n\nЧастичные резюме:\n${text}`,
  },
};

export class SummarizationService {
  private llmService: LLMService;
  private modelManager: LLMModelManager;
  private recordingsService: RecordingsService;

  constructor(
    llmService: LLMService,
    modelManager: LLMModelManager,
    recordingsService: RecordingsService,
  ) {
    this.llmService = llmService;
    this.modelManager = modelManager;
    this.recordingsService = recordingsService;
  }

  /**
   * Generate summary for a transcript
   */
  async generateSummary(
    request: SummaryRequest,
    onProgress?: (progress: SummarizationProgress) => void,
  ): Promise<SummaryResult> {
    const { recordingId, transcriptText, transcriptLanguage, summaryType, modelId } = request;

    // Determine prompt language (detect from text if language is 'auto')
    const promptLang = this.getPromptLanguage(transcriptLanguage, transcriptText);

    // Load model
    onProgress?.({ stage: 'loading_model', percent: 10 });
    await this.llmService.loadModel(modelId);

    // Get context size
    const contextSize = this.llmService.getContextSize() || 4096;
    const maxInputTokens = Math.floor(contextSize * 0.7); // Leave room for output

    // Estimate token count (rough: 1 token ~ 4 chars for English, 2 chars for Russian)
    const charsPerToken = promptLang === 'ru' ? 2 : 4;
    const estimatedTokens = Math.ceil(transcriptText.length / charsPerToken);

    let content: string;

    if (estimatedTokens > maxInputTokens) {
      // Chunked summarization
      content = await this.generateChunkedSummary(
        transcriptText,
        promptLang,
        summaryType,
        maxInputTokens,
        charsPerToken,
        onProgress,
      );
    } else {
      // Single-shot summarization
      onProgress?.({ stage: 'generating', percent: 30 });

      const prompt = PROMPTS[promptLang][summaryType];
      let tokensGenerated = 0;

      content = await this.llmService.generate(
        prompt.system,
        prompt.user(transcriptText),
        {
          maxTokens: this.getMaxTokens(summaryType),
          temperature: 0.7,
          onToken: () => {
            tokensGenerated++;
            const percent = Math.min(30 + (tokensGenerated / 500) * 60, 90);
            onProgress?.({
              stage: 'generating',
              percent,
              tokensGenerated,
            });
          },
        },
      );
    }

    // Format result
    onProgress?.({ stage: 'formatting', percent: 95 });

    const result: SummaryResult = {
      id: uuidv4(),
      recordingId,
      type: summaryType,
      content: content.trim(),
      language: promptLang,
      modelId,
      createdAt: new Date().toISOString(),
    };

    // Save summary
    await this.saveSummary(recordingId, result);

    onProgress?.({ stage: 'formatting', percent: 100 });

    return result;
  }

  /**
   * Generate summary with streaming (for real-time UI)
   */
  async *generateSummaryStream(
    request: SummaryRequest,
    onProgress?: (progress: SummarizationProgress) => void,
  ): AsyncGenerator<string, SummaryResult, unknown> {
    const { recordingId, transcriptText, transcriptLanguage, summaryType, modelId } = request;

    // Determine prompt language (detect from text if language is 'auto')
    const promptLang = this.getPromptLanguage(transcriptLanguage, transcriptText);

    // Load model
    onProgress?.({ stage: 'loading_model', percent: 10 });
    await this.llmService.loadModel(modelId);

    // For streaming, we only support single-shot (no chunking)
    onProgress?.({ stage: 'generating', percent: 30 });

    const prompt = PROMPTS[promptLang][summaryType];
    let fullContent = '';
    let tokensGenerated = 0;

    const generator = this.llmService.generateStream(
      prompt.system,
      prompt.user(transcriptText),
      {
        maxTokens: this.getMaxTokens(summaryType),
        temperature: 0.7,
      },
    );

    for await (const token of generator) {
      fullContent += token;
      tokensGenerated++;
      yield token;

      const percent = Math.min(30 + (tokensGenerated / 500) * 60, 90);
      onProgress?.({
        stage: 'generating',
        percent,
        tokensGenerated,
      });
    }

    // Format result
    onProgress?.({ stage: 'formatting', percent: 95 });

    const result: SummaryResult = {
      id: uuidv4(),
      recordingId,
      type: summaryType,
      content: fullContent.trim(),
      language: promptLang,
      modelId,
      createdAt: new Date().toISOString(),
    };

    // Save summary
    await this.saveSummary(recordingId, result);

    onProgress?.({ stage: 'formatting', percent: 100 });

    return result;
  }

  /**
   * Get all summaries for a recording
   */
  async getSummaries(recordingId: string): Promise<SummaryResult[]> {
    const summaryDir = await this.getSummaryDir(recordingId);
    if (!summaryDir) return [];

    try {
      const files = await fs.readdir(summaryDir);
      const summaryFiles = files.filter((f) => f.endsWith('.summary.json'));

      const summaries: SummaryResult[] = [];
      for (const file of summaryFiles) {
        try {
          const content = await fs.readFile(path.join(summaryDir, file), 'utf-8');
          summaries.push(JSON.parse(content));
        } catch {
          // Skip invalid files
        }
      }

      return summaries.sort(
        (a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime(),
      );
    } catch {
      return [];
    }
  }

  /**
   * Delete a summary
   */
  async deleteSummary(recordingId: string, summaryType: SummaryType): Promise<void> {
    const summaryDir = await this.getSummaryDir(recordingId);
    if (!summaryDir) return;

    const summaryPath = path.join(summaryDir, `${summaryType}.summary.json`);
    try {
      await fs.unlink(summaryPath);
    } catch {
      // Ignore if file doesn't exist
    }
  }

  private async generateChunkedSummary(
    transcriptText: string,
    promptLang: 'en' | 'ru',
    summaryType: SummaryType,
    maxInputTokens: number,
    charsPerToken: number,
    onProgress?: (progress: SummarizationProgress) => void,
  ): Promise<string> {
    // Calculate chunk size
    const maxCharsPerChunk = maxInputTokens * charsPerToken;
    const overlapChars = 100 * charsPerToken; // ~100 token overlap

    // Split into chunks
    const chunks = this.splitIntoChunks(transcriptText, maxCharsPerChunk, overlapChars);
    const totalChunks = chunks.length;

    onProgress?.({
      stage: 'chunking',
      percent: 20,
      currentChunk: 0,
      totalChunks,
    });

    // Summarize each chunk
    const partialSummaries: string[] = [];
    const prompt = PROMPTS[promptLang][summaryType];

    for (let i = 0; i < chunks.length; i++) {
      onProgress?.({
        stage: 'generating',
        percent: 20 + ((i / totalChunks) * 50),
        currentChunk: i + 1,
        totalChunks,
      });

      const chunkSummary = await this.llmService.generate(
        prompt.system,
        prompt.user(chunks[i]),
        {
          maxTokens: this.getMaxTokens(summaryType),
          temperature: 0.7,
        },
      );

      partialSummaries.push(chunkSummary.trim());
    }

    // Merge partial summaries
    onProgress?.({
      stage: 'merging',
      percent: 75,
      currentChunk: totalChunks,
      totalChunks,
    });

    const mergePrompt = MERGE_PROMPTS[promptLang];
    const mergedText = partialSummaries.map((s, i) => `[Часть ${i + 1}]\n${s}`).join('\n\n');

    const finalSummary = await this.llmService.generate(
      mergePrompt.system,
      mergePrompt.user(mergedText),
      {
        maxTokens: this.getMaxTokens(summaryType) * 1.5, // Allow more tokens for merged output
        temperature: 0.7,
      },
    );

    return finalSummary;
  }

  private splitIntoChunks(text: string, maxCharsPerChunk: number, overlapChars: number): string[] {
    const chunks: string[] = [];
    let start = 0;

    while (start < text.length) {
      let end = Math.min(start + maxCharsPerChunk, text.length);

      // Try to break at sentence boundary
      if (end < text.length) {
        const lastSentenceEnd = text.lastIndexOf('.', end);
        if (lastSentenceEnd > start + maxCharsPerChunk * 0.5) {
          end = lastSentenceEnd + 1;
        }
      }

      chunks.push(text.slice(start, end));

      // Move start with overlap
      start = end - overlapChars;
      if (start < 0) start = 0;
      if (start >= text.length) break;
    }

    return chunks;
  }

  private async saveSummary(recordingId: string, summary: SummaryResult): Promise<void> {
    const summaryDir = await this.getSummaryDir(recordingId);
    if (!summaryDir) {
      throw new Error('Recording not found');
    }

    const summaryPath = path.join(summaryDir, `${summary.type}.summary.json`);
    await fs.writeFile(summaryPath, JSON.stringify(summary, null, 2), 'utf-8');
  }

  private async getSummaryDir(recordingId: string): Promise<string | null> {
    const recordingPath = await this.recordingsService.getRecordingPath(recordingId);
    if (!recordingPath) return null;

    return path.dirname(recordingPath);
  }

  private getPromptLanguage(transcriptLanguage: string, transcriptText?: string): 'en' | 'ru' {
    // Direct language codes
    if (transcriptLanguage === 'ru' || transcriptLanguage === 'russian') {
      return 'ru';
    }
    if (transcriptLanguage === 'en' || transcriptLanguage === 'english') {
      return 'en';
    }

    // If language is 'auto' or unknown, detect from text content
    if (transcriptText) {
      return this.detectLanguageFromText(transcriptText);
    }

    return 'en';
  }

  private detectLanguageFromText(text: string): 'en' | 'ru' {
    // Count Cyrillic characters
    const cyrillicRegex = /[\u0400-\u04FF]/g;
    const cyrillicMatches = text.match(cyrillicRegex);
    const cyrillicCount = cyrillicMatches ? cyrillicMatches.length : 0;

    // Count Latin characters
    const latinRegex = /[a-zA-Z]/g;
    const latinMatches = text.match(latinRegex);
    const latinCount = latinMatches ? latinMatches.length : 0;

    // If more Cyrillic than Latin, it's Russian
    if (cyrillicCount > latinCount) {
      return 'ru';
    }

    return 'en';
  }

  private getMaxTokens(summaryType: SummaryType): number {
    switch (summaryType) {
      case 'brief':
        return 512;
      case 'action_items':
        return 1024;
      case 'key_decisions':
        return 768;
      case 'full_notes':
        return 2048;
      default:
        return 1024;
    }
  }
}
