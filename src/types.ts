import type { ColorInput, EasingFunctions } from "@opentui/core"

export type MotionValue = number | ColorInput
export type MotionKeyframe = MotionValue | null
export type MotionState = Record<string, MotionValue>

type IfTypeEqual<Left, Right, Then = Left, Else = never> =
  (<Value>() => Value extends Left ? 1 : 2) extends <Value>() => Value extends Right ? 1 : 2 ? Then : Else

type WritableKeys<T extends object> = {
  [Key in keyof T]-?: IfTypeEqual<{ [Property in Key]: T[Key] }, { -readonly [Property in Key]: T[Key] }, Key>
}[keyof T]

export type MotionPropertyKey<T extends object> = Extract<
  {
    [Key in WritableKeys<T>]-?: NonNullable<T[Key]> extends MotionValue ? Key : never
  }[WritableKeys<T>],
  string
>

/** A scalar destination state, used by interaction layers such as hover and press. */
export type MotionTarget<T extends object> = Partial<Record<MotionPropertyKey<T>, MotionValue>>

export type MotionDefinition<T extends object> = Partial<
  Record<MotionPropertyKey<T>, MotionValue | readonly MotionKeyframe[]>
>

export interface MotionUpdate {
  /** Eased or spring progress. Spring and overshooting eases may leave the 0..1 range. */
  progress: number
  /** Active animation time in milliseconds, excluding delay. */
  currentTime: number
  /** Active time advanced by this update in milliseconds. */
  deltaTime: number
}

export interface TransitionBase<T extends object> {
  /** Delay before playback, in milliseconds. */
  delay?: number
  autoplay?: boolean
  onStart?: (target: T) => void
  onUpdate?: (target: T, update: MotionUpdate) => void
  onComplete?: (target: T) => void
}

export interface TweenTransition<T extends object> extends TransitionBase<T> {
  type?: "tween"
  /** Tween duration in milliseconds. Defaults to 300. */
  duration?: number
  ease?: EasingFunctions
  /** Normalized offsets for array keyframes. Must begin at 0 and end at 1. */
  times?: readonly number[]
}

export interface SpringTransition<T extends object> extends TransitionBase<T> {
  type: "spring"
  stiffness?: number
  damping?: number
  mass?: number
  restDelta?: number
  restSpeed?: number
  /** Upper bound for spring work, in milliseconds. Defaults to 10 seconds. */
  maxDuration?: number
}

export type MotionTransition<T extends object> = TweenTransition<T> | SpringTransition<T>

export type MotionStatus =
  | "running"
  | "paused"
  | "finished"
  | "cancelled"
  | "stopped"
  | "replaced"
  | "destroyed"
  | "error"

export interface MotionResult {
  status: Exclude<MotionStatus, "running" | "paused">
  error?: unknown
}

export interface MotionPlaybackControls {
  readonly state: MotionStatus
  /** Always resolves, including cancellation and replacement. */
  readonly finished: Promise<MotionResult>

  play(): void
  pause(): void
  finish(): void
  stop(): void
  cancel(): void
}
