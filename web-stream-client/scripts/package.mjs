import { spawnSync, execFileSync } from "node:child_process"
import { createHash } from "node:crypto"
import { createReadStream } from "node:fs"
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseArgs } from "node:util"

const workspace = path.resolve(import.meta.dirname, "..")
const repository = path.resolve(workspace, "..")
const { values } = parseArgs({ options: { version: { type: "string" } } })
const version = values.version
if (
  !version ||
  version !== version.trim() ||
  !/^\d+\.\d+\.\d+(?:-[A-Za-z0-9]+(?:[.-][A-Za-z0-9]+)*)?$/.test(version)
) {
  throw new Error("Pass --version with a release label such as 0.1.0-alpha.1.")
}

function capture(command, args) {
  return execFileSync(command, args, { cwd: repository, encoding: "utf8" }).trim()
}

const commit = capture("git", ["rev-parse", "HEAD"])
const dirty = Boolean(capture("git", ["status", "--porcelain", "--untracked-files=normal"]))
const npm = process.platform === "win32" ? "npm.cmd" : "npm"
// npm.cmd requires a shell on Windows; all command arguments here are fixed.
const build = spawnSync(npm, ["run", "build", "--", "--base", "/"], {
  cwd: workspace,
  stdio: "inherit",
  shell: process.platform === "win32",
})
if (build.error) throw build.error
if (build.status !== 0) throw new Error(`Viewer build failed (${build.status}).`)

const name = `web-stream-client-${version}-static`
const output = path.join(workspace, "dist")
const temporary = await mkdtemp(path.join(tmpdir(), "kumori-viewer-"))
const archive = path.join(output, `${name}.tar.gz`)
try {
  const staging = path.join(temporary, name)
  await mkdir(output, { recursive: true })
  await mkdir(staging)
  await cp(path.join(workspace, "ui/dist"), path.join(staging, "site"), { recursive: true })
  await cp(path.join(workspace, "docs/distribution.md"), path.join(staging, "README.md"))
  await cp(path.join(workspace, "scripts/serve.go"), path.join(staging, "serve.go"))
  const ui = JSON.parse(await readFile(path.join(workspace, "ui/package.json"), "utf8"))
  await writeFile(
    path.join(staging, "release.json"),
    JSON.stringify(
      {
        component: "web-stream-client",
        version,
        source_version: ui.version,
        source_commit: commit,
        source_dirty: dirty,
        built_at: new Date().toISOString(),
        node: process.version,
        base: "/",
      },
      null,
      2,
    ) + "\n",
  )
  execFileSync("tar", ["-czf", archive, "-C", temporary, name], { stdio: "inherit" })
  const hash = createHash("sha256")
  for await (const chunk of createReadStream(archive)) hash.update(chunk)
  await writeFile(`${archive}.sha256`, `${hash.digest("hex")}  ${path.basename(archive)}\n`)
  console.log(archive)
} finally {
  await rm(temporary, { recursive: true, force: true })
}
