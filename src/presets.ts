import type { EasingFunctions } from "@opentui/core"
import type { MotionBoxRenderable, MotionBoxTarget } from "./renderable.js"
import type { TweenTransition } from "./types.js"

export type SlideDirection = "up" | "down" | "left" | "right"

export interface EntranceOptions {
  /** Tween duration in milliseconds. */
  duration?: number
  /** Delay before the entrance starts, in milliseconds. */
  delay?: number
  ease?: EasingFunctions
}

export interface SlideInOptions extends EntranceOptions {
  /** Starting offset in terminal cells. Defaults to 2. */
  distance?: number
}

export interface MotionBoxPreset {
  initial: MotionBoxTarget
  animate: MotionBoxTarget
  transition: TweenTransition<MotionBoxRenderable>
}

export interface StaggerOptions {
  /** Delay between adjacent items, in milliseconds. Defaults to 60. */
  each?: number
  /** Delay before the first item at the origin, in milliseconds. */
  start?: number
  /** Point from which delays radiate. `last` and `center` require `total`. */
  from?: "first" | "last" | "center" | number
  /** Number of items in the list. */
  total?: number
}

/** A spreadable opacity entrance for `MotionBoxRenderable` or `<motion>`. */
export function fadeIn(options: EntranceOptions = {}): MotionBoxPreset {
  return {
    initial: { opacity: 0 },
    animate: { opacity: 1 },
    transition: entranceTransition(options, 240),
  }
}

/**
 * A spreadable cell-based slide entrance for `MotionBoxRenderable` or `<motion>`.
 * The direction describes travel: `up` starts below and moves upward into place.
 */
export function slideIn(direction: SlideDirection = "up", options: SlideInOptions = {}): MotionBoxPreset {
  const distance = normalizeNonNegative("Slide distance", options.distance ?? 2)
  const initial: MotionBoxTarget = { opacity: 0 }
  const destination: MotionBoxTarget = { opacity: 1 }

  switch (direction) {
    case "up":
      initial.translateY = distance
      destination.translateY = 0
      break
    case "down":
      initial.translateY = -distance
      destination.translateY = 0
      break
    case "left":
      initial.translateX = distance
      destination.translateX = 0
      break
    case "right":
      initial.translateX = -distance
      destination.translateX = 0
      break
    default:
      throw new TypeError(`Unknown slide direction \"${String(direction)}\"`)
  }

  return {
    initial,
    animate: destination,
    transition: entranceTransition(options, 320),
  }
}

/** Compute a list item's delay without creating timers or owning renderables. */
export function stagger(index: number, options: StaggerOptions = {}): number {
  normalizeIndex("Stagger index", index)
  const each = normalizeNonNegative("Stagger each", options.each ?? 60)
  const start = normalizeNonNegative("Stagger start", options.start ?? 0)
  const from = options.from ?? "first"
  const total = options.total

  if (total !== undefined) {
    normalizeIndex("Stagger total", total)
    if (total === 0) throw new RangeError("Stagger total must be greater than 0")
    if (index >= total) throw new RangeError("Stagger index must be less than total")
  }

  let origin: number
  if (typeof from === "number") {
    normalizeIndex("Stagger origin", from)
    if (total !== undefined && from >= total) {
      throw new RangeError("Stagger origin must be less than total")
    }
    origin = from
  } else {
    switch (from) {
      case "first":
        origin = 0
        break
      case "last":
        if (total === undefined) throw new RangeError('Stagger from "last" requires total')
        origin = total - 1
        break
      case "center":
        if (total === undefined) throw new RangeError('Stagger from "center" requires total')
        origin = (total - 1) / 2
        break
      default:
        throw new TypeError(`Unknown stagger origin \"${String(from)}\"`)
    }
  }

  const delay = start + Math.abs(index - origin) * each
  if (!Number.isFinite(delay)) throw new RangeError("Computed stagger delay must be finite")
  return delay
}

function entranceTransition(options: EntranceOptions, defaultDuration: number): TweenTransition<MotionBoxRenderable> {
  return {
    duration: normalizeNonNegative("Entrance duration", options.duration ?? defaultDuration),
    delay: normalizeNonNegative("Entrance delay", options.delay ?? 0),
    ease: options.ease ?? "outQuad",
  }
}

function normalizeNonNegative(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number greater than or equal to 0`)
  }
  return value
}

function normalizeIndex(name: string, value: number): void {
  if (!Number.isSafeInteger(value) || value < 0) {
    throw new RangeError(`${name} must be a non-negative safe integer`)
  }
}
