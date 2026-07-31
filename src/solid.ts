import { extend } from "@opentui/solid/components"
import type { OpenTUIComponents } from "@opentui/solid"
import { MotionBoxRenderable } from "./renderable.js"
import { MotionSpinnerRenderable } from "./spinner.js"

type ExistingOpenTUIComponents = OpenTUIComponents

declare module "@opentui/solid" {
  interface OpenTUIComponents {
    motion: typeof MotionBoxRenderable
    motionSpinner: typeof MotionSpinnerRenderable
  }
}

export function registerMotion(): void {
  extend({ motion: MotionBoxRenderable, motionSpinner: MotionSpinnerRenderable })
}

export * from "./index.js"
