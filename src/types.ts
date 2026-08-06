export type AppPhase =
  | 'permission' // asking for camera access
  | 'ready' // camera live, models loading/loaded, waiting for Record press
  | 'capturing-bg' // recording started, averaging empty-scene frames
  | 'awaiting-snap' // recording, background captured, waiting for the snap
  | 'invisible' // snap detected, live segmentation compositing active
  | 'stopped'; // recording finished, download available

export interface SnapEvent {
  source: 'hand' | 'audio' | 'manual';
  timestamp: number;
}
