import { afterEach, beforeEach, describe, expect, spyOn, test } from "bun:test"
import { engine, type CliRenderer } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { MotionSpinnerRenderable } from "../src/index.js"

let renderer: CliRenderer
let renderOnce: () => Promise<void>

beforeEach(async () => {
  ;({ renderer, renderOnce } = await createTestRenderer({ width: 30, height: 5 }))
})

afterEach(() => {
  renderer.destroy()
  engine.clear()
})

describe("MotionSpinnerRenderable", () => {
  test("advances built-in frames on the OpenTUI animation engine", async () => {
    const spinner = new MotionSpinnerRenderable(renderer, { frames: "line", interval: 100, label: "Loading" })
    renderer.root.add(spinner)

    expect(spinner.plainText).toBe("- Loading")
    await renderOnce()
    engine.update(100)
    expect(spinner.plainText).toBe("\\ Loading")
    engine.update(200)
    expect(spinner.plainText).toBe("/ Loading")
    engine.update(100)
    expect(spinner.plainText).toBe("- Loading")
  })

  test("pauses and restarts through the playing property", async () => {
    const spinner = new MotionSpinnerRenderable(renderer, {
      frames: ["a", "b", "c"],
      interval: 50,
      playing: false,
    })
    renderer.root.add(spinner)
    await renderOnce()

    engine.update(100)
    expect(spinner.plainText).toBe("a")

    spinner.playing = true
    await renderOnce()
    engine.update(50)
    expect(spinner.plainText).toBe("b")

    spinner.playing = false
    engine.update(100)
    expect(spinner.plainText).toBe("b")

    spinner.playing = true
    await renderOnce()
    engine.update(50)
    expect(spinner.plainText).toBe("c")
  })

  test("unregisters on removal and resumes safely after reattachment", async () => {
    const spinner = new MotionSpinnerRenderable(renderer, { frames: ["0", "1", "2"], interval: 40 })
    renderer.root.add(spinner)
    await renderOnce()
    engine.update(40)
    expect(spinner.plainText).toBe("1")

    renderer.root.remove(spinner)
    engine.update(400)
    expect(spinner.plainText).toBe("1")

    renderer.root.add(spinner)
    await renderOnce()
    engine.update(40)
    expect(spinner.plainText).toBe("2")
  })

  test("unregisters permanently when destroyed", async () => {
    const unregister = spyOn(engine, "unregister")
    const spinner = new MotionSpinnerRenderable(renderer, { frames: ["0", "1", "2"], interval: 40 })
    renderer.root.add(spinner)
    await renderOnce()
    engine.update(40)
    expect(spinner.plainText).toBe("1")

    spinner.destroy()
    expect(unregister).toHaveBeenCalledTimes(1)
    expect(() => engine.update(400)).not.toThrow()
    unregister.mockRestore()
  })

  test("updates custom frames and labels without leaving an old timeline active", async () => {
    const spinner = new MotionSpinnerRenderable(renderer, { frames: ["x", "y"], interval: 50, label: "Old" })
    renderer.root.add(spinner)
    await renderOnce()

    spinner.frames = ["A", "B", "C"]
    spinner.label = "New"
    await renderOnce()
    expect(spinner.plainText).toBe("A New")
    engine.update(50)
    expect(spinner.plainText).toBe("B New")
  })

  test("restores defaults when framework adapters remove optional props", () => {
    const spinner = new MotionSpinnerRenderable(renderer, {
      frames: ["a", "b"],
      interval: 120,
      label: "Loading",
      playing: false,
    })

    spinner.frames = undefined
    spinner.interval = null
    spinner.label = undefined
    spinner.playing = null

    expect(spinner.frames).toEqual(["⠋", "⠙", "⠹", "⠸", "⠼", "⠴", "⠦", "⠧", "⠇", "⠏"])
    expect(spinner.interval).toBe(80)
    expect(spinner.label).toBe("")
    expect(spinner.playing).toBe(true)
    expect(spinner.plainText).toBe("⠋")
  })

  test("does not keep the renderer live for a single static frame", async () => {
    const register = spyOn(engine, "register")
    const unregister = spyOn(engine, "unregister")
    const spinner = new MotionSpinnerRenderable(renderer, { frames: ["x"], interval: 50 })
    renderer.root.add(spinner)

    await renderOnce()
    engine.update(500)

    expect(spinner.plainText).toBe("x")
    expect(register).not.toHaveBeenCalled()

    spinner.frames = ["a", "b"]
    await renderOnce()
    expect(register).toHaveBeenCalledTimes(1)
    engine.update(50)
    expect(spinner.plainText).toBe("b")

    spinner.frames = ["still"]
    await renderOnce()
    engine.update(500)

    expect(spinner.plainText).toBe("still")
    expect(unregister).toHaveBeenCalledTimes(1)
    expect(register).toHaveBeenCalledTimes(1)
    register.mockRestore()
    unregister.mockRestore()
  })

  test("validates options atomically", () => {
    expect(() => new MotionSpinnerRenderable(renderer, { frames: [] })).toThrow("frame")
    expect(() => new MotionSpinnerRenderable(renderer, { frames: Array(257).fill("x") })).toThrow("at most")
    expect(() => new MotionSpinnerRenderable(renderer, { interval: 0 })).toThrow("interval")
    expect(() => new MotionSpinnerRenderable(renderer, { interval: Number.MAX_VALUE })).toThrow("cycle duration")
    expect(() => new MotionSpinnerRenderable(renderer, { frames: ["ok", ""] })).toThrow("frame")

    const spinner = new MotionSpinnerRenderable(renderer, { interval: 100 })
    expect(() => {
      spinner.interval = Number.NaN
    }).toThrow("interval")
    expect(spinner.interval).toBe(100)
  })

  test("types inherited event handlers with the spinner instance", () => {
    const spinner = new MotionSpinnerRenderable(renderer, {
      onMouseDown() {
        this.playing = false
        this.label = "Paused"
        // @ts-expect-error Event handlers do not receive arbitrary properties.
        this.notASpinnerProperty = true
      },
    })

    expect(spinner.playing).toBe(true)
  })
})
