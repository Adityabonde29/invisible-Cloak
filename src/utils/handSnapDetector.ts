import type { HandLandmarker, ImageSource } from '@mediapipe/tasks-vision';

// Landmark indices (MediaPipe Hands topology)
const THUMB_TIP = 4;
const MIDDLE_TIP = 12;
const WRIST = 0;
const MIDDLE_MCP = 9;

const CLOSE_RATIO = 0.55; // thumb/middle close relative to hand size -> "cocked"
const OPEN_RATIO = 1.05; // sudden separation -> "released" (the snap)
const MAX_GAP_MS = 450; // must go from closed -> open within this window

/**
 * Stateful detector: feed it HandLandmarker results each frame, it returns
 * `true` exactly once, on the frame a finger-snap gesture is recognized.
 */
export class HandSnapDetector {
  private wasClosed = false;
  private closedAt = 0;
  private cooldownUntil = 0;

  update(handLandmarker: HandLandmarker, source: ImageSource, timestampMs: number): boolean {
    if (timestampMs < this.cooldownUntil) return false;

    const result = handLandmarker.detectForVideo(source, timestampMs);
    if (!result.landmarks || result.landmarks.length === 0) return false;

    for (const lm of result.landmarks) {
      const thumb = lm[THUMB_TIP];
      const middle = lm[MIDDLE_TIP];
      const wrist = lm[WRIST];
      const middleMcp = lm[MIDDLE_MCP];

      const handScale = dist(wrist, middleMcp) || 1e-3;
      const tipDist = dist(thumb, middle);
      const ratio = tipDist / handScale;

      if (ratio < CLOSE_RATIO) {
        this.wasClosed = true;
        this.closedAt = timestampMs;
      } else if (
        this.wasClosed &&
        ratio > OPEN_RATIO &&
        timestampMs - this.closedAt < MAX_GAP_MS
      ) {
        this.wasClosed = false;
        this.cooldownUntil = timestampMs + 1500;
        return true;
      }

      // Stale pinch that never released quickly enough - reset.
      if (this.wasClosed && timestampMs - this.closedAt > MAX_GAP_MS) {
        this.wasClosed = false;
      }
    }
    return false;
  }
}

function dist(a: { x: number; y: number }, b: { x: number; y: number }) {
  const dx = a.x - b.x;
  const dy = a.y - b.y;
  return Math.sqrt(dx * dx + dy * dy);
}
