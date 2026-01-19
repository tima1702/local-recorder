import { useRef, useCallback } from 'react';

interface MixedStreamResult {
  stream: MediaStream;
  cleanup: () => void;
}

interface UseAudioMixerResult {
  mixStreams: (micStream: MediaStream, systemStream: MediaStream) => MixedStreamResult;
}

/**
 * Hook for mixing multiple audio streams using Web Audio API.
 * Used for combining microphone and system audio into a single stream.
 */
export function useAudioMixer(): UseAudioMixerResult {
  const audioContextRef = useRef<AudioContext | null>(null);

  const mixStreams = useCallback((micStream: MediaStream, systemStream: MediaStream): MixedStreamResult => {
    // Create AudioContext for mixing
    const audioContext = new AudioContext();
    audioContextRef.current = audioContext;

    // Create destination for the mixed output
    const destination = audioContext.createMediaStreamDestination();

    // Create source nodes for each stream
    const micSource = audioContext.createMediaStreamSource(micStream);
    const systemSource = audioContext.createMediaStreamSource(systemStream);

    // Create gain nodes for volume control (optional, both at 1.0 for now)
    const micGain = audioContext.createGain();
    const systemGain = audioContext.createGain();

    micGain.gain.value = 1.0;
    systemGain.gain.value = 1.0;

    // Connect the audio graph: source -> gain -> destination
    micSource.connect(micGain);
    micGain.connect(destination);

    systemSource.connect(systemGain);
    systemGain.connect(destination);

    // Return the mixed stream and cleanup function
    const cleanup = () => {
      micSource.disconnect();
      systemSource.disconnect();
      micGain.disconnect();
      systemGain.disconnect();
      if (audioContext.state !== 'closed') {
        audioContext.close();
      }
      audioContextRef.current = null;
    };

    return {
      stream: destination.stream,
      cleanup,
    };
  }, []);

  return { mixStreams };
}
