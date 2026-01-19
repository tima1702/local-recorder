import { useState, useRef, useCallback, useEffect } from 'react';
import type { Recording } from '../../shared/types';

const STORAGE_KEY = 'selectedMicrophoneId';

interface UseAudioRecorderResult {
  startRecording: () => Promise<void>;
  stopRecording: () => Promise<Recording>;
  isRecording: boolean;
  duration: number;
  audioLevel: number;
  error: Error | null;
}

export function useAudioRecorder(): UseAudioRecorderResult {
  const [isRecording, setIsRecording] = useState(false);
  const [duration, setDuration] = useState(0);
  const [audioLevel, setAudioLevel] = useState(0);
  const [error, setError] = useState<Error | null>(null);

  const mediaRecorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const audioContextRef = useRef<AudioContext | null>(null);
  const analyserRef = useRef<AnalyserNode | null>(null);
  const animationFrameRef = useRef<number | null>(null);
  const durationIntervalRef = useRef<number | null>(null);
  const stopResolveRef = useRef<((recording: Recording) => void) | null>(null);
  const stopRejectRef = useRef<((error: Error) => void) | null>(null);
  const isRecordingRef = useRef(false);

  // Cleanup function
  const cleanup = useCallback(() => {
    isRecordingRef.current = false;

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

      // Get selected device from localStorage
      const selectedDeviceId = localStorage.getItem(STORAGE_KEY);

      // Request microphone access with selected device (use ideal, not exact)
      const audioConstraints: MediaTrackConstraints = selectedDeviceId
        ? { deviceId: { ideal: selectedDeviceId } }
        : {};

      const stream = await navigator.mediaDevices.getUserMedia({
        audio: Object.keys(audioConstraints).length > 0 ? audioConstraints : true
      });
      streamRef.current = stream;

      // Setup AudioContext for level monitoring
      const audioContext = new AudioContext();
      audioContextRef.current = audioContext;

      const source = audioContext.createMediaStreamSource(stream);
      const analyser = audioContext.createAnalyser();
      analyser.fftSize = 256;
      source.connect(analyser);
      analyserRef.current = analyser;

      // Create MediaRecorder
      const mimeType = 'audio/webm;codecs=opus';
      const mediaRecorder = new MediaRecorder(stream, { mimeType });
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
  };
}
