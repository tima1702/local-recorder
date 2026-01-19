# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Meeting Recorder is an Electron desktop application for recording, transcribing, and summarizing meetings with speaker diarization and AI-powered summarization. Tech stack: Electron 33, React 18, TypeScript 5.7, Vite 6.

## Commands

```bash
npm run dev           # Run dev server (Vite + Electron with hot reload)
npm run build         # Full build (main + renderer)
npm run dist          # Build and create distributable
npm run lint          # ESLint check
npm run format        # Prettier format
```

**Note:** Dev server (`npm run dev`) is managed by the user manually. Do not start it automatically.

## Architecture

Three-process Electron architecture with strong separation:

```
RENDERER (React)          →  Pages, Components, Hooks (src/renderer/)
        ↓ IPC Bridge
PRELOAD (Context Bridge)  →  Typed API surface exposed as window.api (src/preload/)
        ↓ IPC Handlers
MAIN (Services)           →  Business logic, ML models, file I/O (src/main/)
```

### Key Source Directories

- `src/main/services/` - Core services (transcription, diarization, summarization, model management)
- `src/main/ipc/handlers.ts` - All IPC handlers (~50 handlers)
- `src/renderer/pages/` - React pages (Home, Recording, Settings)
- `src/renderer/components/` - UI components (RecordButton, AudioPlayer, ModelManager, etc.)
- `src/renderer/hooks/` - Custom hooks (useAudioRecorder, useTranscription)
- `src/shared/types.ts` - Shared TypeScript types including BridgeAPI interface

### Main Services

- `WhisperService` / `WhisperXService` - Transcription (Sherpa-ONNX or Python-based WhisperX)
- `DiarizationService` / `PyannoteDiarizationService` - Speaker identification
- `LLMService` / `SummarizationService` - Summary generation via node-llama-cpp
- `AudioStorageService` / `RecordingsService` - Recording storage and metadata
- `ModelManager` / `LLMModelManager` / `DiarizationModelManager` - ML model lifecycle

### IPC Communication Pattern

- Request-response: `ipcMain.handle()` ↔ `ipcRenderer.invoke()`
- Events: `ipcMain.on()` ↔ `ipcRenderer.on()` with cleanup callbacks
- All APIs typed via `BridgeAPI` interface in `src/shared/types.ts`

## Data Storage

Recordings stored in user data directory (`~/Library/Application Support/Meeting Recorder/` on macOS):
```
recordings/YYYY-MM-DD/HH-MM-SS.{webm,json,transcript.json,summary-*.json}
models/                    # Whisper models
diarization-models/        # Speaker ID models
llm-models/               # LLM models (GGUF format)
```

## Processing Pipeline

Transcription and diarization run in parallel. Progress tracking: transcription 0-45%, diarization 45-90%, saving 90-100%. Graceful degradation if diarization fails.

## Key Dependencies

- `sherpa-onnx-*` - Speech recognition & diarization
- `node-llama-cpp` - LLM inference
- `ffmpeg-static` - Audio conversion
