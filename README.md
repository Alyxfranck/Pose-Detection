# Form — Pose-to-VRM tracking

Full-screen Vite + React app that uses a webcam and MediaPipe Holistic to
drive a VRM avatar in real time. Pose, face, and hand results stay in the
browser; the app currently keeps a bounded, in-memory joint-angle log as a
starting point for future rehabilitation exercise comparison.

Open `/exercise` for the camera-first exercise session view. It includes
exercise controls in a translucent panel over the camera feed, a session
timer, live pose-detection status, and a Three.js body/hand skeleton overlay
aligned to the mirrored feed. Enable **Hand mouse** to move a page cursor with
your index fingertip and pinch/release index finger and thumb to click browser
controls. This virtual pointer is limited to the app page and does not move the
operating-system cursor. Repetition counting is not implemented yet.

## Run locally

```bash
pnpm install
pnpm dev
```

Open Vite's local URL and allow camera access. Camera access requires
`localhost` or a secure HTTPS origin. The MediaPipe runtime and its model
assets are loaded from jsDelivr. Webcam frames are processed locally and are
not uploaded.

Place a legally licensed VRM avatar at `public/models/avatar.vrm`. The
`.vrm` file is intentionally git-ignored because avatar assets are large and
have individual licensing terms.

## Project layout

- `src/App.tsx` — full-screen view, tracking controls, and shared hot-path refs.
- `src/components/CameraTracker.tsx` — webcam lifecycle and MediaPipe Holistic.
- `src/components/ExercisePage.tsx` — camera-first session UI and exercise controls.
- `src/components/PoseSecondSkin.tsx` — Three.js landmark skeleton overlay.
- `src/components/AvatarCanvas.tsx` — React Three Fiber canvas and VRM loading.
- `src/lib/vrm-rig.ts` — maps Kalidokit pose, face, and hand output to VRM bones.
- `src/lib/motion-log.ts` — bounded joint-angle samples for future DTW work.
- `src/index.css` — global full-screen styling.

## Checks

```bash
pnpm build
pnpm lint
```
