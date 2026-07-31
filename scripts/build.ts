import { existsSync, mkdirSync, readFileSync, rmSync } from "node:fs"
import { resolve } from "node:path"
import { pathToFileURL } from "node:url"

const root = resolve(import.meta.dir, "..")
const dist = resolve(root, "dist")

rmSync(dist, { recursive: true, force: true })
mkdirSync(dist, { recursive: true })

const result = await Bun.build({
  entrypoints: [resolve(root, "src/index.ts"), resolve(root, "src/react.ts"), resolve(root, "src/solid.ts")],
  outdir: dist,
  target: "node",
  format: "esm",
  splitting: true,
  sourcemap: "linked",
  external: ["@opentui/core", "@opentui/react", "@opentui/solid", "@opentui/solid/components"],
})

if (!result.success) {
  for (const log of result.logs) console.error(log)
  process.exit(1)
}

const declarations = Bun.spawnSync(["bunx", "tsc", "-p", resolve(root, "tsconfig.build.json")], {
  cwd: root,
  stdout: "inherit",
  stderr: "inherit",
})
if (declarations.exitCode !== 0) process.exit(declarations.exitCode)

for (const file of ["index.js", "index.d.ts", "react.js", "react.d.ts", "solid.js", "solid.d.ts"]) {
  if (!existsSync(resolve(dist, file))) {
    throw new Error(`Build did not produce dist/${file}`)
  }
}

const rootEntrypoint = readFileSync(resolve(dist, "index.js"), "utf8")
if (rootEntrypoint.includes("@opentui/react") || rootEntrypoint.includes("@opentui/solid")) {
  throw new Error("The root entrypoint must not import optional React or Solid adapters")
}

const entrypointSmoke = Bun.spawnSync(
  [
    "bun",
    "--eval",
    `const root = await import(${JSON.stringify(pathToFileURL(resolve(dist, "index.js")).href)});` +
      `const react = await import(${JSON.stringify(pathToFileURL(resolve(dist, "react.js")).href)});` +
      `const solid = await import(${JSON.stringify(pathToFileURL(resolve(dist, "solid.js")).href)});` +
      `if (typeof root.animate !== "function") throw new Error("Missing root animate export");` +
      `if (typeof root.slideIn !== "function" || typeof root.stagger !== "function") throw new Error("Missing preset exports");` +
      `if (typeof root.MotionSpinnerRenderable !== "function") throw new Error("Missing spinner export");` +
      `if (root.MotionBoxRenderable !== react.MotionBoxRenderable) throw new Error("React runtime is duplicated");` +
      `if (root.MotionBoxRenderable !== solid.MotionBoxRenderable) throw new Error("Solid runtime is duplicated");` +
      `process.exit(0);`,
  ],
  { cwd: root, stdout: "inherit", stderr: "inherit" },
)
if (entrypointSmoke.exitCode !== 0) {
  throw new Error("Built entrypoints failed their shared-runtime smoke test")
}

console.log("Built opentui-motion in dist/")
