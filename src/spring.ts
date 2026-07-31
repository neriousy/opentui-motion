import type { SpringTransition } from "./types.js"

export interface SpringConfig {
  stiffness: number
  damping: number
  mass: number
  restDelta: number
  restSpeed: number
  maxDuration: number
}

export interface SpringSample {
  position: number
  velocity: number
}

const CRITICAL_EPSILON = 1e-7
const DURATION_SAMPLE_RATE = 240
const MAX_SPRING_DURATION = 60_000

export function normalizeSpring<T extends object>(transition: SpringTransition<T>): SpringConfig {
  const config: SpringConfig = {
    stiffness: transition.stiffness ?? 170,
    damping: transition.damping ?? 26,
    mass: transition.mass ?? 1,
    restDelta: transition.restDelta ?? 0.005,
    restSpeed: transition.restSpeed ?? 0.01,
    maxDuration: transition.maxDuration ?? 10_000,
  }

  assertPositive("stiffness", config.stiffness)
  assertNonNegative("damping", config.damping)
  assertPositive("mass", config.mass)
  assertNonNegative("restDelta", config.restDelta)
  assertNonNegative("restSpeed", config.restSpeed)
  assertPositive("maxDuration", config.maxDuration)
  if (config.maxDuration > MAX_SPRING_DURATION) {
    throw new RangeError(`Spring maxDuration cannot exceed ${MAX_SPRING_DURATION} milliseconds`)
  }

  const naturalFrequency = Math.sqrt(config.stiffness / config.mass)
  const dampingRatio = config.damping / (2 * Math.sqrt(config.stiffness * config.mass))
  if (!Number.isFinite(naturalFrequency) || !Number.isFinite(dampingRatio)) {
    throw new RangeError("Spring parameters must produce a finite natural frequency and damping ratio")
  }

  return config
}

function assertPositive(name: string, value: number): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`Spring ${name} must be a finite number greater than 0`)
  }
}

function assertNonNegative(name: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`Spring ${name} must be a finite number greater than or equal to 0`)
  }
}

/** Evaluates a unit damped oscillator from absolute time, making it frame-rate independent. */
export function sampleSpring(timeSeconds: number, config: SpringConfig): SpringSample {
  const time = Math.max(0, timeSeconds)
  const angularFrequency = Math.sqrt(config.stiffness / config.mass)
  const dampingRatio = config.damping / (2 * Math.sqrt(config.stiffness * config.mass))
  const initialDisplacement = -1
  const initialVelocity = 0

  if (dampingRatio < 1 - CRITICAL_EPSILON) {
    const dampedFrequency = angularFrequency * Math.sqrt(1 - dampingRatio * dampingRatio)
    const decay = Math.exp(-dampingRatio * angularFrequency * time)
    const sineCoefficient = (initialVelocity + dampingRatio * angularFrequency * initialDisplacement) / dampedFrequency
    const cosine = Math.cos(dampedFrequency * time)
    const sine = Math.sin(dampedFrequency * time)
    const displacement = decay * (initialDisplacement * cosine + sineCoefficient * sine)
    const velocity =
      decay *
      (-(dampingRatio * angularFrequency) * (initialDisplacement * cosine + sineCoefficient * sine) +
        -initialDisplacement * dampedFrequency * sine +
        sineCoefficient * dampedFrequency * cosine)

    return { position: 1 + displacement, velocity }
  }

  if (Math.abs(dampingRatio - 1) <= CRITICAL_EPSILON) {
    const coefficient = initialVelocity + angularFrequency * initialDisplacement
    const decay = Math.exp(-angularFrequency * time)
    const displacement = decay * (initialDisplacement + coefficient * time)
    const velocity = decay * (coefficient - angularFrequency * (initialDisplacement + coefficient * time))

    return { position: 1 + displacement, velocity }
  }

  const frequencyRoot = angularFrequency * Math.sqrt(dampingRatio * dampingRatio - 1)
  const firstRoot = -dampingRatio * angularFrequency + frequencyRoot
  const secondRoot = -dampingRatio * angularFrequency - frequencyRoot
  const firstCoefficient = (initialVelocity - secondRoot * initialDisplacement) / (firstRoot - secondRoot)
  const secondCoefficient = initialDisplacement - firstCoefficient
  const firstTerm = firstCoefficient * Math.exp(firstRoot * time)
  const secondTerm = secondCoefficient * Math.exp(secondRoot * time)

  return {
    position: 1 + firstTerm + secondTerm,
    velocity: firstRoot * firstTerm + secondRoot * secondTerm,
  }
}

/** Finds the final sampled point outside the rest thresholds, bounded by maxDuration. */
export function resolveSpringDuration(config: SpringConfig): number {
  const stepMilliseconds = 1_000 / DURATION_SAMPLE_RATE
  let lastMovingTime = 0

  for (let time = 0; time <= config.maxDuration; time += stepMilliseconds) {
    const sample = sampleSpring(time / 1_000, config)
    const isMoving = Math.abs(1 - sample.position) > config.restDelta || Math.abs(sample.velocity) > config.restSpeed

    if (isMoving) {
      lastMovingTime = time
    }
  }

  return Math.min(config.maxDuration, Math.max(stepMilliseconds, lastMovingTime + stepMilliseconds))
}
