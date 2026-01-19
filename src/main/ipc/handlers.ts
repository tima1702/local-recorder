import { ipcMain, app, BrowserWindow, dialog } from 'electron';
import path from 'path';
import os from 'os';
import { promises as fs } from 'fs';
import { AudioStorageService } from '../services/AudioStorageService.js';
import { RecordingsService } from '../services/RecordingsService.js';
import { AudioConverter } from '../services/AudioConverter.js';
import { ModelManager } from '../services/ModelManager.js';
import { WhisperService } from '../services/WhisperService.js';
import { LLMModelManager } from '../services/LLMModelManager.js';
import { LLMService } from '../services/LLMService.js';
import { SummarizationService } from '../services/SummarizationService.js';
import { DiarizationModelManager } from '../services/DiarizationModelManager.js';
import { DiarizationService } from '../services/DiarizationService.js';
import { PyannoteDiarizationService } from '../services/PyannoteDiarizationService.js';
import { ImportService } from '../services/ImportService.js';
import { WhisperXModelManager } from '../services/WhisperXModelManager.js';
import { WhisperXService } from '../services/WhisperXService.js';
import type { SummaryRequest, SummaryResult, SummaryType, DiarizationOptions, TranscriptionProgressData, WhisperXSettings, DiarizationSettings, DiarizationEngine } from '../../shared/types.js';

let audioService: AudioStorageService;
let recordingsService: RecordingsService;
let audioConverter: AudioConverter;
let modelManager: ModelManager;
let whisperService: WhisperService;
let llmModelManager: LLMModelManager;
let llmService: LLMService;
let summarizationService: SummarizationService;
let diarizationModelManager: DiarizationModelManager;
let diarizationService: DiarizationService;
let pyannoteDiarizationService: PyannoteDiarizationService;
let diarizationSettingsPath: string;
let importService: ImportService;
let whisperXModelManager: WhisperXModelManager;
let whisperXService: WhisperXService;

export function registerIpcHandlers(): void {
  const userDataPath = app.getPath('userData');
  const modelsDir = path.join(userDataPath, 'models');

  // Initialize services
  audioService = new AudioStorageService(userDataPath);
  recordingsService = new RecordingsService(userDataPath);
  audioConverter = new AudioConverter();
  modelManager = new ModelManager(modelsDir);
  whisperService = new WhisperService(modelManager, audioConverter);

  // Initialize LLM services
  const llmModelsDir = path.join(userDataPath, 'llm-models');
  llmModelManager = new LLMModelManager(llmModelsDir);
  llmService = new LLMService(llmModelManager);
  summarizationService = new SummarizationService(llmService, llmModelManager, recordingsService);

  // Initialize Diarization services
  const diarizationModelsDir = path.join(userDataPath, 'diarization-models');
  diarizationModelManager = new DiarizationModelManager(diarizationModelsDir);
  diarizationService = new DiarizationService(diarizationModelManager, audioConverter);
  pyannoteDiarizationService = new PyannoteDiarizationService();
  diarizationSettingsPath = path.join(userDataPath, 'diarization-settings.json');

  // Initialize Import service
  importService = new ImportService(userDataPath);

  // Initialize WhisperX services
  whisperXModelManager = new WhisperXModelManager();
  whisperXService = new WhisperXService(whisperXModelManager, userDataPath);

  // App handlers
  ipcMain.handle('app:get-version', () => app.getVersion());
  ipcMain.handle('app:get-user-data-path', () => userDataPath);

  // Audio handlers
  ipcMain.on('audio:start-recording', (_event, filename?: string) => {
    audioService.startRecording(filename);
  });

  ipcMain.on('audio:save-chunk', (_event, chunk: ArrayBuffer) => {
    audioService.addChunk(Buffer.from(chunk));
  });

  ipcMain.handle('audio:stop-recording', async () => {
    return audioService.stopRecording();
  });

  ipcMain.handle('audio:get-recordings-dir', () => {
    return audioService.getRecordingsDir();
  });

  // Recordings handlers
  ipcMain.handle('recordings:get-all', async () => {
    return recordingsService.getRecordings();
  });

  ipcMain.handle('recordings:get-by-id', async (_event, id: string) => {
    return recordingsService.getRecordingById(id);
  });

  ipcMain.handle('recordings:get-audio', async (_event, id: string) => {
    return recordingsService.getRecordingAudio(id);
  });

  ipcMain.handle('recordings:delete', async (_event, id: string) => {
    return recordingsService.deleteRecording(id);
  });

  ipcMain.handle('recordings:save-speaker-names', async (_event, id: string, speakerNames: Record<string, string>) => {
    return recordingsService.saveSpeakerNames(id, speakerNames);
  });

  // Model handlers
  ipcMain.handle('models:get-available', async () => {
    return modelManager.getAvailableModels();
  });

  ipcMain.handle('models:get-downloaded', async () => {
    return modelManager.getDownloadedModels();
  });

  ipcMain.handle('models:download', async (event, name: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    await modelManager.downloadModel(name, (percent) => {
      window?.webContents.send('models:download-progress', { percent });
    });
  });

  ipcMain.handle('models:delete', async (_event, name: string) => {
    return modelManager.deleteModel(name);
  });

  // Whisper handlers
  ipcMain.handle('whisper:is-available', async () => {
    return whisperService.isAvailable();
  });

  ipcMain.handle('whisper:is-installed', () => {
    return whisperService.isWhisperInstalled();
  });

  ipcMain.handle('whisper:can-auto-install', () => {
    return whisperService.canAutoInstall();
  });

  ipcMain.handle('whisper:get-install-instructions', () => {
    return whisperService.getInstallInstructions();
  });

  ipcMain.handle('whisper:install', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    return whisperService.installWhisper((percent) => {
      window?.webContents.send('whisper:install-progress', { percent });
    });
  });

  ipcMain.handle('whisper:transcribe', async (event, recordingId: string, modelName: string, diarizationOptions?: DiarizationOptions) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const overallStartTime = Date.now();

    // Get the audio file path
    const audioPath = await recordingsService.getRecordingPath(recordingId);
    if (!audioPath) {
      throw new Error(`Запись не найдена: ${recordingId}`);
    }

    // Verify model exists
    const modelPath = modelManager.getModelPath(modelName);
    if (!modelPath) {
      throw new Error(`Модель не скачана: ${modelName}`);
    }

    // Check if diarization is available
    const diarizationAvailable = await diarizationService.isAvailable();

    // Helper to send progress with extended data
    const sendProgress = (data: TranscriptionProgressData) => {
      window?.webContents.send('transcription:progress', data);
    };

    // Create shared WAV file for both services
    const sharedWavPath = path.join(
      os.tmpdir(),
      `shared-wav-${Date.now()}-${Math.random().toString(36).slice(2)}.wav`,
    );

    try {
      // Send initial progress
      sendProgress({
        percent: 0,
        stage: 'converting',
        elapsedSeconds: 0,
      });

      // Convert audio to WAV once (shared by both transcription and diarization)
      console.log('[Handlers] Converting audio to shared WAV:', audioPath, '->', sharedWavPath);
      await audioConverter.convertToWav(audioPath, sharedWavPath);
      console.log('[Handlers] Shared WAV conversion complete');

      sendProgress({
        percent: 5,
        stage: 'converting',
        elapsedSeconds: (Date.now() - overallStartTime) / 1000,
      });

      // Track times
      const transcriptionStartTime = Date.now();
      let transcriptionTime = 0;
      let diarizationTime: number | null = null;

      // Run transcription and diarization in PARALLEL
      if (diarizationAvailable) {
        console.log('[Handlers] Starting transcription and diarization in parallel...');

        // Track progress separately for each process
        let transcriptionProgress = 0;
        let diarizationProgress = 0;

        const updateCombinedProgress = () => {
          // Combined progress: transcription 0-45%, diarization 45-90%, saving 90-100%
          const combinedPercent = Math.round(
            5 + // initial conversion
            (transcriptionProgress * 0.4) + // transcription: 5-45%
            (diarizationProgress * 0.45)    // diarization: 45-90%
          );
          sendProgress({
            percent: Math.min(combinedPercent, 90),
            stage: transcriptionProgress < 100 ? 'transcribing' : 'diarizing',
            elapsedSeconds: (Date.now() - overallStartTime) / 1000,
          });
        };

        // Start both processes in parallel
        const [transcriptionResult, diarizationResult] = await Promise.all([
          // Transcription
          whisperService.transcribe(
            audioPath,
            modelName,
            (progressData) => {
              transcriptionProgress = progressData.percent;
              updateCombinedProgress();
            },
            sharedWavPath, // Use shared WAV
          ).then(result => {
            transcriptionTime = (Date.now() - transcriptionStartTime) / 1000;
            transcriptionProgress = 100;
            updateCombinedProgress();
            return result;
          }),

          // Diarization
          diarizationService.diarize(
            audioPath,
            diarizationOptions || {},
            (progress) => {
              diarizationProgress = progress.percent;
              updateCombinedProgress();
            },
            sharedWavPath, // Use shared WAV
          ).then(result => {
            diarizationTime = (Date.now() - transcriptionStartTime) / 1000;
            diarizationProgress = 100;
            updateCombinedProgress();
            return result;
          }).catch(diarError => {
            // Log diarization error but don't fail the whole process
            console.error('[Handlers] Diarization failed:', diarError);
            diarizationProgress = 100;
            updateCombinedProgress();
            return null;
          }),
        ]);

        // Merge results
        let result = transcriptionResult;
        if (diarizationResult) {
          result = {
            ...transcriptionResult,
            segments: DiarizationService.mergeWithTranscript(transcriptionResult.segments, diarizationResult),
          };
        }

        // Send progress: saving
        sendProgress({
          percent: 90,
          stage: 'saving',
          elapsedSeconds: (Date.now() - overallStartTime) / 1000,
        });

        // Save transcript and update metadata
        await recordingsService.saveTranscript(recordingId, result);
        await recordingsService.updateTimeMetrics(recordingId, {
          transcriptionTime,
          diarizationTime: diarizationTime ?? undefined,
          diarizationMetrics: diarizationResult?.metrics,
          diarizationEngine: 'sherpa-onnx' as const,
        });

        // Send progress: 100%
        sendProgress({
          percent: 100,
          stage: 'saving',
          elapsedSeconds: (Date.now() - overallStartTime) / 1000,
        });

        // Send completion event
        window?.webContents.send('transcription:complete', result);

      } else {
        // No diarization - just run transcription
        console.log('[Handlers] Starting transcription only (no diarization)...');

        const result = await whisperService.transcribe(
          audioPath,
          modelName,
          (progressData) => {
            sendProgress({
              ...progressData,
              percent: Math.round(5 + progressData.percent * 0.85), // 5-90%
            });
          },
          sharedWavPath,
        );

        transcriptionTime = (Date.now() - transcriptionStartTime) / 1000;

        // Send progress: saving
        sendProgress({
          percent: 90,
          stage: 'saving',
          elapsedSeconds: (Date.now() - overallStartTime) / 1000,
        });

        // Save transcript and update metadata
        await recordingsService.saveTranscript(recordingId, result);
        await recordingsService.updateTimeMetrics(recordingId, {
          transcriptionTime,
        });

        // Send progress: 100%
        sendProgress({
          percent: 100,
          stage: 'saving',
          elapsedSeconds: (Date.now() - overallStartTime) / 1000,
        });

        // Send completion event
        window?.webContents.send('transcription:complete', result);
      }

    } catch (error) {
      window?.webContents.send('transcription:error', {
        message: error instanceof Error ? error.message : 'Ошибка транскрипции',
      });
      throw error;
    } finally {
      // Cleanup shared WAV file
      await fs.unlink(sharedWavPath).catch(() => {});
    }
  });

  ipcMain.handle('recordings:get-transcript', async (_event, id: string) => {
    return recordingsService.getTranscript(id);
  });

  // FFmpeg handlers
  ipcMain.handle('ffmpeg:is-installed', () => {
    return audioConverter.isInstalled();
  });

  // Diarization handlers
  ipcMain.handle('diarization:get-models', async () => {
    return diarizationModelManager.getAvailableModels();
  });

  ipcMain.handle('diarization:is-available', async () => {
    return diarizationService.isAvailable();
  });

  ipcMain.handle('diarization:download-model', async (event, modelId: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    await diarizationModelManager.downloadModel(modelId, (percent) => {
      window?.webContents.send('diarization:download-progress', { id: modelId, percent });
    });
  });

  ipcMain.handle('diarization:delete-model', async (_event, modelId: string) => {
    return diarizationModelManager.deleteModel(modelId);
  });

  // Install all diarization models
  ipcMain.handle('diarization:install', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const models = await diarizationModelManager.getAvailableModels();
    const modelsToDownload = models.filter((m) => !m.downloaded);

    if (modelsToDownload.length === 0) {
      return; // Already installed
    }

    const totalModels = modelsToDownload.length;
    let completedModels = 0;

    for (const model of modelsToDownload) {
      await diarizationModelManager.downloadModel(model.id, (percent) => {
        // Calculate overall progress across all models
        const overallPercent = Math.round(
          ((completedModels + percent / 100) / totalModels) * 100
        );
        window?.webContents.send('diarization:install-progress', {
          modelId: model.id,
          modelPercent: percent,
          overallPercent,
          currentModel: completedModels + 1,
          totalModels,
        });
      });
      completedModels++;
    }

    window?.webContents.send('diarization:install-complete');
  });

  // Run diarization on a recording
  ipcMain.handle('diarization:run', async (event, recordingId: string, options?: DiarizationOptions) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    // Check if diarization is available
    const isAvailable = await diarizationService.isAvailable();
    if (!isAvailable) {
      throw new Error('Модели diarization не установлены. Скачайте модели в настройках.');
    }

    // Get audio path
    const audioPath = await recordingsService.getRecordingPath(recordingId);
    if (!audioPath) {
      throw new Error(`Запись не найдена: ${recordingId}`);
    }

    // Get existing transcript
    const existingTranscript = await recordingsService.getTranscript(recordingId);
    if (!existingTranscript) {
      throw new Error('Транскрипт не найден. Сначала транскрибируйте запись.');
    }

    try {
      const diarizationResult = await diarizationService.diarize(
        audioPath,
        options || {},
        (progress) => {
          window?.webContents.send('diarization:progress', {
            recordingId,
            stage: progress.stage,
            percent: progress.percent,
          });
        }
      );

      // Merge diarization with existing transcript
      const updatedTranscript = {
        ...existingTranscript,
        segments: DiarizationService.mergeWithTranscript(
          existingTranscript.segments,
          diarizationResult
        ),
      };

      // Save updated transcript
      await recordingsService.saveTranscript(recordingId, updatedTranscript);

      // Save diarization metrics
      const diarizationTime = diarizationResult.metrics.totalTime / 1000;
      await recordingsService.updateTimeMetrics(recordingId, {
        diarizationTime,
        diarizationMetrics: diarizationResult.metrics,
        diarizationEngine: 'sherpa-onnx' as const,
      });

      window?.webContents.send('diarization:complete', {
        recordingId,
        result: diarizationResult,
      });

      return diarizationResult;
    } catch (error) {
      window?.webContents.send('diarization:error', {
        recordingId,
        message: error instanceof Error ? error.message : 'Ошибка diarization',
      });
      throw error;
    }
  });

  // Diarization settings handlers
  const DEFAULT_DIARIZATION_SETTINGS: DiarizationSettings = {
    engine: 'sherpa-onnx' as DiarizationEngine,
    numSpeakers: undefined,
    threshold: 0.5,
  };

  ipcMain.handle('diarization:settings:get', async () => {
    try {
      const content = await fs.readFile(diarizationSettingsPath, 'utf-8');
      const saved = JSON.parse(content);
      return { ...DEFAULT_DIARIZATION_SETTINGS, ...saved };
    } catch {
      return { ...DEFAULT_DIARIZATION_SETTINGS };
    }
  });

  ipcMain.handle('diarization:settings:set', async (_event, settings: Partial<DiarizationSettings>) => {
    const current = await (async () => {
      try {
        const content = await fs.readFile(diarizationSettingsPath, 'utf-8');
        return { ...DEFAULT_DIARIZATION_SETTINGS, ...JSON.parse(content) };
      } catch {
        return { ...DEFAULT_DIARIZATION_SETTINGS };
      }
    })();
    const updated = { ...current, ...settings };
    await fs.writeFile(diarizationSettingsPath, JSON.stringify(updated, null, 2), 'utf-8');
    return updated;
  });

  ipcMain.handle('diarization:get-metrics', async (_event, recordingId: string) => {
    const recording = await recordingsService.getRecordingById(recordingId);
    return recording?.diarizationMetrics || null;
  });

  // Pyannote diarization handlers
  ipcMain.handle('diarization:pyannote:is-available', async () => {
    return pyannoteDiarizationService.isAvailable();
  });

  ipcMain.handle('diarization:pyannote:init', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    // Get HF token from WhisperX settings (shared)
    const whisperXSettings = await whisperXService.getSettings();
    const hfToken = whisperXSettings.hfToken;

    if (!hfToken) {
      throw new Error('HuggingFace токен не настроен. Добавьте токен в настройках WhisperX.');
    }

    // Set up progress listener
    pyannoteDiarizationService.on('progress', (progress) => {
      window?.webContents.send('diarization:progress', {
        recordingId: 'init',
        stage: progress.stage,
        percent: progress.percent,
      });
    });

    try {
      await pyannoteDiarizationService.ensureWorkerReady(hfToken);
    } finally {
      pyannoteDiarizationService.removeAllListeners('progress');
    }
  });

  // LLM Model handlers
  ipcMain.handle('llm:get-models', async () => {
    return llmModelManager.getAvailableModels();
  });

  ipcMain.handle('llm:download-model', async (event, modelId: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    await llmModelManager.downloadModel(modelId, (percent) => {
      window?.webContents.send('llm:download-progress', { percent });
    });
  });

  ipcMain.handle('llm:delete-model', async (_event, modelId: string) => {
    // Unload if currently loaded
    if (llmService.isModelLoaded(modelId)) {
      await llmService.unloadModel();
    }
    return llmModelManager.deleteModel(modelId);
  });

  ipcMain.handle('llm:get-status', () => {
    return llmService.getStatus();
  });

  ipcMain.handle('llm:load-model', async (_event, modelId: string) => {
    await llmService.loadModel(modelId);
  });

  ipcMain.handle('llm:unload-model', async () => {
    return llmService.unloadModel();
  });

  // Summarization handlers
  ipcMain.handle('summarization:generate', async (event, request: SummaryRequest) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    try {
      // Use streaming for real-time token updates
      const generator = summarizationService.generateSummaryStream(request, (progress) => {
        window?.webContents.send('summarization:progress', progress);
      });

      // Iterate through generator, capturing both tokens and final return value
      let result: SummaryResult | undefined;
      let iterResult = await generator.next();

      while (!iterResult.done) {
        window?.webContents.send('summarization:token', iterResult.value);
        iterResult = await generator.next();
      }

      // The final iteration result contains the return value
      result = iterResult.value;

      if (result) {
        window?.webContents.send('summarization:complete', result);
        return result;
      }

      throw new Error('Summary generation returned no result');
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Ошибка суммаризации';
      window?.webContents.send('summarization:error', { message });
      throw error;
    }
  });

  ipcMain.handle('summarization:get-all', async (_event, recordingId: string) => {
    return summarizationService.getSummaries(recordingId);
  });

  ipcMain.handle('summarization:delete', async (_event, recordingId: string, summaryType: SummaryType) => {
    return summarizationService.deleteSummary(recordingId, summaryType);
  });

  // Import handlers
  ipcMain.handle('import:show-dialog', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    const result = await dialog.showOpenDialog(window!, {
      title: 'Выберите аудиофайл для импорта',
      filters: [
        {
          name: 'Аудио и видео файлы',
          extensions: ['mp3', 'wav', 'm4a', 'ogg', 'webm', 'flac', 'mp4', 'mkv', 'avi'],
        },
        { name: 'Все файлы', extensions: ['*'] },
      ],
      properties: ['openFile'],
    });

    if (result.canceled || result.filePaths.length === 0) {
      return { canceled: true };
    }

    return { canceled: false, filePath: result.filePaths[0] };
  });

  ipcMain.handle('import:import-file', async (event, filePath: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    const result = await importService.importAudioFile(filePath, (progress) => {
      window?.webContents.send('import:progress', progress);
    });

    if (result.success) {
      window?.webContents.send('import:complete', result.recording);
    } else {
      window?.webContents.send('import:error', { message: result.error });
    }

    return result;
  });

  // ==================== WhisperX handlers ====================

  ipcMain.handle('whisperx:status', async () => {
    return whisperXService.getStatus();
  });

  ipcMain.handle('whisperx:models', async () => {
    return whisperXModelManager.getModels();
  });

  ipcMain.handle('whisperx:install', async (event) => {
    const window = BrowserWindow.fromWebContents(event.sender);

    await whisperXService.install((progress) => {
      window?.webContents.send('whisperx:install-progress', progress);
    });
  });

  ipcMain.handle('whisperx:settings:get', async () => {
    return whisperXService.getSettings();
  });

  ipcMain.handle('whisperx:settings:set', async (_event, settings: Partial<WhisperXSettings>) => {
    return whisperXService.setSettings(settings);
  });

  ipcMain.handle('whisperx:transcribe', async (event, recordingId: string, modelId: string) => {
    const window = BrowserWindow.fromWebContents(event.sender);
    const startTime = Date.now();

    // Get the audio file path
    const audioPath = await recordingsService.getRecordingPath(recordingId);
    if (!audioPath) {
      throw new Error(`Запись не найдена: ${recordingId}`);
    }

    try {
      const result = await whisperXService.transcribe(
        audioPath,
        modelId,
        (progress) => {
          window?.webContents.send('whisperx:progress', {
            ...progress,
            elapsedSeconds: (Date.now() - startTime) / 1000,
          });
        },
      );

      // Save transcript
      await recordingsService.saveTranscript(recordingId, result);

      // Update time metrics
      const transcriptionTime = (Date.now() - startTime) / 1000;
      await recordingsService.updateTimeMetrics(recordingId, { transcriptionTime });

      // Send completion
      window?.webContents.send('whisperx:complete', result);

    } catch (error) {
      window?.webContents.send('whisperx:error', {
        message: error instanceof Error ? error.message : 'Ошибка WhisperX',
      });
      throw error;
    }
  });
}

export function getAudioService(): AudioStorageService {
  return audioService;
}

export function getRecordingsService(): RecordingsService {
  return recordingsService;
}

export function getModelManager(): ModelManager {
  return modelManager;
}

export function getWhisperService(): WhisperService {
  return whisperService;
}

export function getLLMModelManager(): LLMModelManager {
  return llmModelManager;
}

export function getLLMService(): LLMService {
  return llmService;
}

export function getSummarizationService(): SummarizationService {
  return summarizationService;
}

export function getDiarizationModelManager(): DiarizationModelManager {
  return diarizationModelManager;
}

export function getDiarizationService(): DiarizationService {
  return diarizationService;
}

export function getWhisperXModelManager(): WhisperXModelManager {
  return whisperXModelManager;
}

export function getWhisperXService(): WhisperXService {
  return whisperXService;
}

export function getPyannoteDiarizationService(): PyannoteDiarizationService {
  return pyannoteDiarizationService;
}
