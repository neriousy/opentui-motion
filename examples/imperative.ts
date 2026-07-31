import {
  BoxRenderable,
  CliRenderEvents,
  TextAttributes,
  TextRenderable,
  createCliRenderer,
  engine,
  type KeyEvent,
  type RenderContext,
} from "@opentui/core"
import { MotionSpinnerRenderable, animate, type MotionPlaybackControls } from "../src/index.js"

const COLORS = {
  background: "#07070a",
  panel: "#15151c",
  muted: "#777783",
  text: "#f4f4f5",
  blue: "#89b4fa",
  yellow: "#f9e2af",
  pink: "#f5c2e7",
  teal: "#94e2d5",
} as const

const LANES = [
  { label: "LINEAR", color: COLORS.blue },
  { label: "OUT BOUNCE", color: COLORS.yellow },
  { label: "SPRING", color: COLORS.pink },
] as const

export interface ImperativeExample {
  root: BoxRenderable
  runners: readonly BoxRenderable[]
  spinner: MotionSpinnerRenderable
  status: TextRenderable
  destination: number
  start(): MotionPlaybackControls[]
}

export function createImperativeExample(context: RenderContext): ImperativeExample {
  const root = new BoxRenderable(context, {
    width: "100%",
    height: "100%",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: 1,
    backgroundColor: COLORS.background,
  })
  root.add(
    new TextRenderable(context, {
      content: "IMPERATIVE MOTION LAB",
      fg: COLORS.text,
      attributes: TextAttributes.BOLD,
    }),
  )
  root.add(new TextRenderable(context, { content: "One destination, three kinds of arrival.", fg: COLORS.muted }))

  const width = Math.max(34, Math.min(78, context.width - 4))
  const trackWidth = Math.max(16, width - 18)
  const destination = trackWidth - 5
  const lanes = new BoxRenderable(context, { width, flexDirection: "column", gap: 1, marginTop: 1 })
  const runners = LANES.map((lane) => {
    const row = new BoxRenderable(context, {
      width,
      height: 3,
      flexDirection: "row",
      alignItems: "center",
      gap: 2,
    })
    row.add(new TextRenderable(context, { content: lane.label, width: 14, fg: lane.color }))
    const track = new BoxRenderable(context, {
      width: trackWidth,
      height: 3,
      position: "relative",
      backgroundColor: COLORS.panel,
    })
    const runner = new BoxRenderable(context, {
      width: 5,
      height: 1,
      position: "absolute",
      left: 0,
      top: 1,
      backgroundColor: lane.color,
    })
    track.add(runner)
    row.add(track)
    lanes.add(row)
    return runner
  })
  root.add(lanes)

  const status = new TextRenderable(context, { content: "READY", fg: COLORS.teal, attributes: TextAttributes.BOLD })
  const spinner = new MotionSpinnerRenderable(context, {
    frames: "arc",
    interval: 85,
    label: "r replay · space pause · c cancel · f finish · q quit",
    fg: COLORS.muted,
  })
  root.add(status)
  root.add(spinner)

  let generation = 0
  let currentControls: MotionPlaybackControls[] = []
  const start = (): MotionPlaybackControls[] => {
    generation++
    const activeGeneration = generation
    for (const control of currentControls) control.stop()
    for (let index = 0; index < runners.length; index++) {
      runners[index]!.translateX = 0
      runners[index]!.backgroundColor = LANES[index]!.color
    }
    status.content = "RUNNING"
    status.fg = COLORS.yellow
    currentControls = [
      animate(
        runners[0]!,
        { translateX: destination, backgroundColor: COLORS.teal },
        { duration: 1_700, ease: "linear" },
      ),
      animate(
        runners[1]!,
        { translateX: destination, backgroundColor: COLORS.teal },
        { duration: 1_700, ease: "outBounce" },
      ),
      animate(
        runners[2]!,
        { translateX: destination, backgroundColor: COLORS.teal },
        { type: "spring", stiffness: 140, damping: 11, mass: 0.8, maxDuration: 3_000 },
      ),
    ]
    void Promise.all(currentControls.map((control) => control.finished)).then((results) => {
      if (activeGeneration !== generation || root.isDestroyed) return
      const completed = results.every((result) => result.status === "finished")
      status.content = completed ? "FINISHED AT THE EXACT ENDPOINT" : results.map((result) => result.status).join(" · ")
      status.fg = completed ? COLORS.teal : COLORS.muted
    })
    return currentControls
  }

  return { root, runners, spinner, status, destination, start }
}

if (import.meta.main) {
  const renderer = await createCliRenderer({ exitOnCtrlC: false, backgroundColor: COLORS.background, targetFps: 60 })
  engine.attach(renderer)
  const example = createImperativeExample(renderer)
  renderer.root.add(example.root)
  let controls = example.start()
  let paused = false
  let shuttingDown = false

  const shutdown = (): void => {
    if (shuttingDown) return
    shuttingDown = true
    process.off("SIGINT", shutdown)
    process.off("SIGTERM", shutdown)
    for (const control of controls) control.stop()
    engine.clear()
    engine.detach()
    renderer.destroy()
  }
  const handleKey = (key: KeyEvent): void => {
    if (key.name === "q" || (key.ctrl && key.name === "c")) {
      key.preventDefault()
      shutdown()
      return
    }
    if (key.name === "r") {
      paused = false
      controls = example.start()
      return
    }
    if (key.name === "space") {
      paused = !paused
      for (const control of controls) paused ? control.pause() : control.play()
      example.status.content = paused ? "PAUSED" : "RUNNING"
      return
    }
    if (key.name === "c") {
      for (const control of controls) control.cancel()
      return
    }
    if (key.name === "f") {
      for (const control of controls) control.finish()
    }
  }

  renderer.keyInput.on("keypress", handleKey)
  renderer.once(CliRenderEvents.DESTROY, () => {
    renderer.keyInput.off("keypress", handleKey)
  })
  process.once("SIGINT", shutdown)
  process.once("SIGTERM", shutdown)
}
