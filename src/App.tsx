import { useCallback, useEffect, useRef, useState } from 'react';
import { useModels } from './hooks/useModels';
import { useCamera, isSecureContextOk } from './hooks/useCamera';
import { BackgroundAverager } from './utils/backgroundAverager';
import { Compositor } from './utils/compositor';
import { HandSnapDetector } from './utils/handSnapDetector';
import { AudioSnapDetector } from './utils/audioSnapDetector';
import { CanvasRecorder } from './utils/canvasRecorder';
import { LoadingProgress } from './components/LoadingProgress';
import { StatusBadge } from './components/StatusBadge';
import { Stepper } from './components/Stepper';
import {
  CameraIcon,
  SwitchCameraIcon,
  DownloadIcon,
  AlertIcon,
} from './components/icons';
import type { AppPhase } from './types';

const BG_CAPTURE_MS = 3000;
const MAX_DIM = 960;
const SEGMENT_EVERY_N_FRAMES = 2;

export default function App() {
  const {
    models,
    stageLabel,
    progressPct,
    elapsedSec,
    error: modelError,
    retry: retryModels,
  } = useModels();

  const {
    status: camStatus,
    error: camError,
    warning: camWarning,
    videoDevices,
    activeDeviceId,
    requestCamera,
    refreshDeviceList,
  } = useCamera();

  const [phase, setPhase] = useState<AppPhase>('permission');
  const phaseRef = useRef<AppPhase>('permission');
  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  const [bgCaptured, setBgCaptured] = useState(false);
  const [snapDetected, setSnapDetected] = useState(false);
  const [recSeconds, setRecSeconds] = useState(0);
  const [downloadUrl, setDownloadUrl] = useState<string | null>(null);
  const [fileExt, setFileExt] = useState('webm');
  const [switching, setSwitching] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const frameCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const streamRef = useRef<MediaStream | null>(null);
  const compositorRef = useRef<Compositor | null>(null);
  const bgAveragerRef = useRef<BackgroundAverager | null>(null);
  const bgCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const handDetectorRef = useRef<HandSnapDetector | null>(null);
  const audioDetectorRef = useRef<AudioSnapDetector | null>(null);
  const recorderRef = useRef<CanvasRecorder | null>(null);

  const rafRef = useRef<number | null>(null);
  const frameCountRef = useRef(0);
  const bgStartRef = useRef(0);
  const timerRef = useRef<number | null>(null);
  const loopStartedRef = useRef(false);

  const dimsRef = useRef({ w: 640, h: 480 });

  const secure = isSecureContextOk();

  const handleSnap = useCallback((_source: 'hand' | 'audio' | 'manual') => {
    if (phaseRef.current !== 'awaiting-snap') return;
    setSnapDetected(true);
    setPhase('invisible');
  }, []);

  // ---- Draw loop -----------------------------------------------------
  const drawLoop = useCallback(() => {
    rafRef.current = requestAnimationFrame(drawLoop);
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const frameCanvas = frameCanvasRef.current;
    if (!video || !canvas || !frameCanvas || video.readyState < 2) return;

    const { w, h } = dimsRef.current;
    const frameCtx = frameCanvas.getContext('2d')!;
    frameCtx.save();
    frameCtx.scale(-1, 1);
    frameCtx.drawImage(video, -w, 0, w, h);
    frameCtx.restore();

    const ctx = canvas.getContext('2d')!;
    frameCountRef.current++;
    const phaseNow = phaseRef.current;

    if (phaseNow === 'ready') {
      ctx.drawImage(frameCanvas, 0, 0);
      return;
    }

    if (phaseNow === 'capturing-bg') {
      ctx.drawImage(frameCanvas, 0, 0);
      bgAveragerRef.current?.addFrame(frameCanvas);
      if (performance.now() - bgStartRef.current >= BG_CAPTURE_MS) {
        const finalBg = bgAveragerRef.current!.finalize();
        bgCanvasRef.current = finalBg;
        setBgCaptured(true);
        setPhase('awaiting-snap');
      }
      return;
    }

    if (phaseNow === 'awaiting-snap') {
      ctx.drawImage(frameCanvas, 0, 0);
      if (
        models?.handLandmarker &&
        frameCountRef.current % SEGMENT_EVERY_N_FRAMES === 0
      ) {
        try {
          const snapped = handDetectorRef.current?.update(
            models.handLandmarker,
            frameCanvas,
            performance.now()
          );
          if (snapped) handleSnap('hand');
        } catch {
          /* non-fatal: audio/manual detectors remain available */
        }
      }
      return;
    }

    if (phaseNow === 'invisible') {
      const compositor = compositorRef.current;
      const bg = bgCanvasRef.current;
      if (compositor && bg && models?.segmenter) {
        if (frameCountRef.current % SEGMENT_EVERY_N_FRAMES === 0) {
          try {
            compositor.updateMask(models.segmenter, frameCanvas, performance.now());
          } catch {
            /* keep last mask on transient errors */
          }
        }
        compositor.render(ctx, frameCanvas, bg);
      } else {
        ctx.drawImage(frameCanvas, 0, 0);
      }
      return;
    }
  }, [models, handleSnap]);

  const ensureLoopStarted = useCallback(() => {
    if (loopStartedRef.current) return;
    loopStartedRef.current = true;
    rafRef.current = requestAnimationFrame(drawLoop);
  }, [drawLoop]);

  const attachStream = useCallback(async (stream: MediaStream) => {
    streamRef.current = stream;
    const video = videoRef.current!;
    video.srcObject = stream;
    await video.play();

    const vw = video.videoWidth || 1280;
    const vh = video.videoHeight || 720;
    const scale = Math.min(1, MAX_DIM / Math.max(vw, vh));
    const w = Math.round(vw * scale);
    const h = Math.round(vh * scale);
    dimsRef.current = { w, h };

    [canvasRef.current, frameCanvasRef.current].forEach((c) => {
      if (c) {
        c.width = w;
        c.height = h;
      }
    });
  }, []);

  // ---- Camera permission ---------------------------------------------
  const handleAllowCamera = useCallback(async () => {
    const stream = await requestCamera();
    if (!stream) return;
    await attachStream(stream);
    setPhase('ready');
    ensureLoopStarted();
  }, [requestCamera, attachStream, ensureLoopStarted]);

  const handleSwitchCamera = useCallback(async () => {
    if (videoDevices.length < 2 || switching) return;
    setSwitching(true);
    try {
      const currentIdx = videoDevices.findIndex((d) => d.deviceId === activeDeviceId);
      const next = videoDevices[(currentIdx + 1 + videoDevices.length) % videoDevices.length];
      streamRef.current?.getTracks().forEach((t) => t.stop());
      const stream = await requestCamera(next.deviceId);
      if (stream) await attachStream(stream);
    } finally {
      setSwitching(false);
    }
  }, [videoDevices, activeDeviceId, switching, requestCamera, attachStream]);

  // ---- Recording lifecycle --------------------------------------------
  const startRecording = useCallback(() => {
    if (!models) return;
    const { w, h } = dimsRef.current;
    bgAveragerRef.current = new BackgroundAverager(w, h);
    compositorRef.current = new Compositor(w, h);
    handDetectorRef.current = new HandSnapDetector();

    const audioOnlyStream = streamRef.current
      ? new MediaStream(streamRef.current.getAudioTracks())
      : null;
    if (audioOnlyStream && audioOnlyStream.getAudioTracks().length > 0) {
      audioDetectorRef.current = new AudioSnapDetector(audioOnlyStream, () =>
        handleSnap('audio')
      );
      audioDetectorRef.current.start();
    }

    const canvas = canvasRef.current!;
    const recorder = new CanvasRecorder(canvas, streamRef.current, 30);
    recorder.onStop = (blob) => {
      const url = URL.createObjectURL(blob);
      setDownloadUrl(url);
      setFileExt(recorder.fileExtension);
    };
    recorder.start();
    recorderRef.current = recorder;

    bgStartRef.current = performance.now();
    setBgCaptured(false);
    setSnapDetected(false);
    setRecSeconds(0);
    timerRef.current = window.setInterval(() => {
      setRecSeconds((s) => s + 1);
    }, 1000);

    setPhase('capturing-bg');
  }, [handleSnap, models]);

  const stopRecording = useCallback(() => {
    recorderRef.current?.stop();
    audioDetectorRef.current?.stop();
    audioDetectorRef.current = null;
    if (timerRef.current) window.clearInterval(timerRef.current);
    setPhase('stopped');
  }, []);

  const recordAgain = useCallback(() => {
    if (downloadUrl) URL.revokeObjectURL(downloadUrl);
    setDownloadUrl(null);
    setBgCaptured(false);
    setSnapDetected(false);
    setRecSeconds(0);
    setPhase('ready');
  }, [downloadUrl]);

  useEffect(() => {
    refreshDeviceList();
    return () => {
      if (rafRef.current) cancelAnimationFrame(rafRef.current);
      if (timerRef.current) window.clearInterval(timerRef.current);
      audioDetectorRef.current?.stop();
      streamRef.current?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const fmtTime = (s: number) =>
    `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;

  const modelsReady = !!models;
  const steps: { label: string; state: 'pending' | 'active' | 'done' }[] = [
    { label: 'Background', state: bgCaptured ? 'done' : phase === 'capturing-bg' ? 'active' : 'pending' },
    { label: 'Snap', state: snapDetected ? 'done' : phase === 'awaiting-snap' ? 'active' : 'pending' },
    { label: 'Invisible', state: phase === 'invisible' ? 'active' : phase === 'stopped' ? 'done' : 'pending' },
  ];

  return (
    <div className="app">
      <video
        ref={videoRef}
        playsInline
        autoPlay
        muted
        style={{ position: 'fixed', top: 0, left: 0, width: 1, height: 1, opacity: 0, pointerEvents: 'none' }}
      />

      <header className="topbar">
        <div className="brand">
          <span className="brand-dot" />
          Invisibility Cloak
        </div>
        <span className="brand-tag">Runs 100% on-device</span>
      </header>

      <main className="app-main">
        {phase === 'permission' && (
          <div className="card center-card">
            <div className="card-icon">
              <CameraIcon />
            </div>
            <h1>Enable your camera</h1>
            <p className="subtitle">
              Everything — segmentation, snap detection, and recording — runs locally in this
              browser tab. Nothing is uploaded anywhere.
            </p>

            {!secure && (
              <div className="banner banner-error">
                <AlertIcon />
                <div>
                  <strong>Insecure connection</strong>
                  <p>
                    Camera access needs HTTPS or localhost. You're on an insecure origin, so the
                    browser will block the camera regardless of what you click below. Open this
                    app via its https:// URL, or run it on localhost during development.
                  </p>
                </div>
              </div>
            )}

            {camError && (
              <div className="banner banner-error">
                <AlertIcon />
                <div>
                  <strong>{camError.title}</strong>
                  <p>{camError.detail}</p>
                </div>
              </div>
            )}

            <button
              className="primary-btn"
              disabled={!secure || camStatus === 'requesting'}
              onClick={handleAllowCamera}
            >
              {camStatus === 'requesting' ? 'Requesting access…' : 'Allow Camera Access'}
            </button>

            <div className="model-status-row">
              <LoadingProgress
                label={modelsReady ? 'AI models ready' : stageLabel}
                percent={progressPct}
                elapsedSec={elapsedSec}
                compact
              />
            </div>
            {modelError && (
              <div className="banner banner-error">
                <AlertIcon />
                <div>
                  <strong>AI models failed to load</strong>
                  <p>{modelError}</p>
                  <button className="secondary-btn small" onClick={retryModels}>
                    Retry
                  </button>
                </div>
              </div>
            )}

            <details className="troubleshoot">
              <summary>Camera not working?</summary>
              <ul>
                <li>Make sure you opened this over <code>https://</code> (or <code>localhost</code> while developing) — not a raw IP or <code>file://</code> path.</li>
                <li>Check your browser's address-bar camera icon and allow access, then reload.</li>
                <li>Close other apps or tabs that might already be using the camera (Zoom, Meet, another tab).</li>
                <li>On laptops, check your OS privacy settings (Windows Settings → Privacy → Camera, or macOS System Settings → Privacy & Security → Camera) allow browser access.</li>
              </ul>
            </details>
          </div>
        )}

        {phase !== 'permission' && (
          <div className="stage">
            <div className="preview-wrap">
              <canvas ref={canvasRef} className="preview-canvas" />
              {phase === 'stopped' && (
                <div className="overlay-center">
                  <p>Recording finished</p>
                </div>
              )}
              {phase === 'ready' && videoDevices.length > 1 && (
                <button
                  className="icon-btn preview-corner-btn"
                  onClick={handleSwitchCamera}
                  disabled={switching}
                  title="Switch camera"
                >
                  <SwitchCameraIcon />
                </button>
              )}
            </div>

            {camWarning && (
              <div className="banner banner-warning">
                <AlertIcon />
                <p>{camWarning}</p>
              </div>
            )}

            {(phase === 'capturing-bg' || phase === 'awaiting-snap' || phase === 'invisible' || phase === 'stopped') && (
              <Stepper steps={steps} />
            )}

            {(phase === 'capturing-bg' || phase === 'awaiting-snap' || phase === 'invisible') && (
              <div className="rec-row">
                <span className="rec-dot" />
                <span className="rec-time">{fmtTime(recSeconds)}</span>
                <span className="phase-text">
                  {phase === 'capturing-bg' && 'Hold still — capturing empty background…'}
                  {phase === 'awaiting-snap' && 'Waiting for your finger snap…'}
                  {phase === 'invisible' && 'You are invisible'}
                </span>
              </div>
            )}

            <div className="controls">
              {phase === 'ready' && (
                <>
                  <button
                    className="record-btn"
                    onClick={startRecording}
                    disabled={!modelsReady}
                    title={modelsReady ? 'Start recording' : 'Preparing AI models…'}
                  >
                    <span className="record-btn-dot" />
                  </button>
                  {!modelsReady && (
                    <div className="model-status-row narrow">
                      <LoadingProgress label={stageLabel} percent={progressPct} elapsedSec={elapsedSec} compact />
                    </div>
                  )}
                  {modelError && (
                    <div className="banner banner-error narrow">
                      <AlertIcon />
                      <div>
                        <strong>AI models failed to load</strong>
                        <p>{modelError}</p>
                        <button className="secondary-btn small" onClick={retryModels}>
                          Retry
                        </button>
                      </div>
                    </div>
                  )}
                </>
              )}

              {(phase === 'capturing-bg' || phase === 'awaiting-snap' || phase === 'invisible') && (
                <>
                  {phase === 'awaiting-snap' && (
                    <button className="secondary-btn" onClick={() => handleSnap('manual')}>
                      Trigger Snap Manually
                    </button>
                  )}
                  <button className="stop-btn" onClick={stopRecording} title="Stop recording">
                    <span className="stop-btn-square" />
                  </button>
                </>
              )}

              {phase === 'stopped' && (
                <>
                  {downloadUrl && (
                    <a className="primary-btn with-icon" href={downloadUrl} download={`invisibility-cloak.${fileExt}`}>
                      <DownloadIcon /> Download Video
                    </a>
                  )}
                  <button className="secondary-btn" onClick={recordAgain}>
                    Record Again
                  </button>
                </>
              )}
            </div>

            {(phase === 'capturing-bg' || phase === 'awaiting-snap') && (
              <div className="status-row">
                <StatusBadge label="Background Captured" active={phase === 'capturing-bg'} done={bgCaptured} />
                <StatusBadge label="Snap Detected" active={phase === 'awaiting-snap'} done={snapDetected} />
              </div>
            )}
          </div>
        )}
      </main>
    </div>
  );
}
