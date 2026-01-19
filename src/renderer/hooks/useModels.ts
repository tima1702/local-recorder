import { useState, useEffect, useCallback } from 'react';
import type { ModelInfo } from '../../shared/types';

interface UseModelsReturn {
  models: ModelInfo[];
  loading: boolean;
  error: string | null;
  downloading: string | null;
  downloadProgress: number;
  downloadModel: (name: string) => Promise<void>;
  deleteModel: (name: string) => Promise<void>;
  refresh: () => Promise<void>;
  // Whisper binary
  whisperInstalled: boolean;
  canAutoInstall: boolean;
  installInstructions: string;
  installingWhisper: boolean;
  whisperInstallProgress: number;
  installWhisper: () => Promise<void>;
}

export function useModels(): UseModelsReturn {
  const [models, setModels] = useState<ModelInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [downloading, setDownloading] = useState<string | null>(null);
  const [downloadProgress, setDownloadProgress] = useState(0);
  // Whisper binary state
  const [whisperInstalled, setWhisperInstalled] = useState(false);
  const [canAutoInstall, setCanAutoInstall] = useState(false);
  const [installInstructions, setInstallInstructions] = useState('');
  const [installingWhisper, setInstallingWhisper] = useState(false);
  const [whisperInstallProgress, setWhisperInstallProgress] = useState(0);

  const refresh = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);
      const [modelList, isInstalled, autoInstall, instructions] = await Promise.all([
        window.api.getAvailableModels(),
        window.api.isWhisperInstalled(),
        window.api.canAutoInstallWhisper(),
        window.api.getWhisperInstallInstructions(),
      ]);
      setModels(modelList);
      setWhisperInstalled(isInstalled);
      setCanAutoInstall(autoInstall);
      setInstallInstructions(instructions);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки списка моделей');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  useEffect(() => {
    const unsubscribe = window.api.onModelDownloadProgress((percent: number) => {
      setDownloadProgress(percent);
    });

    return unsubscribe;
  }, []);

  useEffect(() => {
    const unsubscribe = window.api.onWhisperInstallProgress((data: { percent: number }) => {
      setWhisperInstallProgress(data.percent);
    });

    return unsubscribe;
  }, []);

  const downloadModel = useCallback(async (name: string) => {
    try {
      setError(null);
      setDownloading(name);
      setDownloadProgress(0);
      await window.api.downloadModel(name);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка скачивания модели');
    } finally {
      setDownloading(null);
      setDownloadProgress(0);
    }
  }, [refresh]);

  const deleteModel = useCallback(async (name: string) => {
    try {
      setError(null);
      await window.api.deleteModel(name);
      await refresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка удаления модели');
    }
  }, [refresh]);

  const installWhisper = useCallback(async () => {
    try {
      setError(null);
      setInstallingWhisper(true);
      setWhisperInstallProgress(0);
      await window.api.installWhisper();
      setWhisperInstalled(true);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка установки Whisper');
    } finally {
      setInstallingWhisper(false);
      setWhisperInstallProgress(0);
    }
  }, []);

  return {
    models,
    loading,
    error,
    downloading,
    downloadProgress,
    downloadModel,
    deleteModel,
    refresh,
    // Whisper binary
    whisperInstalled,
    canAutoInstall,
    installInstructions,
    installingWhisper,
    whisperInstallProgress,
    installWhisper,
  };
}
