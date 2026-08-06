/**
 * Listens to the microphone track and fires `onSnap` when it hears a sharp,
 * short, loud transient - the acoustic signature of a finger snap. This is
 * a reliability backup to the hand-pose detector, since vision-based
 * gesture detection alone can be finicky on-device.
 */
export class AudioSnapDetector {
  private ctx: AudioContext;
  private analyser: AnalyserNode;
  private source: MediaStreamAudioSourceNode;
  private data: Uint8Array<ArrayBuffer>;
  private rafId: number | null = null;
  private energyHistory: number[] = [];
  private lastTriggerAt = 0;
  private active = false;

  constructor(stream: MediaStream, private onSnap: () => void) {
    this.ctx = new (window.AudioContext ||
      (window as any).webkitAudioContext)();
    this.analyser = this.ctx.createAnalyser();
    this.analyser.fftSize = 1024;
    this.analyser.smoothingTimeConstant = 0;
    this.source = this.ctx.createMediaStreamSource(stream);
    this.source.connect(this.analyser);
    this.data = new Uint8Array(this.analyser.fftSize) as Uint8Array<ArrayBuffer>;
  }

  start() {
    this.active = true;
    if (this.ctx.state === 'suspended') this.ctx.resume();
    const loop = () => {
      if (!this.active) return;
      this.tick();
      this.rafId = requestAnimationFrame(loop);
    };
    loop();
  }

  stop() {
    this.active = false;
    if (this.rafId) cancelAnimationFrame(this.rafId);
    this.source.disconnect();
    this.ctx.close().catch(() => {});
  }

  private tick() {
    this.analyser.getByteTimeDomainData(this.data);
    let sumSquares = 0;
    let peak = 0;
    for (let i = 0; i < this.data.length; i++) {
      const v = (this.data[i] - 128) / 128;
      sumSquares += v * v;
      const abs = Math.abs(v);
      if (abs > peak) peak = abs;
    }
    const rms = Math.sqrt(sumSquares / this.data.length);

    const now = performance.now();
    const baseline =
      this.energyHistory.length > 0
        ? this.energyHistory.reduce((a, b) => a + b, 0) /
          this.energyHistory.length
        : 0;

    const isTransient =
      rms > 0.12 && // absolute floor - ignore near-silence
      peak > 0.5 && // sharp peak sample
      rms > baseline * 3.5 + 0.03; // well above recent ambient level

    if (isTransient && now - this.lastTriggerAt > 1200) {
      this.lastTriggerAt = now;
      this.onSnap();
    }

    // Only fold *quiet* frames into the rolling baseline so a loud snap
    // doesn't immediately raise the bar against itself.
    if (rms < 0.08) {
      this.energyHistory.push(rms);
      if (this.energyHistory.length > 30) this.energyHistory.shift();
    }
  }
}
