import { useModels } from '../../hooks/useModels';
import styles from './ModelManager.module.css';

interface ModelDescription {
  description: string;
  recommended?: boolean;
}

const MODEL_INFO: Record<string, ModelDescription> = {
  tiny: { description: 'Быстрая, низкое качество' },
  base: { description: 'Баланс скорости и качества', recommended: true },
  small: { description: 'Хорошее качество' },
  medium: { description: 'Высокое качество, медленная' },
};

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function ModelManager() {
  const {
    models,
    loading,
    error,
    downloading,
    downloadProgress,
    downloadModel,
    deleteModel,
    whisperInstalled,
    canAutoInstall,
    installInstructions,
    installingWhisper,
    whisperInstallProgress,
    installWhisper,
  } = useModels();

  const hasDownloadedModels = models.some((m) => m.downloaded);

  if (loading) {
    return (
      <div className={styles.container}>
        <h3 className={styles.title}>Модели транскрипции</h3>
        <div className={styles.loading}>Загрузка...</div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <h3 className={styles.title}>Модели транскрипции</h3>
      <p className={styles.description}>
        Модели используются для преобразования речи в текст. Большие модели дают лучшее качество, но работают медленнее.
      </p>

      {!hasDownloadedModels && (
        <div className={styles.recommendation}>
          <div className={styles.recommendationIcon}>
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
            </svg>
          </div>
          <div className={styles.recommendationText}>
            <strong>Рекомендуем начать с модели Base</strong>
            <span>Оптимальный баланс качества и скорости для большинства задач</span>
          </div>
        </div>
      )}

      {error && <div className={styles.error}>{error}</div>}

      {/* Whisper binary installation */}
      <div className={styles.whisperSection}>
        <div className={styles.whisperHeader}>
          <div className={styles.whisperInfo}>
            <span className={styles.whisperTitle}>Whisper Engine</span>
            <span className={styles.whisperStatus}>
              {whisperInstalled ? (
                <>
                  <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" className={styles.statusIcon}>
                    <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
                  </svg>
                  Установлен
                </>
              ) : (
                <>
                  <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" className={styles.statusIconWarning}>
                    <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-2h2v2zm0-4h-2V7h2v6z" />
                  </svg>
                  Не установлен
                </>
              )}
            </span>
          </div>
          {!whisperInstalled && canAutoInstall && (
            installingWhisper ? (
              <div className={styles.whisperInstalling}>
                <div className={styles.progressBar}>
                  <div
                    className={styles.progressFill}
                    style={{ width: `${whisperInstallProgress}%` }}
                  />
                </div>
                <span className={styles.progressText}>{whisperInstallProgress}%</span>
              </div>
            ) : (
              <button className={styles.installButton} onClick={installWhisper}>
                <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                  <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
                </svg>
                Установить
              </button>
            )
          )}
        </div>
        {!whisperInstalled && (
          <p className={styles.whisperNote}>
            {installInstructions}
          </p>
        )}
      </div>

      <div className={styles.modelList}>
        {models.map((model) => {
          const info = MODEL_INFO[model.name] || { description: '' };
          const isDownloading = downloading === model.name;

          return (
            <div
              key={model.name}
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
                  {info.recommended && !hasDownloadedModels && (
                    <span className={styles.recommendedBadge}>Рекомендуем</span>
                  )}
                </div>
                <div className={styles.modelMeta}>
                  <span className={styles.modelSize}>{formatSize(model.size)}</span>
                  <span className={styles.modelDescription}>{info.description}</span>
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
                    onClick={() => deleteModel(model.name)}
                    disabled={downloading !== null}
                  >
                    Удалить
                  </button>
                ) : (
                  <button
                    className={styles.downloadButton}
                    onClick={() => downloadModel(model.name)}
                    disabled={downloading !== null}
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
    </div>
  );
}
