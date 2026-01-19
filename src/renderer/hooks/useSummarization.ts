import { useState, useEffect, useCallback } from 'react';
import type {
  SummaryResult,
  SummaryType,
  SummarizationProgress,
  LLMModelInfo,
} from '../../shared/types';

interface UseSummarizationParams {
  recordingId: string;
  transcriptText: string;
  transcriptLanguage: string;
}

interface SummariesByType {
  brief?: SummaryResult;
  action_items?: SummaryResult;
  key_decisions?: SummaryResult;
  full_notes?: SummaryResult;
}

interface UseSummarizationReturn {
  summaries: SummariesByType;
  summaryList: SummaryResult[];
  isGenerating: boolean;
  generatingType: SummaryType | null;
  progress: SummarizationProgress | null;
  streamingText: string;
  error: string | null;
  availableModels: LLMModelInfo[];
  loadingModels: boolean;
  generate: (type: SummaryType, modelId: string) => Promise<void>;
  deleteSummary: (type: SummaryType) => Promise<void>;
  refresh: () => Promise<void>;
  clearError: () => void;
}

export function useSummarization({
  recordingId,
  transcriptText,
  transcriptLanguage,
}: UseSummarizationParams): UseSummarizationReturn {
  const [summaries, setSummaries] = useState<SummariesByType>({});
  const [isGenerating, setIsGenerating] = useState(false);
  const [generatingType, setGeneratingType] = useState<SummaryType | null>(null);
  const [progress, setProgress] = useState<SummarizationProgress | null>(null);
  const [streamingText, setStreamingText] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [availableModels, setAvailableModels] = useState<LLMModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(true);

  // Convert summaries object to array
  const summaryList = Object.values(summaries).filter(Boolean) as SummaryResult[];

  // Load available models (only downloaded ones)
  useEffect(() => {
    async function loadModels() {
      try {
        setLoadingModels(true);
        const models = await window.api.getLLMModels();
        setAvailableModels(models.filter((m) => m.downloaded));
      } catch (err) {
        console.error('Failed to load LLM models:', err);
      } finally {
        setLoadingModels(false);
      }
    }
    loadModels();
  }, []);

  // Load existing summaries on mount or when recordingId changes
  const refresh = useCallback(async () => {
    if (!recordingId) return;

    try {
      const results = await window.api.getSummaries(recordingId);
      const byType: SummariesByType = {};
      for (const result of results) {
        byType[result.type] = result;
      }
      setSummaries(byType);
    } catch (err) {
      console.error('Failed to load summaries:', err);
    }
  }, [recordingId]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Subscribe to summarization events
  useEffect(() => {
    const unsubProgress = window.api.onSummarizationProgress((prog) => {
      setProgress(prog);
    });

    const unsubToken = window.api.onSummarizationToken((token) => {
      setStreamingText((prev) => prev + token);
    });

    const unsubComplete = window.api.onSummarizationComplete((result) => {
      setSummaries((prev) => ({
        ...prev,
        [result.type]: result,
      }));
      setIsGenerating(false);
      setGeneratingType(null);
      setProgress(null);
      setStreamingText('');
    });

    const unsubError = window.api.onSummarizationError((err) => {
      setError(err.message);
      setIsGenerating(false);
      setGeneratingType(null);
      setProgress(null);
      setStreamingText('');
    });

    return () => {
      unsubProgress();
      unsubToken();
      unsubComplete();
      unsubError();
    };
  }, []);

  const generate = useCallback(
    async (type: SummaryType, modelId: string) => {
      if (!recordingId || !transcriptText) {
        setError('Нет данных для генерации');
        return;
      }

      try {
        setError(null);
        setIsGenerating(true);
        setGeneratingType(type);
        setProgress({ stage: 'loading_model', percent: 0 });
        setStreamingText('');

        await window.api.generateSummary({
          recordingId,
          transcriptText,
          transcriptLanguage,
          summaryType: type,
          modelId,
        });
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Ошибка генерации');
        setIsGenerating(false);
        setGeneratingType(null);
        setProgress(null);
        setStreamingText('');
      }
    },
    [recordingId, transcriptText, transcriptLanguage],
  );

  const deleteSummary = useCallback(
    async (type: SummaryType) => {
      if (!recordingId) return;

      try {
        await window.api.deleteSummary(recordingId, type);
        setSummaries((prev) => {
          const updated = { ...prev };
          delete updated[type];
          return updated;
        });
      } catch (err) {
        console.error('Failed to delete summary:', err);
        setError(err instanceof Error ? err.message : 'Ошибка удаления');
      }
    },
    [recordingId],
  );

  const clearError = useCallback(() => {
    setError(null);
  }, []);

  return {
    summaries,
    summaryList,
    isGenerating,
    generatingType,
    progress,
    streamingText,
    error,
    availableModels,
    loadingModels,
    generate,
    deleteSummary,
    refresh,
    clearError,
  };
}
