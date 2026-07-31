import { afterEach, describe, expect, test } from "bun:test"
import { engine } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { createRoot, flushSync, getComponentCatalogue as getReactCatalogue, type Root } from "@opentui/react"
import { jsx } from "@opentui/react/jsx-runtime"
import { getComponentCatalogue as getSolidCatalogue } from "@opentui/solid/components"
import { createRequire } from "node:module"
import { registerMotion as registerReactMotion } from "../src/react.js"
import { MotionBoxRenderable } from "../src/renderable.js"
import { MotionSpinnerRenderable } from "../src/spinner.js"
import { registerMotion as registerSolidMotion } from "../src/solid.js"

const { useState } = createRequire(import.meta.url)("react") as {
  useState<T>(initial: T): [T, (value: T) => void]
}

let rendererSetup: Awaited<ReturnType<typeof createTestRenderer>> | null = null
let reactRoot: Root | null = null

afterEach(() => {
  reactRoot?.unmount()
  rendererSetup?.renderer.destroy()
  engine.clear()
  delete getReactCatalogue().motion
  delete getReactCatalogue().motionSpinner
  delete getSolidCatalogue().motion
  delete getSolidCatalogue().motionSpinner
  reactRoot = null
  rendererSetup = null
})

describe("framework adapters", () => {
  test("registers the React intrinsic explicitly and idempotently", () => {
    expect(getReactCatalogue().motion).toBeUndefined()

    registerReactMotion()
    registerReactMotion()

    expect(getReactCatalogue().motion).toBe(MotionBoxRenderable)
    expect(getReactCatalogue().motionSpinner).toBe(MotionSpinnerRenderable)
  })

  test("registers the Solid intrinsic explicitly and idempotently", () => {
    expect(getSolidCatalogue().motion).toBeUndefined()

    registerSolidMotion()
    registerSolidMotion()

    expect(getSolidCatalogue().motion).toBe(MotionBoxRenderable)
    expect(getSolidCatalogue().motionSpinner).toBe(MotionSpinnerRenderable)
  })

  test("restores spinner defaults when React removes optional props", async () => {
    registerReactMotion()
    rendererSetup = await createTestRenderer({ width: 30, height: 5 })
    reactRoot = createRoot(rendererSetup.renderer)
    let clearProps = (): void => {
      throw new Error("Spinner was not mounted")
    }

    function App() {
      const [configured, setConfigured] = useState(true)
      clearProps = () => setConfigured(false)
      return configured
        ? jsx("motionSpinner", { frames: ["a", "b"], interval: 120, label: "Loading", playing: false })
        : jsx("motionSpinner", {})
    }

    flushSync(() => {
      reactRoot!.render(jsx(App, {}))
    })
    await rendererSetup.renderOnce()

    const spinner = rendererSetup.renderer.root.getChildren()[0] as MotionSpinnerRenderable
    expect(spinner.plainText).toBe("a Loading")

    flushSync(() => {
      clearProps()
    })
    await rendererSetup.renderOnce()

    expect(rendererSetup.renderer.root.getChildren()[0]).toBe(spinner)
    expect(spinner.frames).toHaveLength(10)
    expect(spinner.interval).toBe(80)
    expect(spinner.label).toBe("")
    expect(spinner.playing).toBe(true)
    expect(spinner.plainText).toBe("⠋")
  })
})
