import type { ImageSegmenter, ImageSource } from '@mediapipe/tasks-vision';

/**
 * Handles the live "invisibility" compositing pipeline:
 *   video frame -> segmentation confidence mask -> feathered alpha ->
 *   cut background through mask -> draw over live video.
 *
 * All intermediate canvases are allocated once and reused every frame to
 * keep the hot path allocation-free (important for mobile perf/battery).
 */
export class Compositor {
  private width: number;
  private height: number;

  // Mask is computed at a smaller working resolution for speed, then
  // upscaled (the browser does this for free via drawImage scaling).
  private maskCanvas: HTMLCanvasElement;
  private maskCtx: CanvasRenderingContext2D;
  private maskImageData: ImageData;

  private cutCanvas: HTMLCanvasElement; // background cut through the mask
  private cutCtx: CanvasRenderingContext2D;

  private maskWidth: number;
  private maskHeight: number;

  private lastMaskCanvas: HTMLCanvasElement; // holds last computed mask for frame-skipping
  private lastMaskCtx: CanvasRenderingContext2D;

  constructor(width: number, height: number, maskSize = 256) {
    this.width = width;
    this.height = height;

    const aspect = width / height;
    if (aspect >= 1) {
      this.maskWidth = maskSize;
      this.maskHeight = Math.round(maskSize / aspect);
    } else {
      this.maskHeight = maskSize;
      this.maskWidth = Math.round(maskSize * aspect);
    }

    this.maskCanvas = document.createElement('canvas');
    this.maskCanvas.width = this.maskWidth;
    this.maskCanvas.height = this.maskHeight;
    this.maskCtx = this.maskCanvas.getContext('2d', {
      willReadFrequently: true,
    })!;
    this.maskImageData = this.maskCtx.createImageData(
      this.maskWidth,
      this.maskHeight
    );

    this.lastMaskCanvas = document.createElement('canvas');
    this.lastMaskCanvas.width = this.maskWidth;
    this.lastMaskCanvas.height = this.maskHeight;
    this.lastMaskCtx = this.lastMaskCanvas.getContext('2d')!;

    this.cutCanvas = document.createElement('canvas');
    this.cutCanvas.width = width;
    this.cutCanvas.height = height;
    this.cutCtx = this.cutCanvas.getContext('2d')!;
  }

  /**
   * Runs segmentation on `source` and stashes the feathered person-mask
   * (as a black/white-with-alpha canvas at working resolution).
   * Call this at a throttled rate (e.g. every other frame) on mobile.
   */
  updateMask(segmenter: ImageSegmenter, source: ImageSource, timestampMs: number) {
    const result = segmenter.segmentForVideo(source, timestampMs);
    const confMasks = result.confidenceMasks;
    if (!confMasks || confMasks.length === 0) return;
    const mask = confMasks[0];
    const maskData = mask.getAsFloat32Array(); // person probability, row-major, mask's own resolution
    const mw = mask.width;
    const mh = mask.height;

    // Draw the probability field into an offscreen canvas at working res
    // (resampling on the fly if the model's mask size differs).
    if (mw === this.maskWidth && mh === this.maskHeight) {
      const px = this.maskImageData.data;
      for (let i = 0, j = 0; i < maskData.length; i++, j += 4) {
        const v = Math.max(0, Math.min(1, maskData[i]));
        const a = v * v * (3 - 2 * v); // smoothstep - softer, more natural falloff
        px[j] = 255;
        px[j + 1] = 255;
        px[j + 2] = 255;
        px[j + 3] = Math.round(a * 255);
      }
      this.maskCtx.putImageData(this.maskImageData, 0, 0);
    } else {
      // Rare path: model returned a different size, draw via a scratch canvas.
      const scratch = document.createElement('canvas');
      scratch.width = mw;
      scratch.height = mh;
      const sctx = scratch.getContext('2d')!;
      const sdata = sctx.createImageData(mw, mh);
      const px = sdata.data;
      for (let i = 0, j = 0; i < maskData.length; i++, j += 4) {
        const v = Math.max(0, Math.min(1, maskData[i]));
        const a = v * v * (3 - 2 * v);
        px[j] = 255;
        px[j + 1] = 255;
        px[j + 2] = 255;
        px[j + 3] = Math.round(a * 255);
      }
      sctx.putImageData(sdata, 0, 0);
      this.maskCtx.clearRect(0, 0, this.maskWidth, this.maskHeight);
      this.maskCtx.drawImage(scratch, 0, 0, this.maskWidth, this.maskHeight);
    }

    // Feather the mask edges (smooths hair/silhouette boundary).
    this.maskCtx.filter = 'blur(3px)';
    this.maskCtx.drawImage(this.maskCanvas, 0, 0);
    this.maskCtx.filter = 'none';

    // Stash as "last known good" mask for frames where we skip inference.
    this.lastMaskCtx.clearRect(0, 0, this.maskWidth, this.maskHeight);
    this.lastMaskCtx.drawImage(this.maskCanvas, 0, 0);

    mask.close();
  }

  /**
   * Composites: draws the live video everywhere, then punches the stored
   * background through wherever the mask says "person", onto `targetCtx`.
   */
  render(
    targetCtx: CanvasRenderingContext2D,
    liveVideo: CanvasImageSource,
    background: CanvasImageSource
  ) {
    // 1. Live video as the base layer.
    targetCtx.drawImage(liveVideo, 0, 0, this.width, this.height);

    // 2. Cut the background through the (upscaled) feathered mask.
    this.cutCtx.clearRect(0, 0, this.width, this.height);
    this.cutCtx.drawImage(this.lastMaskCanvas, 0, 0, this.width, this.height);
    this.cutCtx.globalCompositeOperation = 'source-in';
    this.cutCtx.drawImage(background, 0, 0, this.width, this.height);
    this.cutCtx.globalCompositeOperation = 'source-over';

    // 3. Layer the cut background over the live video -> person disappears.
    targetCtx.drawImage(this.cutCanvas, 0, 0);
  }
}
