import type { Results } from "@mediapipe/holistic"

type PoseLandmarks = NonNullable<Results["poseLandmarks"]>
type Point = { x: number; y: number }

export type ExerciseId = "squat" | "arm-raise" | "side-bend"
export type CueTone = "good" | "warn" | "info"
export type Cue = { text: string; tone: CueTone }

export type ExerciseDefinition = {
  id: ExerciseId
  name: string
  instructions: string
  /** Metric value at the resting position. */
  rest: number
  /** Metric value that counts as a full repetition. */
  target: number
  measure: (landmarks: PoseLandmarks, aspect: number) => number | null
  messages: {
    notVisible: string
    ready: string
    reachMore: string
    returnBack: string
    repDone: string
  }
}

export type ExerciseState = {
  reps: number
  cue: Cue
  /** 0 = resting, 1 = target reached. */
  progress: number
}

const MIN_VISIBILITY = 0.5
const START_MOVING = 0.25
const REACH_HINT = 0.55
const REACHED_TARGET = 0.95
const BACK_AT_REST = 0.12
const SMOOTHING = 0.4

const RAD_TO_DEG = 180 / Math.PI

function getPoint(
  landmarks: PoseLandmarks,
  index: number,
  aspect: number
): Point | null {
  const landmark = landmarks[index]
  if (!landmark || (landmark.visibility ?? 1) < MIN_VISIBILITY) {
    return null
  }
  // Scale x by the frame aspect so angles/lengths are not skewed by the
  // non-square normalized coordinate space.
  return { x: landmark.x * aspect, y: landmark.y }
}

function midpoint(a: Point, b: Point): Point {
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }
}

function average(values: number[]) {
  return values.length
    ? values.reduce((sum, value) => sum + value, 0) / values.length
    : null
}

/**
 * Vertical drop of the knees below the hips, relative to torso length.
 * Standing is high; squatting shrinks it. Using vertical drop (not a knee
 * angle) keeps it meaningful from a front-facing webcam, where the knee
 * angle barely changes in 2D.
 */
function measureSquat(landmarks: PoseLandmarks, aspect: number) {
  const leftShoulder = getPoint(landmarks, 11, aspect)
  const rightShoulder = getPoint(landmarks, 12, aspect)
  const leftHip = getPoint(landmarks, 23, aspect)
  const rightHip = getPoint(landmarks, 24, aspect)
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) {
    return null
  }

  const shoulders = midpoint(leftShoulder, rightShoulder)
  const hips = midpoint(leftHip, rightHip)
  const torsoLength = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y)
  if (torsoLength < 0.01) {
    return null
  }

  const drops: number[] = []
  for (const [hip, kneeIndex] of [
    [leftHip, 25],
    [rightHip, 26],
  ] as const) {
    const knee = getPoint(landmarks, kneeIndex, aspect)
    if (knee) {
      drops.push((knee.y - hip.y) / torsoLength)
    }
  }
  return average(drops)
}

/** Angle between each arm and straight down: 0 hanging, 90 level, 180 overhead. */
function measureArmRaise(landmarks: PoseLandmarks, aspect: number) {
  const angles: number[] = []
  for (const [shoulderIndex, wristIndex] of [
    [11, 15],
    [12, 16],
  ] as const) {
    const shoulder = getPoint(landmarks, shoulderIndex, aspect)
    const wrist = getPoint(landmarks, wristIndex, aspect)
    if (shoulder && wrist) {
      angles.push(
        Math.atan2(Math.abs(wrist.x - shoulder.x), wrist.y - shoulder.y) *
          RAD_TO_DEG
      )
    }
  }
  return average(angles)
}

/** Sideways tilt of the torso from vertical, in degrees. */
function measureSideBend(landmarks: PoseLandmarks, aspect: number) {
  const leftShoulder = getPoint(landmarks, 11, aspect)
  const rightShoulder = getPoint(landmarks, 12, aspect)
  const leftHip = getPoint(landmarks, 23, aspect)
  const rightHip = getPoint(landmarks, 24, aspect)
  if (!leftShoulder || !rightShoulder || !leftHip || !rightHip) {
    return null
  }

  const shoulders = midpoint(leftShoulder, rightShoulder)
  const hips = midpoint(leftHip, rightHip)
  return (
    Math.abs(Math.atan2(shoulders.x - hips.x, hips.y - shoulders.y)) *
    RAD_TO_DEG
  )
}

// Thresholds are heuristic starting points for a prototype; tune per patient.
export const EXERCISES: readonly ExerciseDefinition[] = [
  {
    id: "squat",
    name: "Squat",
    instructions: "Lower your hips as if sitting back, then stand tall again.",
    rest: 0.8,
    target: 0.45,
    measure: measureSquat,
    messages: {
      notVisible: "Step back so your whole body is in view",
      ready: "Ready when you are",
      reachMore: "A bit lower",
      returnBack: "Good — now stand up",
      repDone: "Nice squat!",
    },
  },
  {
    id: "arm-raise",
    name: "Arm raise",
    instructions: "Raise both arms out to the side and overhead, then lower.",
    rest: 25,
    target: 140,
    measure: measureArmRaise,
    messages: {
      notVisible: "Step back so your arms are in view",
      ready: "Ready when you are",
      reachMore: "A bit higher",
      returnBack: "Good — lower slowly",
      repDone: "Nice raise!",
    },
  },
  {
    id: "side-bend",
    name: "Side bend",
    instructions: "Lean gently to one side, then return upright.",
    rest: 3,
    target: 15,
    measure: measureSideBend,
    messages: {
      notVisible: "Step back so your torso is in view",
      ready: "Ready when you are",
      reachMore: "A bit further",
      returnBack: "Good — return to centre",
      repDone: "Nice bend!",
    },
  },
]

export const EXERCISE_BY_ID = Object.fromEntries(
  EXERCISES.map((exercise) => [exercise.id, exercise])
) as Record<ExerciseId, ExerciseDefinition>

export type ExerciseEngine = {
  update: (
    landmarks: PoseLandmarks | undefined,
    aspect: number
  ) => ExerciseState
}

/**
 * Counts repetitions with a small rest -> moving -> rest state machine and
 * hysteresis, so jitter around a threshold cannot double-count a rep. A rep
 * only counts if the target was reached before returning to rest.
 */
export function createExerciseEngine(
  definition: ExerciseDefinition
): ExerciseEngine {
  const { messages } = definition
  let smoothed: number | null = null
  let moving = false
  let reachedTarget = false
  let reps = 0
  let progress = 0
  let cue: Cue = { text: messages.ready, tone: "info" }

  return {
    update(landmarks, aspect) {
      const value = landmarks ? definition.measure(landmarks, aspect) : null
      if (value === null) {
        smoothed = null
        return {
          reps,
          progress,
          cue: { text: messages.notVisible, tone: "info" },
        }
      }

      smoothed =
        smoothed === null ? value : smoothed + (value - smoothed) * SMOOTHING
      progress = Math.min(
        1,
        Math.max(
          0,
          (smoothed - definition.rest) / (definition.target - definition.rest)
        )
      )

      if (!moving && progress >= START_MOVING) {
        moving = true
        reachedTarget = false
      }

      if (moving) {
        if (progress >= REACHED_TARGET) {
          reachedTarget = true
        }

        if (progress <= BACK_AT_REST) {
          if (reachedTarget) {
            reps += 1
            cue = { text: messages.repDone, tone: "good" }
          } else {
            cue = { text: messages.reachMore, tone: "warn" }
          }
          moving = false
          reachedTarget = false
        } else if (reachedTarget) {
          cue = { text: messages.returnBack, tone: "good" }
        } else if (progress >= REACH_HINT) {
          cue = { text: messages.reachMore, tone: "warn" }
        } else {
          cue = { text: "Keep going", tone: "info" }
        }
      }

      return { reps, progress, cue }
    },
  }
}
