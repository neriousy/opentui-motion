import { RGBA, parseColor } from "@opentui/core"
import type { MotionDefinition, MotionState, MotionTransition, MotionValue } from "./types.js"

interface TrackBase {
  key: string
  original: unknown
  times: readonly number[]
  hasExplicitStart: boolean
}

interface NumberTrack extends TrackBase {
  kind: "number"
  keyframes: readonly number[]
}

interface ColorTrack extends TrackBase {
  kind: "color"
  keyframes: readonly RGBA[]
}

export type MotionTrack = NumberTrack | ColorTrack

const MAX_MOTION_PROPERTIES = 256
const MAX_KEYFRAMES_PER_TRACK = 256

export function createTracks<T extends object>(
  target: T,
  definition: MotionDefinition<T>,
  transition: MotionTransition<T> | undefined,
): MotionTrack[] {
  const entries = Object.entries(definition) as [string, MotionValue | readonly (MotionValue | null)[]][]
  if (entries.length === 0) {
    throw new TypeError("Motion definition must include at least one property")
  }
  if (entries.length > MAX_MOTION_PROPERTIES) {
    throw new RangeError(`Motion definitions support at most ${MAX_MOTION_PROPERTIES} properties`)
  }

  const tracks = entries.map(([key, definitionValue]) => createTrack(target, key, definitionValue, transition))

  if (transition?.type === "spring") {
    for (const track of tracks) {
      if (track.keyframes.length !== 2) {
        throw new TypeError(`Spring property \"${track.key}\" must have exactly two keyframes`)
      }
    }
  }

  return tracks
}

function createTrack<T extends object>(
  target: T,
  key: string,
  definitionValue: MotionValue | readonly (MotionValue | null)[],
  transition: MotionTransition<T> | undefined,
): MotionTrack {
  const original = (target as Record<string, unknown>)[key]
  const isKeyframeArray = Array.isArray(definitionValue)
  let rawKeyframes: unknown[]

  if (isKeyframeArray) {
    if (definitionValue.length < 2) {
      throw new TypeError(`Motion property \"${key}\" must have at least two keyframes`)
    }
    if (definitionValue.length > MAX_KEYFRAMES_PER_TRACK) {
      throw new RangeError(`Motion property \"${key}\" supports at most ${MAX_KEYFRAMES_PER_TRACK} keyframes`)
    }

    rawKeyframes = Array.from(definitionValue)
    for (let index = 0; index < rawKeyframes.length; index++) {
      if (rawKeyframes[index] !== null) continue
      if (index !== 0) {
        throw new TypeError(`null is only valid as the first keyframe for motion property \"${key}\"`)
      }
      rawKeyframes[index] = original
    }
  } else {
    rawKeyframes = [original, definitionValue]
  }

  const times = normalizeTimes(
    rawKeyframes.length,
    isKeyframeArray && transition?.type !== "spring" ? transition?.times : undefined,
  )
  const numericCount = rawKeyframes.filter((value) => typeof value === "number").length

  if (numericCount > 0 && numericCount !== rawKeyframes.length) {
    throw new TypeError(`Motion property \"${key}\" cannot mix numeric and color keyframes`)
  }

  if (numericCount === rawKeyframes.length) {
    const keyframes = rawKeyframes as number[]
    for (const value of keyframes) {
      if (!Number.isFinite(value)) {
        throw new TypeError(`Motion property \"${key}\" requires finite numeric keyframes`)
      }
    }

    return {
      kind: "number",
      key,
      original,
      keyframes,
      times,
      hasExplicitStart: isKeyframeArray && definitionValue[0] !== null,
    }
  }

  const keyframes = rawKeyframes.map((value) => normalizeColor(value, key))
  return {
    kind: "color",
    key,
    original,
    keyframes,
    times,
    hasExplicitStart: isKeyframeArray && definitionValue[0] !== null,
  }
}

function normalizeTimes(length: number, customTimes: readonly number[] | undefined): readonly number[] {
  if (!customTimes) {
    return Array.from({ length }, (_, index) => index / (length - 1))
  }

  if (customTimes.length !== length) {
    throw new TypeError(`Transition times must contain exactly ${length} entries for every keyframe track`)
  }

  const times = Array.from(customTimes)
  if (times[0] !== 0 || times[times.length - 1] !== 1) {
    throw new TypeError("Transition times must begin at 0 and end at 1")
  }

  for (let index = 0; index < times.length; index++) {
    const value = times[index]
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new TypeError("Transition times must be finite normalized values between 0 and 1")
    }
    if (index > 0 && value <= times[index - 1]) {
      throw new TypeError("Transition times must be strictly increasing")
    }
  }

  return times
}

function normalizeColor(value: unknown, key: string): RGBA {
  if (typeof value !== "string" && !(value instanceof RGBA)) {
    throw new TypeError(`Motion property \"${key}\" must contain only numbers or OpenTUI colors`)
  }

  try {
    return RGBA.clone(parseColor(value))
  } catch (error) {
    throw new TypeError(`Motion property \"${key}\" contains an invalid color`, { cause: error })
  }
}

export function sampleTrack(track: MotionTrack, progress: number): number | RGBA {
  if (track.kind === "color") {
    return sampleColorTrack(track, Math.max(0, Math.min(1, progress)))
  }

  const { index, localProgress } = resolveSegment(track.times, progress)
  const from = track.keyframes[index]
  const to = track.keyframes[index + 1]
  return from + (to - from) * localProgress
}

function sampleColorTrack(track: ColorTrack, progress: number): RGBA {
  const exactIndex = track.times.indexOf(progress)
  if (exactIndex !== -1) {
    return RGBA.clone(track.keyframes[exactIndex])
  }

  const { index, localProgress } = resolveSegment(track.times, progress)
  const from = track.keyframes[index].toInts()
  const to = track.keyframes[index + 1].toInts()

  return RGBA.fromInts(
    mixChannel(from[0], to[0], localProgress),
    mixChannel(from[1], to[1], localProgress),
    mixChannel(from[2], to[2], localProgress),
    mixChannel(from[3], to[3], localProgress),
  )
}

function mixChannel(from: number, to: number, progress: number): number {
  return Math.round(from + (to - from) * progress)
}

function resolveSegment(times: readonly number[], progress: number): { index: number; localProgress: number } {
  if (progress <= times[0]) {
    return {
      index: 0,
      localProgress: (progress - times[0]) / (times[1] - times[0]),
    }
  }

  const lastIndex = times.length - 1
  if (progress >= times[lastIndex]) {
    return {
      index: lastIndex - 1,
      localProgress: (progress - times[lastIndex - 1]) / (times[lastIndex] - times[lastIndex - 1]),
    }
  }

  for (let index = 0; index < lastIndex; index++) {
    if (progress <= times[index + 1]) {
      return {
        index,
        localProgress: (progress - times[index]) / (times[index + 1] - times[index]),
      }
    }
  }

  return { index: lastIndex - 1, localProgress: 1 }
}

export function writeTrack(target: object, track: MotionTrack, progress: number): void {
  ;(target as Record<string, unknown>)[track.key] = sampleTrack(track, progress)
}

export function writeTrackInitial(target: object, track: MotionTrack): void {
  if (track.hasExplicitStart) {
    writeTrack(target, track, 0)
  }
}

export function writeTrackFinal(target: object, track: MotionTrack): void {
  writeTrack(target, track, 1)
}

export function restoreTrack(target: object, track: MotionTrack): void {
  ;(target as Record<string, unknown>)[track.key] =
    track.original instanceof RGBA ? RGBA.clone(track.original) : track.original
}

export function applyMotionValues(target: object, values: MotionState): void {
  const normalized = Object.entries(values).map(([key, value]) => {
    if (typeof value === "number") {
      if (!Number.isFinite(value)) {
        throw new TypeError(`Motion value \"${key}\" must be finite`)
      }
      return [key, value] as const
    }

    return [key, normalizeColor(value, key)] as const
  })

  for (const [key, value] of normalized) {
    ;(target as Record<string, unknown>)[key] = value
  }
}
