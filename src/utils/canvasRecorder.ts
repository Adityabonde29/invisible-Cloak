const MIME_CANDIDATES = [
  'video/webm;codecs=vp9,opus',
  'video/webm;codecs=vp8,opus',
  'video/webm',
  'video/mp4',
];

export function pickSupportedMimeType(): string {
  for (const type of MIME_CANDIDATES) {
    if (window.MediaRecorder && MediaRecorder.isTypeSupported(type)) {
      return type;
    }
  }
  return '';
}

export class CanvasRecorder {
  private recorder: MediaRecorder;
  private chunks: BlobPart[] = [];
  private mimeType: string;
  public onStop: ((blob: Blob) => void) | null = null;

  constructor(canvas: HTMLCanvasElement, audioStream: MediaStream | null, fps = 30) {
    const canvasStream = (canvas as HTMLCanvasElement).captureStream(fps);
    const combined = new MediaStream();
    canvasStream.getVideoTracks().forEach((t) => combined.addTrack(t));
    audioStream?.getAudioTracks().forEach((t) => combined.addTrack(t));

    this.mimeType = pickSupportedMimeType();
    this.recorder = new MediaRecorder(
      combined,
      this.mimeType ? { mimeType: this.mimeType } : undefined
    );

    this.recorder.ondataavailable = (e) => {
      if (e.data && e.data.size > 0) this.chunks.push(e.data);
    };
    this.recorder.onstop = () => {
      const blob = new Blob(this.chunks, {
        type: this.mimeType || 'video/webm',
      });
      this.chunks = [];
      this.onStop?.(blob);
    };
  }

  start() {
    this.recorder.start(250); // gather data every 250ms so we don't lose the tail
  }

  stop() {
    if (this.recorder.state !== 'inactive') this.recorder.stop();
  }

  get fileExtension() {
    return this.mimeType.includes('mp4') ? 'mp4' : 'webm';
  }
}
