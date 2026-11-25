import type { Results } from "@mediapipe/holistic"
import { useEffect, useRef, type RefObject } from "react"

type HandPointerControlProps = {
  resultsRef: RefObject<Results | null>
  videoRef: RefObject<HTMLVideoElement | null>
}

function distance(
  first: { x: number; y: number },
  second: { x: number; y: number }
) {
  return Math.hypot(first.x - second.x, first.y - second.y)
}

export function HandPointerControl({
  resultsRef,
  videoRef,
}: HandPointerControlProps) {
  const cursorRef = useRef<HTMLDivElement>(null)
  const ringRef = useRef<HTMLSpanElement>(null)

  useEffect(() => {
    let frameId = 0
    let pointerX = window.innerWidth / 2
    let pointerY = window.innerHeight / 2
    let isPinching = false

    const updatePointer = () => {
      const results = resultsRef.current
      const hand =
        results?.rightHandLandmarks?.length === 21
          ? results.rightHandLandmarks
          : results?.leftHandLandmarks?.length === 21
            ? results.leftHandLandmarks
            : undefined
      const indexTip = hand?.[8]
      const thumbTip = hand?.[4]
      const indexBase = hand?.[5]
      const littleBase = hand?.[17]
      const cursor = cursorRef.current
      const ring = ringRef.current
      const video = videoRef.current

      if (
        !indexTip ||
        !thumbTip ||
        !indexBase ||
        !littleBase ||
        !cursor ||
        !video?.videoWidth ||
        !video.videoHeight
      ) {
        if (cursor) cursor.style.opacity = "0"
        isPinching = false
        frameId = requestAnimationFrame(updatePointer)
        return
      }

      const videoRect = video.getBoundingClientRect()
      const frameAspect = video.videoWidth / video.videoHeight
      const viewAspect = videoRect.width / videoRect.height
      const horizontalCropScale = Math.max(1, frameAspect / viewAspect)
      const verticalCropScale = Math.max(1, viewAspect / frameAspect)
      const imageX = 0.5 + (indexTip.x - 0.5) * horizontalCropScale
      const imageY = 0.5 + (indexTip.y - 0.5) * verticalCropScale
      const targetX = videoRect.left + (1 - imageX) * videoRect.width
      const targetY = videoRect.top + imageY * videoRect.height
      pointerX += (targetX - pointerX) * 0.35
      pointerY += (targetY - pointerY) * 0.35

      cursor.style.opacity = "1"
      cursor.style.transform = `translate3d(${pointerX}px, ${pointerY}px, 0) translate(-50%, -50%)`

      const palmWidth = distance(indexBase, littleBase)
      const pinchRatio =
        palmWidth > 0.001 ? distance(indexTip, thumbTip) / palmWidth : 1
      const pinching = pinchRatio < (isPinching ? 0.45 : 0.3)
      ring?.classList.toggle("is-pinching", pinching)

      if (isPinching && !pinching) {
        const element = document.elementFromPoint(pointerX, pointerY)
        const target = element?.closest(
          'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [role="button"]'
        )
        if (target instanceof HTMLElement) {
          target.click()
        }
      }

      isPinching = pinching
      frameId = requestAnimationFrame(updatePointer)
    }

    frameId = requestAnimationFrame(updatePointer)
    return () => cancelAnimationFrame(frameId)
  }, [resultsRef, videoRef])

  return (
    <div
      ref={cursorRef}
      className="hand-pointer-cursor fixed top-0 left-0 z-[100] opacity-0"
      aria-hidden="true"
    >
      <span ref={ringRef} className="hand-pointer-ring" />
      <span className="hand-pointer-center" />
    </div>
  )
}
