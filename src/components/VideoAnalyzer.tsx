import {
  Activity,
  ArrowLeft,
  Check,
  ChevronDown,
  Download,
  FileVideo,
  Play,
  RotateCcw,
  Sparkles,
  Upload,
} from "lucide-react"
import { useEffect, useRef, useState } from "react"
import type {
  Holistic as HolisticInstance,
  HolisticConfig,
  Results,
} from "@mediapipe/holistic"
import {
  analyzePoseLandmarks,
  synthesizeBaseline,
  type BaselineMovementSummary,
  type FrameAnalysis,
} from "@/lib/movement-analyzer"

const HOLISTIC_VERSION = "0.5.1675471629"
const HOLISTIC_ASSET_BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/holistic@${HOLISTIC_VERSION}`

type HolisticConstructor = new (config?: HolisticConfig) => HolisticInstance

declare global {
  interface Window {
    Holistic?: HolisticConstructor
  }
}

let holisticScriptPromise: Promise<HolisticConstructor> | undefined

function loadHolisticScript(): Promise<HolisticConstructor> {
  if (window.Holistic) {
    return Promise.resolve(window.Holistic)
  }

  if (!holisticScriptPromise) {
    holisticScriptPromise = new Promise<HolisticConstructor>(
      (resolve, reject) => {
        const script = document.createElement("script")
        script.src = `${HOLISTIC_ASSET_BASE}/holistic.js`
        script.async = true
        script.dataset.mediapipeHolistic = HOLISTIC_VERSION
        script.onload = () => {
          const holisticConstructor = window.Holistic
          if (!holisticConstructor) {
            reject(new Error("MediaPipe Holistic loaded without constructor."))
            return
          }
          resolve(holisticConstructor)
        }
        script.onerror = () => {
          script.remove()
          reject(new Error("Failed to load MediaPipe Holistic."))
        }
        document.head.append(script)
      }
    ).catch((err) => {
      holisticScriptPromise = undefined
      throw err
    })
  }

  return holisticScriptPromise
}

const DEFAULT_VIDEOS = [
  { id: "pushup", name: "pushup.mp4 (Pushup)", url: "/pushup.mp4" },
  { id: "dsc", name: "DSC_4613_light.mp4", url: "/DSC_4613_light.mp4" },
  { id: "stu", name: "STU_4638_light.mp4", url: "/STU_4638_light.mp4" },
]

const POSE_CONNECTIONS: [number, number][] = [
  [11, 12], // shoulders
  [11, 13],
  [13, 15], // left arm
  [12, 14],
  [14, 16], // right arm
  [11, 23],
  [12, 24], // torso sides
  [23, 24], // hips
  [23, 25],
  [25, 27], // left leg
  [24, 26],
  [26, 28], // right leg
]

type VideoAnalyzerProps = {
  onBack: () => void
}

export function VideoAnalyzer({ onBack }: VideoAnalyzerProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const holisticRef = useRef<HolisticInstance | null>(null)

  const [selectedVideo, setSelectedVideo] = useState(DEFAULT_VIDEOS[0].url)
  const [videoName, setVideoName] = useState(DEFAULT_VIDEOS[0].name)
  const [videoDuration, setVideoDuration] = useState(0)
  const [currentTime, setCurrentTime] = useState(0)
  const [isAnalyzing, setIsAnalyzing] = useState(false)
  const [progress, setProgress] = useState(0)
  const [summary, setSummary] = useState<BaselineMovementSummary | null>(null)
  const [latestFrame, setLatestFrame] = useState<FrameAnalysis | null>(null)
  const [copied, setCopied] = useState(false)
  const [menuOpen, setMenuOpen] = useState(false)

  // Initialize MediaPipe Holistic instance for video processing
  useEffect(() => {
    let cancelled = false

    async function init() {
      const Holistic = await loadHolisticScript()
      if (cancelled) return

      const holistic = new Holistic({
        locateFile: (file: string) => `${HOLISTIC_ASSET_BASE}/${file}`,
      })

      holistic.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        refineFaceLandmarks: false,
        minDetectionConfidence: 0.5,
        minTrackingConfidence: 0.5,
      })

      holisticRef.current = holistic
    }

    init().catch(console.error)

    return () => {
      cancelled = true
      holisticRef.current?.close()
      holisticRef.current = null
    }
  }, [])

  // Draw 2D landmarks on the video overlay
  function drawSkeleton(results: Results | null) {
    const canvas = canvasRef.current
    const video = videoRef.current
    if (!canvas || !video || !results?.poseLandmarks) return

    canvas.width = video.videoWidth || 640
    canvas.height = video.videoHeight || 360
    const ctx = canvas.getContext("2d")
    if (!ctx) return

    ctx.clearRect(0, 0, canvas.width, canvas.height)
    const landmarks = results.poseLandmarks

    // Draw bones
    ctx.lineWidth = 4
    ctx.strokeStyle = "rgba(196, 255, 81, 0.85)" // acid green
    ctx.lineCap = "round"

    for (const [startIdx, endIdx] of POSE_CONNECTIONS) {
      const a = landmarks[startIdx]
      const b = landmarks[endIdx]
      if (a && b && (a.visibility ?? 1) > 0.4 && (b.visibility ?? 1) > 0.4) {
        ctx.beginPath()
        ctx.moveTo(a.x * canvas.width, a.y * canvas.height)
        ctx.lineTo(b.x * canvas.width, b.y * canvas.height)
        ctx.stroke()
      }
    }

    // Draw landmark joints
    for (const lm of landmarks) {
      if ((lm.visibility ?? 1) > 0.4) {
        ctx.beginPath()
        ctx.arc(lm.x * canvas.width, lm.y * canvas.height, 5, 0, 2 * Math.PI)
        ctx.fillStyle = "#ffffff"
        ctx.fill()
        ctx.strokeStyle = "#22c55e"
        ctx.lineWidth = 2
        ctx.stroke()
      }
    }
  }

  // Run full frame-by-frame analysis across the video
  async function runFullAnalysis() {
    const video = videoRef.current
    const holistic = holisticRef.current
    if (!video || !holistic) return

    setIsAnalyzing(true)
    setProgress(0)
    setSummary(null)

    const recordedFrames: FrameAnalysis[] = []
    const duration = video.duration || 6
    const step = 0.05 // sample every 50ms (~20 FPS analysis)
    const totalSteps = Math.floor(duration / step)

    // Detach live results handler during batch scan
    let currentStep = 0

    const processAtTime = (targetTime: number): Promise<Results | null> => {
      return new Promise((resolve) => {
        let resolved = false

        const handleResults = (res: Results) => {
          if (!resolved) {
            resolved = true
            resolve(res)
          }
        }

        holistic.onResults(handleResults)

        const onSeeked = async () => {
          video.removeEventListener("seeked", onSeeked)
          try {
            await holistic.send({ image: video })
          } catch {
            if (!resolved) {
              resolved = true
              resolve(null)
            }
          }
        }

        video.addEventListener("seeked", onSeeked, { once: true })
        video.currentTime = targetTime
      })
    }

    video.pause()

    for (let t = 0; t <= duration; t += step) {
      const res = await processAtTime(t)
      currentStep++
      setProgress(Math.round((currentStep / totalSteps) * 100))

      if (res?.poseLandmarks) {
        drawSkeleton(res)
        const frame = analyzePoseLandmarks(
          res.poseLandmarks,
          t,
          currentStep,
          video.videoWidth / (video.videoHeight || 1)
        )
        recordedFrames.push(frame)
        setLatestFrame(frame)
      }
    }

    const baseline = synthesizeBaseline(recordedFrames, videoName, duration)
    setSummary(baseline)
    setIsAnalyzing(false)
    video.currentTime = 0
  }

  // Handle single frame scrub on slider
  async function handleScrub(time: number) {
    const video = videoRef.current
    const holistic = holisticRef.current
    if (!video) return

    setCurrentTime(time)
    video.currentTime = time

    if (holistic) {
      holistic.onResults((res) => {
        drawSkeleton(res)
        if (res.poseLandmarks) {
          const frame = analyzePoseLandmarks(
            res.poseLandmarks,
            time,
            0,
            video.videoWidth / (video.videoHeight || 1)
          )
          setLatestFrame(frame)
        }
      })
      await holistic.send({ image: video })
    }
  }

  function downloadJson() {
    if (!summary) return
    const blob = new Blob([JSON.stringify(summary, null, 2)], {
      type: "application/json",
    })
    const url = URL.createObjectURL(blob)
    const a = document.createElement("a")
    a.href = url
    a.download = `baseline-${summary.videoName.replace(/\.[^/.]+$/, "")}.json`
    a.click()
    URL.revokeObjectURL(url)
  }

  function copySummary() {
    if (!summary) return
    const text = JSON.stringify(
      {
        exercise: summary.detectedExercise,
        metric: summary.primaryMetricLabel,
        rest: summary.restValue,
        target: summary.targetValue,
        rangeOfMotion: summary.rangeOfMotion,
        peakTime: `${summary.peakFrameTime}s`,
      },
      null,
      2
    )
    navigator.clipboard.writeText(text)
    setCopied(true)
    setTimeout(() => setCopied(false), 2000)
  }

  function handleCustomVideoUpload(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    if (!file) return
    const url = URL.createObjectURL(file)
    setSelectedVideo(url)
    setVideoName(file.name)
    setSummary(null)
    setLatestFrame(null)
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-y-auto bg-[#090a08] text-[#f1f3ec]">
      {/* Header bar */}
      <header className="flex h-16 shrink-0 items-center justify-between border-b border-white/10 px-6 backdrop-blur-md">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBack}
            className="flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-4 py-1.5 text-sm font-semibold transition hover:bg-white/10 hover:text-[var(--acid)]"
          >
            <ArrowLeft size={16} />
            Back to Workout
          </button>
          <div className="flex items-center gap-2 font-bold text-white">
            <Activity size={20} className="text-[var(--acid)]" />
            <span>Baseline Movement Extractor</span>
          </div>
        </div>

        {/* Video Selector Dropdown */}
        <div className="relative">
          <button
            type="button"
            onClick={() => setMenuOpen((o) => !o)}
            className="flex items-center gap-3 rounded-xl border border-white/15 bg-white/10 px-4 py-2 text-sm font-semibold text-white transition hover:bg-white/15"
          >
            <FileVideo size={16} className="text-blue-400" />
            <span>{videoName}</span>
            <ChevronDown
              size={16}
              className={`transition ${menuOpen ? "rotate-180" : ""}`}
            />
          </button>

          {menuOpen && (
            <div className="absolute top-full right-0 z-50 mt-2 w-72 rounded-2xl border border-white/15 bg-neutral-900/95 p-2 shadow-2xl backdrop-blur-xl">
              <div className="px-3 py-1.5 text-xs font-semibold text-neutral-400">
                Sample Public Videos
              </div>
              {DEFAULT_VIDEOS.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => {
                    setSelectedVideo(v.url)
                    setVideoName(v.name)
                    setSummary(null)
                    setLatestFrame(null)
                    setMenuOpen(false)
                  }}
                  className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-sm font-medium transition hover:bg-white/10 ${
                    selectedVideo === v.url
                      ? "bg-white/10 text-[var(--acid)]"
                      : "text-neutral-200"
                  }`}
                >
                  <span className="truncate">{v.name}</span>
                  {selectedVideo === v.url && <Check size={16} />}
                </button>
              ))}

              <div className="my-2 border-t border-white/10" />

              <label className="flex w-full cursor-pointer items-center gap-2 rounded-xl px-3 py-2 text-sm font-medium text-neutral-300 transition hover:bg-white/10 hover:text-white">
                <Upload size={16} className="text-emerald-400" />
                <span>Upload Custom MP4...</span>
                <input
                  type="file"
                  accept="video/mp4,video/webm"
                  className="hidden"
                  onChange={handleCustomVideoUpload}
                />
              </label>
            </div>
          )}
        </div>
      </header>

      {/* Main Content Workspace */}
      <main className="grid flex-1 grid-cols-1 gap-6 p-6 lg:grid-cols-12">
        {/* Left column: Video player + Tracking overlay canvas */}
        <section className="flex flex-col gap-4 lg:col-span-7">
          <div className="relative aspect-video w-full overflow-hidden rounded-2xl border border-white/15 bg-black shadow-xl">
            <video
              ref={videoRef}
              src={selectedVideo}
              crossOrigin="anonymous"
              playsInline
              muted
              onLoadedMetadata={(e) => {
                setVideoDuration(e.currentTarget.duration)
                setCurrentTime(0)
              }}
              className="h-full w-full object-contain"
            />
            <canvas
              ref={canvasRef}
              className="pointer-events-none absolute inset-0 h-full w-full object-contain"
            />

            {isAnalyzing && (
              <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-black/75 backdrop-blur-sm">
                <Sparkles className="size-8 animate-spin text-[var(--acid)]" />
                <div className="text-lg font-bold text-white">
                  Extracting 3D Pose Landmarks...
                </div>
                <div className="h-2 w-64 overflow-hidden rounded-full bg-white/20">
                  <div
                    className="h-full bg-[var(--acid)] transition-all duration-150"
                    style={{ width: `${progress}%` }}
                  />
                </div>
                <div className="text-xs font-semibold text-neutral-300">
                  {progress}% Complete
                </div>
              </div>
            )}
          </div>

          {/* Controls: Play/Pause, Scrubber, Scan Button */}
          <div className="flex flex-col gap-3 rounded-2xl border border-white/15 bg-white/5 p-4">
            <div className="flex items-center gap-3">
              <span className="w-12 font-mono text-xs font-medium text-neutral-400">
                {currentTime.toFixed(2)}s
              </span>
              <input
                type="range"
                min={0}
                max={videoDuration || 6}
                step={0.02}
                value={currentTime}
                onChange={(e) => handleScrub(parseFloat(e.target.value))}
                className="flex-1 cursor-pointer accent-[var(--acid)]"
              />
              <span className="w-12 text-right font-mono text-xs font-medium text-neutral-400">
                {(videoDuration || 0).toFixed(2)}s
              </span>
            </div>

            <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    const video = videoRef.current
                    if (!video) return
                    if (video.paused) {
                      video.play()
                    } else {
                      video.pause()
                    }
                  }}
                  className="flex items-center gap-2 rounded-xl bg-white/10 px-4 py-2 text-sm font-semibold transition hover:bg-white/15"
                >
                  <Play size={16} />
                  Play/Pause
                </button>
                <button
                  type="button"
                  onClick={() => handleScrub(0)}
                  className="flex items-center gap-1.5 rounded-xl bg-white/10 px-3 py-2 text-sm font-semibold transition hover:bg-white/15"
                >
                  <RotateCcw size={16} />
                  Reset
                </button>
              </div>

              <button
                type="button"
                disabled={isAnalyzing}
                onClick={runFullAnalysis}
                className="flex items-center gap-2 rounded-xl bg-[var(--acid)] px-6 py-2.5 text-sm font-bold text-black shadow-lg transition hover:bg-[#b5f53d] disabled:opacity-50"
              >
                <Sparkles size={18} />
                Extract Baseline Movement
              </button>
            </div>
          </div>
        </section>

        {/* Right column: Extracted Metrics & 3D Modeling Export */}
        <section className="flex flex-col gap-5 lg:col-span-5">
          {summary ? (
            <div className="flex flex-col gap-4">
              {/* Summary Card */}
              <div className="rounded-2xl border border-[var(--acid)]/30 bg-[var(--acid)]/5 p-5 shadow-lg">
                <div className="flex items-center justify-between">
                  <span className="rounded-full bg-[var(--acid)]/20 px-3 py-1 text-xs font-bold tracking-wider text-[var(--acid)] uppercase">
                    Detected Movement
                  </span>
                  <span className="font-mono text-xs text-neutral-400">
                    {summary.totalFrames} frames sampled
                  </span>
                </div>
                <h2 className="mt-2 text-2xl font-bold text-white">
                  {summary.detectedExercise}
                </h2>
                <p className="mt-1 text-xs text-neutral-300">
                  Primary metric tracked:{" "}
                  <strong className="text-white">
                    {summary.primaryMetricLabel}
                  </strong>
                </p>

                {/* Metric grid */}
                <div className="mt-4 grid grid-cols-3 gap-3 text-center">
                  <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                    <div className="text-xs text-neutral-400">Rest / Start</div>
                    <div className="mt-1 text-xl font-bold text-emerald-400 tabular-nums">
                      {summary.restValue}
                      {summary.unit}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                    <div className="text-xs text-neutral-400">
                      Peak Inflection
                    </div>
                    <div className="mt-1 text-xl font-bold text-blue-400 tabular-nums">
                      {summary.targetValue}
                      {summary.unit}
                    </div>
                  </div>
                  <div className="rounded-xl border border-white/10 bg-black/40 p-3">
                    <div className="text-xs text-neutral-400">
                      Range of Motion
                    </div>
                    <div className="mt-1 text-xl font-bold text-[var(--acid)] tabular-nums">
                      {summary.rangeOfMotion}
                      {summary.unit}
                    </div>
                  </div>
                </div>
              </div>

              {/* Time-series motion curve graph */}
              <div className="rounded-2xl border border-white/15 bg-white/5 p-5">
                <div className="flex items-center justify-between">
                  <h3 className="text-sm font-bold text-white">
                    Motion Arc (0s → {summary.duration}s)
                  </h3>
                  <span className="font-mono text-xs text-neutral-400">
                    Peak at {summary.peakFrameTime}s
                  </span>
                </div>

                {/* SVG Curve */}
                <div className="mt-3 h-36 w-full">
                  <svg
                    className="h-full w-full overflow-visible"
                    viewBox="0 0 300 100"
                  >
                    {/* Background gridlines */}
                    <line
                      x1="0"
                      y1="20"
                      x2="300"
                      y2="20"
                      stroke="rgba(255,255,255,0.08)"
                      strokeDasharray="4 4"
                    />
                    <line
                      x1="0"
                      y1="80"
                      x2="300"
                      y2="80"
                      stroke="rgba(255,255,255,0.08)"
                      strokeDasharray="4 4"
                    />

                    {/* Data line */}
                    {(() => {
                      const points = summary.frames
                        .map((f, i) => {
                          const val = f.metrics[summary.primaryMetric]
                          if (val === null) return null
                          const min = Math.min(
                            summary.restValue,
                            summary.targetValue
                          )
                          const max = Math.max(
                            summary.restValue,
                            summary.targetValue
                          )
                          const range = Math.max(1, max - min)
                          const normY = (val - min) / range
                          const x = (i / (summary.frames.length - 1)) * 300
                          const y = 85 - normY * 70
                          return `${x.toFixed(1)},${y.toFixed(1)}`
                        })
                        .filter(Boolean)

                      return (
                        <polyline
                          fill="none"
                          stroke="var(--acid)"
                          strokeWidth="3.5"
                          strokeLinecap="round"
                          strokeLinejoin="round"
                          points={points.join(" ")}
                        />
                      )
                    })()}
                  </svg>
                </div>
                <div className="mt-2 flex justify-between text-[11px] font-medium text-neutral-400">
                  <span>Start (Rest)</span>
                  <span>Peak Rep (Inflection)</span>
                  <span>Finish</span>
                </div>
              </div>

              {/* Export Buttons */}
              <div className="flex gap-3">
                <button
                  type="button"
                  onClick={downloadJson}
                  className="flex flex-1 items-center justify-center gap-2 rounded-xl bg-white/10 px-4 py-3 text-sm font-bold text-white transition hover:bg-white/20"
                >
                  <Download size={16} />
                  Download 3D Landmark JSON
                </button>
                <button
                  type="button"
                  onClick={copySummary}
                  className="flex items-center gap-2 rounded-xl border border-white/15 bg-transparent px-4 py-3 text-sm font-semibold transition hover:bg-white/10"
                >
                  {copied ? (
                    <Check size={16} className="text-emerald-400" />
                  ) : null}
                  {copied ? "Copied!" : "Copy Summary"}
                </button>
              </div>
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-white/20 p-10 text-center">
              <Activity size={36} className="text-neutral-500" />
              <h3 className="text-base font-bold text-white">
                No Baseline Extracted Yet
              </h3>
              <p className="max-w-xs text-xs text-neutral-400">
                Click <strong>"Extract Baseline Movement"</strong> on the left
                to scan this video. The extractor will map every 3D joint
                landmark across the rep cycle.
              </p>
            </div>
          )}

          {/* Current Frame Realtime Joint Inspector */}
          {latestFrame && (
            <div className="rounded-2xl border border-white/15 bg-white/5 p-4">
              <h4 className="text-xs font-bold tracking-wider text-neutral-400 uppercase">
                Live Frame Joint Angles (at {currentTime.toFixed(2)}s)
              </h4>
              <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                <div className="rounded-lg bg-black/40 px-3 py-2">
                  <span className="text-neutral-400">Left Elbow:</span>{" "}
                  <strong className="text-white">
                    {latestFrame.metrics.leftElbowAngle !== null
                      ? `${latestFrame.metrics.leftElbowAngle}°`
                      : "—"}
                  </strong>
                </div>
                <div className="rounded-lg bg-black/40 px-3 py-2">
                  <span className="text-neutral-400">Right Elbow:</span>{" "}
                  <strong className="text-white">
                    {latestFrame.metrics.rightElbowAngle !== null
                      ? `${latestFrame.metrics.rightElbowAngle}°`
                      : "—"}
                  </strong>
                </div>
                <div className="rounded-lg bg-black/40 px-3 py-2">
                  <span className="text-neutral-400">Left Knee:</span>{" "}
                  <strong className="text-white">
                    {latestFrame.metrics.leftKneeAngle !== null
                      ? `${latestFrame.metrics.leftKneeAngle}°`
                      : "—"}
                  </strong>
                </div>
                <div className="rounded-lg bg-black/40 px-3 py-2">
                  <span className="text-neutral-400">Right Knee:</span>{" "}
                  <strong className="text-white">
                    {latestFrame.metrics.rightKneeAngle !== null
                      ? `${latestFrame.metrics.rightKneeAngle}°`
                      : "—"}
                  </strong>
                </div>
                <div className="rounded-lg bg-black/40 px-3 py-2">
                  <span className="text-neutral-400">Left Hip:</span>{" "}
                  <strong className="text-white">
                    {latestFrame.metrics.leftHipAngle !== null
                      ? `${latestFrame.metrics.leftHipAngle}°`
                      : "—"}
                  </strong>
                </div>
                <div className="rounded-lg bg-black/40 px-3 py-2">
                  <span className="text-neutral-400">Squat Drop:</span>{" "}
                  <strong className="text-white">
                    {latestFrame.metrics.squatDrop !== null
                      ? latestFrame.metrics.squatDrop
                      : "—"}
                  </strong>
                </div>
              </div>
            </div>
          )}
        </section>
      </main>
    </div>
  )
}
