import { useMemo } from 'react';

export interface CompatCheck {
  id: string;
  label: string;
  ok: boolean;
  detail?: string;
}

export function useCompatibility(): { checks: CompatCheck[]; blocking: boolean } {
  const checks = useMemo<CompatCheck[]>(() => {
    const list: CompatCheck[] = [];

    const secure = window.isSecureContext;
    list.push({
      id: 'secure',
      label: 'Secure connection (HTTPS)',
      ok: secure,
      detail: secure
        ? undefined
        : 'Camera access only works over HTTPS or localhost. Open this page via a secure URL.',
    });

    const hasGetUserMedia = !!navigator.mediaDevices?.getUserMedia;
    list.push({
      id: 'camera-api',
      label: 'Camera API support',
      ok: hasGetUserMedia,
      detail: hasGetUserMedia
        ? undefined
        : 'Your browser doesn\'t support camera access. Try the latest Chrome or Safari.',
    });

    const hasMediaRecorder = typeof window.MediaRecorder !== 'undefined';
    list.push({
      id: 'recorder',
      label: 'Video recording support',
      ok: hasMediaRecorder,
      detail: hasMediaRecorder
        ? undefined
        : 'Your browser doesn\'t support recording — you can still preview the effect, but downloads won\'t work.',
    });

    const hasWasm = typeof WebAssembly !== 'undefined';
    list.push({
      id: 'wasm',
      label: 'AI engine support (WebAssembly)',
      ok: hasWasm,
      detail: hasWasm
        ? undefined
        : 'Your browser doesn\'t support WebAssembly, required to run the on-device AI models.',
    });

    return list;
  }, []);

  // Only secure-context / camera-API / wasm are truly blocking; recording
  // support alone shouldn't prevent trying the app.
  const blocking = checks.some(
    (c) => !c.ok && c.id !== 'recorder'
  );

  return { checks, blocking };
}
