/** @jsxImportSource @opentui/react */

import "../src/react.js"
import { MotionBoxRenderable, slideIn, stagger } from "../src/index.js"

const reactMotion = (
  <motion
    initial={{ opacity: 0, translateY: 2 }}
    animate={{ opacity: 1, translateY: 0 }}
    whileHover={{ backgroundColor: "#89b4fa", translateY: -1 }}
    whilePress={{ opacity: 0.65, translateY: 1 }}
    transition={{ type: "spring", stiffness: 180, damping: 22 }}
    onMouseOver={function () {
      this.interactionControls?.pause()
    }}
  >
    <text>Hello</text>
  </motion>
)

void reactMotion

const reactPreset = (
  <motion {...slideIn("up", { distance: 2, delay: stagger(1, { each: 70 }) })}>
    <text>Preset</text>
  </motion>
)
const reactSpinner = (
  <motionSpinner
    frames="arc"
    interval={90}
    label="Fetching"
    playing
    onMouseDown={function () {
      this.playing = false
      this.label = "Paused"
      // @ts-expect-error Event handlers do not receive arbitrary properties.
      this.notASpinnerProperty = true
    }}
  />
)

void reactPreset
void reactSpinner

// @ts-expect-error Presets only accept terminal movement directions.
slideIn("diagonal")

// @ts-expect-error Preset options are timing and distance, not arbitrary motion targets.
slideIn("up", { opacity: 0 })

// @ts-expect-error Spinner intervals are milliseconds, not strings.
const invalidReactSpinner = <motionSpinner interval="fast" />

void invalidReactSpinner

declare const motionBox: MotionBoxRenderable

// @ts-expect-error Methods are not animatable motion targets.
motionBox.whileHover = { destroy: 1 }
// @ts-expect-error Getter-only geometry cannot be a motion target.
motionBox.whilePress = { screenX: 1 }
// @ts-expect-error Writable text fields are not color motion properties.
motionBox.whileHover = { title: "hello" }
// @ts-expect-error Numeric properties require numeric targets.
motionBox.whileHover = { opacity: "#ffffff" }
// @ts-expect-error Color properties require color targets.
motionBox.whileHover = { backgroundColor: 1 }
// @ts-expect-error Initial state accepts only writable motion properties.
motionBox.initial = { destroy: 0 }
