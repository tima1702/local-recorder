import { useState } from 'react';
import { useWhisperX } from '../../hooks/useWhisperX';
import styles from './WhisperXManager.module.css';

export function WhisperXManager() {
  const {
    status,
    settings,
    models,
    loading,
    installing,
    installProgress,
    error,
    install,
    updateSettings,
  } = useWhisperX();

  const [showToken, setShowToken] = useState(false);

  if (loading) {
    return (
      <div className={styles.container}>
        <h3 className={styles.title}>WhisperX (Быстрая транскрипция)</h3>
        <div className={styles.loading}>Загрузка...</div>
      </div>
    );
  }

  return (
    <div className={styles.container}>
      <h3 className={styles.title}>WhisperX (Быстрая транскрипция)</h3>
      <p className={styles.description}>
        WhisperX - быстрый движок транскрипции с GPU ускорением и встроенной диаризацией.
        Требует Python 3.10+ и отдельной установки.
      </p>

      {error && <div className={styles.error}>{error}</div>}

      {/* Status section */}
      <div className={styles.statusSection}>
        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>Python:</span>
          <span className={status?.pythonFound ? styles.statusOk : styles.statusError}>
            {status?.pythonFound ? `Найден (${status.pythonPath})` : 'Не найден'}
          </span>
        </div>
        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>WhisperX:</span>
          <span className={status?.whisperxInstalled ? styles.statusOk : styles.statusError}>
            {status?.whisperxInstalled ? 'Установлен' : 'Не установлен'}
          </span>
        </div>
        <div className={styles.statusRow}>
          <span className={styles.statusLabel}>Устройство:</span>
          <span className={styles.statusInfo}>
            {status?.device === 'cuda' ? 'CUDA GPU' : status?.device === 'mps' ? 'Metal GPU' : 'CPU'}
          </span>
        </div>
      </div>

      {/* Install button */}
      {status?.pythonFound && !status?.whisperxInstalled && (
        <div className={styles.installSection}>
          {installing ? (
            <div className={styles.installingContainer}>
              <div className={styles.progressBar}>
                <div className={styles.progressFill} style={{ width: `${installProgress}%` }} />
              </div>
              <span className={styles.progressText}>Установка... {installProgress}%</span>
            </div>
          ) : (
            <button className={styles.installButton} onClick={install}>
              Установить WhisperX (pip install whisperx)
            </button>
          )}
        </div>
      )}

      {!status?.pythonFound && (
        <div className={styles.warning}>
          Python 3.10+ не найден. Установите Python:
          <code className={styles.code}>brew install python@3.11</code>
        </div>
      )}

      {/* Settings section - only show if WhisperX is installed */}
      {status?.whisperxInstalled && settings && (
        <div className={styles.settingsSection}>
          <h4 className={styles.settingsTitle}>Настройки</h4>

          {/* HuggingFace Token */}
          <div className={styles.settingRow}>
            <label className={styles.settingLabel}>
              HuggingFace Token
              <span className={styles.settingHint}>(для диаризации)</span>
            </label>
            <div className={styles.tokenInput}>
              <input
                type={showToken ? 'text' : 'password'}
                className={styles.input}
                value={settings.hfToken || ''}
                onChange={(e) => updateSettings({ hfToken: e.target.value || null })}
                placeholder="hf_..."
              />
              <button
                className={styles.toggleButton}
                onClick={() => setShowToken(!showToken)}
                type="button"
              >
                {showToken ? 'Скрыть' : 'Показать'}
              </button>
            </div>
            <div className={styles.tokenLinks}>
              <a
                href="https://huggingface.co/settings/tokens"
                target="_blank"
                rel="noopener noreferrer"
              >
                Получить токен
              </a>
              <span className={styles.linkSeparator}>|</span>
              <a
                href="https://huggingface.co/pyannote/speaker-diarization-3.1"
                target="_blank"
                rel="noopener noreferrer"
              >
                Принять условия pyannote
              </a>
            </div>
          </div>

          {!settings.hfToken && (
            <div className={styles.tokenWarning}>
              Без токена диаризация (определение спикеров) будет недоступна.
            </div>
          )}
        </div>
      )}

      {/* Models info */}
      {status?.whisperxInstalled && (
        <div className={styles.modelsSection}>
          <h4 className={styles.modelsTitle}>Модели</h4>
          <p className={styles.modelsNote}>
            Модели скачиваются автоматически при первом использовании в ~/.cache/huggingface/
          </p>
          <div className={styles.modelsList}>
            {models.map((model) => (
              <div key={model.id} className={styles.modelItem}>
                <span className={styles.modelName}>{model.name}</span>
                <span className={styles.modelSize}>
                  {(model.size / (1024 * 1024 * 1024)).toFixed(1)} GB
                </span>
                <span className={model.downloaded ? styles.modelDownloaded : styles.modelPending}>
                  {model.downloaded ? 'Скачана' : 'Не скачана'}
                </span>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
