import { contextBridge, ipcRenderer, IpcRendererEvent } from 'electron';
import type {
  MainToRendererChannel,
  RendererToMainChannel,
  MainMessageCallback,
  Recording,
  ModelInfo,
  TranscriptResult,
  DownloadProgress,
  LLMModelInfo,
  LLMStatus,
  SummaryRequest,
  SummaryResult,
  SummaryType,
  SummarizationProgress,
  DiarizationModelInfo,
  DiarizationOptions,
  DiarizationResult,
  DiarizationInstallProgress,
  DiarizationSettings,
  DiarizationMetrics,
  TranscriptionProgressData,
  WhisperXStatus,
  WhisperXModelInfo,
  WhisperXSettings,
  WhisperXProgressData,
  WhisperXInstallProgress,
} from '../shared/types';

// Старый API (сохраняем для совместимости)
const electronAPI = {
  versions: {
    node: process.versions.node,
    chrome: process.versions.chrome,
    electron: process.versions.electron,
  },
  platform: process.platform,
};

contextBridge.exposeInMainWorld('electronAPI', electronAPI);

// Новый типизированный API
const api = {
  getAppVersion: (): Promise<string> => ipcRenderer.invoke('app:get-version'),
  getPlatform: (): NodeJS.Platform => process.platform,
  getUserDataPath: (): Promise<string> => ipcRenderer.invoke('app:get-user-data-path'),
  onMainMessage: (channel: MainToRendererChannel, callback: MainMessageCallback): (() => void) => {
    const listener = (event: IpcRendererEvent, ...args: unknown[]) => callback(event, ...args);
    ipcRenderer.on(channel, listener);
    return () => ipcRenderer.removeListener(channel, listener);
  },
  sendToMain: (channel: RendererToMainChannel, data?: unknown): void => {
    ipcRenderer.send(channel, data);
  },

  // Audio API
  getAudioDevices: (): Promise<MediaDeviceInfo[]> =>
    navigator.mediaDevices
      .enumerateDevices()
      .then((devices) => devices.filter((d) => d.kind === 'audioinput')),
  saveAudioChunk: (chunk: ArrayBuffer): void => {
    ipcRenderer.send('audio:save-chunk', chunk);
  },
  startRecording: (displayName: string): void => {
    ipcRenderer.send('audio:start-recording', displayName);
  },
  stopRecording: (): Promise<Recording> => ipcRenderer.invoke('audio:stop-recording'),
  onRecordingSaved: (callback: (recording: Recording) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, recording: Recording) => callback(recording);
    ipcRenderer.on('audio:recording-saved', listener);
    return () => ipcRenderer.removeListener('audio:recording-saved', listener);
  },

  // Recordings API
  getRecordings: (): Promise<Recording[]> => ipcRenderer.invoke('recordings:get-all'),
  getRecordingById: (id: string): Promise<Recording | null> => ipcRenderer.invoke('recordings:get-by-id', id),
  getRecordingAudio: (id: string): Promise<string> => ipcRenderer.invoke('recordings:get-audio', id),
  deleteRecording: (id: string): Promise<void> => ipcRenderer.invoke('recordings:delete', id),
  saveSpeakerNames: (id: string, speakerNames: Record<string, string>): Promise<void> =>
    ipcRenderer.invoke('recordings:save-speaker-names', id, speakerNames),

  // Models API
  getAvailableModels: (): Promise<ModelInfo[]> => ipcRenderer.invoke('models:get-available'),
  getDownloadedModels: (): Promise<ModelInfo[]> => ipcRenderer.invoke('models:get-downloaded'),
  downloadModel: (name: string): Promise<void> => ipcRenderer.invoke('models:download', name),
  deleteModel: (name: string): Promise<void> => ipcRenderer.invoke('models:delete', name),
  onModelDownloadProgress: (callback: (percent: number) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: { percent: number }) => callback(data.percent);
    ipcRenderer.on('models:download-progress', listener);
    return () => ipcRenderer.removeListener('models:download-progress', listener);
  },

  // Whisper API
  isWhisperAvailable: (): Promise<boolean> => ipcRenderer.invoke('whisper:is-available'),
  isWhisperInstalled: (): Promise<boolean> => ipcRenderer.invoke('whisper:is-installed'),
  canAutoInstallWhisper: (): Promise<boolean> => ipcRenderer.invoke('whisper:can-auto-install'),
  getWhisperInstallInstructions: (): Promise<string> => ipcRenderer.invoke('whisper:get-install-instructions'),
  installWhisper: (): Promise<void> => ipcRenderer.invoke('whisper:install'),
  transcribeRecording: (recordingId: string, modelName: string, diarizationOptions?: DiarizationOptions): Promise<void> =>
    ipcRenderer.invoke('whisper:transcribe', recordingId, modelName, diarizationOptions),
  onWhisperInstallProgress: (callback: (data: { percent: number }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: { percent: number }) => callback(data);
    ipcRenderer.on('whisper:install-progress', listener);
    return () => ipcRenderer.removeListener('whisper:install-progress', listener);
  },
  onTranscriptionProgress: (callback: (data: TranscriptionProgressData) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: TranscriptionProgressData) => callback(data);
    ipcRenderer.on('transcription:progress', listener);
    return () => ipcRenderer.removeListener('transcription:progress', listener);
  },
  onTranscriptionComplete: (callback: (result: TranscriptResult) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, result: TranscriptResult) => callback(result);
    ipcRenderer.on('transcription:complete', listener);
    return () => ipcRenderer.removeListener('transcription:complete', listener);
  },
  onTranscriptionError: (callback: (error: { message: string }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, error: { message: string }) => callback(error);
    ipcRenderer.on('transcription:error', listener);
    return () => ipcRenderer.removeListener('transcription:error', listener);
  },
  getTranscript: (id: string): Promise<TranscriptResult | null> =>
    ipcRenderer.invoke('recordings:get-transcript', id),

  // FFmpeg API
  isFfmpegInstalled: (): Promise<boolean> => ipcRenderer.invoke('ffmpeg:is-installed'),

  // Diarization API
  getDiarizationModels: (): Promise<DiarizationModelInfo[]> =>
    ipcRenderer.invoke('diarization:get-models'),
  downloadDiarizationModel: (id: string): Promise<void> =>
    ipcRenderer.invoke('diarization:download-model', id),
  deleteDiarizationModel: (id: string): Promise<void> =>
    ipcRenderer.invoke('diarization:delete-model', id),
  isDiarizationAvailable: (): Promise<boolean> =>
    ipcRenderer.invoke('diarization:is-available'),
  installDiarization: (): Promise<void> =>
    ipcRenderer.invoke('diarization:install'),
  runDiarization: (recordingId: string, options?: DiarizationOptions): Promise<DiarizationResult> =>
    ipcRenderer.invoke('diarization:run', recordingId, options),
  onDiarizationDownloadProgress: (callback: (data: { id: string; percent: number }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: { id: string; percent: number }) => callback(data);
    ipcRenderer.on('diarization:download-progress', listener);
    return () => ipcRenderer.removeListener('diarization:download-progress', listener);
  },
  onDiarizationInstallProgress: (callback: (progress: DiarizationInstallProgress) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, progress: DiarizationInstallProgress) => callback(progress);
    ipcRenderer.on('diarization:install-progress', listener);
    return () => ipcRenderer.removeListener('diarization:install-progress', listener);
  },
  onDiarizationInstallComplete: (callback: () => void): (() => void) => {
    const listener = () => callback();
    ipcRenderer.on('diarization:install-complete', listener);
    return () => ipcRenderer.removeListener('diarization:install-complete', listener);
  },
  onDiarizationProgress: (callback: (data: { recordingId: string; stage: string; percent: number }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: { recordingId: string; stage: string; percent: number }) => callback(data);
    ipcRenderer.on('diarization:progress', listener);
    return () => ipcRenderer.removeListener('diarization:progress', listener);
  },
  onDiarizationComplete: (callback: (data: { recordingId: string; result: DiarizationResult }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: { recordingId: string; result: DiarizationResult }) => callback(data);
    ipcRenderer.on('diarization:complete', listener);
    return () => ipcRenderer.removeListener('diarization:complete', listener);
  },
  onDiarizationError: (callback: (data: { recordingId: string; message: string }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: { recordingId: string; message: string }) => callback(data);
    ipcRenderer.on('diarization:error', listener);
    return () => ipcRenderer.removeListener('diarization:error', listener);
  },

  // Diarization Settings API
  getDiarizationSettings: (): Promise<DiarizationSettings> =>
    ipcRenderer.invoke('diarization:settings:get'),
  setDiarizationSettings: (settings: Partial<DiarizationSettings>): Promise<void> =>
    ipcRenderer.invoke('diarization:settings:set', settings),
  getDiarizationMetrics: (recordingId: string): Promise<DiarizationMetrics | null> =>
    ipcRenderer.invoke('diarization:get-metrics', recordingId),

  // Pyannote Diarization API
  isPyannoteDiarizationAvailable: (): Promise<boolean> =>
    ipcRenderer.invoke('diarization:pyannote:is-available'),
  initPyannoteDiarization: (): Promise<void> =>
    ipcRenderer.invoke('diarization:pyannote:init'),

  // LLM Models API
  getLLMModels: (): Promise<LLMModelInfo[]> => ipcRenderer.invoke('llm:get-models'),
  downloadLLMModel: (id: string): Promise<void> => ipcRenderer.invoke('llm:download-model', id),
  deleteLLMModel: (id: string): Promise<void> => ipcRenderer.invoke('llm:delete-model', id),
  getLLMStatus: (): Promise<LLMStatus> => ipcRenderer.invoke('llm:get-status'),
  loadLLMModel: (id: string): Promise<void> => ipcRenderer.invoke('llm:load-model', id),
  unloadLLMModel: (): Promise<void> => ipcRenderer.invoke('llm:unload-model'),
  onLLMDownloadProgress: (callback: (data: { percent: number }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: { percent: number }) => callback(data);
    ipcRenderer.on('llm:download-progress', listener);
    return () => ipcRenderer.removeListener('llm:download-progress', listener);
  },

  // Summarization API
  generateSummary: (request: SummaryRequest): Promise<SummaryResult> =>
    ipcRenderer.invoke('summarization:generate', request),
  getSummaries: (recordingId: string): Promise<SummaryResult[]> =>
    ipcRenderer.invoke('summarization:get-all', recordingId),
  deleteSummary: (recordingId: string, summaryType: SummaryType): Promise<void> =>
    ipcRenderer.invoke('summarization:delete', recordingId, summaryType),
  onSummarizationProgress: (callback: (progress: SummarizationProgress) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, progress: SummarizationProgress) => callback(progress);
    ipcRenderer.on('summarization:progress', listener);
    return () => ipcRenderer.removeListener('summarization:progress', listener);
  },
  onSummarizationToken: (callback: (token: string) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, token: string) => callback(token);
    ipcRenderer.on('summarization:token', listener);
    return () => ipcRenderer.removeListener('summarization:token', listener);
  },
  onSummarizationComplete: (callback: (result: SummaryResult) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, result: SummaryResult) => callback(result);
    ipcRenderer.on('summarization:complete', listener);
    return () => ipcRenderer.removeListener('summarization:complete', listener);
  },
  onSummarizationError: (callback: (error: { message: string }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, error: { message: string }) => callback(error);
    ipcRenderer.on('summarization:error', listener);
    return () => ipcRenderer.removeListener('summarization:error', listener);
  },

  // Import API
  showImportDialog: (): Promise<{ canceled: boolean; filePath?: string }> =>
    ipcRenderer.invoke('import:show-dialog'),
  importAudioFile: (filePath: string): Promise<{ success: boolean; recording?: Recording; error?: string }> =>
    ipcRenderer.invoke('import:import-file', filePath),
  onImportProgress: (callback: (progress: { stage: string; percent: number }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, progress: { stage: string; percent: number }) => callback(progress);
    ipcRenderer.on('import:progress', listener);
    return () => ipcRenderer.removeListener('import:progress', listener);
  },
  onImportComplete: (callback: (recording: Recording) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, recording: Recording) => callback(recording);
    ipcRenderer.on('import:complete', listener);
    return () => ipcRenderer.removeListener('import:complete', listener);
  },
  onImportError: (callback: (error: { message: string }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, error: { message: string }) => callback(error);
    ipcRenderer.on('import:error', listener);
    return () => ipcRenderer.removeListener('import:error', listener);
  },

  // WhisperX API
  getWhisperXStatus: (): Promise<WhisperXStatus> => ipcRenderer.invoke('whisperx:status'),
  getWhisperXModels: (): Promise<WhisperXModelInfo[]> => ipcRenderer.invoke('whisperx:models'),
  transcribeWithWhisperX: (recordingId: string, modelId: string): Promise<void> =>
    ipcRenderer.invoke('whisperx:transcribe', recordingId, modelId),
  installWhisperX: (): Promise<void> => ipcRenderer.invoke('whisperx:install'),
  getWhisperXSettings: (): Promise<WhisperXSettings> => ipcRenderer.invoke('whisperx:settings:get'),
  setWhisperXSettings: (settings: Partial<WhisperXSettings>): Promise<void> =>
    ipcRenderer.invoke('whisperx:settings:set', settings),
  onWhisperXProgress: (callback: (data: WhisperXProgressData) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, data: WhisperXProgressData) => callback(data);
    ipcRenderer.on('whisperx:progress', listener);
    return () => ipcRenderer.removeListener('whisperx:progress', listener);
  },
  onWhisperXComplete: (callback: (result: TranscriptResult) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, result: TranscriptResult) => callback(result);
    ipcRenderer.on('whisperx:complete', listener);
    return () => ipcRenderer.removeListener('whisperx:complete', listener);
  },
  onWhisperXError: (callback: (error: { message: string }) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, error: { message: string }) => callback(error);
    ipcRenderer.on('whisperx:error', listener);
    return () => ipcRenderer.removeListener('whisperx:error', listener);
  },
  onWhisperXInstallProgress: (callback: (progress: WhisperXInstallProgress) => void): (() => void) => {
    const listener = (_event: IpcRendererEvent, progress: WhisperXInstallProgress) => callback(progress);
    ipcRenderer.on('whisperx:install-progress', listener);
    return () => ipcRenderer.removeListener('whisperx:install-progress', listener);
  },
};

contextBridge.exposeInMainWorld('api', api);
