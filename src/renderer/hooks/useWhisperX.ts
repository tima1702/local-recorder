import { useState, useEffect, useCallback } from 'react';
import type { WhisperXStatus, WhisperXSettings, WhisperXModelInfo } from '../../shared/types';

export function useWhisperX() {
  const [status, setStatus] = useState<WhisperXStatus | null>(null);
  const [settings, setSettings] = useState<WhisperXSettings | null>(null);
  const [models, setModels] = useState<WhisperXModelInfo[]>([]);
  const [loading, setLoading] = useState(true);
  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState(0);
  const [error, setError] = useState<string | null>(null);

  // Load initial data
  const loadData = useCallback(async () => {
    try {
      setLoading(true);
      setError(null);

      const [statusResult, settingsResult, modelsResult] = await Promise.all([
        window.api.getWhisperXStatus(),
        window.api.getWhisperXSettings(),
        window.api.getWhisperXModels(),
      ]);

      setStatus(statusResult);
      setSettings(settingsResult);
      setModels(modelsResult);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка загрузки');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  // Subscribe to install progress
  useEffect(() => {
    const unsubscribe = window.api.onWhisperXInstallProgress((progress) => {
      setInstallProgress(progress.percent);
      if (progress.stage === 'done') {
        setInstalling(false);
        loadData(); // Reload status after installation
      }
    });

    return unsubscribe;
  }, [loadData]);

  // Install WhisperX
  const install = useCallback(async () => {
    try {
      setInstalling(true);
      setInstallProgress(0);
      setError(null);
      await window.api.installWhisperX();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка установки');
      setInstalling(false);
    }
  }, []);

  // Update settings
  const updateSettings = useCallback(async (newSettings: Partial<WhisperXSettings>) => {
    try {
      await window.api.setWhisperXSettings(newSettings);
      setSettings((prev) => (prev ? { ...prev, ...newSettings } : null));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка сохранения настроек');
    }
  }, []);

  return {
    status,
    settings,
    models,
    loading,
    installing,
    installProgress,
    error,
    install,
    updateSettings,
    refresh: loadData,
  };
}
