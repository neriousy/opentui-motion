/** @jsxImportSource @opentui/solid */

import "../src/solid.js"
import { fadeIn, stagger } from "../src/index.js"

const solidMotion = (
  <motion
    initial={{ opacity: 0, translateX: -4 }}
    animate={{ opacity: 1, translateX: 0 }}
    whileHover={{ backgroundColor: "#94e2d5", translateX: 1 }}
    whilePress={{ opacity: 0.6 }}
    transition={{ duration: 250, ease: "outQuad" }}
  >
    <text>Hello</text>
  </motion>
)

void solidMotion

const solidPreset = (
  <motion {...fadeIn({ delay: stagger(2) })}>
    <text>Preset</text>
  </motion>
)
const solidSpinner = (
  <motionSpinner
    frames={[".", "..", "..."]}
    interval={120}
    label="Loading"
    playing={false}
    onMouseDown={function () {
      this.playing = true
      this.label = "Loading"
      // @ts-expect-error Event handlers do not receive arbitrary properties.
      this.notASpinnerProperty = true
    }}
  />
)

void solidPreset
void solidSpinner

// @ts-expect-error Unknown built-in spinner frame names are rejected.
const invalidSolidSpinner = <motionSpinner frames="orbit" />

void invalidSolidSpinner
