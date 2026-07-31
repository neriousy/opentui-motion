import { afterEach, describe, expect, test } from "bun:test"
import { BoxRenderable, RGBA, RenderableEvents, engine } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { animate } from "../src/index.js"

afterEach(() => {
  engine.clear()
})

describe("animate", () => {
  test("tweens numeric properties with OpenTUI frame deltas", async () => {
    const target = { x: 0 }
    const controls = animate(target, { x: 10 }, { duration: 1_000, ease: "linear" })

    engine.update(250)
    expect(target.x).toBeCloseTo(2.5)
    expect(controls.state).toBe("running")

    engine.update(750)
    expect(target.x).toBe(10)
    expect(await controls.finished).toEqual({ status: "finished" })
    expect(controls.state).toBe("finished")
  })

  test("honors delay and reports active time rather than delayed time", () => {
    const target = { x: 0 }
    const updates: number[] = []
    const controls = animate(
      target,
      { x: 10 },
      {
        delay: 200,
        duration: 100,
        ease: "linear",
        onUpdate: (_target, update) => updates.push(update.currentTime),
      },
    )

    engine.update(150)
    expect(target.x).toBe(0)
    expect(updates).toEqual([])

    engine.update(100)
    expect(target.x).toBeCloseTo(5)
    expect(updates).toEqual([50])

    controls.finish()
  })

  test("runs zero-duration tweens synchronously and exactly once", async () => {
    const target = { x: 2 }
    const calls: string[] = []
    const controls = animate(
      target,
      { x: 9 },
      {
        duration: 0,
        onStart: () => calls.push("start"),
        onUpdate: () => calls.push("update"),
        onComplete: () => calls.push("complete"),
      },
    )

    expect(target.x).toBe(9)
    expect(calls).toEqual(["start", "update", "complete"])
    expect(await controls.finished).toEqual({ status: "finished" })

    controls.finish()
    expect(calls).toEqual(["start", "update", "complete"])
  })

  test("settles cleanly when a zero-duration onStart destroys its renderable", async () => {
    const { renderer } = await createTestRenderer({ width: 20, height: 5 })
    const box = new BoxRenderable(renderer, { width: 2, height: 1 })

    const controls = animate(box, { opacity: 0 }, { duration: 0, onStart: (target) => target.destroy() })

    expect(box.isDestroyed).toBe(true)
    expect(controls.state).toBe("destroyed")
    expect(await controls.finished).toEqual({ status: "destroyed" })
    expect(() => engine.update(1_000)).not.toThrow()
    renderer.destroy()
  })

  test("supports keyframes with custom normalized times", () => {
    const target = { x: 100 }
    const controls = animate(
      target,
      { x: [0, 10, 30] },
      {
        duration: 1_000,
        ease: "linear",
        times: [0, 0.25, 1],
      },
    )

    expect(target.x).toBe(0)
    engine.update(250)
    expect(target.x).toBe(10)

    engine.update(375)
    expect(target.x).toBeCloseTo(20)
    controls.finish()
  })

  test("applies custom times only to explicit keyframe arrays", () => {
    const target = { x: 0, y: 0 }
    const controls = animate(
      target,
      { x: [0, 5, 10], y: 10 },
      {
        duration: 100,
        ease: "linear",
        times: [0, 0.5, 1],
      },
    )

    engine.update(50)
    expect(target).toEqual({ x: 5, y: 5 })
    controls.finish()
  })

  test("uses null as a captured first keyframe", () => {
    const target = { x: 4 }
    const controls = animate(target, { x: [null, 12] }, { duration: 100, ease: "linear" })

    engine.update(50)
    expect(target.x).toBe(8)
    controls.finish()
  })

  test("interpolates RGBA colors and preserves exact endpoint intent", () => {
    const indexed = RGBA.fromIndex(2)
    const terminal = RGBA.defaultForeground()
    const target = { color: indexed }
    const controls = animate(target, { color: [indexed, terminal] }, { duration: 100, ease: "linear" })

    engine.update(50)
    expect(target.color.toInts()).not.toEqual(indexed.toInts())
    expect(target.color.meta).not.toBe(indexed.meta)

    engine.update(50)
    expect(target.color.toInts()).toEqual(terminal.toInts())
    expect(target.color.meta).toBe(terminal.meta)
    controls.stop()
  })

  test("interpolates string colors without mutating source RGBA values", () => {
    const source = RGBA.fromInts(0, 0, 0, 128)
    const snapshot = source.toInts()
    const target = { color: source }
    const controls = animate(target, { color: "#ffffff" }, { duration: 100, ease: "linear" })

    engine.update(50)
    expect(target.color.toInts()).toEqual([128, 128, 128, 192])
    expect(source.toInts()).toEqual(snapshot)
    controls.finish()
  })

  test("pauses without retaining progress and resumes from the same time", () => {
    const target = { x: 0 }
    const controls = animate(target, { x: 10 }, { duration: 100, ease: "linear" })

    engine.update(25)
    controls.pause()
    expect(controls.state).toBe("paused")

    engine.update(50)
    expect(target.x).toBeCloseTo(2.5)

    controls.play()
    engine.update(25)
    expect(target.x).toBeCloseTo(5)
    controls.stop()
  })

  test("can start paused without registering active work", () => {
    const target = { x: 5 }
    const controls = animate(
      target,
      { x: [0, 10] },
      {
        autoplay: false,
        duration: 100,
        ease: "linear",
      },
    )

    expect(target.x).toBe(0)
    expect(controls.state).toBe("paused")
    engine.update(50)
    expect(target.x).toBe(0)

    controls.play()
    engine.update(50)
    expect(target.x).toBe(5)
    controls.finish()
  })

  test("stop freezes, cancel restores, and finish applies the exact endpoint", async () => {
    const stopped = { x: 3 }
    const stopControls = animate(stopped, { x: 13 }, { duration: 100, ease: "linear" })
    engine.update(40)
    stopControls.stop()
    expect(stopped.x).toBe(7)
    engine.update(100)
    expect(stopped.x).toBe(7)
    expect(await stopControls.finished).toEqual({ status: "stopped" })

    const cancelled = { x: 4 }
    const cancelControls = animate(cancelled, { x: [0, 10] }, { duration: 100, ease: "linear" })
    engine.update(50)
    cancelControls.cancel()
    expect(cancelled.x).toBe(4)
    expect(await cancelControls.finished).toEqual({ status: "cancelled" })

    const finished = { x: 1 }
    const finishControls = animate(finished, { x: 10 }, { duration: 100, ease: "outElastic" })
    engine.update(37)
    finishControls.finish()
    expect(finished.x).toBe(10)
    expect(await finishControls.finished).toEqual({ status: "finished" })
  })

  test("replaces ownership per property without jumping", async () => {
    const target = { x: 0, y: 0 }
    const first = animate(target, { x: 100, y: 100 }, { duration: 1_000, ease: "linear" })
    engine.update(250)

    const second = animate(target, { x: 50 }, { duration: 500, ease: "linear" })
    expect(target).toEqual({ x: 25, y: 25 })

    engine.update(250)
    expect(target.x).toBeCloseTo(37.5)
    expect(target.y).toBeCloseTo(50)

    engine.update(250)
    expect(target.x).toBe(50)
    expect(target.y).toBeCloseTo(75)
    expect(await second.finished).toEqual({ status: "finished" })

    engine.update(250)
    expect(target.y).toBe(100)
    expect(await first.finished).toEqual({ status: "finished" })
  })

  test("fully replaced controls resolve and cannot restore the new owner", async () => {
    const target = { x: 0 }
    const first = animate(target, { x: 100 }, { duration: 1_000, ease: "linear" })
    engine.update(250)

    const second = animate(target, { x: 50 }, { duration: 100, ease: "linear" })
    expect(await first.finished).toEqual({ status: "replaced" })

    first.cancel()
    expect(target.x).toBe(25)
    engine.update(100)
    expect(target.x).toBe(50)
    second.stop()
  })

  test("evaluates springs from absolute time, independent of frame partitioning", () => {
    const transition = {
      type: "spring" as const,
      stiffness: 120,
      damping: 12,
      mass: 1,
    }

    const firstTarget = { x: 0 }
    const first = animate(firstTarget, { x: 10 }, transition)
    engine.update(300)
    const oneFrame = firstTarget.x
    first.stop()

    const secondTarget = { x: 0 }
    const second = animate(secondTarget, { x: 10 }, transition)
    engine.update(100)
    engine.update(100)
    engine.update(100)

    expect(secondTarget.x).toBeCloseTo(oneFrame, 10)
    expect(secondTarget.x).toBeGreaterThan(10)
    second.stop()
  })

  test("bounds spring work and forces the exact endpoint", async () => {
    const target = { x: 0 }
    const controls = animate(
      target,
      { x: 10 },
      {
        type: "spring",
        stiffness: 100,
        damping: 0,
        maxDuration: 500,
      },
    )

    engine.update(500)
    expect(target.x).toBe(10)
    expect(await controls.finished).toEqual({ status: "finished" })
  })

  test("validates every track before mutating or replacing existing work", () => {
    const target = { x: 2, y: 3 }

    expect(() => animate(target, { x: [0, Number.NaN], y: 10 }, { duration: 100 })).toThrow("finite")
    expect(target).toEqual({ x: 2, y: 3 })

    expect(() => animate(target, { x: [0, "red"] }, { duration: 100 })).toThrow("mix")
    expect(() => animate(target, { x: [0, null] }, { duration: 100 })).toThrow("null")
    expect(() => animate(target, { x: [0, 1, 2] }, { type: "spring" })).toThrow("two keyframes")
    expect(() => animate(target, { x: [0, 1, 2] }, { duration: 100, times: [0, 1] })).toThrow("times")
    expect(() => animate(target, { x: 1 }, { type: "spring", mass: 0 })).toThrow("mass")
    expect(() => animate(target, { x: 1 }, { type: "spring", maxDuration: 60_001 })).toThrow("maxDuration")
    expect(() =>
      animate(target, { x: 1 }, { type: "spring", stiffness: Number.MAX_VALUE, mass: Number.MIN_VALUE }),
    ).toThrow("finite natural frequency")
  })

  test("bounds property and keyframe normalization work", () => {
    const keyframes = Array.from({ length: 257 }, (_, index) => index)
    expect(() => animate({ x: 0 }, { x: keyframes }, { duration: 100 })).toThrow("at most 256 keyframes")

    const target: Record<string, number> = {}
    const definition: Record<string, number> = {}
    for (let index = 0; index < 257; index++) {
      target[`value${index}`] = 0
      definition[`value${index}`] = 1
    }
    expect(() => animate(target, definition, { duration: 100 })).toThrow("at most 256 properties")
  })

  test("cleans up and resolves with error when an update callback throws", async () => {
    const target = { x: 0 }
    const error = new Error("update failed")
    const controls = animate(
      target,
      { x: 1 },
      {
        duration: 100,
        onUpdate: () => {
          throw error
        },
      },
    )

    expect(() => engine.update(50)).toThrow(error)
    expect(await controls.finished).toEqual({ status: "error", error })
    expect(controls.state).toBe("error")
    expect(() => engine.update(50)).not.toThrow()
  })

  test("cleans up and resolves with error when a target setter throws", async () => {
    let value = 0
    let shouldThrow = false
    const error = new Error("setter failed")
    const target = {
      get x() {
        return value
      },
      set x(next: number) {
        if (shouldThrow) throw error
        value = next
      },
    }
    const controls = animate(target, { x: 10 }, { duration: 100 })
    shouldThrow = true

    expect(() => engine.update(50)).toThrow(error)
    expect(await controls.finished).toEqual({ status: "error", error })
    expect(() => engine.update(50)).not.toThrow()
  })

  test("stops immediately when a renderable is destroyed and detaches normal listeners", async () => {
    const { renderer } = await createTestRenderer({ width: 20, height: 5 })
    const completedBox = new BoxRenderable(renderer, { width: 2, height: 1 })
    const baseListeners = completedBox.listenerCount(RenderableEvents.DESTROYED)
    const completed = animate(completedBox, { opacity: 0 }, { duration: 100 })

    expect(completedBox.listenerCount(RenderableEvents.DESTROYED)).toBe(baseListeners + 1)
    engine.update(100)
    expect(await completed.finished).toEqual({ status: "finished" })
    expect(completedBox.listenerCount(RenderableEvents.DESTROYED)).toBe(baseListeners)

    const destroyedBox = new BoxRenderable(renderer, { width: 2, height: 1 })
    const destroyed = animate(destroyedBox, { opacity: 0 }, { duration: 1_000 })
    engine.update(100)
    destroyedBox.destroy()

    expect(await destroyed.finished).toEqual({ status: "destroyed" })
    expect(destroyed.state).toBe("destroyed")
    expect(() => engine.update(1_000)).not.toThrow()
    renderer.destroy()
  })

  test("rejects already destroyed renderables", async () => {
    const { renderer } = await createTestRenderer({ width: 20, height: 5 })
    const box = new BoxRenderable(renderer, { width: 2, height: 1 })
    box.destroy()

    expect(() => animate(box, { opacity: 0 })).toThrow("destroyed")
    renderer.destroy()
  })
})
