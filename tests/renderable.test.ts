import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { BoxRenderable, MouseEvent, engine, type CliRenderer } from "@opentui/core"
import { createTestRenderer, type MockMouse } from "@opentui/core/testing"
import { MotionBoxRenderable } from "../src/index.js"

let renderer: CliRenderer
let renderOnce: () => Promise<void>
let mockMouse: MockMouse

beforeEach(async () => {
  ;({ renderer, renderOnce, mockMouse } = await createTestRenderer({ width: 40, height: 10 }))
})

afterEach(() => {
  renderer.destroy()
  engine.clear()
})

describe("MotionBoxRenderable", () => {
  test("defers initial state and playback until the first lifecycle pass", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      initial: { opacity: 0, translateY: 2 },
      animate: { opacity: 1, translateY: 0 },
      transition: { duration: 100, ease: "linear" },
    })

    expect(box.opacity).toBe(1)
    renderer.root.add(box)
    await renderOnce()

    expect(box.opacity).toBe(0)
    expect(box.translateY).toBe(2)
    expect(box.motionControls?.state).toBe("running")

    engine.update(50)
    expect(box.opacity).toBeCloseTo(0.5)
    expect(box.translateY).toBeCloseTo(1)
  })

  test("coalesces prop setters and retargets from the current value", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      initial: { translateX: 0 },
      animate: { translateX: 10 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(50)
    expect(box.translateX).toBe(5)
    const previous = box.motionControls

    box.animate = { translateX: 20 }
    box.animate = { translateX: 30 }
    expect(box.motionControls).toBe(previous)

    await renderOnce()
    expect(previous?.state).toBe("replaced")
    expect(box.motionControls).not.toBe(previous)

    engine.update(50)
    expect(box.translateX).toBeCloseTo(17.5)
  })

  test("does not restart for structurally equal inline motion props", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: [0, 1] },
      transition: { duration: 100, ease: "linear", times: [0, 1] },
    })
    renderer.root.add(box)
    await renderOnce()
    const controls = box.motionControls

    box.animate = { opacity: [0, 1] }
    box.transition = { duration: 100, ease: "linear", times: [0, 1] }
    await renderOnce()

    expect(box.motionControls).toBe(controls)
    engine.update(50)
    expect(box.opacity).toBeCloseTo(0.5)
  })

  test("forwards fresh callbacks without replacing active playback", async () => {
    const calls: string[] = []
    const completions: string[] = []
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: {
        duration: 100,
        ease: "linear",
        onUpdate: () => calls.push("old"),
        onComplete: () => completions.push("old"),
      },
    })
    renderer.root.add(box)
    await renderOnce()
    const controls = box.motionControls

    box.transition = {
      duration: 100,
      ease: "linear",
      onUpdate: () => calls.push("new"),
      onComplete: () => completions.push("new"),
    }
    await renderOnce()

    expect(box.motionControls).toBe(controls)
    engine.update(50)
    expect(calls).toEqual(["new"])
    expect(completions).toEqual([])

    engine.update(50)
    expect(completions).toEqual(["new"])
  })

  test("does not run a fresh exit completion when stale appear playback finishes before lifecycle", async () => {
    let exitCompletions = 0
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(50)

    box.transition = {
      duration: 100,
      ease: "linear",
      onComplete: (target) => {
        exitCompletions++
        target.parent?.remove(target)
      },
    }
    box.animate = { opacity: 0 }

    engine.update(50)
    expect(exitCompletions).toBe(0)
    expect(box.parent).toBe(renderer.root)
    expect(box.opacity).toBeCloseTo(1)

    await renderOnce()
    expect(box.motionControls?.state).toBe("running")
    engine.update(100)

    expect(exitCompletions).toBe(1)
    expect(box.parent).toBeNull()
    expect(box.motionControls).toBeNull()
  })

  test("keeps transition callbacks scoped to base motion", async () => {
    let completions = 0
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 1 },
      whileHover: { opacity: 0.4 },
      transition: { duration: 0, onComplete: () => completions++ },
    })
    renderer.root.add(box)
    await renderOnce()
    expect(completions).toBe(1)

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    box.processMouseEvent(mouseEvent(box, "out"))
    await renderOnce()

    expect(completions).toBe(1)
  })

  test("forwards base completion when a gesture return realizes the whole base target", async () => {
    let completions = 0
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 1 },
      whileHover: { opacity: 0.5 },
      transition: { duration: 0, onComplete: () => completions++ },
    })
    renderer.root.add(box)
    await renderOnce()
    expect(completions).toBe(1)

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.5)
    expect(completions).toBe(1)

    box.whileHover = null
    box.animate = { opacity: 0 }
    await renderOnce()

    expect(box.opacity).toBeCloseTo(0)
    expect(box.motionControls).toBeNull()
    expect(completions).toBe(2)
  })

  test("waits for gesture-owned keys before completing a partially unmasked base target", async () => {
    let completions = 0
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 1, translateX: 0 },
      whileHover: { opacity: 0.5 },
      transition: { duration: 100, ease: "linear", onComplete: () => completions++ },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(100)
    expect(completions).toBe(1)

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.5)

    box.animate = { opacity: 0, translateX: 10 }
    await renderOnce()
    engine.update(100)

    expect(box.translateX).toBeCloseTo(10)
    expect(box.opacity).toBeCloseTo(0.5)
    expect(completions).toBe(1)

    box.whileHover = null
    await renderOnce()
    engine.update(100)

    expect(box.opacity).toBeCloseTo(0)
    expect(completions).toBe(2)
  })

  test("waits for unmasked base keys when gesture-owned keys return first", async () => {
    let completions = 0
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 1, translateX: 0 },
      whileHover: { opacity: 0.5 },
      transition: { duration: 100, ease: "linear", onComplete: () => completions++ },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(100)
    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(100)

    box.animate = { opacity: 0, translateX: 10 }
    box.whileHover = null
    await renderOnce()
    box.interactionControls?.finish()

    expect(box.opacity).toBeCloseTo(0)
    expect(box.translateX).toBeCloseTo(0)
    expect(completions).toBe(1)

    engine.update(100)

    expect(box.translateX).toBeCloseTo(10)
    expect(completions).toBe(2)
  })

  test("stops on removal and resumes from the current value when reattached", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(40)
    expect(box.opacity).toBeCloseTo(0.4)

    const removedControls = box.motionControls
    renderer.root.remove(box)
    expect(removedControls?.state).toBe("stopped")
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.4)

    renderer.root.add(box)
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.4)
    engine.update(50)
    expect(box.opacity).toBeCloseTo(0.7)
  })

  test("accepts null framework cleanup values and stops when animate is removed", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 0 },
      transition: { duration: 100 },
    })
    renderer.root.add(box)
    await renderOnce()
    const controls = box.motionControls

    box.animate = null
    box.transition = null
    box.initial = null
    await renderOnce()

    expect(controls?.state).toBe("stopped")
    expect(box.motionControls).toBeNull()
  })

  test("can retry corrected initial values after atomic validation fails", () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      initial: { opacity: Number.NaN },
    })

    expect(() => box.onLifecyclePass?.()).toThrow("finite")
    expect(box.opacity).toBe(1)

    box.initial = { opacity: 0 }
    expect(() => box.onLifecyclePass?.()).not.toThrow()
    expect(box.opacity).toBe(0)
  })

  test("keeps healthy base playback running when a replacement fails validation", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(40)
    const healthyControls = box.motionControls
    expect(box.opacity).toBeCloseTo(0.4)

    box.animate = { opacity: Number.NaN }
    expect(() => box.onLifecyclePass?.()).toThrow("finite")
    expect(healthyControls?.state).toBe("running")

    engine.update(60)
    expect(box.opacity).toBeCloseTo(1)
    expect(healthyControls?.state).toBe("finished")
  })

  test("destroys active playback idempotently", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 0 },
      transition: { duration: 1_000 },
    })
    renderer.root.add(box)
    await renderOnce()
    const controls = box.motionControls

    box.destroy()
    box.destroy()

    expect(controls?.state).toBe("destroyed")
    expect(() => engine.update(1_000)).not.toThrow()
  })

  test("animates hover state and returns to the base animate state", async () => {
    const events: string[] = []
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 1, translateX: 0 },
      whileHover: { opacity: 0.5, translateX: 8 },
      transition: { duration: 100, ease: "linear" },
      onMouseOver: () => events.push("over"),
      onMouseOut: () => events.push("out"),
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(100)

    await mockMouse.moveTo(box.x + 1, box.y + 1)
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.5)
    expect(box.translateX).toBeCloseTo(8)

    await mockMouse.moveTo(30, 8)
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(1)
    expect(box.translateX).toBeCloseTo(0)
    expect(events).toEqual(["over", "out"])
  })

  test("preserves interaction rest when the engine finishes stale hover playback before lifecycle", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(50)
    expect(box.opacity).toBeCloseTo(0.7)

    box.processMouseEvent(mouseEvent(box, "out"))
    engine.update(50)
    expect(box.opacity).toBeCloseTo(0.4)

    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(1)
  })

  test("layers press over hover and ignores non-primary buttons", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 1, translateX: 0, translateY: 0 },
      whileHover: { opacity: 0.75, translateX: 3 },
      whilePress: { opacity: 0.35, translateY: 2 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(100)

    box.processMouseEvent(mouseEvent(box, "over"))
    box.processMouseEvent(mouseEvent(box, "down", 2))
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.75)
    expect(box.translateY).toBeCloseTo(0)

    box.processMouseEvent(mouseEvent(box, "down"))
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.35)
    expect(box.translateX).toBeCloseTo(3)
    expect(box.translateY).toBeCloseTo(2)

    box.processMouseEvent(mouseEvent(box, "up"))
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.75)
    expect(box.translateX).toBeCloseTo(3)
    expect(box.translateY).toBeCloseTo(0)
  })

  test("restores captured values when hover is used without a base animation", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4, translateX: 6 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.4)
    expect(box.translateX).toBeCloseTo(6)

    box.processMouseEvent(mouseEvent(box, "out"))
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(1)
    expect(box.translateX).toBeCloseTo(0)
  })

  test("does not restart ordinary motion for mouse events without interaction props", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { translateX: 10 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(40)
    const controls = box.motionControls

    box.processMouseEvent(mouseEvent(box, "over"))
    box.processMouseEvent(mouseEvent(box, "down"))
    box.processMouseEvent(mouseEvent(box, "up"))
    box.processMouseEvent(mouseEvent(box, "out"))
    await renderOnce()

    expect(box.motionControls).toBe(controls)
    engine.update(60)
    expect(box.translateX).toBeCloseTo(10)
  })

  test("does not replay completed base keyframes for an unrelated hover target", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: [0, 1], translateX: [0, 10] },
      whileHover: { backgroundColor: "#ff00ff" },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(1)
    expect(box.translateX).toBeCloseTo(10)

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()

    expect(box.opacity).toBeCloseTo(1)
    expect(box.translateX).toBeCloseTo(10)
    engine.update(50)
    expect(box.opacity).toBeCloseTo(1)
    expect(box.translateX).toBeCloseTo(10)
  })

  test("keeps healthy interaction playback running when a replacement fails validation", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(40)
    const healthyControls = box.interactionControls
    expect(box.opacity).toBeCloseTo(0.76)

    box.whileHover = { opacity: Number.NaN }
    expect(() => box.onLifecyclePass?.()).toThrow("finite")
    expect(healthyControls?.state).toBe("running")

    engine.update(60)
    expect(box.opacity).toBeCloseTo(0.4)
    expect(healthyControls?.state).toBe("finished")
  })

  test("does not replay a committed base update when a batched interaction update fails", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { translateX: 1 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(100)

    box.animate = { opacity: [0, 1] }
    box.whileHover = { translateX: Number.NaN }
    expect(() => box.onLifecyclePass?.()).toThrow("finite")
    engine.update(40)
    expect(box.opacity).toBeCloseTo(0.4)

    box.whileHover = { translateX: 2 }
    box.onLifecyclePass?.()
    expect(box.opacity).toBeCloseTo(0.4)
    engine.update(60)
    expect(box.opacity).toBeCloseTo(1)
  })

  test("keeps unrelated base keyframes running when hover begins mid-flight", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: [0, 1], translateX: [0, 10] },
      whileHover: { backgroundColor: "#ff00ff" },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(40)
    const baseControls = box.motionControls

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()

    expect(box.motionControls).toBe(baseControls)
    expect(box.opacity).toBeCloseTo(0.4)
    expect(box.translateX).toBeCloseTo(4)
    engine.update(30)
    expect(box.opacity).toBeCloseTo(0.7)
    expect(box.translateX).toBeCloseTo(7)
  })

  test("cleans up press even when the user prevents the release default", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 1 },
      whilePress: { opacity: 0.25 },
      transition: { duration: 0 },
      onMouseUp: (event) => event.preventDefault(),
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "down"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.25)

    box.processMouseEvent(mouseEvent(box, "up"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)
  })

  test("returns from press after a real drag and release outside", async () => {
    const box = new MotionBoxRenderable(renderer, {
      position: "absolute",
      left: 2,
      top: 2,
      width: 10,
      height: 2,
      animate: { opacity: 1 },
      whilePress: { opacity: 0.25 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()
    const insideX = box.screenX + 1
    const insideY = box.screenY + 1

    await mockMouse.moveTo(insideX, insideY)
    await mockMouse.pressDown(insideX, insideY)
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.25)

    await mockMouse.moveTo(30, 8)
    await mockMouse.release(30, 8)
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)
  })

  test("keeps a stable hit target when hover translates itself", async () => {
    const box = new MotionBoxRenderable(renderer, {
      position: "absolute",
      left: 2,
      top: 2,
      width: 8,
      height: 2,
      whileHover: { translateY: -1 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()
    const bottomRowX = box.screenX + 1
    const bottomRowY = box.screenY + box.height - 1

    await mockMouse.moveTo(bottomRowX, bottomRowY)
    for (let index = 0; index < 4; index++) {
      await renderOnce()
      expect(box.translateY).toBe(-1)
    }
  })

  test("keeps the original press hit target until release after translation", async () => {
    const box = new MotionBoxRenderable(renderer, {
      position: "absolute",
      left: 2,
      top: 2,
      width: 8,
      height: 2,
      whilePress: { translateY: 1 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()
    const pressX = box.screenX + 1
    const pressY = box.screenY

    await mockMouse.pressDown(pressX, pressY)
    await renderOnce()
    expect(box.translateY).toBe(1)

    await mockMouse.release(pressX, pressY)
    await renderOnce()
    expect(box.translateY).toBe(0)
  })

  test("refreshes the captured baseline when an active hover target is removed", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.4)

    box.whileHover = null
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)

    box.opacity = 0.8
    box.whileHover = { opacity: 0.2 }
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.2)

    box.processMouseEvent(mouseEvent(box, "out", 0, 30, 8))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.8)
  })

  test("does not process internal gesture state after a mouse callback destroys the box", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      onMouseOver() {
        this.destroy()
      },
    })
    renderer.root.add(box)
    await renderOnce()

    expect(() => box.processMouseEvent(mouseEvent(box, "over"))).not.toThrow()
    expect(box.isDestroyed).toBe(true)
    expect(box.motionControls).toBeNull()
    expect(() => engine.update(1_000)).not.toThrow()
  })

  test("does not revive hover state after a mouse callback removes the box", async () => {
    const initialBlurListeners = renderer.listenerCount("blur")
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      onMouseOver() {
        this.parent?.remove(this)
      },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))

    expect(box.parent).toBeNull()
    expect(box.interactionControls).toBeNull()
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners)
  })

  test("does not revive press state after a mouse callback removes the box", async () => {
    const initialBlurListeners = renderer.listenerCount("blur")
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whilePress: { opacity: 0.2 },
      onMouseDown() {
        this.parent?.remove(this)
      },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "down"))

    expect(box.parent).toBeNull()
    expect(box.interactionControls).toBeNull()
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners)
  })

  test("uses base keyframe times without applying them to scalar hover targets", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: [0, 0.5, 1] },
      whileHover: { backgroundColor: "#ff00ff" },
      transition: { duration: 100, ease: "linear", times: [0, 0.5, 1] },
    })
    renderer.root.add(box)
    await renderOnce()
    engine.update(100)

    box.processMouseEvent(mouseEvent(box, "over"))
    expect(() => box.onLifecyclePass?.()).not.toThrow()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(1)
    expect(box.backgroundColor.toInts()).toEqual([255, 0, 255, 255])
  })

  test("lets preventDefault opt out of activation but never out of cleanup", async () => {
    let preventOver = true
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 0 },
      onMouseOver: (event) => {
        if (preventOver) event.preventDefault()
      },
      onMouseOut: (event) => event.preventDefault(),
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)

    preventOver = false
    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.4)

    box.processMouseEvent(mouseEvent(box, "out"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)
  })

  test("treats an out event inside the frozen interaction rect as a real leave", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()
    const pointerX = box.screenX + 1
    const pointerY = box.screenY + 1

    box.processMouseEvent(mouseEvent(box, "over", 0, pointerX, pointerY))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.4)

    box.processMouseEvent(mouseEvent(box, "out", 0, pointerX, pointerY))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)
  })

  test("keeps press active while the pointer crosses between child hit targets", async () => {
    const box = new MotionBoxRenderable(renderer, {
      position: "absolute",
      left: 2,
      top: 2,
      width: 10,
      height: 2,
      flexDirection: "row",
      whilePress: { opacity: 0.2 },
      transition: { duration: 0 },
    })
    box.add(new BoxRenderable(renderer, { width: 5, height: 2 }))
    box.add(new BoxRenderable(renderer, { width: 5, height: 2 }))
    renderer.root.add(box)
    await renderOnce()
    const leftX = box.screenX + 1
    const rightX = box.screenX + 6
    const pointerY = box.screenY + 1

    await mockMouse.moveTo(leftX, pointerY)
    await mockMouse.pressDown(leftX, pointerY)
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.2)

    await mockMouse.moveTo(rightX, pointerY)
    await Promise.resolve()
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.2)

    await mockMouse.release(rightX, pointerY)
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)
  })

  test("clears hover when a child hit target is occluded under a stationary pointer", async () => {
    const initialBlurListeners = renderer.listenerCount("blur")
    const box = new MotionBoxRenderable(renderer, {
      position: "absolute",
      left: 2,
      top: 2,
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 0 },
    })
    box.add(new BoxRenderable(renderer, { width: "100%", height: "100%" }))
    renderer.root.add(box)
    await renderOnce()
    const pointerX = box.screenX + 1
    const pointerY = box.screenY + 1

    await mockMouse.moveTo(pointerX, pointerY)
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.4)

    renderer.root.add(
      new BoxRenderable(renderer, {
        position: "absolute",
        left: 2,
        top: 2,
        width: 10,
        height: 2,
        zIndex: 10,
      }),
    )
    await renderOnce()
    await Promise.resolve()
    await renderOnce()

    expect(box.opacity).toBeCloseTo(1)
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners)
  })

  test("autoplays gesture restoration even when activation playback starts paused", async () => {
    const initialBlurListeners = renderer.listenerCount("blur")
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 100, ease: "linear", autoplay: false },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    expect(box.interactionControls?.state).toBe("paused")
    box.interactionControls?.play()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.4)

    box.processMouseEvent(mouseEvent(box, "out"))
    await renderOnce()
    expect(box.interactionControls?.state).toBe("running")
    engine.update(100)
    expect(box.opacity).toBeCloseTo(1)
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners)
  })

  test("releases transient interaction bookkeeping when a return is stopped", async () => {
    const initialBlurListeners = renderer.listenerCount("blur")
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 100, ease: "linear" },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(100)
    box.processMouseEvent(mouseEvent(box, "out"))
    await renderOnce()
    engine.update(50)
    box.interactionControls?.stop()
    await Promise.resolve()

    expect(box.opacity).toBeCloseTo(0.7)
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners)

    box.opacity = 0.8
    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    engine.update(100)
    box.processMouseEvent(mouseEvent(box, "out"))
    await renderOnce()
    engine.update(100)
    expect(box.opacity).toBeCloseTo(0.8)
  })

  test("returns interactions and detaches its transient listener when the renderer blurs", async () => {
    const initialBlurListeners = renderer.listenerCount("blur")
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      whileHover: { opacity: 0.4 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()

    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()
    expect(box.opacity).toBeCloseTo(0.4)
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners + 1)

    renderer.emit("blur")
    await renderOnce()
    expect(box.opacity).toBeCloseTo(1)
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners)
  })

  test("does not retain synchronous base controls when onComplete destroys the box", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { opacity: 0.5 },
      transition: {
        duration: 0,
        onComplete: (target) => target.destroy(),
      },
    })
    renderer.root.add(box)

    await renderOnce()
    expect(box.isDestroyed).toBe(true)
    expect(box.motionControls).toBeNull()
  })

  test("does not start a pending interaction after synchronous base completion destroys the box", async () => {
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { translateY: 0 },
      whileHover: { opacity: 0.4 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()
    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()

    box.transition = {
      duration: 0,
      onComplete: (target) => target.destroy(),
    }
    box.animate = { translateY: 1 }

    await renderOnce()
    expect(box.isDestroyed).toBe(true)
    expect(box.motionControls).toBeNull()
    expect(box.interactionControls).toBeNull()
  })

  test("does not retain a pending interaction when synchronous base completion removes the box", async () => {
    const initialBlurListeners = renderer.listenerCount("blur")
    const box = new MotionBoxRenderable(renderer, {
      width: 10,
      height: 2,
      animate: { translateY: 0 },
      whileHover: { opacity: 0.4 },
      transition: { duration: 0 },
    })
    renderer.root.add(box)
    await renderOnce()
    box.processMouseEvent(mouseEvent(box, "over"))
    await renderOnce()

    box.transition = {
      duration: 0,
      onComplete: (target) => target.parent?.remove(target),
    }
    box.animate = { translateY: 1 }

    await renderOnce()
    expect(box.parent).toBeNull()
    expect(box.motionControls).toBeNull()
    expect(box.interactionControls).toBeNull()
    expect(renderer.listenerCount("blur")).toBe(initialBlurListeners)

    box.transition = { duration: 0 }
    renderer.root.add(box)
    await renderOnce()
    expect(box.parent).toBe(renderer.root)
    expect(box.translateY).toBeCloseTo(1)
    expect(box.opacity).toBeCloseTo(1)
  })
})

function mouseEvent(
  target: MotionBoxRenderable,
  type: "down" | "up" | "over" | "out" | "move" | "drag" | "drag-end",
  button = 0,
  x = type === "out" ? target.screenX + target.width + 1 : target.screenX - target.translateX,
  y = type === "out" ? target.screenY + target.height + 1 : target.screenY - target.translateY,
): MouseEvent {
  return new MouseEvent(target, {
    type,
    button,
    x,
    y,
    modifiers: { shift: false, alt: false, ctrl: false },
  })
}
