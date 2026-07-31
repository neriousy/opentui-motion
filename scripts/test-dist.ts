import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join, resolve } from "node:path"

const root = resolve(import.meta.dir, "..")
const dist = resolve(root, "dist")
const sourcePackageJson = JSON.parse(readFileSync(resolve(root, "package.json"), "utf8")) as {
  name?: string
  version?: string
}
if (!sourcePackageJson.name || !sourcePackageJson.version) {
  throw new Error("package.json must contain a name and version")
}
if (!existsSync(resolve(dist, "index.js"))) {
  throw new Error("dist/ is missing; run bun run build before bun run test:dist")
}

const temporaryRoot = mkdtempSync(join(tmpdir(), "opentui-motion-dist-"))

try {
  const archive = resolve(temporaryRoot, `${sourcePackageJson.name}-${sourcePackageJson.version}.tgz`)
  const packed = Bun.spawnSync(["bun", "pm", "pack", "--destination", temporaryRoot, "--ignore-scripts"], {
    cwd: root,
    stdout: "pipe",
    stderr: "inherit",
  })
  if (packed.exitCode !== 0) process.exit(packed.exitCode)

  const extracted = resolve(temporaryRoot, "extracted")
  mkdirSync(extracted)
  const untarred = Bun.spawnSync(["tar", "-xzf", archive, "-C", extracted], {
    stdout: "inherit",
    stderr: "inherit",
  })
  if (untarred.exitCode !== 0) process.exit(untarred.exitCode)

  const packageRoot = resolve(extracted, "package")
  for (const required of [
    "dist/index.js",
    "dist/index.d.ts",
    "dist/react.js",
    "dist/solid.js",
    "README.md",
    "LICENSE",
  ]) {
    if (!existsSync(resolve(packageRoot, required))) {
      throw new Error(`Packed package is missing ${required}`)
    }
  }
  for (const excluded of ["src", "tests", "scripts", "node_modules"]) {
    if (existsSync(resolve(packageRoot, excluded))) {
      throw new Error(`Packed package unexpectedly contains ${excluded}/`)
    }
  }

  const consumer = resolve(temporaryRoot, "consumer")
  const modules = resolve(consumer, "node_modules")
  mkdirSync(resolve(modules, "@opentui"), { recursive: true })
  cpSync(packageRoot, resolve(modules, "opentui-motion"), { recursive: true })
  symlinkSync(resolve(root, "node_modules/@opentui/core"), resolve(modules, "@opentui/core"), "dir")

  const smokeTest = resolve(consumer, "smoke.mjs")
  writeFileSync(
    smokeTest,
    `import { animate, slideIn, stagger, MotionSpinnerRenderable } from "opentui-motion"\n` +
      `import { engine } from "@opentui/core"\n` +
      `const preset = slideIn("up", { delay: stagger(2, { each: 10 }) })\n` +
      `if (preset.transition.delay !== 20 || typeof MotionSpinnerRenderable !== "function") process.exit(1)\n` +
      `const target = { x: 0 }\n` +
      `const controls = animate(target, { x: 4 }, { duration: 40, ease: "linear" })\n` +
      `engine.update(40)\n` +
      `const result = await controls.finished\n` +
      `if (target.x !== 4 || result.status !== "finished") process.exit(1)\n` +
      `process.exit(0)\n`,
  )

  for (const runtime of ["bun", "node"]) {
    const result = Bun.spawnSync([runtime, smokeTest], {
      cwd: consumer,
      stdout: "inherit",
      stderr: "inherit",
    })
    if (result.exitCode !== 0) {
      throw new Error(`${runtime} failed to import and execute the packed root entrypoint`)
    }
  }

  for (const frameworkPackage of ["react", "solid"]) {
    symlinkSync(
      resolve(root, `node_modules/@opentui/${frameworkPackage}`),
      resolve(modules, `@opentui/${frameworkPackage}`),
      "dir",
    )
  }
  symlinkSync(resolve(root, "node_modules/react"), resolve(modules, "react"), "dir")
  symlinkSync(resolve(root, "node_modules/solid-js"), resolve(modules, "solid-js"), "dir")
  symlinkSync(resolve(root, "node_modules/@types"), resolve(modules, "@types"), "dir")

  const adapterSmokeTest = resolve(consumer, "adapter-smoke.mjs")
  writeFileSync(
    adapterSmokeTest,
    `import { getComponentCatalogue as getReactCatalogue } from "@opentui/react"\n` +
      `import { getComponentCatalogue as getSolidCatalogue } from "@opentui/solid/components"\n` +
      `import { MotionBoxRenderable, MotionSpinnerRenderable, registerMotion as registerReactMotion } from "opentui-motion/react"\n` +
      `import { registerMotion as registerSolidMotion } from "opentui-motion/solid"\n` +
      `registerReactMotion()\n` +
      `registerSolidMotion()\n` +
      `if (getReactCatalogue().motion !== MotionBoxRenderable) process.exit(1)\n` +
      `if (getReactCatalogue().motionSpinner !== MotionSpinnerRenderable) process.exit(1)\n` +
      `if (getSolidCatalogue().motionSpinner !== MotionSpinnerRenderable) process.exit(1)\n` +
      `if (getSolidCatalogue().motion !== MotionBoxRenderable) process.exit(1)\n` +
      `process.exit(0)\n`,
  )
  const adapterResult = Bun.spawnSync(["bun", adapterSmokeTest], {
    cwd: consumer,
    stdout: "inherit",
    stderr: "inherit",
  })
  if (adapterResult.exitCode !== 0) {
    throw new Error("Bun failed to execute the packed React and Solid adapters")
  }

  const solidNodeSmokeTest = resolve(consumer, "solid-node-smoke.mjs")
  writeFileSync(
    solidNodeSmokeTest,
    `import { getComponentCatalogue } from "@opentui/solid/components"\n` +
      `import { MotionBoxRenderable, MotionSpinnerRenderable, registerMotion } from "opentui-motion/solid"\n` +
      `registerMotion()\n` +
      `if (getComponentCatalogue().motion !== MotionBoxRenderable) process.exit(1)\n` +
      `if (getComponentCatalogue().motionSpinner !== MotionSpinnerRenderable) process.exit(1)\n` +
      `process.exit(0)\n`,
  )
  const solidNodeResult = Bun.spawnSync(["node", solidNodeSmokeTest], {
    cwd: consumer,
    stdout: "inherit",
    stderr: "inherit",
  })
  if (solidNodeResult.exitCode !== 0) {
    throw new Error("Node failed to execute the packed Solid adapter")
  }

  writeFileSync(
    resolve(consumer, "react-consumer.tsx"),
    `/** @jsxImportSource @opentui/react */\n` +
      `import "opentui-motion/react"\n` +
      `import { slideIn } from "opentui-motion"\n` +
      `const view = <motion initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 200 }}>` +
      `<text>React</text></motion>\n` +
      `const preset = <motion {...slideIn("up")}><text>Preset</text></motion>\n` +
      `const spinner = <motionSpinner frames="arc" label="Loading" />\n` +
      `void preset\n` +
      `void spinner\n` +
      `void view\n`,
  )
  writeFileSync(
    resolve(consumer, "solid-consumer.tsx"),
    `/** @jsxImportSource @opentui/solid */\n` +
      `import "opentui-motion/solid"\n` +
      `const view = <motion initial={{ translateX: -2 }} animate={{ translateX: 0 }} ` +
      `transition={{ type: "spring" }}>` +
      `<text>Solid</text></motion>\n` +
      `const spinner = <motionSpinner frames={[".", "..", "..."]} playing={false} />\n` +
      `void spinner\n` +
      `void view\n`,
  )
  writeFileSync(
    resolve(consumer, "tsconfig.json"),
    JSON.stringify(
      {
        compilerOptions: {
          target: "ES2022",
          module: "ESNext",
          moduleResolution: "Bundler",
          strict: true,
          skipLibCheck: true,
          jsx: "preserve",
          noEmit: true,
        },
        include: ["*-consumer.tsx"],
      },
      null,
      2,
    ),
  )
  const typecheck = Bun.spawnSync([resolve(root, "node_modules/.bin/tsc"), "-p", resolve(consumer, "tsconfig.json")], {
    cwd: consumer,
    stdout: "inherit",
    stderr: "inherit",
  })
  if (typecheck.exitCode !== 0) {
    throw new Error("Packed React and Solid JSX declarations failed their consumer typecheck")
  }

  const packageJson = JSON.parse(readFileSync(resolve(packageRoot, "package.json"), "utf8")) as {
    name?: string
    version?: string
  }
  if (packageJson.name !== sourcePackageJson.name || packageJson.version !== sourcePackageJson.version) {
    throw new Error("Packed package metadata is incorrect")
  }

  console.log("Packed artifact passed Bun/Node root imports and React/Solid JSX consumer checks")
} finally {
  rmSync(temporaryRoot, { recursive: true, force: true })
}
