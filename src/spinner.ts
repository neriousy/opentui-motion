import {
  TextRenderable,
  Timeline,
  engine,
  type RenderableOptions,
  type RenderContext,
  type TextOptions,
} from "@opentui/core"

const BUILT_IN_FRAMES = {
  dots: ["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"],
  line: ["-", "\\", "|", "/"],
  arc: ["◜", "◠", "◝", "◞", "◡", "◟"],
} as const

const MAX_SPINNER_FRAMES = 256
const DEFAULT_SPINNER_FRAMES = "dots"
const DEFAULT_SPINNER_INTERVAL = 80
const DEFAULT_SPINNER_LABEL = ""
const DEFAULT_SPINNER_PLAYING = true

export type MotionSpinnerFrames = keyof typeof BUILT_IN_FRAMES | readonly string[]

type MotionSpinnerTextOptions = Omit<TextOptions, "content" | keyof RenderableOptions>

export interface MotionSpinnerRenderableOptions
  extends MotionSpinnerTextOptions, RenderableOptions<MotionSpinnerRenderable> {
  /** Built-in frame name or a non-empty sequence of non-empty strings. Defaults to `dots`. */
  frames?: MotionSpinnerFrames
  /** Time per frame in milliseconds. Defaults to 80. */
  interval?: number
  /** Optional text rendered after the animated glyph. */
  label?: string
  /** Whether the indicator advances. Defaults to true. */
  playing?: boolean
}

/** A renderer-native text activity indicator driven by OpenTUI's shared animation engine. */
export class MotionSpinnerRenderable extends TextRenderable {
  private _frames: readonly string[]
  private _interval: number
  private _label: string
  private _playing: boolean
  private frameIndex = 0
  private timeline: Timeline | null = null

  constructor(context: RenderContext, options: MotionSpinnerRenderableOptions = {}) {
    const {
      frames: frameOptions = DEFAULT_SPINNER_FRAMES,
      interval: intervalOption = DEFAULT_SPINNER_INTERVAL,
      label: labelOption = DEFAULT_SPINNER_LABEL,
      playing: playingOption = DEFAULT_SPINNER_PLAYING,
      ...textOptions
    } = options
    const frames = normalizeFrames(frameOptions)
    const interval = normalizeInterval(intervalOption)
    validateCycleDuration(frames, interval)
    const label = normalizeLabel(labelOption)
    const playing = normalizePlaying(playingOption)

    super(context, { ...textOptions, content: formatFrame(frames[0], label) } as unknown as TextOptions)
    this._frames = frames
    this._interval = interval
    this._label = label
    this._playing = playing

    const textLifecyclePass = this.onLifecyclePass
    this.onLifecyclePass = (): void => {
      textLifecyclePass?.()
      this.startTimelineIfNeeded()
    }
  }

  public get frames(): readonly string[] {
    return this._frames
  }

  public set frames(value: MotionSpinnerFrames | null | undefined) {
    const normalized = normalizeFrames(value ?? DEFAULT_SPINNER_FRAMES)
    validateCycleDuration(normalized, this._interval)
    if (stringArraysEqual(this._frames, normalized)) return
    this.stopTimeline()
    this._frames = normalized
    this.frameIndex = 0
    this.refreshContent()
    this.requestRender()
  }

  public get interval(): number {
    return this._interval
  }

  public set interval(value: number | null | undefined) {
    const normalized = normalizeInterval(value ?? DEFAULT_SPINNER_INTERVAL)
    validateCycleDuration(this._frames, normalized)
    if (this._interval === normalized) return
    this.stopTimeline()
    this._interval = normalized
    this.requestRender()
  }

  public get label(): string {
    return this._label
  }

  public set label(value: string | null | undefined) {
    const normalized = normalizeLabel(value ?? DEFAULT_SPINNER_LABEL)
    if (this._label === normalized) return
    this._label = normalized
    this.refreshContent()
  }

  public get playing(): boolean {
    return this._playing
  }

  public set playing(value: boolean | null | undefined) {
    const normalized = normalizePlaying(value ?? DEFAULT_SPINNER_PLAYING)
    if (this._playing === normalized) return
    this._playing = normalized
    if (!normalized) {
      this.stopTimeline()
    } else {
      this.requestRender()
    }
  }

  protected override onRemove(): void {
    this.stopTimeline()
    super.onRemove()
  }

  protected override destroySelf(): void {
    this.stopTimeline()
    super.destroySelf()
  }

  private startTimelineIfNeeded(): void {
    if (this.timeline || !this._playing || this._frames.length < 2 || this.isDestroyed || !this.parent) return

    const startIndex = this.frameIndex
    const frameCount = this._frames.length
    const driver = { phase: 0 }
    const timeline = new Timeline({ duration: this._interval * frameCount, loop: true, autoplay: false })
    timeline.add(
      driver,
      {
        phase: frameCount,
        duration: this._interval * frameCount,
        ease: "linear",
        onUpdate: () => {
          if (this.timeline !== timeline || !this._playing || this.isDestroyed) return
          const nextIndex = (startIndex + Math.floor(driver.phase)) % frameCount
          if (nextIndex === this.frameIndex) return
          this.frameIndex = nextIndex
          this.refreshContent()
        },
      },
      0,
    )
    this.timeline = timeline
    engine.register(timeline)
    timeline.play()
  }

  private stopTimeline(): void {
    if (!this.timeline) return
    this.timeline.pause()
    engine.unregister(this.timeline)
    this.timeline = null
  }

  private refreshContent(): void {
    this.content = formatFrame(this._frames[this.frameIndex], this._label)
  }
}

function normalizeFrames(value: MotionSpinnerFrames): readonly string[] {
  const candidate = typeof value === "string" ? BUILT_IN_FRAMES[value as keyof typeof BUILT_IN_FRAMES] : value
  if (!candidate) throw new TypeError(`Unknown spinner frame set \"${String(value)}\"`)
  if (!Array.isArray(candidate) || candidate.length === 0) {
    throw new RangeError("Spinner frames must contain at least one frame")
  }
  if (candidate.length > MAX_SPINNER_FRAMES) {
    throw new RangeError(`Spinner frame sets support at most ${MAX_SPINNER_FRAMES} frames`)
  }
  if (candidate.some((frame) => typeof frame !== "string" || frame.length === 0)) {
    throw new TypeError("Every spinner frame must be a non-empty string")
  }
  return Object.freeze([...candidate])
}

function normalizeInterval(value: number): number {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError("Spinner interval must be a finite number greater than 0")
  }
  return value
}

function validateCycleDuration(frames: readonly string[], interval: number): void {
  if (!Number.isFinite(frames.length * interval)) {
    throw new RangeError("Spinner cycle duration must be finite")
  }
}

function normalizeLabel(value: string): string {
  if (typeof value !== "string") throw new TypeError("Spinner label must be a string")
  return value
}

function normalizePlaying(value: boolean): boolean {
  if (typeof value !== "boolean") throw new TypeError("Spinner playing must be a boolean")
  return value
}

function formatFrame(frame: string, label: string): string {
  return label ? `${frame} ${label}` : frame
}

function stringArraysEqual(left: readonly string[], right: readonly string[]): boolean {
  return left.length === right.length && left.every((value, index) => value === right[index])
}
