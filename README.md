# Invisibility Cloak 🫥

A mobile-first, 100% client-side web app that makes you disappear after a
finger snap — like movie VFX, done live in the browser with no backend, no
API keys, and no server-side processing.

Everything (camera capture, background averaging, person segmentation,
snap detection, compositing, and recording) runs on-device.

## How it works

```
Camera (getUserMedia)
   │
   ▼
Mirrored working canvas (per frame)
   │
   ├─► [first 3s]  Background Averager  ──►  stored clean background
   │
   ├─► Hand snap detector (MediaPipe HandLandmarker: pinch → rapid release)
   ├─► Audio snap detector (Web Audio transient analysis) — reliability backup
   │
   └─► [after snap] ImageSegmenter (MediaPipe selfie segmentation)
          │
          ▼
       Feathered person mask
          │
          ▼
       Composite: background punched through mask, over live video
          │
          ▼
       Output <canvas> ──► canvas.captureStream() + mic ──► MediaRecorder ──► download
```

### Why both a hand detector *and* an audio detector for the snap?

Vision-based gesture recognition (MediaPipe Hands) is the "preferred" method
per spec and is implemented as the primary detector (tracks the
thumb-tip/middle-tip distance for a fast "cocked → released" transition,
scaled by hand size for robustness to distance-from-camera). In practice,
finger snaps are quick and can be motion-blurred or off-frame, so a
Web Audio transient detector (listening for the sharp acoustic "snap" onset)
runs in parallel as a reliability backup. Either one firing triggers
invisibility. A manual "Trigger Snap Manually" button is also available in
case both signals miss it, so a demo/take is never ruined.

### Models used (loaded from Google's public MediaPipe CDN at runtime — no API key)

- `selfie_segmenter` (MediaPipe Tasks Vision `ImageSegmenter`) — per-pixel
  person confidence mask, smoothstep-feathered and edge-blurred for soft
  hair/silhouette edges.
- `hand_landmarker` (MediaPipe Tasks Vision `HandLandmarker`) — 21-point hand
  landmarks used for the pinch/snap gesture heuristic.

Both are loaded lazily on first launch with a progress spinner, then reused
for the whole session.

## Troubleshooting

**"Not working" / camera won't open**

The app now surfaces the *actual* reason instead of a generic failure:

- **Insecure connection** — camera access is blocked by the browser on any
  non-secure origin. It works on `https://` (GitHub Pages is always HTTPS)
  and on `localhost` during development, but **not** on a raw LAN IP over
  `http://`, and **not** if you open the built `dist/index.html` file
  directly via `file://`. Use `npm run dev` / `npm run preview` (both serve
  over `http://localhost`) or deploy and test the HTTPS URL.
- **Permission blocked** — click the camera icon in the address bar, allow
  camera (and mic) access, reload.
- **Camera already in use** — close Zoom/Meet/other tabs using the camera.
- **No microphone** — the app now degrades gracefully: it retries
  camera-only if the mic is unavailable/denied, and simply disables the
  audio-based snap detector and recorded sound rather than failing outright.
- The permission screen has a built-in "Camera not working?" checklist for
  end users, and shows the mapped error title/description directly in the
  UI rather than leaving you guessing.

**Stuck on "Loading AI models…"**

Camera access is no longer gated behind the AI models — you can grant
camera access and see your live preview immediately regardless of model
load state. The Record button stays disabled (with a visible progress bar
and elapsed-time counter) only until the models finish loading; if it's
genuinely stuck (bad network, blocked CDN), a 35s watchdog surfaces an
error with a **Retry** button instead of hanging forever. See "Models used"
above — the WASM runtime version in `useModels.ts` (`PKG_VERSION`) must
match `@mediapipe/tasks-vision`'s version in `package.json` exactly, or
model creation can hang silently on some devices.

## Getting started

```bash
npm install
npm run dev
```

Open the printed local URL on your phone (same Wi-Fi, and note that camera
access requires **HTTPS or localhost** — see below) or in desktop Chrome for
quick iteration.

### Testing camera access on a phone during development

Browsers only grant camera/mic access on secure contexts. Easiest options:

- Use `npm run dev -- --host` and open `https://<your-machine-ip>:5173` via a
  tunnel (e.g. `npx localtunnel --port 5173` or ngrok), **or**
- Just deploy to GitHub Pages (below) — it's HTTPS by default — and test there.

## Building

```bash
npm run build   # outputs to dist/
npm run preview # serve the production build locally
```

`vite.config.ts` uses `base: './'` so the built app works when hosted at
`https://<user>.github.io/<repo>/` regardless of the repo name — no config
changes needed per-project.

## Deploying to GitHub Pages

**Option A — GitHub Actions (included, recommended)**

1. Push this project to a GitHub repo.
2. In the repo, go to **Settings → Pages → Build and deployment → Source**
   and select **GitHub Actions**.
3. Push to `main` — `.github/workflows/deploy.yml` builds and deploys
   automatically. Your app will be live at
   `https://<user>.github.io/<repo>/`.

**Option B — manual**

```bash
npm run build
npx gh-pages -d dist   # requires: npm i -D gh-pages
```

## Using the app

1. **Allow Camera Access** — this now works independently from AI model
   loading, so you see your live camera preview right away. Grants camera +
   mic permission (mic is used only for the audio snap detector and for
   recording sound; nothing is uploaded anywhere). If you have more than one
   camera (e.g. a laptop with an external webcam, or a phone's front/back
   cameras), a switch-camera button appears in the preview's corner.
2. **Record** — starts recording immediately (disabled with a visible
   progress indicator until the AI models finish loading in the background).
3. **Hold still for ~3 seconds** while the app captures and averages the
   empty background ("Background Captured").
4. Move around normally, then **snap your fingers** (or tap "Trigger Snap
   Manually").
5. Watch yourself vanish in real time. Recording continues capturing the
   composited canvas output, not the raw camera.
6. **Stop** to finish, then **Download Video** (`.webm`, or `.mp4` on
   browsers that support MediaRecorder MP4 output).

## Performance notes

- Working resolution is capped (longest edge ≤ 960px) regardless of camera
  resolution, to keep mobile frame time low.
- Segmentation and hand-pose inference run at half the render rate
  (throttled every other frame) — the canvas itself is still drawn/recorded
  at ~30fps by reusing the last computed mask in between.
- All per-frame canvases/buffers (mask canvas, cut canvas, mirrored frame
  canvas, averaging accumulator) are allocated once and reused — no per-frame
  allocations in the hot path.
- GPU delegate is requested for both MediaPipe models with automatic
  fallback to CPU if unsupported by the device/browser.

## Browser support

- **Android Chrome**: full support (segmentation, hand tracking, recording,
  MediaRecorder webm output).
- **Safari / iOS**: best effort — MediaPipe Tasks Vision and MediaRecorder
  both work on recent iOS Safari, but GPU delegate availability and MP4
  recording support vary by iOS version; the app auto-falls-back to CPU
  delegate and webm recording where needed.

## Known limitations

- Segmentation quality (hair edges, fast motion, cluttered backgrounds) is
  bounded by the on-device MediaPipe selfie-segmentation model — small
  artifacts are expected and acceptable per the design brief.
- The stored background is a snapshot in time; if lighting changes
  significantly after capture, the illusion is less convincing. Keep the
  background-capture step in consistent lighting.
- MP4 recording depends on browser support for `MediaRecorder` with a
  `video/mp4` mime type; where unsupported, the app records `.webm` instead
  (playable in browsers and most modern video players/editors).
