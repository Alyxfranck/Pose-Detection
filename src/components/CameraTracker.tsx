import type {
  Holistic as HolisticInstance,
  HolisticConfig,
  Results,
} from "@mediapipe/holistic"
import { useEffect, useRef, type RefObject } from "react"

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
            reject(
              new Error("MediaPipe Holistic loaded without its constructor.")
            )
            return
          }
          resolve(holisticConstructor)
        }
        script.onerror = () => {
          script.remove()
          reject(
            new Error("Could not download the MediaPipe Holistic runtime.")
          )
        }
        document.head.append(script)
      }
    ).catch((error: unknown) => {
      holisticScriptPromise = undefined
      throw error
    })
  }

  return holisticScriptPromise
}

function locateHolisticFile(file: string) {
  return `${HOLISTIC_ASSET_BASE}/${file}`
}

function getCameraErrorMessage(error: unknown) {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Camera access was blocked. Allow camera permission and try again."
    }
    if (
      error.name === "NotFoundError" ||
      error.name === "OverconstrainedError"
    ) {
      return "No compatible camera was found on this device."
    }
    if (error.name === "NotReadableError") {
      return "The camera is already in use by another application."
    }
  }
  return error instanceof Error
    ? error.message
    : "The camera could not be started."
}

type CameraTrackerProps = {
  videoRef: RefObject<HTMLVideoElement | null>
  resultsRef: RefObject<Results | null>
  onError: (message: string) => void
  videoClassName?: string
}

/**
 * Owns the webcam stream and the MediaPipe Holistic model. Writes each
 * frame's landmarks into `resultsRef` (a plain ref, not React state) so the
 * 3D avatar's render loop can read the latest results without triggering a
 * React re-render on every camera frame.
 */
export function CameraTracker({
  videoRef,
  resultsRef,
  onError,
  videoClassName = "pointer-events-none absolute bottom-4 left-4 h-36 w-52 -scale-x-100 rounded-xl border border-white/15 object-cover shadow-lg",
}: CameraTrackerProps) {
  const onErrorRef = useRef(onError)
  useEffect(() => {
    onErrorRef.current = onError
  }, [onError])

  useEffect(() => {
    // React 18 StrictMode mounts effects twice in development. `cancelled`
    // is checked after every await so a fast mount->unmount->mount cycle
    // can't leave two overlapping camera streams or Holistic instances
    // running; the returned cleanup always tears down whatever this effect
    // instance actually started.
    let cancelled = false
    let stream: MediaStream | null = null
    let holistic: HolisticInstance | null = null
    let rafId: number | null = null
    let frameInFlight = false

    async function start() {
      const video = videoRef.current
      if (!video) {
        return
      }

      if (!navigator.mediaDevices?.getUserMedia) {
        throw new Error(
          "Camera access requires localhost or a secure HTTPS origin."
        )
      }

      const Holistic = await loadHolisticScript()
      if (cancelled) {
        return
      }

      stream = await navigator.mediaDevices.getUserMedia({
        audio: false,
        video: {
          facingMode: "user",
          width: { ideal: 1280 },
          height: { ideal: 720 },
        },
      })
      if (cancelled) {
        stream.getTracks().forEach((track) => track.stop())
        return
      }

      video.srcObject = stream
      await video.play()
      if (cancelled) {
        return
      }

      holistic = new Holistic({ locateFile: locateHolisticFile })
      holistic.setOptions({
        modelComplexity: 1,
        smoothLandmarks: true,
        refineFaceLandmarks: true,
        minDetectionConfidence: 0.6,
        minTrackingConfidence: 0.6,
      })
      holistic.onResults((results) => {
        resultsRef.current = results
        frameInFlight = false
      })
      if (cancelled) {
        return
      }

      const detectFrame = () => {
        if (cancelled) {
          return
        }
        rafId = requestAnimationFrame(detectFrame)
        if (
          frameInFlight ||
          video.readyState < HTMLMediaElement.HAVE_CURRENT_DATA
        ) {
          return
        }
        frameInFlight = true
        holistic?.send({ image: video }).catch(() => {
          frameInFlight = false
        })
      }
      detectFrame()
    }

    start().catch((error: unknown) => {
      if (!cancelled) {
        onErrorRef.current(getCameraErrorMessage(error))
      }
    })

    return () => {
      cancelled = true
      if (rafId !== null) {
        cancelAnimationFrame(rafId)
      }
      stream?.getTracks().forEach((track) => track.stop())
      holistic?.close()
      resultsRef.current = null
    }
  }, [videoRef, resultsRef])

  return (
    <video
      ref={videoRef}
      className={videoClassName}
      autoPlay
      muted
      playsInline
    />
  )
}
