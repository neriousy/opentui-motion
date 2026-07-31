/** @jsxImportSource @opentui/react */

import { createCliRenderer } from "@opentui/core"
import { createRoot, useKeyboard, useRenderer } from "@opentui/react"
import { registerMotion, slideIn, stagger } from "../src/react.js"

registerMotion()

const ITEMS = [
  { label: "Parse configuration", color: "#89b4fa" },
  { label: "Connect renderer", color: "#94e2d5" },
  { label: "Mount application", color: "#cba6f7" },
  { label: "Ready for input", color: "#a6e3a1" },
] as const

export function ReactMotionExample() {
  const renderer = useRenderer()

  useKeyboard((key) => {
    if (key.name === "q" || (key.ctrl && key.name === "c")) renderer.destroy()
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
      <text fg="#f4f4f5">REACT · DECLARATIVE MOTION</text>
      <text fg="#777783">Hover or press a row · q quit</text>
      <box style={{ width: 48, flexDirection: "column", gap: 1, marginTop: 1 }}>
        {ITEMS.map((item, index) => (
          <motion
            key={item.label}
            {...slideIn("up", { distance: 2, delay: stagger(index, { each: 90 }) })}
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
        ))}
      </box>
      <motionSpinner frames="dots" interval={80} label="renderer-native timeline" fg="#94e2d5" />
    </box>
  )
}

if (import.meta.main) {
  const renderer = await createCliRenderer({ exitOnCtrlC: false, backgroundColor: "#07070a", targetFps: 60 })
  createRoot(renderer).render(<ReactMotionExample />)
}
