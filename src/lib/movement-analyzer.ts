import type { Results } from "@mediapipe/holistic"

export type Point3D = { x: number; y: number; z: number }

export type FrameAnalysis = {
  time: number
  frameIndex: number
  metrics: {
    leftElbowAngle: number | null
    rightElbowAngle: number | null
    leftKneeAngle: number | null
    rightKneeAngle: number | null
    leftHipAngle: number | null
    rightHipAngle: number | null
    leftArmRaiseAngle: number | null
    rightArmRaiseAngle: number | null
    squatDrop: number | null
    torsoAngle: number | null
  }
  landmarks: Point3D[]
}

export type BaselineMovementSummary = {
  videoName: string
  duration: number
  totalFrames: number
  detectedExercise: string
  primaryMetric: keyof FrameAnalysis["metrics"]
  primaryMetricLabel: string
  unit: string
  restValue: number
  targetValue: number
  rangeOfMotion: number
  peakFrameTime: number
  frames: FrameAnalysis[]
}

const RAD_TO_DEG = 180 / Math.PI

export function calculateJointAngle(
  a: Point3D,
  vertex: Point3D,
  c: Point3D
): number {
  const v1 = { x: a.x - vertex.x, y: a.y - vertex.y, z: a.z - vertex.z || 0 }
  const v2 = { x: c.x - vertex.x, y: c.y - vertex.y, z: c.z - vertex.z || 0 }

  const dot = v1.x * v2.x + v1.y * v2.y + v1.z * v2.z
  const mag1 = Math.hypot(v1.x, v1.y, v1.z)
  const mag2 = Math.hypot(v2.x, v2.y, v2.z)

  if (mag1 < 0.0001 || mag2 < 0.0001) {
    return 180
  }

  const cosTheta = Math.max(-1, Math.min(1, dot / (mag1 * mag2)))
  return Math.round(Math.acos(cosTheta) * RAD_TO_DEG * 10) / 10
}

export function analyzePoseLandmarks(
  landmarks: NonNullable<Results["poseLandmarks"]>,
  time: number,
  frameIndex: number,
  aspect: number = 16 / 9
): FrameAnalysis {
  // MediaPipe Landmark Indices:
  // 11: left_shoulder, 12: right_shoulder
  // 13: left_elbow,    14: right_elbow
  // 15: left_wrist,    16: right_wrist
  // 23: left_hip,      24: right_hip
  // 25: left_knee,     26: right_knee
  // 27: left_ankle,    28: right_ankle

  const pts: Point3D[] = landmarks.map((l) => ({
    x: l.x * aspect,
    y: l.y,
    z: l.z,
  }))

  const leftShoulder = pts[11]
  const rightShoulder = pts[12]
  const leftElbow = pts[13]
  const rightElbow = pts[14]
  const leftWrist = pts[15]
  const rightWrist = pts[16]
  const leftHip = pts[23]
  const rightHip = pts[24]
  const leftKnee = pts[25]
  const rightKnee = pts[26]
  const leftAnkle = pts[27]
  const rightAnkle = pts[28]

  // Elbow angles
  const leftElbowAngle =
    leftShoulder && leftElbow && leftWrist
      ? calculateJointAngle(leftShoulder, leftElbow, leftWrist)
      : null
  const rightElbowAngle =
    rightShoulder && rightElbow && rightWrist
      ? calculateJointAngle(rightShoulder, rightElbow, rightWrist)
      : null

  // Knee angles
  const leftKneeAngle =
    leftHip && leftKnee && leftAnkle
      ? calculateJointAngle(leftHip, leftKnee, leftAnkle)
      : null
  const rightKneeAngle =
    rightHip && rightKnee && rightAnkle
      ? calculateJointAngle(rightHip, rightKnee, rightAnkle)
      : null

  // Hip angles (shoulder-hip-knee)
  const leftHipAngle =
    leftShoulder && leftHip && leftKnee
      ? calculateJointAngle(leftShoulder, leftHip, leftKnee)
      : null
  const rightHipAngle =
    rightShoulder && rightHip && rightKnee
      ? calculateJointAngle(rightShoulder, rightHip, rightKnee)
      : null

  // Arm raise angles (angle from straight down vector)
  const leftArmRaiseAngle =
    leftShoulder && leftWrist
      ? Math.round(
          Math.atan2(
            Math.abs(leftWrist.x - leftShoulder.x),
            leftWrist.y - leftShoulder.y
          ) *
            RAD_TO_DEG *
            10
        ) / 10
      : null

  const rightArmRaiseAngle =
    rightShoulder && rightWrist
      ? Math.round(
          Math.atan2(
            Math.abs(rightWrist.x - rightShoulder.x),
            rightWrist.y - rightShoulder.y
          ) *
            RAD_TO_DEG *
            10
        ) / 10
      : null

  // Squat drop (vertical drop of knee relative to torso length)
  let squatDrop: number | null = null
  if (leftShoulder && rightShoulder && leftHip && rightHip) {
    const shoulderMid = {
      x: (leftShoulder.x + rightShoulder.x) / 2,
      y: (leftShoulder.y + rightShoulder.y) / 2,
    }
    const hipMid = {
      x: (leftHip.x + rightHip.x) / 2,
      y: (leftHip.y + rightHip.y) / 2,
    }
    const torsoLength = Math.hypot(
      shoulderMid.x - hipMid.x,
      shoulderMid.y - hipMid.y
    )
    if (torsoLength > 0.01 && leftKnee && rightKnee) {
      const avgKneeY = (leftKnee.y + rightKnee.y) / 2
      squatDrop = Math.round(((avgKneeY - hipMid.y) / torsoLength) * 100) / 100
    }
  }

  // Torso tilt from vertical
  let torsoAngle: number | null = null
  if (leftShoulder && rightShoulder && leftHip && rightHip) {
    const shoulderMid = {
      x: (leftShoulder.x + rightShoulder.x) / 2,
      y: (leftShoulder.y + rightShoulder.y) / 2,
    }
    const hipMid = {
      x: (leftHip.x + rightHip.x) / 2,
      y: (leftHip.y + rightHip.y) / 2,
    }
    torsoAngle =
      Math.round(
        Math.abs(
          Math.atan2(shoulderMid.x - hipMid.x, hipMid.y - shoulderMid.y)
        ) *
          RAD_TO_DEG *
          10
      ) / 10
  }

  return {
    time: Math.round(time * 100) / 100,
    frameIndex,
    metrics: {
      leftElbowAngle,
      rightElbowAngle,
      leftKneeAngle,
      rightKneeAngle,
      leftHipAngle,
      rightHipAngle,
      leftArmRaiseAngle,
      rightArmRaiseAngle,
      squatDrop,
      torsoAngle,
    },
    landmarks: landmarks.map((l) => ({
      x: Math.round(l.x * 1000) / 1000,
      y: Math.round(l.y * 1000) / 1000,
      z: Math.round((l.z || 0) * 1000) / 1000,
    })),
  }
}

export function synthesizeBaseline(
  frames: FrameAnalysis[],
  videoName: string,
  duration: number
): BaselineMovementSummary {
  if (!frames.length) {
    return {
      videoName,
      duration,
      totalFrames: 0,
      detectedExercise: "Unknown",
      primaryMetric: "leftElbowAngle",
      primaryMetricLabel: "Elbow Angle",
      unit: "deg",
      restValue: 180,
      targetValue: 90,
      rangeOfMotion: 90,
      peakFrameTime: 0,
      frames: [],
    }
  }

  // Auto-detect which metric has the highest delta (range of motion)
  const metricKeys: (keyof FrameAnalysis["metrics"])[] = [
    "leftElbowAngle",
    "rightElbowAngle",
    "leftKneeAngle",
    "rightKneeAngle",
    "leftArmRaiseAngle",
    "rightArmRaiseAngle",
    "squatDrop",
    "torsoAngle",
  ]

  let bestKey: keyof FrameAnalysis["metrics"] = "leftElbowAngle"
  let maxDelta = -1
  let bestMin = 0
  let bestMax = 0
  let bestPeakTime = 0

  for (const key of metricKeys) {
    const valid = frames
      .map((f) => ({ time: f.time, val: f.metrics[key] }))
      .filter((p): p is { time: number; val: number } => p.val !== null)

    if (valid.length < 5) continue

    const vals = valid.map((p) => p.val)
    const minVal = Math.min(...vals)
    const maxVal = Math.max(...vals)
    const delta = maxVal - minVal

    // Scale squat drop for fair comparison with angles
    const normalizedScore = key === "squatDrop" ? delta * 120 : delta

    if (normalizedScore > maxDelta) {
      maxDelta = normalizedScore
      bestKey = key
      bestMin = minVal
      bestMax = maxVal

      // Find time of the extreme inflection
      const peakItem = valid.find(
        (p) =>
          p.val === (key.includes("Angle") && minVal < 100 ? minVal : maxVal)
      )
      bestPeakTime = peakItem ? peakItem.time : duration / 2
    }
  }

  // Determine detected exercise name and labels
  let detectedExercise = "Custom Movement"
  let primaryLabel = "Joint Angle"
  let unit = "°"

  if (bestKey === "leftElbowAngle" || bestKey === "rightElbowAngle") {
    detectedExercise = "Pushup / Arm Flexion"
    primaryLabel = "Elbow Flexion"
  } else if (bestKey === "leftKneeAngle" || bestKey === "rightKneeAngle") {
    detectedExercise = "Squat / Lunge"
    primaryLabel = "Knee Flexion"
  } else if (bestKey === "squatDrop") {
    detectedExercise = "Squat"
    primaryLabel = "Torso Drop Ratio"
    unit = "ratio"
  } else if (
    bestKey === "leftArmRaiseAngle" ||
    bestKey === "rightArmRaiseAngle"
  ) {
    detectedExercise = "Arm Raise"
    primaryLabel = "Arm Elevation"
  } else if (bestKey === "torsoAngle") {
    detectedExercise = "Side Bend / Lateral Tilt"
    primaryLabel = "Lateral Tilt"
  }

  // First 10% average is usually the rest position
  const initialFrames = frames.slice(
    0,
    Math.max(3, Math.floor(frames.length * 0.15))
  )
  const initialVals = initialFrames
    .map((f) => f.metrics[bestKey])
    .filter((v): v is number => v !== null)
  const restVal =
    initialVals.length > 0
      ? Math.round(
          (initialVals.reduce((a, b) => a + b, 0) / initialVals.length) * 10
        ) / 10
      : bestMax

  // Peak target inflection
  const targetVal =
    Math.abs(bestMin - restVal) > Math.abs(bestMax - restVal)
      ? bestMin
      : bestMax

  return {
    videoName,
    duration: Math.round(duration * 100) / 100,
    totalFrames: frames.length,
    detectedExercise,
    primaryMetric: bestKey,
    primaryMetricLabel: primaryLabel,
    unit,
    restValue: restVal,
    targetValue: targetVal,
    rangeOfMotion: Math.round(Math.abs(targetVal - restVal) * 10) / 10,
    peakFrameTime: bestPeakTime,
    frames,
  }
}
