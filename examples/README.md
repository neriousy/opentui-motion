# Examples

These are small, copyable programs rather than another showcase reel. Each one uses the same public API exported by the
package; imports point at `../src` only so they run directly from this repository without a build step.

| Example                      | What it demonstrates                                                    |
| ---------------------------- | ----------------------------------------------------------------------- |
| `bun run example:imperative` | Tweens, bounce, springs, color mixing, playback controls, and a spinner |
| `bun run example:react`      | `<motion>`, presets, stagger, hover/press, and `<motionSpinner>`        |
| `bun run example:solid`      | The equivalent Solid primitives, including keyed entrance replay        |

All examples use `q` or Ctrl-C to quit. The Solid example uses `r` to remount and replay its entrance. The imperative
lab also supports Space to pause/play, `c` to cancel, and `f` to finish.

In an application, replace source-relative imports such as `../src/react.js` with `opentui-motion/react`.
