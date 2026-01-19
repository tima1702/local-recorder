import { useState, useEffect, useCallback } from 'react';
import { useSummarization } from '../../hooks/useSummarization';
import type { SummaryType, TranscriptResult } from '../../../shared/types';
import styles from './SummaryPanel.module.css';

interface SummaryPanelProps {
  recordingId: string;
  transcript: TranscriptResult | null;
  speakerNames?: Record<string, string>;
  isOpen: boolean;
  onClose: () => void;
}

const SUMMARY_TYPES: { type: SummaryType; label: string; icon: string }[] = [
  { type: 'brief', label: 'Краткое резюме', icon: '📝' },
  { type: 'action_items', label: 'Задачи', icon: '✅' },
  { type: 'key_decisions', label: 'Ключевые решения', icon: '🎯' },
  { type: 'full_notes', label: 'Полный конспект', icon: '📋' },
];

function getProgressStageLabel(stage: string): string {
  switch (stage) {
    case 'loading_model':
      return 'Загрузка модели...';
    case 'chunking':
      return 'Разбиение текста...';
    case 'generating':
      return 'Генерация...';
    case 'merging':
      return 'Объединение частей...';
    case 'formatting':
      return 'Форматирование...';
    default:
      return 'Обработка...';
  }
}

// Replace speaker IDs with names in transcript text
function applyNamesToTranscript(transcript: TranscriptResult | null, speakerNames?: Record<string, string>): string {
  if (!transcript) return '';
  if (!speakerNames || Object.keys(speakerNames).length === 0) {
    return transcript.text;
  }

  // Build text with speaker names from segments
  return transcript.segments
    .map((segment) => {
      const speaker = segment.speaker;
      if (speaker) {
        const displayName = speakerNames[speaker] || speaker;
        return `[${displayName}]: ${segment.text}`;
      }
      return segment.text;
    })
    .join('\n');
}

export function SummaryPanel({ recordingId, transcript, speakerNames, isOpen, onClose }: SummaryPanelProps) {
  // Apply speaker names to transcript text for summarization
  const transcriptTextWithNames = applyNamesToTranscript(transcript, speakerNames);

  const {
    summaries,
    summaryList,
    isGenerating,
    generatingType,
    progress,
    streamingText,
    error,
    availableModels,
    loadingModels,
    generate,
    deleteSummary,
    clearError,
  } = useSummarization({
    recordingId,
    transcriptText: transcriptTextWithNames,
    transcriptLanguage: transcript?.language || 'en',
  });

  const [selectedType, setSelectedType] = useState<SummaryType>('brief');
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [activeTab, setActiveTab] = useState<SummaryType | null>(null);
  const [copiedType, setCopiedType] = useState<SummaryType | null>(null);

  // Set default model
  useEffect(() => {
    if (availableModels.length > 0 && !selectedModel) {
      // Prefer Qwen for Russian
      const qwen = availableModels.find((m) => m.id === 'qwen2.5-3b');
      setSelectedModel(qwen?.id || availableModels[0].id);
    }
  }, [availableModels, selectedModel]);

  // Set active tab to first available summary
  useEffect(() => {
    if (summaryList.length > 0 && !activeTab) {
      setActiveTab(summaryList[0].type);
    }
  }, [summaryList, activeTab]);

  const handleGenerate = useCallback(async () => {
    if (!transcript || !selectedModel) return;
    await generate(selectedType, selectedModel);
  }, [transcript, selectedType, selectedModel, generate]);

  const handleCopy = useCallback(async (type: SummaryType, content: string) => {
    try {
      await navigator.clipboard.writeText(content);
      setCopiedType(type);
      setTimeout(() => setCopiedType(null), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  }, []);

  const handleDelete = useCallback(async (type: SummaryType) => {
    await deleteSummary(type);
    // Reset active tab if deleted
    if (activeTab === type) {
      const remaining = summaryList.filter((s) => s.type !== type);
      setActiveTab(remaining.length > 0 ? remaining[0].type : null);
    }
  }, [deleteSummary, activeTab, summaryList]);

  const activeSummary = activeTab ? summaries[activeTab] : undefined;

  if (!isOpen) return null;

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <h3 className={styles.title}>Summary</h3>
        <button className={styles.closeButton} onClick={onClose}>
          <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
            <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41z" />
          </svg>
        </button>
      </div>

      <div className={styles.content}>
        {!transcript ? (
          <div className={styles.emptyState}>
            <svg viewBox="0 0 24 24" fill="currentColor" width="48" height="48">
              <path d="M14 2H6c-1.1 0-2 .9-2 2v16c0 1.1.9 2 2 2h12c1.1 0 2-.9 2-2V8l-6-6zm4 18H6V4h7v5h5v11z" />
            </svg>
            <p>Сначала создайте транскрипт</p>
          </div>
        ) : loadingModels ? (
          <div className={styles.loading}>Загрузка моделей...</div>
        ) : availableModels.length === 0 ? (
          <div className={styles.emptyState}>
            <svg viewBox="0 0 24 24" fill="currentColor" width="48" height="48">
              <path d="M19 9h-4V3H9v6H5l7 7 7-7zM5 18v2h14v-2H5z" />
            </svg>
            <p>Нет скачанных LLM моделей</p>
            <span className={styles.hint}>Скачайте модель в настройках</span>
          </div>
        ) : (
          <>
            {/* Generate form */}
            <div className={styles.generateForm}>
              <div className={styles.formRow}>
                <select
                  value={selectedType}
                  onChange={(e) => setSelectedType(e.target.value as SummaryType)}
                  className={styles.select}
                  disabled={isGenerating}
                >
                  {SUMMARY_TYPES.map(({ type, label, icon }) => (
                    <option key={type} value={type}>
                      {icon} {label}
                    </option>
                  ))}
                </select>
              </div>

              <div className={styles.formRow}>
                <select
                  value={selectedModel}
                  onChange={(e) => setSelectedModel(e.target.value)}
                  className={styles.select}
                  disabled={isGenerating}
                >
                  {availableModels.map((model) => (
                    <option key={model.id} value={model.id}>
                      {model.name}
                    </option>
                  ))}
                </select>
              </div>

              <button
                className={styles.generateButton}
                onClick={handleGenerate}
                disabled={isGenerating}
              >
                {isGenerating ? 'Генерация...' : 'Создать'}
              </button>
            </div>

            {/* Progress */}
            {isGenerating && progress && (
              <div className={styles.progress}>
                <div className={styles.progressBar}>
                  <div
                    className={styles.progressFill}
                    style={{ width: `${progress.percent}%` }}
                  />
                </div>
                <span className={styles.progressText}>
                  {getProgressStageLabel(progress.stage)}
                  {progress.currentChunk && progress.totalChunks && (
                    <> (часть {progress.currentChunk}/{progress.totalChunks})</>
                  )}
                </span>
              </div>
            )}

            {/* Streaming text */}
            {isGenerating && streamingText && (
              <div className={styles.streamingText}>
                {streamingText}
                <span className={styles.cursor}>|</span>
              </div>
            )}

            {error && (
              <div className={styles.error}>
                <span>{error}</span>
                <button className={styles.dismissError} onClick={clearError}>
                  <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                    <path d="M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12 19 6.41z" />
                  </svg>
                </button>
              </div>
            )}

            {/* Summary tabs */}
            {summaryList.length > 0 && !isGenerating && (
              <>
                <div className={styles.summaryTabs}>
                  {SUMMARY_TYPES.filter(({ type }) => summaries[type]).map(({ type, label, icon }) => (
                    <button
                      key={type}
                      className={`${styles.tab} ${activeTab === type ? styles.tabActive : ''}`}
                      onClick={() => setActiveTab(type)}
                    >
                      <span className={styles.tabIcon}>{icon}</span>
                      <span className={styles.tabLabel}>{label}</span>
                    </button>
                  ))}
                </div>

                {/* Summary content */}
                {activeSummary && (
                  <div className={styles.summaryContent}>
                    <div className={styles.summaryHeader}>
                      <span className={styles.summaryModel}>
                        {availableModels.find((m) => m.id === activeSummary.modelId)?.name || activeSummary.modelId}
                      </span>
                      <div className={styles.summaryActions}>
                        <button
                          className={styles.copyButton}
                          onClick={() => handleCopy(activeSummary.type, activeSummary.content)}
                          title="Копировать"
                        >
                          {copiedType === activeSummary.type ? (
                            <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                              <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
                            </svg>
                          ) : (
                            <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                              <path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z" />
                            </svg>
                          )}
                        </button>
                        <button
                          className={styles.deleteButton}
                          onClick={() => handleDelete(activeSummary.type)}
                          title="Удалить"
                        >
                          <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                            <path d="M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z" />
                          </svg>
                        </button>
                      </div>
                    </div>
                    <div className={styles.summaryText}>
                      {activeSummary.content}
                    </div>
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
