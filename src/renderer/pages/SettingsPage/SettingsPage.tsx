import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useAudioDevices } from '../../hooks';
import { ModelManager, LLMModelManager, DiarizationModelManager, WhisperXManager } from '../../components';
import styles from './SettingsPage.module.css';

type SettingsTab = 'audio' | 'transcription' | 'summarization';

const SYSTEM_AUDIO_STORAGE_KEY = 'systemAudioEnabled';

export function SettingsPage() {
  const navigate = useNavigate();
  const [activeTab, setActiveTab] = useState<SettingsTab>('transcription');
  const [systemAudioEnabled, setSystemAudioEnabled] = useState(false);
  const {
    devices,
    selectedDeviceId,
    setSelectedDeviceId,
    refreshDevices,
    isLoading,
    error,
  } = useAudioDevices();

  // Load system audio setting from localStorage
  useEffect(() => {
    const stored = localStorage.getItem(SYSTEM_AUDIO_STORAGE_KEY);
    setSystemAudioEnabled(stored === 'true');
  }, []);

  const handleDeviceChange = (event: React.ChangeEvent<HTMLSelectElement>) => {
    setSelectedDeviceId(event.target.value);
  };

  const handleSystemAudioChange = (event: React.ChangeEvent<HTMLInputElement>) => {
    const enabled = event.target.checked;
    setSystemAudioEnabled(enabled);
    localStorage.setItem(SYSTEM_AUDIO_STORAGE_KEY, enabled ? 'true' : 'false');
  };

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <button className={styles.backButton} onClick={() => navigate('/')}>
          <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
          Назад
        </button>
        <h1 className={styles.title}>Настройки</h1>
      </div>
      <div className={styles.tabs}>
        <button
          className={`${styles.tab} ${activeTab === 'audio' ? styles.tabActive : ''}`}
          onClick={() => setActiveTab('audio')}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
            <path d="M12 14c1.66 0 3-1.34 3-3V5c0-1.66-1.34-3-3-3S9 3.34 9 5v6c0 1.66 1.34 3 3 3zm5.91-3h-1.82c0 2.49-1.93 4.41-4.09 4.41S7.91 13.49 7.91 11H6.09c0 3.1 2.39 5.64 5.41 6.19V21h1v-3.81c3.02-.55 5.41-3.09 5.41-6.19z" />
          </svg>
          Аудио
        </button>
        <button
          className={`${styles.tab} ${activeTab === 'transcription' ? styles.tabActive : ''}`}
          onClick={() => setActiveTab('transcription')}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
            <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11zM8 15h8v2H8v-2zm0-4h8v2H8v-2z" />
          </svg>
          Транскрипция
        </button>
        <button
          className={`${styles.tab} ${activeTab === 'summarization' ? styles.tabActive : ''}`}
          onClick={() => setActiveTab('summarization')}
        >
          <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
            <path d="M19 3H5c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5c0-1.1-.9-2-2-2zm-5 14H7v-2h7v2zm3-4H7v-2h10v2zm0-4H7V7h10v2z" />
          </svg>
          Суммаризация
        </button>
      </div>

      <div className={styles.content}>
        {activeTab === 'audio' && (
          <div className={styles.section}>
            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Микрофон</h2>
              <button
                className={styles.refreshButton}
                onClick={refreshDevices}
                disabled={isLoading}
                title="Обновить список устройств"
              >
                <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                  <path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z" />
                </svg>
              </button>
            </div>

            {error && (
              <div className={styles.error}>
                {error.message}
              </div>
            )}

            {isLoading ? (
              <div className={styles.loading}>Загрузка устройств...</div>
            ) : devices.length === 0 ? (
              <div className={styles.noDevices}>
                Микрофоны не найдены. Подключите микрофон и нажмите кнопку обновления.
              </div>
            ) : (
              <select
                className={styles.select}
                value={selectedDeviceId || ''}
                onChange={handleDeviceChange}
              >
                <option value="">Системный микрофон по умолчанию</option>
                {devices.map((device) => (
                  <option key={device.deviceId} value={device.deviceId}>
                    {device.label}
                  </option>
                ))}
              </select>
            )}

            <p className={styles.hint}>
              Выберите микрофон для записи. При первом использовании браузер запросит разрешение на доступ.
            </p>

            <div className={styles.settingsDivider} />

            <div className={styles.sectionHeader}>
              <h2 className={styles.sectionTitle}>Системный звук</h2>
            </div>

            <label className={styles.checkboxRow}>
              <div className={styles.checkbox}>
                <input
                  type="checkbox"
                  checked={systemAudioEnabled}
                  onChange={handleSystemAudioChange}
                />
                <span className={styles.checkmark} />
              </div>
              <div className={styles.checkboxContent}>
                <p className={styles.checkboxLabel}>Записывать системный звук</p>
                <p className={styles.checkboxDescription}>
                  При записи будет автоматически захвачен звук из других приложений.
                  Требуется macOS 13+ и разрешение &quot;Запись экрана&quot;.
                </p>
              </div>
            </label>
          </div>
        )}

        {activeTab === 'transcription' && (
          <div className={styles.section}>
            <WhisperXManager />
            <div className={styles.divider} />
            <ModelManager />
            <div className={styles.divider} />
            <DiarizationModelManager />
          </div>
        )}

        {activeTab === 'summarization' && (
          <div className={styles.section}>
            <LLMModelManager />
          </div>
        )}
      </div>
    </div>
  );
}
