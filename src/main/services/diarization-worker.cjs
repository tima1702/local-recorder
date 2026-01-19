// Persistent diarization worker for sherpa-onnx
// Runs as a separate Node.js process to avoid Electron WASM issues
// Keeps model loaded in memory between calls

// Use native addon for better compatibility
const sherpaOnnxNode = require('sherpa-onnx-node');
const fs = require('fs');
const os = require('os');

// State
let diarizer = null;
let currentConfig = null;
let modelLoadTime = 0;

// Store original stdout.write for clean JSON output
const originalStdoutWrite = process.stdout.write.bind(process.stdout);

// Send JSON response to stdout (bypass any console.log overrides)
function sendResponse(data) {
  originalStdoutWrite(JSON.stringify(data) + '\n');
}

// Override console.log to redirect to stderr (prevent corrupting JSON protocol)
console.log = (...args) => {
  process.stderr.write('[worker] ' + args.join(' ') + '\n');
};

// Send progress update
function sendProgress(percent, stage) {
  sendResponse({ type: 'progress', percent, stage });
}

// Initialize diarizer with models
function initDiarizer(msg) {
  const startTime = Date.now();

  try {
    // Clean up previous instance
    diarizer = null;

    sendProgress(10, 'loading_segmentation');

    // Verify models exist
    if (!fs.existsSync(msg.segmentationModel)) {
      throw new Error(`Segmentation model not found: ${msg.segmentationModel}`);
    }
    if (!fs.existsSync(msg.embeddingModel)) {
      throw new Error(`Embedding model not found: ${msg.embeddingModel}`);
    }

    sendProgress(30, 'loading_embedding');

    // Create config for sherpa-onnx-node native addon
    const config = {
      segmentation: {
        pyannote: {
          model: msg.segmentationModel,
        },
      },
      embedding: {
        model: msg.embeddingModel,
      },
      clustering: {
        numClusters: -1,  // Auto-detect
        threshold: 0.5,   // Default threshold
      },
      minDurationOn: 0.2,
      minDurationOff: 0.5,
    };

    sendProgress(50, 'initializing');

    // Create diarizer using native addon
    console.log('Creating diarizer with config:', JSON.stringify(config, null, 2));
    diarizer = new sherpaOnnxNode.OfflineSpeakerDiarization(config);
    console.log('Diarizer created, sampleRate:', diarizer.sampleRate);

    if (!diarizer || typeof diarizer.sampleRate === 'undefined') {
      throw new Error('Failed to create diarizer');
    }

    currentConfig = {
      segmentationModel: msg.segmentationModel,
      embeddingModel: msg.embeddingModel,
    };

    modelLoadTime = Date.now() - startTime;

    sendProgress(100, 'ready');
    sendResponse({
      type: 'init_complete',
      modelLoadTime: modelLoadTime,
      sampleRate: diarizer.sampleRate,
    });

  } catch (error) {
    console.log('Init error:', error, typeof error);
    let errorMsg;
    if (error instanceof Error) {
      errorMsg = error.message;
    } else if (typeof error === 'number') {
      errorMsg = `Native error code: ${error}. Check model paths and sherpa-onnx version compatibility.`;
    } else {
      errorMsg = String(error);
    }
    sendResponse({
      type: 'error',
      error: errorMsg,
    });
  }
}

// Process audio file
function processAudio(msg) {
  const metrics = {
    modelLoadTime: modelLoadTime,
    vadTime: 0,
    embeddingTime: 0,
    clusteringTime: 0,
    totalTime: 0,
    audioDuration: 0,
    realtimeFactor: 0,
  };

  const overallStartTime = Date.now();

  try {
    if (!diarizer) {
      throw new Error('Diarizer not initialized. Call init first.');
    }

    // Verify audio file exists
    if (!fs.existsSync(msg.audioPath)) {
      throw new Error(`Audio file not found: ${msg.audioPath}`);
    }

    sendProgress(10, 'reading_audio');

    // Note: sherpa-onnx-node doesn't support setConfig after creation
    // clustering params need to be set during init

    // Read audio file using native addon
    const readStartTime = Date.now();
    const wave = sherpaOnnxNode.readWave(msg.audioPath);
    const readTime = Date.now() - readStartTime;

    if (!wave || !wave.samples || wave.samples.length === 0) {
      throw new Error('Failed to read audio file or file is empty');
    }

    // Calculate audio duration
    metrics.audioDuration = wave.samples.length / diarizer.sampleRate;

    // Check sample rate
    if (diarizer.sampleRate !== wave.sampleRate) {
      throw new Error(`Sample rate mismatch: expected ${diarizer.sampleRate}, got ${wave.sampleRate}`);
    }

    sendProgress(30, 'processing');

    // Process diarization
    // Note: sherpa-onnx doesn't expose separate VAD/embedding/clustering times
    // so we estimate based on typical ratios
    const processStartTime = Date.now();
    const segments = diarizer.process(wave.samples);
    const processTime = Date.now() - processStartTime;

    // Estimate breakdown (typical ratios for diarization)
    metrics.vadTime = Math.round(processTime * 0.2);
    metrics.embeddingTime = Math.round(processTime * 0.5);
    metrics.clusteringTime = Math.round(processTime * 0.3);
    metrics.totalTime = Date.now() - overallStartTime;
    metrics.realtimeFactor = metrics.totalTime / 1000 / metrics.audioDuration;

    sendProgress(90, 'formatting');

    // Convert segments to output format
    const result = {
      segments: segments.map((seg) => ({
        start: seg.start,
        end: seg.end,
        speaker: `Speaker ${seg.speaker + 1}`,
      })),
      numSpeakers: new Set(segments.map((s) => s.speaker)).size,
    };

    sendProgress(100, 'done');
    sendResponse({
      type: 'result',
      success: true,
      result: result,
      metrics: metrics,
    });

  } catch (error) {
    sendResponse({
      type: 'error',
      error: error instanceof Error ? error.message : String(error),
    });
  }
}

// Shutdown and cleanup
function shutdown() {
  diarizer = null;
  sendResponse({ type: 'shutdown_complete' });
  process.exit(0);
}

// Handle messages from stdin (newline-delimited JSON)
let buffer = '';

process.stdin.setEncoding('utf8');

process.stdin.on('data', (chunk) => {
  buffer += chunk;

  // Process complete lines
  const lines = buffer.split('\n');
  buffer = lines.pop() || ''; // Keep incomplete line in buffer

  for (const line of lines) {
    if (!line.trim()) continue;

    try {
      const msg = JSON.parse(line);

      switch (msg.type) {
        case 'init':
          initDiarizer(msg);
          break;
        case 'process':
          processAudio(msg);
          break;
        case 'shutdown':
          shutdown();
          break;
        default:
          sendResponse({
            type: 'error',
            error: `Unknown message type: ${msg.type}`,
          });
      }
    } catch (parseError) {
      sendResponse({
        type: 'error',
        error: `Failed to parse message: ${parseError.message}`,
      });
    }
  }
});

process.stdin.on('end', () => {
  // stdin closed, shutdown gracefully
  shutdown();
});

// Handle process signals
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

// Prevent unhandled exceptions from crashing
process.on('uncaughtException', (err) => {
  sendResponse({
    type: 'error',
    error: `Uncaught exception: ${err.message}`,
  });
});

// Signal that worker is ready
sendResponse({ type: 'worker_ready' });
