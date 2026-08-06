import { useCallback, useEffect, useRef, useState } from 'react';
import {
  FilesetResolver,
  ImageSegmenter,
  HandLandmarker,
} from '@mediapipe/tasks-vision';

// IMPORTANT: this must match the installed "@mediapipe/tasks-vision" version
// in package.json exactly. A mismatch between the JS API version and the
// WASM runtime version fetched from the CDN is a classic cause of the
// loader silently hanging forever (no error, no resolution) on some
// devices - if you bump the npm package, bump this string too.
const PKG_VERSION = '1.0.1';

const WASM_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${PKG_VERSION}/wasm`;
const SEGMENTER_MODEL =
  'https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_segmenter/float16/latest/selfie_segmenter.tflite';
const HAND_MODEL =
  'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/latest/hand_landmarker.task';

// Per-step and overall watchdog timeouts, in ms.
const STEP_TIMEOUT_MS = 20000;
const OVERALL_TIMEOUT_MS = 35000;

export type LoadStage = 'runtime' | 'segmenter' | 'hand' | 'done';

export interface Models {
  segmenter: ImageSegmenter;
  handLandmarker: HandLandmarker;
}

const STAGE_LABEL: Record<LoadStage, string> = {
  runtime: 'Loading vision runtime…',
  segmenter: 'Loading segmentation model…',
  hand: 'Loading hand-pose model…',
  done: 'Ready',
};

const STAGE_PROGRESS: Record<LoadStage, number> = {
  runtime: 10,
  segmenter: 45,
  hand: 90,
  done: 100,
};

function withTimeout<T>(promise: Promise<T>, ms: number, label: string): Promise<T> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Timed out ${label} (>${Math.round(ms / 1000)}s)`)),
      ms
    );
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      }
    );
  });
}

export function useModels() {
  const [models, setModels] = useState<Models | null>(null);
  const [stage, setStage] = useState<LoadStage>('runtime');
  const [elapsedSec, setElapsedSec] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const runIdRef = useRef(0);

  const retry = useCallback(() => {
    setError(null);
    setStage('runtime');
    setElapsedSec(0);
    setAttempt((a) => a + 1);
  }, []);

  useEffect(() => {
    const runId = ++runIdRef.current;
    let cancelled = false;
    setError(null);

    const startedAt = performance.now();
    const tick = window.setInterval(() => {
      if (cancelled) return;
      setElapsedSec(Math.round((performance.now() - startedAt) / 1000));
    }, 1000);

    (async () => {
      try {
        const overallGuard = new Promise<never>((_, reject) => {
          setTimeout(
            () => reject(new Error('Model loading is taking too long.')),
            OVERALL_TIMEOUT_MS
          );
        });

        const loadPromise = (async () => {
          setStage('runtime');
          const fileset = await withTimeout(
            FilesetResolver.forVisionTasks(WASM_BASE),
            STEP_TIMEOUT_MS,
            'loading the vision runtime'
          );
          if (cancelled) throw new Error('cancelled');

          setStage('segmenter');
          const segmenter = await withTimeout(
            ImageSegmenter.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: SEGMENTER_MODEL, delegate: 'GPU' },
              runningMode: 'VIDEO',
              outputCategoryMask: false,
              outputConfidenceMasks: true,
            }).catch(() =>
              ImageSegmenter.createFromOptions(fileset, {
                baseOptions: { modelAssetPath: SEGMENTER_MODEL, delegate: 'CPU' },
                runningMode: 'VIDEO',
                outputCategoryMask: false,
                outputConfidenceMasks: true,
              })
            ),
            STEP_TIMEOUT_MS,
            'loading the segmentation model'
          );
          if (cancelled) throw new Error('cancelled');

          setStage('hand');
          const handLandmarker = await withTimeout(
            HandLandmarker.createFromOptions(fileset, {
              baseOptions: { modelAssetPath: HAND_MODEL, delegate: 'GPU' },
              runningMode: 'VIDEO',
              numHands: 2,
            }).catch(() =>
              HandLandmarker.createFromOptions(fileset, {
                baseOptions: { modelAssetPath: HAND_MODEL, delegate: 'CPU' },
                runningMode: 'VIDEO',
                numHands: 2,
              })
            ),
            STEP_TIMEOUT_MS,
            'loading the hand-pose model'
          );
          if (cancelled) throw new Error('cancelled');

          return { segmenter, handLandmarker };
        })();

        const result = await Promise.race([loadPromise, overallGuard]);
        if (cancelled || runIdRef.current !== runId) return;
        setStage('done');
        setModels(result);
      } catch (e) {
        if (cancelled || runIdRef.current !== runId) return;
        console.error('Model loading failed:', e);
        setError(
          e instanceof Error && e.message
            ? e.message
            : 'Something went wrong while loading the AI models.'
        );
      }
    })();

    return () => {
      cancelled = true;
      window.clearInterval(tick);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [attempt]);

  return {
    models,
    stage,
    stageLabel: STAGE_LABEL[stage],
    progressPct: STAGE_PROGRESS[stage],
    elapsedSec,
    error,
    retry,
  };
}
