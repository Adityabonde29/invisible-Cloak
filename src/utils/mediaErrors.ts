export function describeMediaError(err: unknown): string {
  const name = err instanceof DOMException ? err.name : '';

  switch (name) {
    case 'NotAllowedError':
    case 'PermissionDeniedError':
      return 'Camera access was blocked. Click the camera icon in your browser\'s address bar (or open Settings → Site settings → Camera) and set it to "Allow", then reload the page.';
    case 'NotFoundError':
    case 'DevicesNotFoundError':
      return 'No camera was found on this device. Connect a camera and reload.';
    case 'NotReadableError':
    case 'TrackStartError':
      return 'The camera is already in use by another app or browser tab. Close it and try again.';
    case 'OverconstrainedError':
    case 'ConstraintNotSatisfiedError':
      return 'Your camera doesn\'t support the requested settings. Try reloading — the app will retry with more relaxed settings.';
    case 'SecurityError':
      return 'Camera access is blocked by your browser\'s security policy on this page.';
    case 'AbortError':
      return 'Camera access was interrupted. Please try again.';
    default:
      return err instanceof Error && err.message
        ? err.message
        : 'Could not access the camera. Please check your browser permissions and try again.';
  }
}
