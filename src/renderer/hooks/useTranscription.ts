import { useState, useEffect, useCallback } from 'react';
import type { TranscriptResult, ModelInfo, TranscriptionProgressData } from '../../shared/types';

interface UseTranscriptionReturn {
  transcript: TranscriptResult | null;
  isTranscribing: boolean;
  progress: number;
  progressData: TranscriptionProgressData | null;
  error: string | null;
  downloadedModels: ModelInfo[];
  loadingModels: boolean;
  transcribe: (recordingId: string, modelName: string) => Promise<void>;
  loadTranscript: (recordingId: string) => Promise<void>;
}

export function useTranscription(): UseTranscriptionReturn {
  const [transcript, setTranscript] = useState<TranscriptResult | null>(null);
  const [isTranscribing, setIsTranscribing] = useState(false);
  const [progress, setProgress] = useState(0);
  const [progressData, setProgressData] = useState<TranscriptionProgressData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [downloadedModels, setDownloadedModels] = useState<ModelInfo[]>([]);
  const [loadingModels, setLoadingModels] = useState(true);

  // Load downloaded models
  useEffect(() => {
    async function loadModels() {
      try {
        setLoadingModels(true);
        const models = await window.api.getDownloadedModels();
        setDownloadedModels(models);
      } catch (err) {
        console.error('Failed to load models:', err);
      } finally {
        setLoadingModels(false);
      }
    }
    loadModels();
  }, []);

  // Subscribe to transcription events
  useEffect(() => {
    const unsubProgress = window.api.onTranscriptionProgress((data) => {
      setProgress(data.percent);
      setProgressData(data);
    });

    const unsubComplete = window.api.onTranscriptionComplete((result) => {
      setTranscript(result);
      setIsTranscribing(false);
      setProgress(100);
      setProgressData(null);
    });

    const unsubError = window.api.onTranscriptionError((err) => {
      setError(err.message);
      setIsTranscribing(false);
      setProgress(0);
      setProgressData(null);
    });

    return () => {
      unsubProgress();
      unsubComplete();
      unsubError();
    };
  }, []);

  const loadTranscript = useCallback(async (recordingId: string) => {
    try {
      const result = await window.api.getTranscript(recordingId);
      setTranscript(result);
    } catch (err) {
      console.error('Failed to load transcript:', err);
    }
  }, []);

  const transcribe = useCallback(async (recordingId: string, modelName: string) => {
    try {
      setError(null);
      setIsTranscribing(true);
      setProgress(0);
      setProgressData(null);
      await window.api.transcribeRecording(recordingId, modelName);
      // Result will come via onTranscriptionComplete event
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка транскрипции');
      setIsTranscribing(false);
      setProgress(0);
      setProgressData(null);
    }
  }, []);

  return {
    transcript,
    isTranscribing,
    progress,
    progressData,
    error,
    downloadedModels,
    loadingModels,
    transcribe,
    loadTranscript,
  };
}
