import { useState, useEffect, useCallback } from 'react';
import { useNavigate } from 'react-router-dom';
import { RecordButton, RecordingTimer, StatusBar, RecordingsList, AudioLevelMeter, ImportButton, DropZone } from '../../components';
import type { RecordingStatus } from '../../components';
import type { Recording } from '../../../shared/types';
import { useAudioRecorder, useAudioDevices, useModels } from '../../hooks';
import styles from './HomePage.module.css';

interface ImportProgress {
  stage: string;
  percent: number;
}

export function HomePage() {
  const navigate = useNavigate();
  const [status, setStatus] = useState<RecordingStatus>('idle');
  const [recordings, setRecordings] = useState<Recording[]>([]);
  const [isLoadingRecordings, setIsLoadingRecordings] = useState(true);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<ImportProgress | null>(null);

  const {
    startRecording,
    stopRecording,
    isRecording,
    duration,
    audioLevel,
    error,
    systemAudioEnabled,
    isSystemAudioActive,
  } = useAudioRecorder();

  const { selectedDevice, devices } = useAudioDevices();
  const { models, loading: modelsLoading } = useModels();

  const hasDownloadedModels = models.some((m) => m.downloaded);

  // Get current microphone name
  const microphoneName = selectedDevice?.label
    || (devices.length > 0 ? 'Системный микрофон' : 'Микрофон не выбран');

  // Load recordings from main process
  const loadRecordings = useCallback(async () => {
    try {
      setIsLoadingRecordings(true);
      const data = await window.api.getRecordings();
      // Convert date strings back to Date objects
      const recordingsWithDates = data.map((r) => ({
        ...r,
        createdAt: new Date(r.createdAt),
      }));
      setRecordings(recordingsWithDates);
    } catch (err) {
      console.error('Failed to load recordings:', err);
    } finally {
      setIsLoadingRecordings(false);
    }
  }, []);

  // Load recordings on mount
  useEffect(() => {
    loadRecordings();
  }, [loadRecordings]);

  // Subscribe to import progress
  useEffect(() => {
    const unsubProgress = window.api.onImportProgress((progress) => {
      setImportProgress(progress);
    });

    return () => {
      unsubProgress();
    };
  }, []);

  // Update status based on recording state
  useEffect(() => {
    if (error) {
      setStatus('error');
    } else if (isRecording) {
      setStatus('recording');
    }
  }, [isRecording, error]);

  const handleToggleRecording = async () => {
    if (isRecording) {
      setStatus('saving');
      try {
        await stopRecording();
        // Reload recordings to get the new one
        await loadRecordings();
        setStatus('saved');
        setTimeout(() => setStatus('idle'), 2000);
      } catch (err) {
        setStatus('error');
      }
    } else {
      try {
        await startRecording();
      } catch (err) {
        setStatus('error');
      }
    }
  };

  const handleOpenRecording = (id: string) => {
    navigate(`/recording/${id}`);
  };

  const handleDeleteRecording = async (id: string) => {
    try {
      await window.api.deleteRecording(id);
      setRecordings((prev) => prev.filter((r) => r.id !== id));
    } catch (err) {
      console.error('Failed to delete recording:', err);
    }
  };

  const importFile = useCallback(async (filePath: string) => {
    try {
      setIsImporting(true);
      setImportProgress({ stage: 'starting', percent: 0 });

      const importResult = await window.api.importAudioFile(filePath);

      if (importResult.success) {
        await loadRecordings();
      } else {
        console.error('Import failed:', importResult.error);
      }
    } catch (err) {
      console.error('Import error:', err);
    } finally {
      setIsImporting(false);
      setImportProgress(null);
    }
  }, [loadRecordings]);

  const handleImport = async () => {
    try {
      const dialogResult = await window.api.showImportDialog();
      if (dialogResult.canceled || !dialogResult.filePath) {
        return;
      }

      await importFile(dialogResult.filePath);
    } catch (err) {
      console.error('Import dialog error:', err);
    }
  };

  const handleFileDrop = useCallback((filePath: string) => {
    if (isRecording || isImporting) return;
    importFile(filePath);
  }, [isRecording, isImporting, importFile]);

  const getImportStageText = (stage: string): string => {
    switch (stage) {
      case 'starting': return 'Подготовка...';
      case 'copying': return 'Копирование...';
      case 'converting': return 'Конвертация...';
      case 'analyzing': return 'Анализ...';
      case 'saving': return 'Сохранение...';
      default: return 'Импорт...';
    }
  };

  return (
    <DropZone onFileDrop={handleFileDrop} disabled={isRecording || isImporting}>
      <div className={styles.container}>
        <div className={styles.leftPanel}>
          <div className={styles.recorderSection}>
            <RecordingTimer duration={duration} visible={isRecording} />
            <div className={styles.buttonRow}>
              <ImportButton
                onClick={handleImport}
                disabled={isRecording}
                isImporting={isImporting}
              />
              <RecordButton isRecording={isRecording} onClick={handleToggleRecording} />
            </div>
            {isImporting && importProgress && (
              <div className={styles.importProgress}>
                <div className={styles.importProgressText}>
                  {getImportStageText(importProgress.stage)}
                </div>
                <div className={styles.importProgressBar}>
                  <div
                    className={styles.importProgressFill}
                    style={{ width: `${importProgress.percent}%` }}
                  />
                </div>
              </div>
            )}
            <AudioLevelMeter level={audioLevel} visible={isRecording} />
            <div className={styles.audioIndicators}>
              <div className={styles.microphoneIndicator}>
                <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                  <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3z" />
                  <path d="M17 11c0 2.76-2.24 5-5 5s-5-2.24-5-5H5c0 3.53 2.61 6.43 6 6.92V21h2v-3.08c3.39-.49 6-3.39 6-6.92h-2z" />
                </svg>
                <span className={styles.microphoneName}>{microphoneName}</span>
              </div>
              {systemAudioEnabled && (
                <div className={`${styles.systemAudioIndicator} ${isRecording && isSystemAudioActive ? styles.active : isRecording ? '' : styles.pending}`}>
                  <svg viewBox="0 0 24 24" fill="currentColor" width="12" height="12">
                    <path d="M21 3H3c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h18c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm0 16H3V5h18v14zM9 8h2v8H9zm4 2h2v6h-2z" />
                  </svg>
                  <span>+ Системный звук</span>
                </div>
              )}
            </div>
          </div>
          <StatusBar status={status} error={error?.message} />
          {!modelsLoading && !hasDownloadedModels && (
            <div className={styles.setupBanner} onClick={() => navigate('/settings')}>
              <svg viewBox="0 0 24 24" fill="currentColor" width="18" height="18">
                <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
              </svg>
              <div className={styles.setupBannerText}>
                <span className={styles.setupBannerTitle}>Скачайте модель для транскрипции</span>
                <span className={styles.setupBannerHint}>Перейти в настройки</span>
              </div>
              <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" className={styles.setupBannerArrow}>
                <path d="M8.59 16.59L13.17 12 8.59 7.41 10 6l6 6-6 6-1.41-1.41z" />
              </svg>
            </div>
          )}
        </div>
        <div className={styles.rightPanel}>
          <RecordingsList
            recordings={recordings}
            onOpen={handleOpenRecording}
            onDelete={handleDeleteRecording}
          />
        </div>
      </div>
    </DropZone>
  );
}
