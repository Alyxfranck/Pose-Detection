import {
  Activity,
  ArrowLeftRight,
  ArrowUp,
  Check,
  ChevronDown,
  CircleStop,
  Info,
  MousePointer2,
  Pause,
  PersonStanding,
  Play,
  RotateCcw,
  Settings,
  TriangleAlert,
  Volume2,
  VolumeX,
  type LucideIcon,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type { Results } from "@mediapipe/holistic"
import { CameraTracker } from "@/components/CameraTracker"
import { HandPointerControl } from "@/components/HandPointerControl"
import {
  createExerciseEngine,
  EXERCISE_BY_ID,
  EXERCISES,
  type Cue,
  type ExerciseEngine,
  type ExerciseId,
} from "@/lib/exercise-engine"

const TARGET_REPS = 10
const EXERCISE_ICONS: Record<ExerciseId, LucideIcon> = {
  squat: PersonStanding,
  "arm-raise": ArrowUp,
  "side-bend": ArrowLeftRight,
}

type SessionStatus = "ready" | "active" | "paused" | "complete"

const CUE_STYLES: Record<Cue["tone"], string> = {
  warn: "from-red-500 to-red-600",
  good: "from-emerald-500 to-emerald-600",
  info: "from-slate-700/90 to-slate-800/90",
}

const CUE_ICONS: Record<Cue["tone"], LucideIcon> = {
  warn: TriangleAlert,
  good: Check,
  info: Info,
}

const ROUND_BUTTON =
  "grid size-14 place-items-center rounded-full bg-white/90 text-slate-800 shadow-lg backdrop-blur-md transition hover:bg-white"
const MENU_BUTTON =
  "flex w-full items-center gap-3 rounded-xl px-3 py-3 text-left text-sm font-semibold text-slate-800 transition hover:bg-slate-900/5"

function formatDuration(seconds: number) {
  const minutes = Math.floor(seconds / 60)
  const remainingSeconds = seconds % 60
  return `${String(minutes).padStart(2, "0")}:${String(remainingSeconds).padStart(2, "0")}`
}

type ProgressRingProps = {
  progress: number
  value: string
  label: string
  color: string
}

function ProgressRing({ progress, value, label, color }: ProgressRingProps) {
  const radius = 29
  const circumference = 2 * Math.PI * radius
  const clamped = Math.min(1, Math.max(0, progress))

  return (
    <div className="relative grid size-[76px] place-items-center">
      <svg viewBox="0 0 76 76" className="absolute inset-0 -rotate-90">
        <circle
          cx="38"
          cy="38"
          r={radius}
          fill="rgb(255 255 255 / 0.55)"
          stroke="rgb(15 23 42 / 0.1)"
          strokeWidth="7"
        />
        <circle
          cx="38"
          cy="38"
          r={radius}
          fill="none"
          stroke={color}
          strokeWidth="7"
          strokeLinecap="round"
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
          className="transition-[stroke-dashoffset] duration-300"
        />
      </svg>
      <div className="relative text-center leading-none">
        <div
          className={`font-bold text-slate-900 tabular-nums ${value.length > 3 ? "text-base" : "text-xl"}`}
        >
          {value}
        </div>
        <div className="mt-1 text-[10px] font-medium text-slate-600">
          {label}
        </div>
      </div>
    </div>
  )
}

type ExercisePageProps = {
  onOpenAnalyzer?: () => void
}

export function ExercisePage({ onOpenAnalyzer }: ExercisePageProps = {}) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const resultsRef = useRef<Results | null>(null)
  const engineRef = useRef<ExerciseEngine | null>(null)
  const lastSpokenRef = useRef({ text: "", at: 0 })

  const [selectedExercise, setSelectedExercise] = useState<ExerciseId>("squat")
  const [sessionStatus, setSessionStatus] = useState<SessionStatus>("ready")
  const [cameraActive, setCameraActive] = useState(false)
  const [pointerEnabled, setPointerEnabled] = useState(false)
  const [soundOn, setSoundOn] = useState(true)
  const [exerciseMenuOpen, setExerciseMenuOpen] = useState(false)
  const [settingsOpen, setSettingsOpen] = useState(false)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [reps, setReps] = useState(0)
  const [cue, setCue] = useState<Cue>({
    text: EXERCISE_BY_ID.squat.messages.ready,
    tone: "info",
  })
  const [hasHand, setHasHand] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const exercise = EXERCISE_BY_ID[selectedExercise]
  const ExerciseIcon = EXERCISE_ICONS[selectedExercise]
  const CueIcon = CUE_ICONS[cue.tone]
  const sessionOpen = sessionStatus === "active" || sessionStatus === "paused"
  const pointerStatus = !pointerEnabled
    ? "Off"
    : !cameraActive
      ? "Starts when the camera is on"
      : hasHand
        ? "Hand detected"
        : "Show one hand to the camera"

  useEffect(() => {
    if (sessionStatus !== "active") {
      return
    }

    const timer = window.setInterval(
      () => setElapsedSeconds((elapsed) => elapsed + 1),
      1000
    )
    return () => window.clearInterval(timer)
  }, [sessionStatus])

  // Rep counting runs on a ~10 Hz timer rather than per camera frame and only
  // commits state when a value actually changes, so React stays out of the
  // tracking hot path.
  useEffect(() => {
    if (sessionStatus !== "active") {
      return
    }

    const timer = window.setInterval(() => {
      const results = resultsRef.current
      const video = videoRef.current
      setHasHand(
        Boolean(
          results?.leftHandLandmarks?.length ||
          results?.rightHandLandmarks?.length
        )
      )

      const engine = engineRef.current
      if (!engine) {
        return
      }
      const aspect = video?.videoHeight
        ? video.videoWidth / video.videoHeight
        : 16 / 9
      const state = engine.update(results?.poseLandmarks, aspect)
      setReps(state.reps)
      setCue((previous) =>
        previous.text === state.cue.text && previous.tone === state.cue.tone
          ? previous
          : state.cue
      )
    }, 100)

    return () => window.clearInterval(timer)
  }, [sessionStatus])

  useEffect(() => {
    if (!soundOn || sessionStatus !== "active") {
      window.speechSynthesis?.cancel()
      return
    }
    if (cue.tone === "info") {
      return
    }

    const now = Date.now()
    const lastSpoken = lastSpokenRef.current
    if (lastSpoken.text === cue.text && now - lastSpoken.at < 5000) {
      return
    }
    lastSpokenRef.current = { text: cue.text, at: now }
    window.speechSynthesis?.cancel()
    window.speechSynthesis?.speak(new SpeechSynthesisUtterance(cue.text))
  }, [cue, soundOn, sessionStatus])

  useEffect(() => () => window.speechSynthesis?.cancel(), [])

  function resetExercise(id: ExerciseId) {
    engineRef.current = createExerciseEngine(EXERCISE_BY_ID[id])
    setReps(0)
    setCue({ text: EXERCISE_BY_ID[id].messages.ready, tone: "info" })
  }

  function selectExercise(id: ExerciseId) {
    setExerciseMenuOpen(false)
    if (id === selectedExercise) {
      return
    }
    setSelectedExercise(id)
    resetExercise(id)
    if (sessionStatus === "complete") {
      setSessionStatus("ready")
      setElapsedSeconds(0)
    }
  }

  function startSession() {
    setError(null)
    setSettingsOpen(false)
    setElapsedSeconds(0)
    resetExercise(selectedExercise)
    setSessionStatus("active")
    setCameraActive(true)
  }

  function pauseSession() {
    setSettingsOpen(false)
    setSessionStatus("paused")
    setCameraActive(false)
    setHasHand(false)
  }

  function resumeSession() {
    setError(null)
    setSettingsOpen(false)
    setSessionStatus("active")
    setCameraActive(true)
  }

  function finishSession() {
    setSettingsOpen(false)
    setCameraActive(false)
    setHasHand(false)
    setError(null)
    setSessionStatus(elapsedSeconds > 0 ? "complete" : "ready")
  }

  function handleCameraError(message: string) {
    setError(message)
    setCameraActive(false)
    setSessionStatus("paused")
  }

  const timerValue =
    elapsedSeconds < 60
      ? String(elapsedSeconds)
      : formatDuration(elapsedSeconds)

  return (
    <main className="relative h-screen w-screen overflow-hidden bg-[#0b0d0b] text-[#f1f3ec]">
      {cameraActive && (
        <>
          <CameraTracker
            videoRef={videoRef}
            resultsRef={resultsRef}
            onError={handleCameraError}
            videoClassName="pointer-events-none absolute inset-0 h-full w-full -scale-x-100 object-cover"
          />
          {pointerEnabled && (
            <HandPointerControl resultsRef={resultsRef} videoRef={videoRef} />
          )}
        </>
      )}

      {!cameraActive && (
        <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-4 bg-black/60 px-6 text-center backdrop-blur-sm">
          <h1 className="text-3xl font-bold tracking-tight sm:text-4xl">
            {sessionStatus === "complete"
              ? "Session complete"
              : sessionStatus === "paused"
                ? "Session paused"
                : exercise.name}
          </h1>
          <p className="max-w-md text-base leading-7 text-white/75">
            {sessionStatus === "complete"
              ? `${reps} ${reps === 1 ? "rep" : "reps"} in ${formatDuration(elapsedSeconds)}.`
              : sessionStatus === "paused"
                ? "Resume when you are ready to continue."
                : exercise.instructions}
          </p>
          {error && (
            <p className="max-w-md text-sm text-red-300" role="alert">
              {error}
            </p>
          )}
          <button
            type="button"
            onClick={sessionStatus === "paused" ? resumeSession : startSession}
            className="mt-2 inline-flex items-center gap-3 rounded-full bg-emerald-500 px-10 py-5 text-xl font-bold text-white shadow-xl transition hover:bg-emerald-400"
          >
            {sessionStatus === "paused" ? (
              <Play size={22} />
            ) : sessionStatus === "complete" ? (
              <RotateCcw size={22} />
            ) : (
              <Play size={22} />
            )}
            {sessionStatus === "paused"
              ? "Resume"
              : sessionStatus === "complete"
                ? "New session"
                : "Start exercise"}
          </button>
          <p className="mt-4 text-xs text-white/45">
            Exercise guidance is a prototype and is not medical advice.
          </p>
        </div>
      )}

      {onOpenAnalyzer && !sessionOpen && (
        <button
          type="button"
          onClick={onOpenAnalyzer}
          className="absolute top-4 left-4 z-30 inline-flex items-center gap-2 rounded-full bg-black/45 px-4 py-2 text-sm font-semibold text-white/90 backdrop-blur transition hover:text-[var(--acid)]"
        >
          <Activity size={16} />
          Video Analyzer
        </button>
      )}

      <div className="absolute top-4 right-4 z-30 flex w-[min(300px,calc(100vw-2rem))] flex-col gap-3">
        <div className="flex items-center justify-around rounded-3xl bg-white/85 p-3 shadow-lg backdrop-blur-md">
          <ProgressRing
            progress={(elapsedSeconds % 60) / 60}
            value={timerValue}
            label={elapsedSeconds < 60 ? "seconds" : "time"}
            color="#22c55e"
          />
          <ProgressRing
            progress={reps / TARGET_REPS}
            value={String(reps)}
            label={reps === 1 ? "rep" : "reps"}
            color="#3b82f6"
          />
        </div>

        <div className="relative">
          <button
            type="button"
            aria-haspopup="true"
            aria-expanded={exerciseMenuOpen}
            onClick={() => setExerciseMenuOpen((open) => !open)}
            className="flex w-full items-center gap-3 rounded-2xl bg-white/85 px-4 py-3 text-left text-slate-900 shadow-lg backdrop-blur-md"
          >
            <ExerciseIcon size={22} className="text-blue-600" />
            <span className="flex-1 text-base font-semibold">
              {exercise.name}
            </span>
            <ChevronDown
              size={18}
              className={`transition ${exerciseMenuOpen ? "rotate-180" : ""}`}
            />
          </button>
          {exerciseMenuOpen && (
            <ul className="absolute top-full right-0 left-0 mt-2 overflow-hidden rounded-2xl bg-white/95 p-1 shadow-xl backdrop-blur-md">
              {EXERCISES.map((item) => {
                const ItemIcon = EXERCISE_ICONS[item.id]
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      className={MENU_BUTTON}
                      onClick={() => selectExercise(item.id)}
                    >
                      <ItemIcon size={20} className="text-blue-600" />
                      <span className="flex-1">{item.name}</span>
                      {item.id === selectedExercise && (
                        <Check size={16} className="text-emerald-600" />
                      )}
                    </button>
                  </li>
                )
              })}
            </ul>
          )}
        </div>
      </div>

      {cameraActive && (
        <div
          className="pointer-events-none absolute inset-x-0 bottom-6 z-30 flex justify-center px-24"
          aria-live="polite"
        >
          <div
            className={`flex items-center gap-4 rounded-full bg-gradient-to-b px-8 py-4 text-xl font-bold text-white shadow-xl ${CUE_STYLES[cue.tone]}`}
          >
            <span className="grid size-9 place-items-center rounded-full bg-white/20">
              <CueIcon size={20} />
            </span>
            {cue.text}
          </div>
        </div>
      )}

      <div className="absolute bottom-6 left-6 z-40">
        {settingsOpen && (
          <div className="absolute bottom-[calc(100%+0.75rem)] left-0 w-72 rounded-2xl bg-white/95 p-2 text-slate-800 shadow-xl backdrop-blur-md">
            <button
              type="button"
              className={MENU_BUTTON}
              aria-pressed={pointerEnabled}
              onClick={() => setPointerEnabled((enabled) => !enabled)}
            >
              <MousePointer2 size={20} className="text-blue-600" />
              <span className="flex-1">
                Hand mouse
                <span className="block text-xs font-normal text-slate-500">
                  {pointerStatus}
                </span>
              </span>
              <span
                className={`rounded-full px-2 py-0.5 text-xs font-bold ${pointerEnabled ? "bg-emerald-500 text-white" : "bg-slate-200 text-slate-600"}`}
              >
                {pointerEnabled ? "On" : "Off"}
              </span>
            </button>
            {pointerEnabled && (
              <p className="px-3 pb-2 text-xs leading-5 text-slate-500">
                Point with your index finger. Pinch index and thumb, then
                release to click.
              </p>
            )}
            {sessionStatus === "active" && (
              <button
                type="button"
                className={MENU_BUTTON}
                onClick={pauseSession}
              >
                <Pause size={20} />
                Pause session
              </button>
            )}
            {sessionOpen && (
              <button
                type="button"
                className={MENU_BUTTON}
                onClick={finishSession}
              >
                <CircleStop size={20} />
                Finish session
              </button>
            )}
            {onOpenAnalyzer && (
              <button
                type="button"
                className={MENU_BUTTON}
                onClick={onOpenAnalyzer}
              >
                <Activity size={20} className="text-purple-600" />
                <span className="flex-1">Analyze reference videos</span>
              </button>
            )}
          </div>
        )}
        <button
          type="button"
          className={ROUND_BUTTON}
          aria-label="Settings"
          aria-expanded={settingsOpen}
          onClick={() => setSettingsOpen((open) => !open)}
        >
          <Settings size={24} />
        </button>
      </div>

      <button
        type="button"
        className={`${ROUND_BUTTON} absolute right-6 bottom-6 z-40`}
        aria-label={
          soundOn ? "Turn voice coaching off" : "Turn voice coaching on"
        }
        aria-pressed={soundOn}
        onClick={() => setSoundOn((on) => !on)}
      >
        {soundOn ? <Volume2 size={24} /> : <VolumeX size={24} />}
      </button>
    </main>
  )
}
