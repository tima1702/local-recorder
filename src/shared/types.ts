export interface Recording {
  id: string;
  filename: string;
  duration: number; // секунды
  createdAt: Date;
  hasTranscript: boolean;
  speakerNames?: Record<string, string>; // "Speaker 1" -> "Иван"
  imported?: boolean; // true если файл был импортирован
  // Метрики времени обработки (секунды)
  transcriptionTime?: number | null;
  diarizationTime?: number | null;
  summarizationTimes?: Partial<Record<SummaryType, number>> | null;
  // Детальные метрики диаризации
  diarizationMetrics?: DiarizationMetrics | null;
  diarizationEngine?: DiarizationEngine | null;
}

// Whisper model types
export interface ModelInfo {
  name: string;
  size: number; // bytes
  downloaded: boolean;
  path?: string;
}

export interface TranscriptSegment {
  start: number; // seconds
  end: number; // seconds
  text: string;
  speaker?: string; // "Speaker 1", "Speaker 2", etc.
}

export interface TranscriptResult {
  segments: TranscriptSegment[];
  text: string;
  language: string;
  duration: number;
}

export interface TranscribeOptions {
  model?: string;
  language?: string; // 'auto' | 'ru' | 'en' | etc
  translate?: boolean;
}

export interface WhisperStatus {
  available: boolean;       // whisper готов к работе (бинарник + модель)
  whisperInstalled: boolean;
  ffmpegInstalled: boolean;
  defaultModel: string | null;
}

export interface DownloadProgress {
  name: string;
  percent: number;
}

// ==================== Diarization Types ====================

export interface DiarizationModelInfo {
  id: string;
  name: string;
  type: 'segmentation' | 'embedding';
  size: number;
  downloaded: boolean;
  path?: string;
  description: string;
}

export interface DiarizationSegment {
  start: number;
  end: number;
  speaker: string;
}

export interface DiarizationResult {
  segments: DiarizationSegment[];
  numSpeakers: number;
}

export interface DiarizationOptions {
  numSpeakers?: number; // -1 or undefined for auto-detection
  threshold?: number; // Clustering threshold, default 0.5
}

export interface DiarizationProgress {
  stage: 'loading_models' | 'converting_audio' | 'processing' | 'done';
  percent: number;
}

// Метрики производительности диаризации
export interface DiarizationMetrics {
  modelLoadTime: number;      // мс — время загрузки модели
  vadTime: number;            // мс — время VAD (voice activity detection)
  embeddingTime: number;      // мс — время извлечения эмбеддингов
  clusteringTime: number;     // мс — время кластеризации
  totalTime: number;          // мс — общее время обработки
  audioDuration: number;      // сек — длительность аудио
  realtimeFactor: number;     // totalTime / (audioDuration * 1000) — во сколько раз быстрее реального времени
}

// Движок диаризации
export type DiarizationEngine = 'pyannote' | 'sherpa-onnx';

// Настройки диаризации
export interface DiarizationSettings {
  engine: DiarizationEngine;
  numSpeakers?: number;
  threshold?: number;
}

export interface TranscriptionProgressData {
  percent: number;
  stage: 'converting' | 'transcribing' | 'diarizing' | 'saving';
  elapsedSeconds: number;
  estimatedRemainingSeconds?: number;
  currentChunk?: number;
  totalChunks?: number;
}

export interface DiarizationInstallProgress {
  modelId: string;
  modelPercent: number;
  overallPercent: number;
  currentModel: number;
  totalModels: number;
}

// ==================== WhisperX Types ====================

// Движок транскрипции
export type TranscriptionEngine = 'whisper-cpp' | 'whisperx';

// Настройки WhisperX
export interface WhisperXSettings {
  hfToken: string | null; // HuggingFace token для pyannote
  pythonPath: string | null; // Путь к Python (auto-detect или manual)
  computeType: 'float16' | 'int8'; // float16 для GPU, int8 для CPU
  device: 'cuda' | 'mps' | 'cpu'; // Auto-detect
}

// Модели WhisperX (faster-whisper формат)
export interface WhisperXModelInfo {
  id: string; // 'large-v3', 'medium', 'small', 'base', 'tiny'
  name: string;
  size: number;
  downloaded: boolean;
  path?: string;
}

// Статус WhisperX
export interface WhisperXStatus {
  available: boolean;
  pythonFound: boolean;
  pythonPath: string | null;
  whisperxInstalled: boolean;
  cudaAvailable: boolean;
  mpsAvailable: boolean;
  device: 'cuda' | 'mps' | 'cpu';
}

// Прогресс WhisperX
export interface WhisperXProgressData {
  percent: number;
  stage: 'loading_model' | 'transcribing' | 'aligning' | 'diarizing' | 'done';
  elapsedSeconds: number;
  estimatedRemainingSeconds?: number;
}

// Прогресс установки WhisperX
export interface WhisperXInstallProgress {
  percent: number;
  stage: 'checking' | 'installing' | 'done';
  message?: string;
}

export interface RecordingMetadata {
  id: string;
  filename: string;
  duration: number;
  createdAt: string; // ISO string for JSON serialization
  hasTranscript: boolean;
  transcriptPath: string | null;
  speakerNames?: Record<string, string>; // "Speaker 1" -> "Иван"
  imported?: boolean; // true если файл был импортирован
  // Метрики времени обработки (секунды)
  transcriptionTime?: number | null;
  diarizationTime?: number | null;
  summarizationTimes?: Partial<Record<SummaryType, number>> | null;
  // Детальные метрики диаризации
  diarizationMetrics?: DiarizationMetrics | null;
  diarizationEngine?: DiarizationEngine | null;
}

export interface ElectronAPI {
  versions: {
    node: string;
    chrome: string;
    electron: string;
  };
  platform: NodeJS.Platform;
}

// Строго типизированные IPC каналы
export type MainToRendererChannel = 'main:message' | 'main:notification';
export type RendererToMainChannel = 'renderer:action' | 'renderer:request';
export type AudioChannel =
  | 'audio:start-recording'
  | 'audio:save-chunk'
  | 'audio:stop-recording'
  | 'audio:recording-saved';

export type MainMessageCallback = (event: unknown, ...args: unknown[]) => void;

export interface BridgeAPI {
  getAppVersion: () => Promise<string>;
  getPlatform: () => NodeJS.Platform;
  getUserDataPath: () => Promise<string>;
  onMainMessage: (channel: MainToRendererChannel, callback: MainMessageCallback) => () => void;
  sendToMain: (channel: RendererToMainChannel, data?: unknown) => void;
  // Audio API
  getAudioDevices: () => Promise<MediaDeviceInfo[]>;
  saveAudioChunk: (chunk: ArrayBuffer) => void;
  startRecording: (displayName: string) => void;
  stopRecording: () => Promise<Recording>;
  onRecordingSaved: (callback: (recording: Recording) => void) => () => void;
  // Recordings API
  getRecordings: () => Promise<Recording[]>;
  getRecordingById: (id: string) => Promise<Recording | null>;
  getRecordingAudio: (id: string) => Promise<string>; // base64 data URL
  deleteRecording: (id: string) => Promise<void>;
  getTranscript: (id: string) => Promise<TranscriptResult | null>;
  saveSpeakerNames: (id: string, speakerNames: Record<string, string>) => Promise<void>;
  // Models API
  getAvailableModels: () => Promise<ModelInfo[]>;
  getDownloadedModels: () => Promise<ModelInfo[]>;
  downloadModel: (name: string) => Promise<void>;
  deleteModel: (name: string) => Promise<void>;
  onModelDownloadProgress: (callback: (percent: number) => void) => () => void;
  // Whisper API
  isWhisperAvailable: () => Promise<boolean>;
  isWhisperInstalled: () => Promise<boolean>;
  canAutoInstallWhisper: () => Promise<boolean>;
  getWhisperInstallInstructions: () => Promise<string>;
  installWhisper: () => Promise<void>;
  transcribeRecording: (recordingId: string, modelName: string, diarizationOptions?: DiarizationOptions) => Promise<void>;
  onWhisperInstallProgress: (callback: (data: { percent: number }) => void) => () => void;
  onTranscriptionProgress: (callback: (data: TranscriptionProgressData) => void) => () => void;
  onTranscriptionComplete: (callback: (result: TranscriptResult) => void) => () => void;
  onTranscriptionError: (callback: (error: { message: string }) => void) => () => void;
  // FFmpeg API
  isFfmpegInstalled: () => Promise<boolean>;
  // Diarization API
  getDiarizationModels: () => Promise<DiarizationModelInfo[]>;
  downloadDiarizationModel: (id: string) => Promise<void>;
  deleteDiarizationModel: (id: string) => Promise<void>;
  isDiarizationAvailable: () => Promise<boolean>;
  installDiarization: () => Promise<void>;
  runDiarization: (recordingId: string, options?: DiarizationOptions) => Promise<DiarizationResult>;
  onDiarizationDownloadProgress: (callback: (data: { id: string; percent: number }) => void) => () => void;
  onDiarizationInstallProgress: (callback: (progress: DiarizationInstallProgress) => void) => () => void;
  onDiarizationInstallComplete: (callback: () => void) => () => void;
  onDiarizationProgress: (callback: (data: { recordingId: string; stage: string; percent: number }) => void) => () => void;
  onDiarizationComplete: (callback: (data: { recordingId: string; result: DiarizationResult }) => void) => () => void;
  onDiarizationError: (callback: (data: { recordingId: string; message: string }) => void) => () => void;
  // Diarization Settings API
  getDiarizationSettings: () => Promise<DiarizationSettings>;
  setDiarizationSettings: (settings: Partial<DiarizationSettings>) => Promise<void>;
  getDiarizationMetrics: (recordingId: string) => Promise<DiarizationMetrics | null>;
  // Pyannote Diarization API
  isPyannoteDiarizationAvailable: () => Promise<boolean>;
  initPyannoteDiarization: () => Promise<void>;
  // LLM Models API
  getLLMModels: () => Promise<LLMModelInfo[]>;
  downloadLLMModel: (id: string) => Promise<void>;
  deleteLLMModel: (id: string) => Promise<void>;
  getLLMStatus: () => Promise<LLMStatus>;
  loadLLMModel: (id: string) => Promise<void>;
  unloadLLMModel: () => Promise<void>;
  onLLMDownloadProgress: (callback: (data: { percent: number }) => void) => () => void;
  // Summarization API
  generateSummary: (request: SummaryRequest) => Promise<SummaryResult>;
  getSummaries: (recordingId: string) => Promise<SummaryResult[]>;
  deleteSummary: (recordingId: string, summaryType: SummaryType) => Promise<void>;
  onSummarizationProgress: (callback: (progress: SummarizationProgress) => void) => () => void;
  onSummarizationToken: (callback: (token: string) => void) => () => void;
  onSummarizationComplete: (callback: (result: SummaryResult) => void) => () => void;
  onSummarizationError: (callback: (error: { message: string }) => void) => () => void;
  // Import API
  showImportDialog: () => Promise<{ canceled: boolean; filePath?: string }>;
  importAudioFile: (filePath: string) => Promise<{ success: boolean; recording?: Recording; error?: string }>;
  onImportProgress: (callback: (progress: { stage: string; percent: number }) => void) => () => void;
  onImportComplete: (callback: (recording: Recording) => void) => () => void;
  onImportError: (callback: (error: { message: string }) => void) => () => void;
  // WhisperX API
  getWhisperXStatus: () => Promise<WhisperXStatus>;
  getWhisperXModels: () => Promise<WhisperXModelInfo[]>;
  transcribeWithWhisperX: (recordingId: string, modelId: string) => Promise<void>;
  installWhisperX: () => Promise<void>;
  getWhisperXSettings: () => Promise<WhisperXSettings>;
  setWhisperXSettings: (settings: Partial<WhisperXSettings>) => Promise<void>;
  onWhisperXProgress: (callback: (data: WhisperXProgressData) => void) => () => void;
  onWhisperXComplete: (callback: (result: TranscriptResult) => void) => () => void;
  onWhisperXError: (callback: (error: { message: string }) => void) => () => void;
  onWhisperXInstallProgress: (callback: (progress: WhisperXInstallProgress) => void) => () => void;
}

// ==================== LLM Types ====================

export type SummaryType = 'brief' | 'action_items' | 'key_decisions' | 'full_notes';

export interface LLMModelDefinition {
  id: string;
  name: string;
  filename: string;
  size: number;
  url: string;
  description: string;
  contextSize: number;
  languages: string[];
}

export interface LLMModelInfo {
  id: string;
  name: string;
  size: number;
  downloaded: boolean;
  path?: string;
  description: string;
  languages: string[];
}

export interface SummaryResult {
  id: string;
  recordingId: string;
  type: SummaryType;
  content: string;
  language: string;
  modelId: string;
  createdAt: string;
}

export interface SummaryRequest {
  recordingId: string;
  transcriptText: string;
  transcriptLanguage: string;
  summaryType: SummaryType;
  modelId: string;
}

export interface SummarizationProgress {
  stage: 'loading_model' | 'chunking' | 'generating' | 'merging' | 'formatting';
  percent: number;
  tokensGenerated?: number;
  currentChunk?: number;
  totalChunks?: number;
}

export interface LLMStatus {
  loadedModelId: string | null;
  loadedModelName: string | null;
  memoryUsed: number | null;
}

export interface GenerateOptions {
  maxTokens?: number;
  temperature?: number;
  topP?: number;
  stopSequences?: string[];
}

declare global {
  interface Window {
    electronAPI: ElectronAPI;
    api: BridgeAPI;
  }
}
