import { extend } from "@opentui/react"
import { MotionBoxRenderable } from "./renderable.js"
import { MotionSpinnerRenderable } from "./spinner.js"

declare module "@opentui/react" {
  interface OpenTUIComponents {
    motion: typeof MotionBoxRenderable
    motionSpinner: typeof MotionSpinnerRenderable
  }
}

export function registerMotion(): void {
  extend({ motion: MotionBoxRenderable, motionSpinner: MotionSpinnerRenderable })
}

export * from "./index.js"
