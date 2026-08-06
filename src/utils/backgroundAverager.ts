/**
 * Accumulates several frames of an (assumed empty) scene and produces a
 * clean averaged background image. Reuses its buffers across the whole
 * capture window to avoid per-frame allocations.
 */
export class BackgroundAverager {
  private width: number;
  private height: number;
  private accumulator: Float32Array;
  private frameCount = 0;
  private tmpCanvas: HTMLCanvasElement;
  private tmpCtx: CanvasRenderingContext2D;

  constructor(width: number, height: number) {
    this.width = width;
    this.height = height;
    this.accumulator = new Float32Array(width * height * 4);
    this.tmpCanvas = document.createElement('canvas');
    this.tmpCanvas.width = width;
    this.tmpCanvas.height = height;
    this.tmpCtx = this.tmpCanvas.getContext('2d', {
      willReadFrequently: true,
    })!;
  }

  /** Draws `source` (already mirrored/oriented as desired) into the accumulator. */
  addFrame(source: CanvasImageSource) {
    this.tmpCtx.drawImage(source, 0, 0, this.width, this.height);
    const frame = this.tmpCtx.getImageData(0, 0, this.width, this.height);
    const data = frame.data;
    const acc = this.accumulator;
    for (let i = 0; i < data.length; i++) {
      acc[i] += data[i];
    }
    this.frameCount++;
  }

  get sampleCount() {
    return this.frameCount;
  }

  /** Produces the averaged result as a canvas, ready to be drawn from. */
  finalize(): HTMLCanvasElement {
    const out = document.createElement('canvas');
    out.width = this.width;
    out.height = this.height;
    const ctx = out.getContext('2d')!;
    const imgData = ctx.createImageData(this.width, this.height);
    const n = Math.max(1, this.frameCount);
    const acc = this.accumulator;
    const outData = imgData.data;
    for (let i = 0; i < acc.length; i++) {
      outData[i] = i % 4 === 3 ? 255 : Math.round(acc[i] / n);
    }
    ctx.putImageData(imgData, 0, 0);
    return out;
  }
}
