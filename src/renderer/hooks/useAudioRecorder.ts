import { useState, useRef, useCallback, useEffect } from 'react';
import type { Recording } from '../../shared/types';
import { useAudioMixer } from './useAudioMixer';

const STORAGE_KEY = 'selectedMicrophoneId';
const SYSTEM_AUDIO_STORAGE_KEY = 'systemAudioEnabled';

interface UseAudioRecorderResult {
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<Recording>;
  isRecording: boolean;
  duration: number;
  audioLevel: number;
  error: Error | null;
  systemAudioEnabled: boolean;
  isSystemAudioActive: boolean;
}

export function useAudioRecorder(): UseAudioRecorderResult {
  const [isRecording, setIsRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState<Error | null>(null);
  const [isSystemAudioActive, setIsSystemAudioActive] = useState(false);

  const { mixStreams } = useAudioMixer();

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const micStreamRef = useRef<MediaStream | null>(null);
  const systemStreamRef = useRef<MediaStream | null>(null);
  const mixerCleanupRef = useRef<(() => void) | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const durationIntervalRef = useRef<number | null>(null);
  const stopResolveRef = useRef<((recording: Recording) => void) | null>(null);
  const stopRejectRef = useRef<((error: Error) => void) | null>(null);
  const isRecordingRef = useRef(false);

  // Check if system audio is enabled in settings
  const systemAudioEnabled = localStorage.getItem(SYSTEM_AUDIO_STORAGE_KEY) === 'true';

  // Cleanup function
  const cleanup = useCallback(() => {
    isRecordingRef.current = false;
    setIsSystemAudioActive(false);

    if (animationFrameRef.current) {
      cancelAnimationFrame(animationFrameRef.current);
      animationFrameRef.current = null;
    }

    if (durationIntervalRef.current) {
      clearInterval(durationIntervalRef.current);
      durationIntervalRef.current = null;
    }

    if (audioContextRef.current) {
      audioContextRef.current.close();
      audioContextRef.current = null;
    }

    // Cleanup mixer
    if (mixerCleanupRef.current) {
      mixerCleanupRef.current();
      mixerCleanupRef.current = null;
    }

    // Cleanup microphone stream
    if (micStreamRef.current) {
      micStreamRef.current.getTracks().forEach((track) => track.stop());
      micStreamRef.current = null;
    }

    // Cleanup system audio stream
    if (systemStreamRef.current) {
      systemStreamRef.current.getTracks().forEach((track) => track.stop());
      systemStreamRef.current = null;
    }

    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }

    analyserRef.current = null;
    mediaRecorderRef.current = null;
  }, []);

  // Update audio level using AnalyserNode
  const updateAudioLevel = useCallback(() => {
    if (!analyserRef.current || !isRecordingRef.current) return;

    const dataArray = new Uint8Array(analyserRef.current.frequencyBinCount);
    analyserRef.current.getByteFrequencyData(dataArray);

    // Calculate average level
    const sum = dataArray.reduce((acc, val) => acc + val, 0);
    const average = sum / dataArray.length;

    // Normalize to 0-100
    const level = Math.min(100, Math.round((average / 255) * 100 * 1.5));
    setAudioLevel(level);

    if (isRecordingRef.current) {
      animationFrameRef.current = requestAnimationFrame(updateAudioLevel);
    }
  }, []);

  const startRecording = useCallback(async () => {
    try {
      setError(null);
      setDuration(0);
      setAudioLevel(0);
      setIsSystemAudioActive(false);

      // Get selected device from localStorage
      const selectedDeviceId = localStorage.getItem(STORAGE_KEY);
      const isSystemAudioEnabled = localStorage.getItem(SYSTEM_AUDIO_STORAGE_KEY) === 'true';

      // Request microphone access with selected device (use ideal, not exact)
      const audioConstraints: MediaTrackConstraints = selectedDeviceId
        ? { deviceId: { ideal: selectedDeviceId } }
        : {};

      const micStream = await navigator.mediaDevices.getUserMedia({
        audio: Object.keys(audioConstraints).length > 0 ? audioConstraints : true
      });
      micStreamRef.current = micStream;

      // Try to get system audio if enabled
      let recordingStream = micStream;
      let systemAudioObtained = false;

      if (isSystemAudioEnabled) {
        try {
          // Request display media with audio for system sound capture
          // video: true is required by the API, but we only use the audio track
          const displayStream = await navigator.mediaDevices.getDisplayMedia({
            video: true,
            audio: true,
          });

          // Check if we got an audio track
          const audioTracks = displayStream.getAudioTracks();
          console.log('[SystemAudio] Display stream audio tracks:', audioTracks.length);
          audioTracks.forEach((track, i) => {
            console.log(`[SystemAudio] Track ${i}:`, {
              label: track.label,
              enabled: track.enabled,
              muted: track.muted,
              readyState: track.readyState,
            });
          });

          if (audioTracks.length > 0) {
            systemStreamRef.current = displayStream;

            // Stop the video track - we don't need it
            displayStream.getVideoTracks().forEach((track) => track.stop());

            // Create a new stream with only the audio track
            const systemAudioStream = new MediaStream(audioTracks);

            // Mix the microphone and system audio streams
            const { stream: mixedStream, cleanup: mixerCleanup } = mixStreams(micStream, systemAudioStream);
            mixerCleanupRef.current = mixerCleanup;
            recordingStream = mixedStream;
            systemAudioObtained = true;
            setIsSystemAudioActive(true);
            console.log('[SystemAudio] Mixed stream tracks:', mixedStream.getAudioTracks().length);
            console.log('[SystemAudio] System audio capture enabled successfully');
          } else {
            // No audio track available - stop the display stream and continue with mic only
            displayStream.getTracks().forEach((track) => track.stop());
            console.warn('System audio not available in display stream, recording mic only');
          }
        } catch (displayError) {
          // User cancelled or permission denied - continue with mic only
          console.warn('System audio capture failed, recording mic only:', displayError);
        }
      }

      streamRef.current = recordingStream;

      // Setup AudioContext for level monitoring (monitor mic stream for consistent levels)
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(micStream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      // Create MediaRecorder with the recording stream (mixed or mic only)
      const mimeType = 'audio/webm;codecs=opus';
      const mediaRecorder = new MediaRecorder(recordingStream, { mimeType });
      mediaRecorderRef.current = mediaRecorder;

      // Handle data chunks
      mediaRecorder.ondataavailable = async (event) => {
        if (event.data.size > 0) {
          const arrayBuffer = await event.data.arrayBuffer();
          window.api.saveAudioChunk(arrayBuffer);
        }
      };

      // Handle recording stop
      mediaRecorder.onstop = async () => {
        try {
          const recording = await window.api.stopRecording();
          if (stopResolveRef.current) {
            stopResolveRef.current(recording);
            stopResolveRef.current = null;
          }
        } catch (err) {
          const error = err instanceof Error ? err : new Error('Failed to save recording');
          setError(error);
          if (stopRejectRef.current) {
            stopRejectRef.current(error);
            stopRejectRef.current = null;
          }
        }
        cleanup();
      };

      // Signal main process that recording started
      const displayName = new Date().toLocaleString();
      window.api.startRecording(displayName);

      // Start recording with 1 second chunks
      mediaRecorder.start(1000);

      // Set recording state
      isRecordingRef.current = true;
      setIsRecording(true);

      // Start duration counter
      durationIntervalRef.current = window.setInterval(() => {
        setDuration((prev) => prev + 1);
      }, 1000);

      // Start audio level monitoring
      animationFrameRef.current = requestAnimationFrame(updateAudioLevel);
    } catch (err) {
      cleanup();
      const error = err instanceof Error ? err : new Error('Failed to start recording');
      setError(error);
      throw error;
    }
  }, [cleanup, updateAudioLevel]);

  const stopRecording = useCallback(async (): Promise<Recording> => {
    return new Promise((resolve, reject) => {
      if (!mediaRecorderRef.current || !isRecordingRef.current) {
        reject(new Error('No active recording'));
        return;
      }

      stopResolveRef.current = resolve;
      stopRejectRef.current = reject;

      isRecordingRef.current = false;
      setIsRecording(false);

      // Stop the MediaRecorder - this will trigger onstop
      mediaRecorderRef.current.stop();
    });
  }, []);

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      if (isRecordingRef.current) {
        mediaRecorderRef.current?.stop();
      }
      cleanup();
    };
  }, [cleanup]);

  return {
    startRecording,
    stopRecording,
    isRecording,
    duration,
    audioLevel,
    error,
    systemAudioEnabled,
    isSystemAudioActive,
  };
}
