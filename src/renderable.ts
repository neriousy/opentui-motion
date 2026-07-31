import {
  BoxRenderable,
  MouseButton,
  RGBA,
  type BoxOptions,
  type ColorInput,
  type MouseEvent,
  type OptimizedBuffer,
  type RenderContext,
} from "@opentui/core"
import { animate as animateTarget } from "./animate.js"
import { applyMotionValues } from "./tracks.js"
import type {
  MotionPlaybackControls,
  MotionPropertyKey,
  MotionState,
  MotionTransition,
  MotionUpdate,
  MotionValue,
  SpringTransition,
  TweenTransition,
} from "./types.js"

type MotionBoxPropertyKey = {
  [Key in MotionPropertyKey<BoxRenderable>]-?: NonNullable<BoxRenderable[Key]> extends number | RGBA ? Key : never
}[MotionPropertyKey<BoxRenderable>]

type MotionBoxPropertyValue<Key extends MotionBoxPropertyKey> =
  NonNullable<BoxRenderable[Key]> extends number ? number : ColorInput

export type MotionBoxTarget = Partial<{
  [Key in MotionBoxPropertyKey]: MotionBoxPropertyValue<Key>
}>

export type MotionBoxDefinition = Partial<{
  [Key in MotionBoxPropertyKey]: MotionBoxPropertyValue<Key> | readonly (MotionBoxPropertyValue<Key> | null)[]
}>

export interface MotionBoxRenderableOptions extends BoxOptions<MotionBoxRenderable> {
  initial?: MotionBoxTarget | false | null
  animate?: MotionBoxDefinition | null
  whileHover?: MotionBoxTarget | null
  whilePress?: MotionBoxTarget | null
  transition?: MotionTransition<MotionBoxRenderable> | null
}

interface InteractionHitRect {
  x: number
  y: number
  width: number
  height: number
}

interface PendingBaseCompletion {
  keys: Set<string>
  baseGeneration: number
  baseControllerFinished: boolean
  interactionFinished: boolean
  forwardInteractionUpdates: boolean
}

interface ForwardingTransitionOptions {
  baseGeneration: number
  interactionGeneration?: number
  forwardBaseCallbacks?: boolean
  pendingBaseCompletion?: PendingBaseCompletion
}

/** A BoxRenderable convenience wrapper that animates itself and its child subtree. */
export class MotionBoxRenderable extends BoxRenderable {
  private _motionInitial: MotionBoxTarget | false | null = null
  private _motionAnimate: MotionBoxDefinition | null = null
  private _motionWhileHover: MotionBoxTarget | null = null
  private _motionWhilePress: MotionBoxTarget | null = null
  private _motionTransition: MotionTransition<MotionBoxRenderable> | null = null
  private _motionControls: MotionPlaybackControls | null = null
  private _interactionControls: MotionPlaybackControls | null = null
  private pendingBaseCompletion: PendingBaseCompletion | null = null
  private interactionRest: MotionState | null = null
  private interactionHitRect: InteractionHitRect | null = null
  private baseGeneration = 0
  private interactionGeneration = 0
  private attachmentGeneration = 0
  private insideOutGeneration = 0
  private processingMouseAttachmentGeneration: number | null = null
  private listeningForRendererBlur = false
  private hovered = false
  private pressed = false
  private baseDirty = true
  private interactionDirty = false
  private initialApplied = false

  private readonly onRendererBlur = (): void => {
    if (this.isDestroyed) return
    this.insideOutGeneration++
    const hadHover = this.hovered && hasTargetProperties(this._motionWhileHover)
    const hadPress = this.pressed && hasTargetProperties(this._motionWhilePress)
    this.hovered = false
    this.pressed = false
    if (hadHover || hadPress || this.interactionRest) {
      this.markInteractionDirty()
    } else {
      this.releaseInteractionHitTarget()
    }
  }

  public override onLifecyclePass: (() => void) | null = (): void => {
    if (this.isDestroyed || (!this.baseDirty && !this.interactionDirty)) return
    const lifecycleAttachmentGeneration = this.attachmentGeneration
    const updateBase = this.baseDirty
    const updateInteraction = this.interactionDirty
    this.baseDirty = false
    this.interactionDirty = false
    let baseCommitted = !updateBase
    let interactionCommitted = !updateInteraction

    try {
      if (!this.initialApplied) {
        if (this._motionInitial) {
          applyMotionValues(this, this._motionInitial as MotionState)
        }
        this.initialApplied = true
      }

      if (updateBase) {
        this.startBaseMotion()
        baseCommitted = true
      }
      if (this.isDestroyed || lifecycleAttachmentGeneration !== this.attachmentGeneration) return
      if (updateInteraction) {
        this.startInteractionMotion()
        interactionCommitted = true
      }
    } catch (error) {
      if (!baseCommitted) this.baseDirty = true
      if (!interactionCommitted) this.interactionDirty = true
      throw error
    }
  }

  constructor(context: RenderContext, options: MotionBoxRenderableOptions = {}) {
    super(context, options as unknown as BoxOptions)
    this._motionInitial = options.initial ?? null
    this._motionAnimate = options.animate ?? null
    this._motionWhileHover = options.whileHover ?? null
    this._motionWhilePress = options.whilePress ?? null
    this._motionTransition = options.transition ?? null
  }

  public get initial(): MotionBoxTarget | false | null {
    return this._motionInitial
  }

  public set initial(value: MotionBoxTarget | false | null | undefined) {
    const normalized = value ?? null
    const changed = !motionObjectEqual(this._motionInitial, normalized)
    this._motionInitial = normalized
    if (changed && !this.initialApplied) {
      this.markBaseDirty()
    }
  }

  public get animate(): MotionBoxDefinition | null {
    return this._motionAnimate
  }

  public set animate(value: MotionBoxDefinition | null | undefined) {
    const normalized = value ?? null
    if (motionObjectEqual(this._motionAnimate, normalized)) {
      this._motionAnimate = normalized
      return
    }

    this._motionAnimate = normalized
    this.markBaseDirty()
    if (this.interactionRest || this.hasActiveInteraction()) {
      this.markInteractionDirty()
    }
  }

  public get whileHover(): MotionBoxTarget | null {
    return this._motionWhileHover
  }

  public set whileHover(value: MotionBoxTarget | null | undefined) {
    const normalized = value ?? null
    if (motionObjectEqual(this._motionWhileHover, normalized)) {
      this._motionWhileHover = normalized
      return
    }

    this._motionWhileHover = normalized
    if (this.hovered) {
      this.captureInteractionState(normalized)
      this.markInteractionDirty()
    }
  }

  public get whilePress(): MotionBoxTarget | null {
    return this._motionWhilePress
  }

  public set whilePress(value: MotionBoxTarget | null | undefined) {
    const normalized = value ?? null
    if (motionObjectEqual(this._motionWhilePress, normalized)) {
      this._motionWhilePress = normalized
      return
    }

    this._motionWhilePress = normalized
    if (this.pressed) {
      this.captureInteractionState(normalized)
      this.markInteractionDirty()
    }
  }

  public get transition(): MotionTransition<MotionBoxRenderable> | null {
    return this._motionTransition
  }

  public set transition(value: MotionTransition<MotionBoxRenderable> | null | undefined) {
    const normalized = value ?? null
    const settingsChanged = !transitionSettingsEqual(this._motionTransition, normalized)
    this._motionTransition = normalized
    if (settingsChanged) {
      this.markBaseDirty()
      if (this.interactionRest || this.hasActiveInteraction()) {
        this.markInteractionDirty()
      }
    }
  }

  public get motionControls(): MotionPlaybackControls | null {
    return this._motionControls
  }

  public get interactionControls(): MotionPlaybackControls | null {
    return this._interactionControls
  }

  public override render(buffer: OptimizedBuffer, deltaTime: number): void {
    super.render(buffer, deltaTime)
    const rect = this.interactionHitRect
    if (rect && !this.isDestroyed) {
      this._ctx.addToHitGrid(rect.x, rect.y, rect.width, rect.height, this.num)
    }
  }

  public override processMouseEvent(event: MouseEvent): void {
    const previousGeneration = this.processingMouseAttachmentGeneration
    this.processingMouseAttachmentGeneration = this.attachmentGeneration
    try {
      super.processMouseEvent(event)
    } finally {
      this.processingMouseAttachmentGeneration = previousGeneration
    }
  }

  protected override onRemove(): void {
    this.attachmentGeneration++
    this.interactionGeneration++
    this.insideOutGeneration++
    this._motionControls?.stop()
    this._motionControls = null
    this._interactionControls?.stop()
    this._interactionControls = null
    this.pendingBaseCompletion = null
    this.hovered = false
    this.pressed = false
    this.releaseInteractionHitTarget(false)
    this.baseDirty = true
    this.interactionDirty = this.interactionRest !== null
    super.onRemove()
  }

  protected override onMouseEvent(event: MouseEvent): void {
    if (this.isDestroyed) return
    const eventAttachmentGeneration = this.processingMouseAttachmentGeneration ?? this.attachmentGeneration
    super.onMouseEvent(event)
    if (this.isDestroyed || eventAttachmentGeneration !== this.attachmentGeneration) return

    switch (event.type) {
      case "over":
        if (!event.defaultPrevented && this.isInsideInteractionArea(event)) {
          this.insideOutGeneration++
          this.setHovered(true)
        }
        break
      case "out":
        if (event.target !== this && this.isInsideInteractionArea(event)) {
          this.scheduleInsideOutCleanup()
        } else {
          this.insideOutGeneration++
          this.setHovered(false)
          this.setPressed(false)
        }
        break
      case "move":
      case "drag":
        if (this.interactionHitRect && !this.isInsideInteractionArea(event)) {
          this.setHovered(false)
          this.setPressed(false)
        }
        break
      case "down":
        if (!event.defaultPrevented && event.button === MouseButton.LEFT && this.isInsideInteractionArea(event)) {
          this.insideOutGeneration++
          this.setHovered(true)
          this.setPressed(true)
        }
        break
      case "up":
      case "drag-end":
        if (event.button === MouseButton.LEFT) {
          this.setPressed(false)
          if (!this.isInsideInteractionArea(event)) this.setHovered(false)
        }
        break
    }
  }

  protected override destroySelf(): void {
    this.attachmentGeneration++
    this.interactionGeneration++
    this.insideOutGeneration++
    this._motionControls?.stop()
    this._motionControls = null
    this._interactionControls?.stop()
    this._interactionControls = null
    this.pendingBaseCompletion = null
    this.interactionRest = null
    this.hovered = false
    this.pressed = false
    this.releaseInteractionHitTarget(false)
    this.onLifecyclePass = null
    super.destroySelf()
  }

  private markBaseDirty(): void {
    this.baseGeneration++
    this.baseDirty = true
    this.requestMotionRender()
  }

  private markInteractionDirty(): void {
    this.interactionGeneration++
    this.interactionDirty = true
    this.requestMotionRender()
  }

  private requestMotionRender(): void {
    if (!this.isDestroyed) {
      this.requestRender()
    }
  }

  private createForwardingTransition({
    baseGeneration,
    interactionGeneration,
    forwardBaseCallbacks = false,
    pendingBaseCompletion,
  }: ForwardingTransitionOptions): MotionTransition<BoxRenderable> {
    const settings = this._motionTransition ?? {}
    const { times: _baseKeyframeTimes, ...interactionSettings } = settings as TweenTransition<MotionBoxRenderable>
    const playbackSettings = interactionGeneration === undefined ? settings : interactionSettings
    const isCurrentBaseGeneration = (): boolean => baseGeneration === this.baseGeneration
    const isCurrentPendingCompletion = (): boolean =>
      !pendingBaseCompletion || this.pendingBaseCompletion === pendingBaseCompletion
    const shouldForwardBaseCallbacks = (): boolean =>
      isCurrentBaseGeneration() &&
      (interactionGeneration === undefined || (forwardBaseCallbacks && isCurrentPendingCompletion()))
    return {
      ...playbackSettings,
      onStart: (target: BoxRenderable) => {
        if (shouldForwardBaseCallbacks()) {
          this._motionTransition?.onStart?.(target as MotionBoxRenderable)
        }
      },
      onUpdate: (target: BoxRenderable, update: MotionUpdate) => {
        if (shouldForwardBaseCallbacks()) {
          this._motionTransition?.onUpdate?.(target as MotionBoxRenderable, update)
        }
      },
      onComplete: (target: BoxRenderable) => {
        if (interactionGeneration !== undefined) {
          this.completeInteractionMotion(interactionGeneration)
          if (
            pendingBaseCompletion &&
            isCurrentBaseGeneration() &&
            isCurrentPendingCompletion() &&
            interactionGeneration === this.interactionGeneration &&
            this.canInteractionRealizePendingBase(pendingBaseCompletion)
          ) {
            pendingBaseCompletion.interactionFinished = true
            this.completePendingBaseMotion(pendingBaseCompletion, target as MotionBoxRenderable)
          }
        } else if (!isCurrentBaseGeneration() || !isCurrentPendingCompletion()) {
          return
        } else if (pendingBaseCompletion) {
          pendingBaseCompletion.baseControllerFinished = true
          this.completePendingBaseMotion(pendingBaseCompletion, target as MotionBoxRenderable)
        } else {
          this._motionTransition?.onComplete?.(target as MotionBoxRenderable)
        }
      },
    } as MotionTransition<BoxRenderable>
  }

  private startBaseMotion(): void {
    const baseGeneration = this.baseGeneration
    const previousControls = this._motionControls
    const previousPendingBaseCompletion = this.pendingBaseCompletion
    const { definition, maskedKeys } = this.resolveBaseDefinition()
    const pendingBaseCompletion =
      maskedKeys.size > 0
        ? {
            keys: maskedKeys,
            baseGeneration,
            baseControllerFinished: definition === null,
            interactionFinished: false,
            forwardInteractionUpdates: definition === null,
          }
        : null
    this.pendingBaseCompletion = pendingBaseCompletion
    if (!definition) {
      previousControls?.stop()
      this._motionControls = null
      return
    }

    const attachmentGeneration = this.attachmentGeneration
    let controls: MotionPlaybackControls
    try {
      controls = animateTarget<BoxRenderable>(
        this,
        definition,
        this.createForwardingTransition({ baseGeneration, pendingBaseCompletion: pendingBaseCompletion ?? undefined }),
      )
    } catch (error) {
      if (this.pendingBaseCompletion === pendingBaseCompletion) {
        this.pendingBaseCompletion = previousPendingBaseCompletion
      }
      throw error
    }
    if (!this.isDestroyed && attachmentGeneration === this.attachmentGeneration) {
      previousControls?.stop()
      this._motionControls = controls
      this.observeBaseSettlement(controls, pendingBaseCompletion)
    } else {
      controls.stop()
    }
  }

  private startInteractionMotion(): void {
    const previousGeneration = this.interactionGeneration
    const generation = previousGeneration + 1
    const attachmentGeneration = this.attachmentGeneration
    const previousControls = this._interactionControls
    const definition = this.resolveInteractionDefinition()
    if (!definition) {
      this.interactionGeneration = generation
      previousControls?.stop()
      this._interactionControls = null
      this.completeInteractionMotion(generation)
      return
    }

    this.interactionGeneration = generation
    const pendingBaseCompletion = this.getPendingBaseCompletionForInteraction()
    const forwardBaseCallbacks = pendingBaseCompletion?.forwardInteractionUpdates ?? false
    let controls: MotionPlaybackControls
    try {
      controls = animateTarget<BoxRenderable>(
        this,
        definition,
        this.createForwardingTransition({
          baseGeneration: pendingBaseCompletion?.baseGeneration ?? this.baseGeneration,
          interactionGeneration: generation,
          forwardBaseCallbacks,
          pendingBaseCompletion: pendingBaseCompletion ?? undefined,
        }),
      )
    } catch (error) {
      this.interactionGeneration = previousGeneration
      throw error
    }
    if (!this.isDestroyed && attachmentGeneration === this.attachmentGeneration) {
      previousControls?.stop()
      this._interactionControls = controls
      if (controls.state === "paused" && this.isRestoringInteraction()) controls.play()
      this.observeInteractionSettlement(controls, generation, pendingBaseCompletion)
    } else {
      controls.stop()
    }
  }

  private resolveBaseDefinition(): { definition: MotionBoxDefinition | null; maskedKeys: Set<string> } {
    if (!this._motionAnimate) return { definition: null, maskedKeys: new Set() }
    const interactionKeys = new Set(Object.keys(this.interactionRest ?? {}))
    const maskedKeys = new Set<string>()
    const definitionEntries = Object.entries(this._motionAnimate).filter(([key]) => {
      if (!interactionKeys.has(key)) return true
      maskedKeys.add(key)
      return false
    })
    return {
      definition: definitionEntries.length > 0 ? (Object.fromEntries(definitionEntries) as MotionBoxDefinition) : null,
      maskedKeys,
    }
  }

  private resolveInteractionDefinition(): MotionBoxDefinition | null {
    const keys = new Set(Object.keys(this.interactionRest ?? {}))
    if (this.hovered && this._motionWhileHover) {
      for (const key of Object.keys(this._motionWhileHover)) keys.add(key)
    }
    if (this.pressed && this._motionWhilePress) {
      for (const key of Object.keys(this._motionWhilePress)) keys.add(key)
    }

    const definition: MotionBoxDefinition = {}
    for (const key of keys) {
      const fallback = this.resolveBaseEndpoint(key) ?? this.interactionRest?.[key]
      if (fallback !== undefined) {
        ;(definition as Record<string, MotionValue>)[key] = fallback
      }
    }

    if (this.hovered && this._motionWhileHover) {
      Object.assign(definition, this._motionWhileHover)
    }
    if (this.pressed && this._motionWhilePress) {
      Object.assign(definition, this._motionWhilePress)
    }

    return Object.keys(definition).length > 0 ? definition : null
  }

  private resolveBaseEndpoint(key: string): MotionValue | undefined {
    const value = (this._motionAnimate as Record<string, MotionValue | readonly (MotionValue | null)[]> | null)?.[key]
    if (value === undefined) return undefined
    if (!Array.isArray(value)) return value as MotionValue

    for (let index = value.length - 1; index >= 0; index--) {
      if (value[index] !== null) return value[index] as MotionValue
    }
    return undefined
  }

  private completeInteractionMotion(generation: number): void {
    if (generation !== this.interactionGeneration || this.isDestroyed) return
    const activeKeys = this.getActiveInteractionKeys()
    if (this.interactionRest) {
      for (const key of Object.keys(this.interactionRest)) {
        if (!activeKeys.has(key)) delete this.interactionRest[key]
      }
      if (Object.keys(this.interactionRest).length === 0) {
        this.interactionRest = null
      }
    }

    if (activeKeys.size === 0 && !this.interactionRest) {
      this.releaseInteractionHitTarget()
    }
  }

  private observeBaseSettlement(
    controls: MotionPlaybackControls,
    pendingBaseCompletion: PendingBaseCompletion | null,
  ): void {
    if (!pendingBaseCompletion) return
    void controls.finished.then((result) => {
      if (result.status !== "finished" && this.pendingBaseCompletion === pendingBaseCompletion) {
        this.pendingBaseCompletion = null
      }
    })
  }

  private observeInteractionSettlement(
    controls: MotionPlaybackControls,
    generation: number,
    pendingBaseCompletion: PendingBaseCompletion | null,
  ): void {
    void controls.finished.then((result) => {
      if (
        result.status === "finished" ||
        generation !== this.interactionGeneration ||
        this.isDestroyed ||
        this.hasActiveInteraction()
      ) {
        return
      }
      if (pendingBaseCompletion && this.pendingBaseCompletion === pendingBaseCompletion) {
        this.pendingBaseCompletion = null
      }
      this.completeInteractionMotion(generation)
    })
  }

  private getActiveInteractionKeys(): Set<string> {
    const keys = new Set<string>()
    if (this.hovered && this._motionWhileHover) {
      for (const key of Object.keys(this._motionWhileHover)) keys.add(key)
    }
    if (this.pressed && this._motionWhilePress) {
      for (const key of Object.keys(this._motionWhilePress)) keys.add(key)
    }
    return keys
  }

  private hasActiveInteraction(): boolean {
    return this.getActiveInteractionKeys().size > 0
  }

  private isRestoringInteraction(): boolean {
    if (!this.interactionRest) return false
    const activeKeys = this.getActiveInteractionKeys()
    return Object.keys(this.interactionRest).some((key) => !activeKeys.has(key))
  }

  private getPendingBaseCompletionForInteraction(): PendingBaseCompletion | null {
    const pendingBaseCompletion = this.pendingBaseCompletion
    if (!pendingBaseCompletion || !this.canInteractionRealizePendingBase(pendingBaseCompletion)) return null
    return pendingBaseCompletion
  }

  private canInteractionRealizePendingBase(pendingBaseCompletion: PendingBaseCompletion): boolean {
    if (
      this.pendingBaseCompletion !== pendingBaseCompletion ||
      pendingBaseCompletion.baseGeneration !== this.baseGeneration
    ) {
      return false
    }
    const activeKeys = this.getActiveInteractionKeys()
    return Array.from(pendingBaseCompletion.keys).every((key) => !activeKeys.has(key))
  }

  private completePendingBaseMotion(pendingBaseCompletion: PendingBaseCompletion, target: MotionBoxRenderable): void {
    if (
      this.pendingBaseCompletion !== pendingBaseCompletion ||
      pendingBaseCompletion.baseGeneration !== this.baseGeneration ||
      !pendingBaseCompletion.baseControllerFinished ||
      !pendingBaseCompletion.interactionFinished ||
      this.isDestroyed
    ) {
      return
    }
    this.pendingBaseCompletion = null
    this._motionTransition?.onComplete?.(target)
  }

  private setHovered(value: boolean): void {
    if (this.hovered === value) return
    const affectsMotion = hasTargetProperties(this._motionWhileHover)
    if (value) this.captureInteractionState(this._motionWhileHover)
    this.hovered = value
    if (affectsMotion) this.markInteractionDirty()
  }

  private setPressed(value: boolean): void {
    if (this.pressed === value) return
    const affectsMotion = hasTargetProperties(this._motionWhilePress)
    if (value) this.captureInteractionState(this._motionWhilePress)
    this.pressed = value
    if (affectsMotion) this.markInteractionDirty()
  }

  private captureInteractionState(definition: MotionBoxTarget | null): void {
    if (!hasTargetProperties(definition)) return
    if (!this.interactionHitRect) {
      this.interactionHitRect = {
        x: this.screenX,
        y: this.screenY,
        width: this.width,
        height: this.height,
      }
      this.attachRendererBlurListener()
    }

    const rest = this.interactionRest ?? {}
    for (const key of Object.keys(definition)) {
      if (Object.hasOwn(rest, key)) continue
      const value = (this as unknown as Record<string, unknown>)[key]
      if (typeof value === "number" || typeof value === "string") {
        rest[key] = value
      } else if (value instanceof RGBA) {
        rest[key] = RGBA.clone(value)
      }
    }
    if (Object.keys(rest).length > 0) this.interactionRest = rest
  }

  private isInsideInteractionArea(event: MouseEvent): boolean {
    const rect = this.interactionHitRect ?? {
      x: this.screenX,
      y: this.screenY,
      width: this.width,
      height: this.height,
    }
    return event.x >= rect.x && event.x < rect.x + rect.width && event.y >= rect.y && event.y < rect.y + rect.height
  }

  private attachRendererBlurListener(): void {
    if (this.listeningForRendererBlur) return
    this._ctx.on("blur", this.onRendererBlur)
    this.listeningForRendererBlur = true
  }

  private scheduleInsideOutCleanup(): void {
    const generation = ++this.insideOutGeneration
    const attachmentGeneration = this.attachmentGeneration
    queueMicrotask(() => {
      if (
        generation !== this.insideOutGeneration ||
        attachmentGeneration !== this.attachmentGeneration ||
        this.isDestroyed
      ) {
        return
      }
      this.setHovered(false)
      this.setPressed(false)
    })
  }

  private releaseInteractionHitTarget(requestRender = true): void {
    const hadHitRect = this.interactionHitRect !== null
    this.interactionHitRect = null
    if (this.listeningForRendererBlur) {
      this._ctx.off("blur", this.onRendererBlur)
      this.listeningForRendererBlur = false
    }
    if (requestRender && hadHitRect && !this.isDestroyed) {
      this.requestRender()
    }
  }
}

export { MotionBoxRenderable as MotionRenderable }
export type MotionRenderableOptions = MotionBoxRenderableOptions

function hasTargetProperties(target: MotionBoxTarget | null): target is MotionBoxTarget {
  return target !== null && Object.keys(target).length > 0
}

function motionObjectEqual(left: unknown, right: unknown): boolean {
  if (Object.is(left, right)) return true
  if (left instanceof RGBA && right instanceof RGBA) {
    return left.meta === right.meta && left.toInts().every((value, index) => value === right.toInts()[index])
  }
  if (Array.isArray(left) && Array.isArray(right)) {
    return left.length === right.length && left.every((value, index) => motionObjectEqual(value, right[index]))
  }
  if (!isPlainObject(left) || !isPlainObject(right)) return false

  const leftKeys = Object.keys(left)
  const rightKeys = Object.keys(right)
  return (
    leftKeys.length === rightKeys.length &&
    leftKeys.every((key) => Object.hasOwn(right, key) && motionObjectEqual(left[key], right[key]))
  )
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value) && !(value instanceof RGBA)
}

function transitionSettingsEqual(
  left: MotionTransition<MotionBoxRenderable> | null,
  right: MotionTransition<MotionBoxRenderable> | null,
): boolean {
  const leftType = left?.type ?? "tween"
  const rightType = right?.type ?? "tween"
  if (leftType !== rightType) return false
  if ((left?.delay ?? 0) !== (right?.delay ?? 0)) return false
  if ((left?.autoplay ?? true) !== (right?.autoplay ?? true)) return false

  if (leftType === "spring" && rightType === "spring") {
    const leftSpring = left as SpringTransition<MotionBoxRenderable> | null
    const rightSpring = right as SpringTransition<MotionBoxRenderable> | null
    return (
      (leftSpring?.stiffness ?? 170) === (rightSpring?.stiffness ?? 170) &&
      (leftSpring?.damping ?? 26) === (rightSpring?.damping ?? 26) &&
      (leftSpring?.mass ?? 1) === (rightSpring?.mass ?? 1) &&
      (leftSpring?.restDelta ?? 0.005) === (rightSpring?.restDelta ?? 0.005) &&
      (leftSpring?.restSpeed ?? 0.01) === (rightSpring?.restSpeed ?? 0.01) &&
      (leftSpring?.maxDuration ?? 10_000) === (rightSpring?.maxDuration ?? 10_000)
    )
  }

  const leftTween = left as TweenTransition<MotionBoxRenderable> | null
  const rightTween = right as TweenTransition<MotionBoxRenderable> | null
  return (
    (leftTween?.duration ?? 300) === (rightTween?.duration ?? 300) &&
    (leftTween?.ease ?? "outQuad") === (rightTween?.ease ?? "outQuad") &&
    motionObjectEqual(leftTween?.times ?? null, rightTween?.times ?? null)
  )
}
