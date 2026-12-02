#  Pose-to-VRM tracking
#  Real-Time Browser Exercise Coach

Full-screen Vite + React app that uses a webcam and MediaPipe Holistic to
drive a VRM avatar in real time. Pose, face, and hand results stay in the
browser; the app currently keeps a bounded, in-memory joint-angle log as a
starting point for future rehabilitation exercise comparison.
**Form** is a camera-first web application that tracks your body pose in real time using MediaPipe in the browser, guides your positioning, counts repetitions, and provides live visual and audio form coaching. All video processing runs locally on your device — webcam frames are never uploaded.

Open `/exercise` for the camera-first exercise session view. It includes
exercise controls in a translucent panel over the camera feed, a session
timer, live pose-detection status, and a Three.js body/hand skeleton overlay
aligned to the mirrored feed. Enable **Hand mouse** to move a page cursor with
your index fingertip and pinch/release index finger and thumb to click browser
controls. This virtual pointer is limited to the app page and does not move the
operating-system cursor. Repetition counting is not implemented yet.
## Features

## Run locally
- **Real-time pose tracking** — Powered by `@mediapipe/tasks-vision` (`PoseLandmarker`, GPU-accelerated with automatic CPU fallback) and a mirrored 2D skeleton overlay aligned 1:1 with the camera feed.
- **Guided session flow**:
  1. **Exercise library** — Preview reference videos and choose an exercise (10 reps per set).
  2. **Automatic positioning check** — Verifies distance, centering, and body orientation (~2 m sideways for squats, ~1.5 m front-facing for arm raises) before starting, with an option to skip.
  3. **Short demo & base pose lock** — Plays a narrated reference clip (skippable) and confirms you are holding the starting pose before counting begins.
  4. **Live coaching** — Displays a movement-synced baseline sprite strip, progress bar with target zone, rep and timer rings, and color-coded form cues.
  5. **Session summary** — Reports completed reps, total duration, and a movement-phase chart comparing your reps against the baseline peak.
- **Audio & voice coaching** — Uses the Web Audio API to play pre-rendered voice prompts (`public/voice/*.mp3`) with cooldown throttling and synthesized milestone tones (base locked, peak reached, rep completed, set finished). Can be toggled on or off at any time.
- **Hands-free "Hand mouse" mode** — Optional MediaPipe `HandLandmarker` control that maps your index fingertip to an in-page cursor; pinch and release thumb and index finger to click UI controls from a distance.

## Supported Exercises

| Exercise | Setup & Orientation | Form Checks |
| --- | --- | --- |
| **Squat** | Stand ~2 m back, turned 90° sideways | Hip-to-knee depth, overshoot detection, forward torso lean (*"Keep your chest lifted"*) |
| **Arm raise** | Stand ~1.5 m back, facing the camera | Bilateral elbow elevation, overshoot detection, palms together, hands at chest height, even elbow lift, upright posture |

## Tech Stack

- **Frontend:** React 19, TypeScript, Vite 8, Tailwind CSS 4, Lucide React
- **Computer Vision:** `@mediapipe/tasks-vision` (`PoseLandmarker` & `HandLandmarker`)
- **Audio:** Web Audio API + pre-rendered MP3 voice clips

## Getting Started

### Prerequisites

- [Node.js](https://nodejs.org/) (v20+)
- [pnpm](https://pnpm.io/)
- A webcam and a modern desktop/mobile browser

### Run Locally

```bash
pnpm install
pnpm dev
```

Open Vite's local URL and allow camera access. Camera access requires
`localhost` or a secure HTTPS origin. The MediaPipe runtime and its model
assets are loaded from jsDelivr. Webcam frames are processed locally and are
not uploaded.
Open the local URL printed by Vite and grant camera access.

Place a legally licensed VRM avatar at `public/models/avatar.vrm`. The
`.vrm` file is intentionally git-ignored because avatar assets are large and
have individual licensing terms.
> **Privacy & Network Note:** Camera access requires `localhost` or a secure `HTTPS` origin. The MediaPipe WASM runtime is loaded from jsDelivr and the `.task` model files from Google Cloud Storage on startup, while all webcam frames and inference stay strictly on your device.

## Project layout
## Scripts

- `src/App.tsx` — full-screen view, tracking controls, and shared hot-path refs.
- `src/components/CameraTracker.tsx` — webcam lifecycle and MediaPipe Holistic.
- `src/components/ExercisePage.tsx` — camera-first session UI and exercise controls.
- `src/components/PoseSecondSkin.tsx` — Three.js landmark skeleton overlay.
- `src/components/AvatarCanvas.tsx` — React Three Fiber canvas and VRM loading.
- `src/lib/vrm-rig.ts` — maps Kalidokit pose, face, and hand output to VRM bones.
- `src/lib/motion-log.ts` — bounded joint-angle samples for future DTW work.
- `src/index.css` — global full-screen styling.
| Command | Description |
| --- | --- |
| `pnpm dev` | Start the Vite development server |
| `pnpm build` | Type-check (`tsc -b`) and build for production |
| `pnpm preview` | Preview the production build locally |
| `pnpm typecheck` | Run TypeScript type checking (`tsc --noEmit`) |
| `pnpm lint` | Run ESLint across the project |
| `pnpm format` | Format `.ts` and `.tsx` files with Prettier |

## Checks
## Project Structure

```bash
pnpm build
pnpm lint
```text
├── index.html                           # App entry HTML and page metadata
├── package.json                         # Dependencies and npm/pnpm scripts
├── public/
│   ├── voice/                           # Pre-rendered MP3 coaching & setup clips
│   ├── STU_4638_light.mp4               # Squat reference video
│   ├── squat_sync_strip.webp            # Squat baseline sprite strip (36 frames)
│   ├── squat_pos.png                    # Squat positioning illustration
│   ├── DSC_4613_light.mp4               # Arm raise reference video
│   ├── arm_raise_sync_strip.webp        # Arm raise baseline sprite strip (36 frames)
│   └── gemini_generated_video_53d51651.mp4 # Arm raise positioning video
└── src/
    ├── App.tsx                          # Root component rendering ExercisePage
    ├── main.tsx                         # React DOM entry point
    ├── index.css                        # Global styles and Tailwind CSS setup
    ├── components/
    │   ├── ExercisePage.tsx             # Home, positioning, active workout, and summary screens
    │   ├── CameraTracker.tsx            # Webcam stream and MediaPipe Pose/Hand landmarkers
    │   ├── LiveSkeletonOverlay.tsx      # Smoothed 2D canvas skeleton overlay
    │   └── HandPointerControl.tsx       # Pinch-to-click virtual hand cursor
    └── lib/
        ├── exercise-engine.ts           # Exercise definitions, pose metrics, rep/form state machine
        └── audio-coach.ts               # Web Audio narration loader and milestone tone synthesizer
```
