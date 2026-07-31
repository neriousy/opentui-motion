/** @jsxImportSource @opentui/solid */

import { render, useKeyboard, useRenderer } from "@opentui/solid"
import { For, Show, createSignal } from "solid-js"
import { registerMotion, slideIn, stagger } from "../src/solid.js"

registerMotion()

const ITEMS = [
  { label: "Read workspace", color: "#89b4fa" },
  { label: "Resolve packages", color: "#94e2d5" },
  { label: "Build graph", color: "#cba6f7" },
  { label: "Watching files", color: "#a6e3a1" },
] as const

export function SolidMotionExample() {
  const renderer = useRenderer()
  const [replay, setReplay] = createSignal(1)

  useKeyboard((key) => {
    if (key.name === "q" || (key.ctrl && key.name === "c")) renderer.destroy()
    if (key.name === "r") setReplay((value) => value + 1)
  })

  return (
    <box
      style={{
        width: "100%",
        height: "100%",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "center",
        gap: 1,
        backgroundColor: "#07070a",
      }}
    >
      <text fg="#f4f4f5">SOLID · DECLARATIVE MOTION</text>
      <text fg="#777783">Hover or press a row · r replay · q quit</text>
      <Show when={replay()} keyed>
        {(_generation) => (
          <box style={{ width: 48, flexDirection: "column", gap: 1, marginTop: 1 }}>
            <For each={ITEMS}>
              {(item, index) => (
                <motion
                  {...slideIn("up", { distance: 2, delay: stagger(index(), { each: 90 }) })}
                  width="100%"
                  height={3}
                  paddingX={1}
                  flexDirection="row"
                  alignItems="center"
                  backgroundColor="#15151c"
                  border
                  borderStyle="rounded"
                  borderColor={item.color}
                  whileHover={{ backgroundColor: item.color, translateX: 2 }}
                  whilePress={{ opacity: 0.55, translateX: 3 }}
                >
                  <text fg="#f4f4f5">{item.label}</text>
                </motion>
              )}
            </For>
          </box>
        )}
      </Show>
      <motionSpinner frames="arc" interval={90} label="shared OpenTUI engine" fg="#94e2d5" />
    </box>
  )
}

if (import.meta.main) {
  await render(SolidMotionExample, { exitOnCtrlC: false, backgroundColor: "#07070a", targetFps: 60 })
}
