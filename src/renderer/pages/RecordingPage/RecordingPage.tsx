import { useState, useEffect, useRef, useCallback } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { AudioPlayer, SummaryPanel } from '../../components';
import type { AudioPlayerHandle } from '../../components';
import type { Recording, TranscriptSegment, TranscriptResult, TranscriptionEngine, WhisperXStatus, WhisperXModelInfo, DiarizationMetrics } from '../../../shared/types';
import { useTranscription, useTranscriptSyncSimple } from '../../hooks';
import styles from './RecordingPage.module.css';

export function RecordingPage() {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();
  const playerRef = useRef<AudioPlayerHandle>(null);
  const segmentsContainerRef = useRef<HTMLDivElement>(null);

  const [recording, setRecording] = useState<Recording | null>(null);
  const [audioSrc, setAudioSrc] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [currentTime, setCurrentTime] = useState(0);
  const [selectedModel, setSelectedModel] = useState<string>('');
  const [showModelSelect, setShowModelSelect] = useState(false);
  const [copied, setCopied] = useState(false);
  const [showSummaryPanel, setShowSummaryPanel] = useState(false);
  const [isDiarizationAvailable, setIsDiarizationAvailable] = useState(false);
  const [isDiarizing, setIsDiarizing] = useState(false);
  const [diarizationProgress, setDiarizationProgress] = useState(0);
  const [speakerNames, setSpeakerNames] = useState<Record<string, string>>({});
  const [editingSpeaker, setEditingSpeaker] = useState<string | null>(null);
  const [editingName, setEditingName] = useState('');

  // WhisperX state
  const [transcriptionEngine, setTranscriptionEngine] = useState<TranscriptionEngine>('whisper-cpp');
  const [whisperXStatus, setWhisperXStatus] = useState<WhisperXStatus | null>(null);
  const [whisperXModels, setWhisperXModels] = useState<WhisperXModelInfo[]>([]);
  const [selectedWhisperXModel, setSelectedWhisperXModel] = useState<string>('base');
  const [isWhisperXTranscribing, setIsWhisperXTranscribing] = useState(false);
  const [whisperXProgress, setWhisperXProgress] = useState(0);

  const {
    transcript,
    isTranscribing,
    progress,
    progressData,
    error: transcriptionError,
    downloadedModels,
    loadingModels,
    transcribe,
    loadTranscript,
  } = useTranscription();

  // Use transcript sync hook
  const { activeSegmentIndex, segmentRefs } = useTranscriptSyncSimple(
    currentTime,
    transcript?.segments || [],
    segmentsContainerRef
  );

  // Set default model when models are loaded
  useEffect(() => {
    if (downloadedModels.length > 0 && !selectedModel) {
      setSelectedModel(downloadedModels[0].name);
    }
  }, [downloadedModels, selectedModel]);

  // Check diarization availability
  useEffect(() => {
    window.api.isDiarizationAvailable().then(setIsDiarizationAvailable);
  }, []);

  // Load WhisperX status and models
  useEffect(() => {
    Promise.all([
      window.api.getWhisperXStatus(),
      window.api.getWhisperXModels(),
    ]).then(([status, models]) => {
      setWhisperXStatus(status);
      setWhisperXModels(models);
      // If WhisperX is available, make it default
      if (status.available) {
        setTranscriptionEngine('whisperx');
      }
    });
  }, []);

  // Listen for WhisperX events
  useEffect(() => {
    const unsubProgress = window.api.onWhisperXProgress((data) => {
      setWhisperXProgress(data.percent);
    });

    const unsubComplete = window.api.onWhisperXComplete((result) => {
      setIsWhisperXTranscribing(false);
      setWhisperXProgress(0);
      loadTranscript(id!);
      setRecording((prev) => prev ? { ...prev, hasTranscript: true } : prev);
    });

    const unsubError = window.api.onWhisperXError((err) => {
      setIsWhisperXTranscribing(false);
      setWhisperXProgress(0);
      setError(err.message);
    });

    return () => {
      unsubProgress();
      unsubComplete();
      unsubError();
    };
  }, [id, loadTranscript]);

  // Listen for diarization progress
  useEffect(() => {
    const unsubProgress = window.api.onDiarizationProgress((data) => {
      if (data.recordingId === id) {
        setDiarizationProgress(data.percent);
      }
    });

    const unsubComplete = window.api.onDiarizationComplete((data) => {
      if (data.recordingId === id) {
        setIsDiarizing(false);
        setDiarizationProgress(0);
        // Reload transcript to get updated speaker labels
        loadTranscript(id!);
      }
    });

    const unsubError = window.api.onDiarizationError((data) => {
      if (data.recordingId === id) {
        setIsDiarizing(false);
        setDiarizationProgress(0);
        setError(data.message);
      }
    });

    return () => {
      unsubProgress();
      unsubComplete();
      unsubError();
    };
  }, [id, loadTranscript]);

  useEffect(() => {
    async function loadRecording() {
      if (!id) return;

      try {
        setIsLoading(true);
        setError(null);

        // Load recording metadata
        const recordingData = await window.api.getRecordingById(id);
        if (!recordingData) {
          setError('Запись не найдена');
          return;
        }

        setRecording({
          ...recordingData,
          createdAt: new Date(recordingData.createdAt),
        });

        // Load speaker names from metadata
        if (recordingData.speakerNames) {
          setSpeakerNames(recordingData.speakerNames);
        }

        // Load audio data
        const audio = await window.api.getRecordingAudio(id);
        setAudioSrc(audio);

        // Load existing transcript if any
        if (recordingData.hasTranscript) {
          await loadTranscript(id);
        }
      } catch (err) {
        setError('Не удалось загрузить запись');
        console.error('Failed to load recording:', err);
      } finally {
        setIsLoading(false);
      }
    }

    loadRecording();
  }, [id, loadTranscript]);

  const formatDate = (date: Date) => {
    return date.toLocaleDateString('ru-RU', {
      day: 'numeric',
      month: 'long',
      year: 'numeric',
      hour: '2-digit',
      minute: '2-digit',
    });
  };

  const formatDuration = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = seconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTimecode = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const formatTimeMetric = (seconds: number) => {
    const mins = Math.floor(seconds / 60);
    const secs = Math.floor(seconds % 60);
    if (mins === 0) {
      return `${secs}s`;
    }
    return `${mins}m ${secs.toString().padStart(2, '0')}s`;
  };

  const handleTimeUpdate = useCallback((time: number) => {
    setCurrentTime(time);
  }, []);

  const handleSegmentClick = useCallback((segment: TranscriptSegment) => {
    if (playerRef.current) {
      playerRef.current.seekTo(segment.start);
      playerRef.current.play();
    }
  }, []);

  const handleTranscribe = useCallback(async () => {
    if (!id) return;
    setShowModelSelect(false);
    setError(null);

    if (transcriptionEngine === 'whisperx') {
      if (!whisperXStatus?.available) {
        setError('WhisperX не доступен. Установите его в настройках.');
        return;
      }
      try {
        setIsWhisperXTranscribing(true);
        setWhisperXProgress(0);
        await window.api.transcribeWithWhisperX(id, selectedWhisperXModel);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Ошибка транскрипции');
        setIsWhisperXTranscribing(false);
      }
    } else {
      if (!selectedModel) return;
      await transcribe(id, selectedModel);
      setRecording((prev) => prev ? { ...prev, hasTranscript: true } : prev);
    }
  }, [id, selectedModel, selectedWhisperXModel, transcriptionEngine, transcribe, whisperXStatus]);

  const handleCopyText = useCallback(async () => {
    if (!transcript) return;
    try {
      await navigator.clipboard.writeText(transcript.text);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch (err) {
      console.error('Failed to copy:', err);
    }
  }, [transcript]);

  const handleIdentifySpeakers = useCallback(async () => {
    if (!id || !transcript) return;
    try {
      setIsDiarizing(true);
      setDiarizationProgress(0);
      setError(null);
      await window.api.runDiarization(id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Ошибка определения спикеров');
      setIsDiarizing(false);
    }
  }, [id, transcript]);

  const handleSpeakerClick = useCallback((speaker: string) => {
    setEditingSpeaker(speaker);
    setEditingName(speakerNames[speaker] || speaker);
  }, [speakerNames]);

  const handleSpeakerRename = useCallback(async () => {
    if (!editingSpeaker || !editingName.trim() || !id) return;

    const newSpeakerNames = {
      ...speakerNames,
      [editingSpeaker]: editingName.trim(),
    };

    setSpeakerNames(newSpeakerNames);
    setEditingSpeaker(null);
    setEditingName('');

    // Save to backend
    try {
      await window.api.saveSpeakerNames(id, newSpeakerNames);
    } catch (err) {
      console.error('Failed to save speaker names:', err);
    }
  }, [editingSpeaker, editingName, id, speakerNames]);

  const getSpeakerDisplayName = useCallback((speaker: string) => {
    return speakerNames[speaker] || speaker;
  }, [speakerNames]);

  // Register segment ref
  const setSegmentRef = useCallback((index: number, element: HTMLDivElement | null) => {
    if (element) {
      segmentRefs.current.set(index, element);
    } else {
      segmentRefs.current.delete(index);
    }
  }, [segmentRefs]);

  return (
    <div className={styles.container}>
      <div className={styles.header}>
        <button className={styles.backButton} onClick={() => navigate('/')}>
          <svg viewBox="0 0 24 24" fill="currentColor" width="20" height="20">
            <path d="M20 11H7.83l5.59-5.59L12 4l-8 8 8 8 1.41-1.41L7.83 13H20v-2z" />
          </svg>
          Назад
        </button>
      </div>

      <div className={styles.content}>
        {isLoading ? (
          <div className={styles.loading}>Загрузка...</div>
        ) : error ? (
          <div className={styles.error}>{error}</div>
        ) : recording && audioSrc ? (
          <div className={styles.mainLayout}>
          <div className={styles.recordingContent}>
            <div className={styles.recordingInfo}>
              <h1 className={styles.title}>{recording.filename}</h1>
              <div className={styles.meta}>
                <span>{formatDate(recording.createdAt)}</span>
                <span className={styles.separator}>•</span>
                <span>{formatDuration(recording.duration)}</span>
              </div>
              {(recording.transcriptionTime || recording.diarizationTime || recording.summarizationTimes) && (
                <div className={styles.timeMetrics}>
                  {recording.transcriptionTime && (
                    <span className={styles.timeMetric}>
                      Транскрипция: {formatTimeMetric(recording.transcriptionTime)}
                    </span>
                  )}
                  {recording.diarizationTime && (
                    <span className={styles.timeMetric}>
                      Спикеры: {formatTimeMetric(recording.diarizationTime)}
                      {recording.diarizationEngine && (
                        <span className={styles.metricEngine}>
                          {recording.diarizationEngine === 'pyannote' ? 'pyannote' : 'sherpa-onnx'}
                        </span>
                      )}
                    </span>
                  )}
                  {recording.diarizationMetrics && (
                    <span className={styles.timeMetric}>
                      <span className={styles.realtimeFactor}>
                        {(1 / recording.diarizationMetrics.realtimeFactor).toFixed(1)}x
                      </span>
                      быстрее реального времени
                    </span>
                  )}
                  {recording.summarizationTimes && Object.entries(recording.summarizationTimes).map(([type, time]) => (
                    <span key={type} className={styles.timeMetric}>
                      Summary ({type}): {formatTimeMetric(time)}
                    </span>
                  ))}
                </div>
              )}
            </div>

            <div className={styles.playerWrapper}>
              <AudioPlayer
                ref={playerRef}
                src={audioSrc}
                duration={recording.duration}
                onTimeUpdate={handleTimeUpdate}
              />
            </div>

            <div className={styles.transcriptSection}>
              <div className={styles.transcriptToolbar}>
                <h2 className={styles.sectionTitle}>Транскрипт</h2>
                <div className={styles.toolbarActions}>
                  {transcript && (
                    <>
                      <button
                        className={styles.copyButton}
                        onClick={handleCopyText}
                        title="Копировать текст"
                      >
                        {copied ? (
                          <>
                            <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                              <path d="M9 16.17L4.83 12l-1.42 1.41L9 19 21 7l-1.41-1.41L9 16.17z" />
                            </svg>
                            Скопировано
                          </>
                        ) : (
                          <>
                            <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                              <path d="M16 1H4c-1.1 0-2 .9-2 2v14h2V3h12V1zm3 4H8c-1.1 0-2 .9-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7c0-1.1-.9-2-2-2zm0 16H8V7h11v14z" />
                            </svg>
                            Копировать
                          </>
                        )}
                      </button>
                      {isDiarizationAvailable && !transcript.segments.some(s => s.speaker) && (
                        <button
                          className={styles.identifySpeakersButton}
                          onClick={handleIdentifySpeakers}
                          disabled={isDiarizing || isTranscribing}
                          title="Определить кто говорил"
                        >
                          {isDiarizing ? (
                            <>
                              <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16" className={styles.spinIcon}>
                                <path d="M12 4V2A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8z" />
                              </svg>
                              {diarizationProgress}%
                            </>
                          ) : (
                            <>
                              <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                                <path d="M16 11c1.66 0 2.99-1.34 2.99-3S17.66 5 16 5c-1.66 0-3 1.34-3 3s1.34 3 3 3zm-8 0c1.66 0 2.99-1.34 2.99-3S9.66 5 8 5C6.34 5 5 6.34 5 8s1.34 3 3 3zm0 2c-2.33 0-7 1.17-7 3.5V19h14v-2.5c0-2.33-4.67-3.5-7-3.5zm8 0c-.29 0-.62.02-.97.05 1.16.84 1.97 1.97 1.97 3.45V19h6v-2.5c0-2.33-4.67-3.5-7-3.5z" />
                              </svg>
                              Определить спикеров
                            </>
                          )}
                        </button>
                      )}
                      <button
                        className={styles.retranscribeButton}
                        onClick={() => setShowModelSelect(true)}
                      >
                        <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                          <path d="M17.65 6.35C16.2 4.9 14.21 4 12 4c-4.42 0-7.99 3.58-7.99 8s3.57 8 7.99 8c3.73 0 6.84-2.55 7.73-6h-2.08c-.82 2.33-3.04 4-5.65 4-3.31 0-6-2.69-6-6s2.69-6 6-6c1.66 0 3.14.69 4.22 1.78L13 11h7V4l-2.35 2.35z" />
                        </svg>
                        Перетранскрибировать
                      </button>
                    </>
                  )}
                  <button
                    className={`${styles.summaryButton} ${showSummaryPanel ? styles.active : ''} ${!transcript ? styles.disabled : ''}`}
                    onClick={() => transcript && setShowSummaryPanel(!showSummaryPanel)}
                    disabled={!transcript}
                    title={!transcript ? 'Сначала создайте транскрипт' : 'Открыть панель Summary'}
                  >
                    <svg viewBox="0 0 24 24" fill="currentColor" width="16" height="16">
                      <path d="M14 17H4v2h10v-2zm6-8H4v2h16V9zM4 15h16v-2H4v2zM4 5v2h16V5H4z" />
                    </svg>
                    Summary
                  </button>
                </div>
              </div>

              {transcriptionError && (
                <div className={styles.transcriptError}>{transcriptionError}</div>
              )}

              {(isTranscribing || isWhisperXTranscribing) ? (
                <div className={styles.transcribing}>
                  <div className={styles.transcribingHeader}>
                    <svg viewBox="0 0 24 24" fill="currentColor" width="24" height="24" className={styles.spinIcon}>
                      <path d="M12 4V2A10 10 0 0 0 2 12h2a8 8 0 0 1 8-8z" />
                    </svg>
                    <span>
                      {isWhisperXTranscribing
                        ? 'Транскрибирование (WhisperX)...'
                        : progressData?.totalChunks && progressData.currentChunk
                          ? `Транскрибирование... (Чанк ${progressData.currentChunk} из ${progressData.totalChunks})`
                          : 'Транскрибирование...'}
                    </span>
                  </div>
                  <div className={styles.progressBar}>
                    <div
                      className={styles.progressFill}
                      style={{ width: `${isWhisperXTranscribing ? whisperXProgress : progress}%` }}
                    />
                  </div>
                  <div className={styles.progressInfo}>
                    <span className={styles.progressText}>{isWhisperXTranscribing ? whisperXProgress : progress}%</span>
                    {!isWhisperXTranscribing && progressData?.elapsedSeconds !== undefined && progressData.elapsedSeconds > 0 && (
                      <span className={styles.elapsedTime}>
                        Прошло: {formatTimeMetric(progressData.elapsedSeconds)}
                      </span>
                    )}
                    {!isWhisperXTranscribing && progressData?.estimatedRemainingSeconds !== undefined && progressData.estimatedRemainingSeconds > 0 && (
                      <span className={styles.remainingTime}>
                        Осталось: ~{formatTimeMetric(progressData.estimatedRemainingSeconds)}
                      </span>
                    )}
                  </div>
                </div>
              ) : transcript ? (
                <div className={styles.transcript}>
                  {showModelSelect && (
                    <div className={styles.modelSelectOverlay} onClick={() => setShowModelSelect(false)}>
                      <div className={styles.modelSelectCard} onClick={(e) => e.stopPropagation()}>
                        <h3>Настройки транскрипции</h3>

                        <div className={styles.engineSelect}>
                          <label>Движок:</label>
                          <select
                            value={transcriptionEngine}
                            onChange={(e) => setTranscriptionEngine(e.target.value as TranscriptionEngine)}
                            className={styles.modelSelect}
                          >
                            {whisperXStatus?.available && (
                              <option value="whisperx">WhisperX (быстрый, с диаризацией)</option>
                            )}
                            <option value="whisper-cpp">whisper.cpp (legacy)</option>
                          </select>
                        </div>

                        <div className={styles.modelSelectRow}>
                          <label>Модель:</label>
                          {transcriptionEngine === 'whisperx' ? (
                            <select
                              value={selectedWhisperXModel}
                              onChange={(e) => setSelectedWhisperXModel(e.target.value)}
                              className={styles.modelSelect}
                            >
                              {whisperXModels.map((model) => (
                                <option key={model.id} value={model.id}>
                                  {model.name} ({(model.size / (1024 * 1024 * 1024)).toFixed(1)} GB)
                                </option>
                              ))}
                            </select>
                          ) : (
                            <select
                              value={selectedModel}
                              onChange={(e) => setSelectedModel(e.target.value)}
                              className={styles.modelSelect}
                            >
                              {downloadedModels.map((model) => (
                                <option key={model.name} value={model.name}>
                                  {model.name}
                                </option>
                              ))}
                            </select>
                          )}
                        </div>

                        <div className={styles.modelSelectActions}>
                          <button
                            className={styles.cancelButton}
                            onClick={() => setShowModelSelect(false)}
                          >
                            Отмена
                          </button>
                          <button
                            className={styles.startButton}
                            onClick={handleTranscribe}
                          >
                            Запустить
                          </button>
                        </div>
                      </div>
                    </div>
                  )}

                  <div
                    ref={segmentsContainerRef}
                    className={styles.segments}
                  >
                    {transcript.segments.map((segment, index) => {
                      const prevSegment = index > 0 ? transcript.segments[index - 1] : null;
                      const showSpeaker = segment.speaker && segment.speaker !== prevSegment?.speaker;

                      return (
                        <div
                          key={index}
                          ref={(el) => setSegmentRef(index, el)}
                          className={`${styles.segment} ${index === activeSegmentIndex ? styles.active : ''} ${showSpeaker ? styles.hasSpeaker : ''}`}
                          onClick={() => handleSegmentClick(segment)}
                        >
                          {showSpeaker && (
                            <button
                              className={styles.speakerLabel}
                              data-speaker={segment.speaker}
                              onClick={(e) => {
                                e.stopPropagation();
                                handleSpeakerClick(segment.speaker!);
                              }}
                              title="Нажмите для переименования"
                            >
                              {getSpeakerDisplayName(segment.speaker!)}
                            </button>
                          )}
                          <div className={styles.segmentContent}>
                            <span className={styles.timecode}>
                              {formatTimecode(segment.start)}
                            </span>
                            <span className={styles.segmentText}>{segment.text}</span>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ) : (
                <div className={styles.noTranscript}>
                  <svg viewBox="0 0 24 24" fill="currentColor" width="48" height="48">
                    <path d="M14 2H6c-1.1 0-1.99.9-1.99 2L4 20c0 1.1.89 2 1.99 2H18c1.1 0 2-.9 2-2V8l-6-6zm2 16H8v-2h8v2zm0-4H8v-2h8v2zm-3-5V3.5L18.5 9H13z" />
                  </svg>
                  <p>Транскрипт не создан</p>

                  {loadingModels ? (
                    <div className={styles.loadingModels}>Загрузка моделей...</div>
                  ) : !whisperXStatus?.available && downloadedModels.length === 0 ? (
                    <div className={styles.noModels}>
                      <p>Нет скачанных моделей</p>
                      <button
                        className={styles.settingsButton}
                        onClick={() => navigate('/settings')}
                      >
                        Перейти в настройки
                      </button>
                    </div>
                  ) : (
                    <div className={styles.transcribeForm}>
                      {/* Engine select */}
                      {whisperXStatus?.available && downloadedModels.length > 0 && (
                        <select
                          value={transcriptionEngine}
                          onChange={(e) => setTranscriptionEngine(e.target.value as TranscriptionEngine)}
                          className={styles.modelSelect}
                        >
                          <option value="whisperx">WhisperX (быстрый)</option>
                          <option value="whisper-cpp">whisper.cpp</option>
                        </select>
                      )}
                      {/* Model select based on engine */}
                      {transcriptionEngine === 'whisperx' && whisperXStatus?.available ? (
                        <select
                          value={selectedWhisperXModel}
                          onChange={(e) => setSelectedWhisperXModel(e.target.value)}
                          className={styles.modelSelect}
                        >
                          {whisperXModels.map((model) => (
                            <option key={model.id} value={model.id}>
                              {model.name}
                            </option>
                          ))}
                        </select>
                      ) : (
                        <select
                          value={selectedModel}
                          onChange={(e) => setSelectedModel(e.target.value)}
                          className={styles.modelSelect}
                        >
                          {downloadedModels.map((model) => (
                            <option key={model.name} value={model.name}>
                              {model.name}
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        className={styles.transcribeButton}
                        onClick={handleTranscribe}
                        disabled={transcriptionEngine === 'whisperx' ? !whisperXStatus?.available : !selectedModel}
                      >
                        Транскрибировать
                      </button>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
          <SummaryPanel
            recordingId={id || ''}
            transcript={transcript}
            speakerNames={speakerNames}
            isOpen={showSummaryPanel}
            onClose={() => setShowSummaryPanel(false)}
          />
          </div>
        ) : null}

        {/* Speaker rename modal */}
        {editingSpeaker && (
          <div className={styles.speakerRenameOverlay} onClick={() => setEditingSpeaker(null)}>
            <div className={styles.speakerRenameCard} onClick={(e) => e.stopPropagation()}>
              <h3>Переименовать спикера</h3>
              <p className={styles.speakerRenameOriginal}>
                Текущее имя: <strong>{editingSpeaker}</strong>
              </p>
              <input
                type="text"
                className={styles.speakerRenameInput}
                value={editingName}
                onChange={(e) => setEditingName(e.target.value)}
                placeholder="Введите имя"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleSpeakerRename();
                  if (e.key === 'Escape') setEditingSpeaker(null);
                }}
              />
              <div className={styles.speakerRenameActions}>
                <button
                  className={styles.cancelButton}
                  onClick={() => setEditingSpeaker(null)}
                >
                  Отмена
                </button>
                <button
                  className={styles.startButton}
                  onClick={handleSpeakerRename}
                  disabled={!editingName.trim()}
                >
                  Сохранить
                </button>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
