import { afterEach, beforeEach, describe, expect, test } from "bun:test"
import { engine, type CliRenderer } from "@opentui/core"
import { createTestRenderer } from "@opentui/core/testing"
import { createImperativeExample } from "../examples/imperative.js"

let renderer: CliRenderer
let renderOnce: () => Promise<void>

beforeEach(async () => {
  ;({ renderer, renderOnce } = await createTestRenderer({ width: 82, height: 20 }))
})

afterEach(() => {
  renderer.destroy()
  engine.clear()
})

describe("runnable examples", () => {
  test("the imperative lab renders and every lane reaches the exact endpoint", async () => {
    const example = createImperativeExample(renderer)
    renderer.root.add(example.root)
    await renderOnce()

    const controls = example.start()
    engine.update(3_000)
    const results = await Promise.all(controls.map((control) => control.finished))

    expect(results.map((result) => result.status)).toEqual(["finished", "finished", "finished"])
    expect(example.runners.map((runner) => runner.translateX)).toEqual([
      example.destination,
      example.destination,
      example.destination,
    ])
    expect(example.status.plainText).toBe("FINISHED AT THE EXACT ENDPOINT")
  })
})
