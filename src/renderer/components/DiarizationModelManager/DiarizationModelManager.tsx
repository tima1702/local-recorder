import { useState, useEffect, useCallback } from 'react';
import { useDiarizationModels } from '../../hooks/useDiarizationModels';
import type { DiarizationEngine, DiarizationSettings } from '../../../shared/types';
import styles from './DiarizationModelManager.module.css';

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function DiarizationModelManager() {
  const {
    models,
    loading,
    error,
    downloading,
    downloadProgress,
    downloadModel,
    deleteModel,
    isAvailable,
    refresh,
  } = useDiarizationModels();

  const [installing, setInstalling] = useState(false);
  const [installProgress, setInstallProgress] = useState(0);
  const [installError, setInstallError] = useState<string | null>(null);

  // Engine selection state
  const [selectedEngine, setSelectedEngine] = useState<DiarizationEngine>('sherpa-onnx');
  const [pyannotAvailable, setPyannotAvailable] = useState(false);
  const [pyannotChecking, setPyannotChecking] = useState(true);
  const [hasHfToken, setHasHfToken] = useState(false);

  const hasAllModels = models.every((m) => m.downloaded);
  const downloadedCount = models.filter((m) => m.downloaded).length;
  const totalSize = models.reduce((acc, m) => acc + (m.downloaded ? 0 : m.size), 0);

  // Load settings and check pyannote availability
  useEffect(() => {
    const loadSettings = async () => {
      try {
        const settings = await window.api.getDiarizationSettings();
        setSelectedEngine(settings.engine);
      } catch (e) {
        console.error('Failed to load diarization settings:', e);
      }
    };

    const checkPyannote = async () => {
      setPyannotChecking(true);
      try {
        const available = await window.api.isPyannoteDiarizationAvailable();
        setPyannotAvailable(available);

        // Check HF token
        const whisperXSettings = await window.api.getWhisperXSettings();
        setHasHfToken(!!whisperXSettings.hfToken);
      } catch (e) {
        console.error('Failed to check pyannote:', e);
        setPyannotAvailable(false);
      } finally {
        setPyannotChecking(false);
      }
    };

    loadSettings();
    checkPyannote();
  }, []);

  // Handle engine change
  const handleEngineChange = useCallback(async (engine: DiarizationEngine) => {
    try {
      await window.api.setDiarizationSettings({ engine });
      setSelectedEngine(engine);
    } catch (e) {
      console.error('Failed to save engine setting:', e);
    }
  }, []);

  // Listen for install progress
  useEffect(() => {
    const unsubProgress = window.api.onDiarizationInstallProgress((progress) => {
      setInstallProgress(progress.overallPercent);
    });

    const unsubComplete = window.api.onDiarizationInstallComplete(() => {
      setInstalling(false);
      setInstallProgress(0);
      refresh();
    });

    return () => {
      unsubProgress();
      unsubComplete();
    };
  }, [refresh]);

  const handleInstall = useCallback(async () => {
    try {
      setInstalling(true);
      setInstallError(null);
      setInstallProgress(0);
      await window.api.installDiarization();
    } catch (err) {
      setInstallError(err instanceof Error ? err.message : 'Ошибка установки');
      setInstalling(false);
    }
  }, []);

  if (loading) {
    return (
      <div className={styles.container}>
        <h3 className={styles.title}>Определение спикеров</h3>
        <div className={styles.loading}>Загрузка...</div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <h3 className={styles.title}>Определение спикеров</h3>
      <p className={styles.description}>
        Автоматическое определение кто говорил в каждый момент времени.
        Спикеры будут определяться при транскрипции.
      </p>

      {/* Status banner */}
      <div className={`${styles.statusBanner} ${isAvailable ? styles.statusReady : styles.statusPending}`}>
        <div className={styles.statusIcon}>
          {isAvailable ? (
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
              <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
            </svg>
          ) : (
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
            </svg>
          )}
        </div>
        <div className={styles.statusContent}>
          <div className={styles.statusText}>
            {isAvailable ? (
              <>
                <strong>Готово к использованию</strong>
                <span>Спикеры будут определяться автоматически при транскрипции</span>
              </>
            ) : (
              <>
                <strong>Требуется установка</strong>
                <span>Скачано {downloadedCount} из {models.length} моделей</span>
              </>
            )}
          </div>
          {!isAvailable && !installing && (
            <button
              className={styles.installButton}
              onClick={handleInstall}
              disabled={downloading !== null}
            >
              <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
              </svg>
              Установить (~{formatSize(totalSize)})
            </button>
          )}
          {installing && (
            <div className={styles.installProgress}>
              <div className={styles.progressBar}>
                <div
                  className={styles.progressFill}
                  style={{ width: `${installProgress}%` }}
                />
              </div>
              <span className={styles.progressText}>{installProgress}%</span>
            </div>
          )}
        </div>
      </div>

      {(error || installError) && (
        <div className={styles.error}>{error || installError}</div>
      )}

      {/* Model list - collapsed by default when available */}
      <details className={styles.modelDetails} open={!isAvailable}>
        <summary className={styles.modelSummary}>
          <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" className={styles.chevron}>
            <path d="M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z" />
          </svg>
          Модели ({downloadedCount}/{models.length})
        </summary>

        <div className={styles.modelList}>
          {models.map((model) => {
            const isDownloading = downloading === model.id;

            return (
              <div
                key={model.id}
                className={`${styles.modelItem} ${model.downloaded ? styles.downloaded : ''}`}
              >
                <div className={styles.modelCheckbox}>
                  {model.downloaded ? (
                    <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20" className={styles.checkIcon}>
                      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
                    </svg>
                  ) : (
                    <div className={styles.emptyCheckbox} />
                  )}
                </div>

                <div className={styles.modelInfo}>
                  <div className={styles.modelName}>
                    {model.name}
                    <span className={styles.modelType}>
                      {model.type === 'segmentation' ? 'Сегментация' : 'Эмбеддинг'}
                    </span>
                  </div>
                  <div className={styles.modelMeta}>
                    <span className={styles.modelSize}>{formatSize(model.size)}</span>
                    <span className={styles.modelDescription}>{model.description}</span>
                  </div>
                </div>

                <div className={styles.modelActions}>
                  {isDownloading ? (
                    <div className={styles.downloadingContainer}>
                      <div className={styles.progressBar}>
                        <div
                          className={styles.progressFill}
                          style={{ width: `${downloadProgress}%` }}
                        />
                      </div>
                      <span className={styles.progressText}>{downloadProgress}%</span>
                    </div>
                  ) : model.downloaded ? (
                    <button
                      className={styles.deleteButton}
                      onClick={() => deleteModel(model.id)}
                      disabled={downloading !== null || installing}
                    >
                      Удалить
                    </button>
                  ) : (
                    <button
                      className={styles.downloadButton}
                      onClick={() => downloadModel(model.id)}
                      disabled={downloading !== null || installing}
                    >
                      <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                        <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
                      </svg>
                      Скачать
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </details>

      {/* Engine selector */}
      <div className={styles.engineSection}>
        <h4 className={styles.engineTitle}>Движок диаризации</h4>
        <div className={styles.engineOptions}>
          {/* Pyannote option */}
          <div
            className={`${styles.engineOption} ${selectedEngine === 'pyannote' ? styles.selected : ''} ${!pyannotAvailable || !hasHfToken ? styles.disabled : ''}`}
            onClick={() => {
              if (pyannotAvailable && hasHfToken) {
                handleEngineChange('pyannote');
              }
            }}
          >
            <div className={styles.engineRadio} />
            <div className={styles.engineInfo}>
              <div className={styles.engineName}>
                Pyannote.audio 3.1
                <span className={`${styles.engineTag} ${styles.engineTagRecommended}`}>
                  Лучше качество
                </span>
              </div>
              <div className={styles.engineDescription}>
                Использует pyannote.audio (Python). Лучшее качество определения спикеров.
                Требует HuggingFace токен. ~5-10 мин на 1 час аудио.
              </div>
              <div className={styles.engineStatus}>
                {pyannotChecking ? (
                  <span>Проверка...</span>
                ) : pyannotAvailable && hasHfToken ? (
                  <span className={styles.engineStatusReady}>
                    <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
                    </svg>
                    Готов к использованию
                  </span>
                ) : !hasHfToken ? (
                  <span className={styles.engineStatusPending}>
                    <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
                    </svg>
                    Добавьте HF токен в настройках WhisperX
                  </span>
                ) : (
                  <span className={styles.engineStatusPending}>
                    <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
                    </svg>
                    Установите: pip install pyannote.audio
                  </span>
                )}
              </div>
            </div>
          </div>

          {/* Sherpa-ONNX option */}
          <div
            className={`${styles.engineOption} ${selectedEngine === 'sherpa-onnx' ? styles.selected : ''} ${!isAvailable ? styles.disabled : ''}`}
            onClick={() => {
              if (isAvailable) {
                handleEngineChange('sherpa-onnx');
              }
            }}
          >
            <div className={styles.engineRadio} />
            <div className={styles.engineInfo}>
              <div className={styles.engineName}>
                Sherpa-ONNX
                <span className={`${styles.engineTag} ${styles.engineTagFast}`}>
                  Без зависимостей
                </span>
              </div>
              <div className={styles.engineDescription}>
                Встроенный движок на ONNX. Не требует Python.
                ~10-15 мин на 1 час аудио.
              </div>
              <div className={styles.engineStatus}>
                {isAvailable ? (
                  <span className={styles.engineStatusReady}>
                    <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                      <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
                    </svg>
                    Готов к использованию
                  </span>
                ) : (
                  <span className={styles.engineStatusPending}>
                    <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                      <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
                    </svg>
                    Скачайте модели выше
                  </span>
                )}
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
