import { useLLMModels } from '../../hooks/useLLMModels';
import styles from './LLMModelManager.module.css';

const LANGUAGE_BADGES: Record<string, { label: string; className: string }> = {
  ru: { label: 'RU', className: 'badgeRu' },
  en: { label: 'EN', className: 'badgeEn' },
  multi: { label: 'Multi', className: 'badgeMulti' },
};

function formatSize(bytes: number): string {
  if (bytes >= 1024 * 1024 * 1024) {
    return `${(bytes / (1024 * 1024 * 1024)).toFixed(1)} GB`;
  }
  return `${Math.round(bytes / (1024 * 1024))} MB`;
}

export function LLMModelManager() {
  const {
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
  } = useLLMModels();

  const hasDownloadedModels = models.some((m) => m.downloaded);

  if (loading) {
    return (
      <div className={styles.container}>
        <h3 className={styles.title}>LLM Модели для суммаризации</h3>
        <div className={styles.loading}>Загрузка...</div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <h3 className={styles.title}>LLM Модели для суммаризации</h3>
      <p className={styles.description}>
        Модели используются для создания резюме, извлечения задач и ключевых решений из транскриптов.
      </p>

      {/* Loaded model status */}
      {status?.loadedModelId && (
        <div className={styles.statusSection}>
          <div className={styles.statusHeader}>
            <div className={styles.statusInfo}>
              <span className={styles.statusTitle}>Загружена модель:</span>
              <span className={styles.statusModelName}>{status.loadedModelName}</span>
              {status.memoryUsed && (
                <span className={styles.statusMemory}>
                  ({formatSize(status.memoryUsed)} RAM)
                </span>
              )}
            </div>
            <button className={styles.unloadButton} onClick={unloadModel}>
              Выгрузить
            </button>
          </div>
        </div>
      )}

      {!hasDownloadedModels && (
        <div className={styles.recommendation}>
          <div className={styles.recommendationIcon}>
            <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
              <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm1 15h-2v-6h2v6zm0-8h-2V7h2v2z" />
            </svg>
          </div>
          <div className={styles.recommendationText}>
            <strong>Рекомендуем Qwen 2.5 3B</strong>
            <span>Лучшая поддержка русского языка при небольшом размере</span>
          </div>
        </div>
      )}

      {error && <div className={styles.error}>{error}</div>}

      <div className={styles.modelList}>
        {models.map((model) => {
          const isDownloading = downloading === model.id;
          const isRecommended = model.id === 'qwen2.5-3b';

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
                <div className={styles.modelHeader}>
                  <span className={styles.modelName}>{model.name}</span>
                  <div className={styles.languageBadges}>
                    {model.languages.map((lang) => {
                      const badge = LANGUAGE_BADGES[lang];
                      if (!badge) return null;
                      return (
                        <span
                          key={lang}
                          className={`${styles.badge} ${styles[badge.className]}`}
                        >
                          {badge.label}
                        </span>
                      );
                    })}
                  </div>
                  {isRecommended && !hasDownloadedModels && (
                    <span className={styles.recommendedBadge}>Рекомендуем</span>
                  )}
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
                  <div className={styles.actionButtons}>
                    {status?.loadedModelId === model.id ? (
                      <span className={styles.loadedBadge}>
                        <svg viewBox="0 0 24 24" fill="currentColor" width="14" height="14">
                          <path d="M12 2C6.48 2 2 6.48 2 12s4.48 10 10 10 10-4.48 10-10S17.52 2 12 2zm-2 15l-5-5 1.41-1.41L10 14.17l7.59-7.59L19 8l-9 9z" />
                        </svg>
                        В памяти
                      </span>
                    ) : (
                      <button
                        className={styles.loadButton}
                        onClick={() => loadModel(model.id)}
                        disabled={downloading !== null || loadingModel}
                      >
                        {loadingModel ? 'Загрузка...' : 'Загрузить'}
                      </button>
                    )}
                    <button
                      className={styles.deleteButton}
                      onClick={() => deleteModel(model.id)}
                      disabled={downloading !== null || loadingModel}
                    >
                      Удалить
                    </button>
                  </div>
                ) : (
                  <button
                    className={styles.downloadButton}
                    onClick={() => downloadModel(model.id)}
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
