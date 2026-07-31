import { describe, expect, test } from "bun:test"
import { fadeIn, slideIn, stagger } from "../src/index.js"

describe("motion presets", () => {
  test("creates fresh fade-in props that compose with MotionBox options", () => {
    const first = fadeIn()
    const second = fadeIn({ duration: 480, delay: 120, ease: "inOutSine" })

    expect(first).toEqual({
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 240, delay: 0, ease: "outQuad" },
    })
    expect(second).toEqual({
      initial: { opacity: 0 },
      animate: { opacity: 1 },
      transition: { duration: 480, delay: 120, ease: "inOutSine" },
    })
    expect(first.initial).not.toBe(fadeIn().initial)
  })

  test("maps slide directions to terminal transforms", () => {
    expect(slideIn("up", { distance: 3 })).toEqual({
      initial: { opacity: 0, translateY: 3 },
      animate: { opacity: 1, translateY: 0 },
      transition: { duration: 320, delay: 0, ease: "outQuad" },
    })
    expect(slideIn("down", { distance: 3 }).initial).toEqual({ opacity: 0, translateY: -3 })
    expect(slideIn("left", { distance: 4 }).initial).toEqual({ opacity: 0, translateX: 4 })
    expect(slideIn("right", { distance: 4 }).initial).toEqual({ opacity: 0, translateX: -4 })
  })

  test("rejects invalid preset timing and distance before returning props", () => {
    expect(() => fadeIn({ duration: -1 })).toThrow("duration")
    expect(() => fadeIn({ delay: Number.NaN })).toThrow("delay")
    expect(() => slideIn("up", { distance: Number.POSITIVE_INFINITY })).toThrow("distance")
  })
})

describe("stagger", () => {
  test("calculates delays from the first, last, center, or a numeric origin", () => {
    expect([0, 1, 2].map((index) => stagger(index, { each: 80, start: 20 }))).toEqual([20, 100, 180])
    expect([0, 1, 2].map((index) => stagger(index, { each: 50, from: "last", total: 3 }))).toEqual([100, 50, 0])
    expect([0, 1, 2, 3, 4].map((index) => stagger(index, { each: 40, from: "center", total: 5 }))).toEqual([
      80, 40, 0, 40, 80,
    ])
    expect([0, 1, 2].map((index) => stagger(index, { each: 30, from: 1 }))).toEqual([30, 0, 30])
  })

  test("validates indices, origins, and list totals", () => {
    expect(() => stagger(-1)).toThrow("index")
    expect(() => stagger(1.5)).toThrow("integer")
    expect(() => stagger(Number.MAX_SAFE_INTEGER + 1)).toThrow("safe integer")
    expect(() => stagger(0, { each: -1 })).toThrow("each")
    expect(() => stagger(0, { from: "last" })).toThrow("total")
    expect(() => stagger(3, { total: 3 })).toThrow("index")
    expect(() => stagger(Number.MAX_SAFE_INTEGER, { each: Number.MAX_VALUE })).toThrow("delay")
  })
})
