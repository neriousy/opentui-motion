import {
  RenderableEvents,
  Timeline,
  engine,
  isRenderable,
  type EasingFunctions,
  type JSAnimation,
  type Renderable,
} from "@opentui/core"
import { normalizeSpring, resolveSpringDuration, sampleSpring, type SpringConfig } from "./spring.js"
import {
  createTracks,
  restoreTrack,
  writeTrack,
  writeTrackFinal,
  writeTrackInitial,
  type MotionTrack,
} from "./tracks.js"
import type {
  MotionDefinition,
  MotionPlaybackControls,
  MotionResult,
  MotionStatus,
  MotionTransition,
  MotionUpdate,
} from "./types.js"

type TerminalStatus = MotionResult["status"]

interface RuntimeTransitionBase<T extends object> {
  delay: number
  autoplay: boolean
  duration: number
  onStart?: (target: T) => void
  onUpdate?: (target: T, update: MotionUpdate) => void
  onComplete?: (target: T) => void
}

interface RuntimeTweenTransition<T extends object> extends RuntimeTransitionBase<T> {
  type: "tween"
  ease: EasingFunctions
}

interface RuntimeSpringTransition<T extends object> extends RuntimeTransitionBase<T> {
  type: "spring"
  spring: SpringConfig
}

type RuntimeTransition<T extends object> = RuntimeTweenTransition<T> | RuntimeSpringTransition<T>

const EASINGS = new Set<EasingFunctions>([
  "linear",
  "inQuad",
  "outQuad",
  "inOutQuad",
  "inExpo",
  "outExpo",
  "inOutSine",
  "outBounce",
  "outElastic",
  "inBounce",
  "inCirc",
  "outCirc",
  "inOutCirc",
  "inBack",
  "outBack",
  "inOutBack",
])

const owners = new WeakMap<object, Map<string, MotionController<object>>>()

export function animate<T extends object>(
  target: T,
  definition: MotionDefinition<T>,
  transition?: MotionTransition<T>,
): MotionPlaybackControls {
  if (isRenderable(target) && target.isDestroyed) {
    throw new Error("Cannot animate a destroyed OpenTUI renderable")
  }

  const runtimeTransition = normalizeTransition(transition)
  const tracks = createTracks(target, definition, transition)
  const controller = new MotionController(target, tracks, runtimeTransition)
  controller.start()
  return controller
}

function normalizeTransition<T extends object>(transition?: MotionTransition<T>): RuntimeTransition<T> {
  const candidate = transition as MotionTransition<T> | undefined
  const type = candidate?.type ?? "tween"
  if (type !== "tween" && type !== "spring") {
    throw new TypeError(`Unknown motion transition type \"${String(type)}\"`)
  }

  const delay = normalizeNonNegative("Transition delay", candidate?.delay ?? 0)
  const autoplay = candidate?.autoplay ?? true
  if (typeof autoplay !== "boolean") {
    throw new TypeError("Transition autoplay must be a boolean")
  }

  const callbacks = {
    onStart: candidate?.onStart,
    onUpdate: candidate?.onUpdate,
    onComplete: candidate?.onComplete,
  }
  for (const [name, callback] of Object.entries(callbacks)) {
    if (callback !== undefined && typeof callback !== "function") {
      throw new TypeError(`Transition ${name} must be a function`)
    }
  }

  if (type === "spring") {
    const spring = normalizeSpring(candidate as Extract<MotionTransition<T>, { type: "spring" }>)
    return {
      type,
      delay,
      autoplay,
      duration: resolveSpringDuration(spring),
      spring,
      ...callbacks,
    }
  }

  const tween = candidate as Exclude<MotionTransition<T>, { type: "spring" }> | undefined
  const duration = normalizeNonNegative("Tween duration", tween?.duration ?? 300)
  const ease = tween?.ease ?? "outQuad"
  if (!EASINGS.has(ease)) {
    throw new TypeError(`Unknown OpenTUI easing \"${String(ease)}\"`)
  }

  return {
    type,
    delay,
    autoplay,
    duration,
    ease,
    ...callbacks,
  }
}

function normalizeNonNegative(name: string, value: number): number {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${name} must be a finite number greater than or equal to 0`)
  }
  return value
}

class MotionController<T extends object> implements MotionPlaybackControls {
  private target: T | null
  private readonly tracks = new Map<string, MotionTrack>()
  private transition: RuntimeTransition<T> | null
  private timeline: Timeline | null = null
  private readonly driver = { progress: 0 }
  private _state: MotionStatus
  private started = false
  private settled = false
  private lastElapsed = 0
  private resolveFinished!: (result: MotionResult) => void
  private destroyTarget: Renderable | null = null

  public readonly finished: Promise<MotionResult>

  constructor(target: T, tracks: MotionTrack[], transition: RuntimeTransition<T>) {
    this.target = target
    this.transition = transition
    this._state = transition.autoplay ? "running" : "paused"
    for (const track of tracks) {
      this.tracks.set(track.key, track)
    }
    this.finished = new Promise((resolve) => {
      this.resolveFinished = resolve
    })
  }

  public get state(): MotionStatus {
    return this._state
  }

  public start(): void {
    const target = this.getTarget()
    const transition = this.getTransition()
    this.acquireProperties(target)

    try {
      for (const track of this.tracks.values()) {
        writeTrackInitial(target, track)
      }
    } catch (error) {
      this.fail(error)
      throw error
    }

    this.attachDestroyListener(target)

    if (transition.duration === 0 && transition.delay === 0) {
      this.finish()
      return
    }

    const timeline = new Timeline({
      duration: transition.delay + transition.duration,
      autoplay: false,
      onComplete: () => this.completeNaturally(),
    })
    this.timeline = timeline
    timeline.add(
      this.driver,
      {
        progress: 1,
        duration: transition.duration,
        ease: transition.type === "tween" ? transition.ease : "linear",
        onStart: () => this.startFromTimeline(),
        onUpdate: (animation: JSAnimation) => this.updateFromTimeline(animation),
      },
      transition.delay,
    )

    if (transition.autoplay) {
      engine.register(timeline)
      timeline.play()
    }
  }

  public play(): void {
    if (this._state !== "paused" || !this.timeline) return
    engine.register(this.timeline)
    this.timeline.play()
    this._state = "running"
  }

  public pause(): void {
    if (this._state !== "running" || !this.timeline) return
    this.timeline.pause()
    engine.unregister(this.timeline)
    this._state = "paused"
  }

  public finish(): void {
    if (!this.isActive()) return
    const transition = this.getTransition()

    try {
      this.ensureStarted()
      if (!this.isActive()) return
      this.applyFinalValues()
      const deltaTime = Math.max(0, transition.duration - this.lastElapsed)
      this.lastElapsed = transition.duration
      this.invokeUpdate({ progress: 1, currentTime: transition.duration, deltaTime })
    } catch (error) {
      this.fail(error)
      throw error
    }

    this.completeAfterValues()
  }

  public stop(): void {
    this.terminate("stopped")
  }

  public cancel(): void {
    if (!this.isActive()) return
    const target = this.getTarget()

    try {
      for (const track of this.tracks.values()) {
        restoreTrack(target, track)
      }
    } catch (error) {
      this.fail(error)
      throw error
    }

    this.terminate("cancelled")
  }

  public releaseProperty(key: string): void {
    if (!this.isActive()) return
    this.tracks.delete(key)
    if (this.tracks.size === 0) {
      this.terminate("replaced")
    }
  }

  private acquireProperties(target: T): void {
    let targetOwners = owners.get(target)
    if (!targetOwners) {
      targetOwners = new Map()
      owners.set(target, targetOwners)
    }

    for (const track of this.tracks.values()) {
      const previous = targetOwners.get(track.key)
      const self = this as unknown as MotionController<object>
      targetOwners.set(track.key, self)
      if (previous && previous !== self) {
        previous.releaseProperty(track.key)
      }
    }
  }

  private startFromTimeline(): void {
    if (!this.isActive()) return
    try {
      this.ensureStarted()
    } catch (error) {
      this.fail(error)
      throw error
    }
  }

  private ensureStarted(): void {
    if (this.started) return
    this.started = true
    const target = this.getTarget()
    this.getTransition().onStart?.(target)
  }

  private updateFromTimeline(_animation: JSAnimation): void {
    if (!this.isActive()) return
    const transition = this.getTransition()
    const timelineTime = this.timeline?.currentTime ?? transition.delay
    const elapsed = Math.min(transition.duration, Math.max(0, timelineTime - transition.delay))
    const deltaTime = Math.max(0, elapsed - this.lastElapsed)
    this.lastElapsed = elapsed
    const progress =
      transition.type === "spring" ? sampleSpring(elapsed / 1_000, transition.spring).position : this.driver.progress

    try {
      this.applyProgress(progress)
      this.invokeUpdate({ progress, currentTime: elapsed, deltaTime })
    } catch (error) {
      this.fail(error)
      throw error
    }
  }

  private completeNaturally(): void {
    if (!this.isActive()) return

    try {
      this.applyFinalValues()
    } catch (error) {
      this.fail(error)
      throw error
    }

    this.completeAfterValues()
  }

  private completeAfterValues(): void {
    if (!this.isActive()) return
    const target = this.getTarget()
    const onComplete = this.getTransition().onComplete
    this.cleanup()
    this._state = "finished"

    try {
      onComplete?.(target)
    } catch (error) {
      this._state = "error"
      this.settle({ status: "error", error })
      throw error
    }

    this.settle({ status: "finished" })
  }

  private applyProgress(progress: number): void {
    const target = this.getTarget()
    for (const track of Array.from(this.tracks.values())) {
      if (this.tracks.get(track.key) === track) {
        writeTrack(target, track, progress)
      }
    }
  }

  private applyFinalValues(): void {
    const target = this.getTarget()
    for (const track of Array.from(this.tracks.values())) {
      if (this.tracks.get(track.key) === track) {
        writeTrackFinal(target, track)
      }
    }
  }

  private invokeUpdate(update: MotionUpdate): void {
    const target = this.getTarget()
    this.getTransition().onUpdate?.(target, update)
  }

  private attachDestroyListener(target: T): void {
    if (!isRenderable(target)) return
    this.destroyTarget = target
    target.once(RenderableEvents.DESTROYED, this.onTargetDestroyed)
  }

  private readonly onTargetDestroyed = (): void => {
    this.terminate("destroyed")
  }

  private terminate(status: Exclude<TerminalStatus, "finished" | "error">): void {
    if (!this.isActive()) return
    this.cleanup()
    this._state = status
    this.settle({ status })
  }

  private fail(error: unknown): void {
    if (this.settled) return
    this.cleanup()
    this._state = "error"
    this.settle({ status: "error", error })
  }

  private cleanup(): void {
    const timeline = this.timeline
    this.timeline = null
    if (timeline) {
      timeline.pause()
      engine.unregister(timeline)
    }

    if (this.destroyTarget) {
      this.destroyTarget.off(RenderableEvents.DESTROYED, this.onTargetDestroyed)
      this.destroyTarget = null
    }

    const target = this.target
    if (!target) return
    const targetOwners = owners.get(target)
    if (!targetOwners) return

    for (const key of this.tracks.keys()) {
      if (targetOwners.get(key) === (this as unknown as MotionController<object>)) {
        targetOwners.delete(key)
      }
    }
    if (targetOwners.size === 0) {
      owners.delete(target)
    }
  }

  private settle(result: MotionResult): void {
    if (this.settled) return
    this.settled = true
    this.resolveFinished(result)
    this.tracks.clear()
    this.target = null
    this.transition = null
  }

  private isActive(): boolean {
    return this._state === "running" || this._state === "paused"
  }

  private getTarget(): T {
    if (!this.target) {
      throw new Error("Motion playback no longer has a target")
    }
    return this.target
  }

  private getTransition(): RuntimeTransition<T> {
    if (!this.transition) {
      throw new Error("Motion playback has already ended")
    }
    return this.transition
  }
}
