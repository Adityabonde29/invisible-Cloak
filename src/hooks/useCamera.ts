import { useCallback, useRef, useState } from 'react';

export type CamStatus = 'idle' | 'requesting' | 'granted' | 'denied';

export interface CamError {
  title: string;
  detail: string;
  fixable: boolean;
}

function mapError(e: unknown): CamError {
  const name = e instanceof DOMException ? e.name : '';
  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return {
        title: 'Camera access was blocked',
        detail:
          "Click the camera icon in your browser's address bar, allow camera (and microphone) access, then reload the page.",
        fixable: true,
      };
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return {
        title: 'No camera found',
        detail:
          'This device does not appear to have a camera, or it is disabled in your OS privacy settings.',
        fixable: false,
      };
    case 'NotReadableError':
    case 'TrackStartError':
      return {
        title: 'Camera is already in use',
        detail:
          'Another app or browser tab (Zoom, Teams, another camera tab, etc.) is using the camera. Close it and try again.',
        fixable: true,
      };
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return {
        title: "Camera doesn't support the requested settings",
        detail: 'Retrying with basic settings…',
        fixable: true,
      };
    case 'SecurityError':
      return {
        title: 'Insecure connection',
        detail:
          'Camera access requires HTTPS (or localhost). Open this app over a secure connection.',
        fixable: false,
      };
    default:
      return {
        title: 'Could not access the camera',
        detail:
          e instanceof Error ? e.message : 'An unknown error occurred while requesting the camera.',
        fixable: true,
      };
  }
}

export function isSecureContextOk(): boolean {
  if (typeof window === 'undefined') return true;
  return window.isSecureContext;
}

export function useCamera() {
  const [status, setStatus] = useState<CamStatus>('idle');
  const [error, setError] = useState<CamError | null>(null);
  const [warning, setWarning] = useState<string | null>(null);
  const [videoDevices, setVideoDevices] = useState<MediaDeviceInfo[]>([]);
  const [activeDeviceId, setActiveDeviceId] = useState<string | null>(null);
  const streamRef = useRef<MediaStream | null>(null);

  const refreshDeviceList = useCallback(async () => {
    try {
      const devices = await navigator.mediaDevices.enumerateDevices();
      setVideoDevices(devices.filter((d) => d.kind === 'videoinput'));
    } catch {
      /* non-fatal */
    }
  }, []);

  const buildConstraints = (deviceId?: string): MediaStreamConstraints => ({
    video: deviceId
      ? { deviceId: { exact: deviceId } }
      : {
          facingMode: 'user',
          width: { ideal: 1280 },
          height: { ideal: 720 },
          frameRate: { ideal: 30, max: 30 },
        },
    audio: {
      echoCancellation: false,
      noiseSuppression: false,
      autoGainControl: false,
    },
  });

  const requestCamera = useCallback(
    async (deviceId?: string): Promise<MediaStream | null> => {
      setError(null);
      setWarning(null);

      if (!navigator.mediaDevices?.getUserMedia) {
        setError({
          title: 'Camera API unavailable',
          detail: 'This browser does not support camera access at all. Try an up-to-date Chrome or Safari.',
          fixable: false,
        });
        setStatus('denied');
        return null;
      }

      if (!isSecureContextOk()) {
        setError({
          title: 'Insecure connection',
          detail:
            'Camera access only works over HTTPS or on localhost. Open this app via its https:// URL (e.g. your GitHub Pages link) rather than http:// or a raw IP address.',
          fixable: false,
        });
        setStatus('denied');
        return null;
      }

      setStatus('requesting');

      // Attempt 1: full constraints (video + audio).
      try {
        const stream = await navigator.mediaDevices.getUserMedia(
          buildConstraints(deviceId)
        );
        streamRef.current = stream;
        setActiveDeviceId(deviceId ?? null);
        setStatus('granted');
        await refreshDeviceList();
        return stream;
      } catch (e1) {
        const mapped1 = mapError(e1);
        // Permission outright denied - no point retrying with looser constraints.
        if (mapped1.title === 'Camera access was blocked') {
          setError(mapped1);
          setStatus('denied');
          return null;
        }

        // Attempt 2: relax to bare-minimum video + audio constraints.
        try {
          const stream = await navigator.mediaDevices.getUserMedia({
            video: deviceId ? { deviceId: { exact: deviceId } } : true,
            audio: true,
          });
          streamRef.current = stream;
          setActiveDeviceId(deviceId ?? null);
          setStatus('granted');
          await refreshDeviceList();
          return stream;
        } catch (e2) {
          // Attempt 3: video only (no microphone available/permitted).
          try {
            const stream = await navigator.mediaDevices.getUserMedia({
              video: deviceId ? { deviceId: { exact: deviceId } } : true,
              audio: false,
            });
            streamRef.current = stream;
            setActiveDeviceId(deviceId ?? null);
            setStatus('granted');
            setWarning(
              'No microphone available — recordings will be silent and the audio-based snap detector is disabled. Hand-gesture and manual snap triggers still work.'
            );
            await refreshDeviceList();
            return stream;
          } catch (e3) {
            setError(mapError(e3));
            setStatus('denied');
            return null;
          }
        }
      }
    },
    [refreshDeviceList]
  );

  const stopCamera = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => t.stop());
    streamRef.current = null;
  }, []);

  return {
    status,
    error,
    warning,
    videoDevices,
    activeDeviceId,
    requestCamera,
    stopCamera,
    refreshDeviceList,
    streamRef,
  };
}
