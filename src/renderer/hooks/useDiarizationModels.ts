import { useState, useEffect, useCallback } from 'react';
import type { DiarizationModelInfo } from '../../shared/types';

export function useDiarizationModels() {
  const [models, setModels] = useState<DiarizationModelInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  const [isAvailable, setIsAvailable] = useState(false);

  const loadModels = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [modelList, available] = await Promise.all([
        window.api.getDiarizationModels(),
        window.api.isDiarizationAvailable(),
      ]);
      setModels(modelList);
      setIsAvailable(available);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки моделей');
    } finally {
      setLoading(false);
    }
  }, []);

  const downloadModel = useCallback(async (id: string) => {
    try {
      setDownloading(id);
      setDownloadProgress(0);
      setError(null);
      await window.api.downloadDiarizationModel(id);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка скачивания');
    } finally {
      setDownloading(null);
      setDownloadProgress(0);
    }
  }, [loadModels]);

  const deleteModel = useCallback(async (id: string) => {
    try {
      setError(null);
      await window.api.deleteDiarizationModel(id);
      await loadModels();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка удаления');
    }
  }, [loadModels]);

  // Load models on mount
  useEffect(() => {
    loadModels();
  }, [loadModels]);

  // Listen for download progress
  useEffect(() => {
    const unsubscribe = window.api.onDiarizationDownloadProgress((data) => {
      if (data.id === downloading) {
        setDownloadProgress(data.percent);
      }
    });
    return unsubscribe;
  }, [downloading]);

  return {
    models,
    loading,
    error,
    downloading,
    downloadProgress,
    downloadModel,
    deleteModel,
    isAvailable,
    refresh: loadModels,
  };
}
