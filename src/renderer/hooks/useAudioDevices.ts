import { useState, useEffect, useCallback } from 'react';

const STORAGE_KEY = 'selectedMicrophoneId';

interface AudioDevice {
  deviceId: string;
  label: string;
}

interface UseAudioDevicesResult {
  devices: AudioDevice[];
  selectedDeviceId: string | null;
  selectedDevice: AudioDevice | null;
  setSelectedDeviceId: (deviceId: string) => void;
  refreshDevices: () => Promise<void>;
  isLoading: boolean;
  error: Error | null;
}

export function useAudioDevices(): UseAudioDevicesResult {
  const [devices, setDevices] = useState<AudioDevice[]>([]);
  const [selectedDeviceId, setSelectedDeviceIdState] = useState<string | null>(() => {
    return localStorage.getItem(STORAGE_KEY);
  });
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const refreshDevices = useCallback(async () => {
    try {
      setIsLoading(true);
      setError(null);

      // Request permission first to get device labels
      try {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
        stream.getTracks().forEach(track => track.stop());
      } catch {
        // Permission denied or no devices - continue to enumerate anyway
      }

      const allDevices = await navigator.mediaDevices.enumerateDevices();
      const audioInputs = allDevices
        .filter(device => device.kind === 'audioinput')
        .map((device, index) => ({
          deviceId: device.deviceId,
          label: device.label || `Микрофон ${index + 1}`,
        }));

      setDevices(audioInputs);

      // Validate saved selection
      const savedId = localStorage.getItem(STORAGE_KEY);
      if (savedId && !audioInputs.find(d => d.deviceId === savedId)) {
        // Saved device no longer available, clear selection
        localStorage.removeItem(STORAGE_KEY);
        setSelectedDeviceIdState(null);
      }
    } catch (err) {
      setError(err instanceof Error ? err : new Error('Failed to get audio devices'));
    } finally {
      setIsLoading(false);
    }
  }, []);

  const setSelectedDeviceId = useCallback((deviceId: string) => {
    localStorage.setItem(STORAGE_KEY, deviceId);
    setSelectedDeviceIdState(deviceId);
  }, []);

  // Load devices on mount
  useEffect(() => {
    refreshDevices();

    // Listen for device changes
    const handleDeviceChange = () => {
      refreshDevices();
    };

    navigator.mediaDevices.addEventListener('devicechange', handleDeviceChange);
    return () => {
      navigator.mediaDevices.removeEventListener('devicechange', handleDeviceChange);
    };
  }, [refreshDevices]);

  const selectedDevice = devices.find(d => d.deviceId === selectedDeviceId) || null;

  return {
    devices,
    selectedDeviceId,
    selectedDevice,
    setSelectedDeviceId,
    refreshDevices,
    isLoading,
    error,
  };
}
