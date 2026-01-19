import { useState, useEffect, useCallback } from 'react';
import type { LLMModelInfo, LLMStatus } from '../../shared/types';

interface UseLLMModelsReturn {
  models: LLMModelInfo[];
  loading: boolean;
  error: string | null;
  downloading: string | null;
  downloadProgress: number;
  status: LLMStatus | null;
  loadingModel: boolean;
  downloadModel: (id: string) => Promise<void>;
  deleteModel: (id: string) => Promise<void>;
  loadModel: (id: string) => Promise<void>;
  unloadModel: () => Promise<void>;
  refresh: () => Promise<void>;
  refreshStatus: () => Promise<void>;
}

export function useLLMModels(): UseLLMModelsReturn {
  const [models, setModels] = useState<LLMModelInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [status, setStatus] = useState<LLMStatus | null>(null);
  const [loadingModel, setLoadingModel] = useState(false);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const modelList = await window.api.getLLMModels();
      setModels(modelList);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки списка LLM моделей');
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshStatus = useCallback(async () => {
    try {
      const llmStatus = await window.api.getLLMStatus();
      setStatus(llmStatus);
    } catch (err) {
      console.error('Failed to get LLM status:', err);
    }
  }, []);

  useEffect(() => {
    refresh();
    refreshStatus();
  }, [refresh, refreshStatus]);

  useEffect(() => {
    const unsubscribe = window.api.onLLMDownloadProgress((data: { percent: number }) => {
      setDownloadProgress(data.percent);
    });

    return unsubscribe;
  }, []);

  const downloadModel = useCallback(async (id: string) => {
    try {
      setError(null);
      setDownloading(id);
      setDownloadProgress(0);
      await window.api.downloadLLMModel(id);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка скачивания модели');
    } finally {
      setDownloading(null);
      setDownloadProgress(0);
    }
  }, [refresh]);

  const deleteModel = useCallback(async (id: string) => {
    try {
      setError(null);
      await window.api.deleteLLMModel(id);
      await Promise.all([refresh(), refreshStatus()]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка удаления модели');
    }
  }, [refresh, refreshStatus]);

  const loadModel = useCallback(async (id: string) => {
    try {
      setError(null);
      setLoadingModel(true);
      await window.api.loadLLMModel(id);
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки модели');
    } finally {
      setLoadingModel(false);
    }
  }, [refreshStatus]);

  const unloadModel = useCallback(async () => {
    try {
      setError(null);
      await window.api.unloadLLMModel();
      await refreshStatus();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка выгрузки модели');
    }
  }, [refreshStatus]);

  return {
    models,
    loading,
    error,
    downloading,
    downloadProgress,
    status,
    loadingModel,
    downloadModel,
    deleteModel,
    loadModel,
    unloadModel,
    refresh,
    refreshStatus,
  };
}
