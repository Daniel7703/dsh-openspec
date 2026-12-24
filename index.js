/**
 * DeepSeek Harness plugin that brings OpenSpec spec-driven development into
 * every session:
 *
 * - registers OpenSpec's bundled workflow skills (propose, explore, apply,
 *   archive, ...) with the DSH skill registry, so they appear in the model
 *   catalog and as `/openspec-propose` style user invocations;
 * - registers an `openspec` model tool that runs the bundled OpenSpec CLI in
 *   the session working directory, so no global install is required.
 *
 * The skills in `assets/` are generated from the `@fission-ai/openspec`
 * dependency by `scripts/generate-skills.mjs`.
 */
import { spawn } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, isAbsolute, join, resolve, sep } from 'node:path'
import { fileURLToPath } from 'node:url'

/** Cordis plugin identity. */
export const name = 'dsh-openspec'

/** Services the plugin needs: skills registry, tools registry, session directory. */
export const inject = ['skills', 'tools', 'workingDirectory']

const PROVIDER = 'dsh-openspec'
/** Bundled rank: project, custom and user skills of the same name win. */
const BUNDLED_SKILL_RANK = 600

const PACKAGE_ROOT = dirname(fileURLToPath(import.meta.url))
const ASSETS_ROOT = join(PACKAGE_ROOT, 'assets')
const MANIFEST_PATH = join(ASSETS_ROOT, 'manifest.json')

const DEFAULT_TIMEOUT_MS = 120_000
const MAX_OUTPUT_CHARS = 512 * 1024

/** Resolve one openSpec CLI method to the bundled executable. */
function locateCli() {
  const require = createRequire(import.meta.url)
  let main
  try {
    main = require.resolve('@fission-ai/openspec')
  } catch (error) {
    throw new Error(
      `dsh-openspec: cannot resolve the bundled @fission-ai/openspec package (${String(error)}). ` +
      'Run `npm install` in the plugin directory.',
    )
  }
  const bin = join(dirname(main), '..', 'bin', 'openspec.js')
  if (!existsSync(bin)) {
    throw new Error(`dsh-openspec: bundled OpenSpec CLI is missing at ${bin}. Reinstall the plugin dependencies.`)
  }
  return bin
}

/** Read and validate the generated skill manifest. */
function loadManifest() {
  let manifest
  try {
    manifest = JSON.parse(readFileSync(MANIFEST_PATH, 'utf8'))
  } catch (error) {
    throw new Error(
      `dsh-openspec: cannot read the bundled skill manifest at ${MANIFEST_PATH} (${String(error)}). ` +
      'Run `npm run generate` in the plugin directory.',
    )
  }
  if (manifest === null || typeof manifest !== 'object'
    || !Array.isArray(manifest.workflows) || !Array.isArray(manifest.skills)) {
    throw new Error(`dsh-openspec: invalid skill manifest at ${MANIFEST_PATH}`)
  }
  return manifest
}

/** Resolve and validate the plugin configuration against the manifest. */
function resolveConfig(rawConfig, manifest) {
  const config = rawConfig ?? {}
  if (typeof config !== 'object' || config === null || Array.isArray(config)) {
    throw new Error('dsh-openspec: config must be a mapping')
  }

  const available = new Set(manifest.workflows)
  const requested = config.workflows ?? manifest.coreWorkflows
  if (!Array.isArray(requested) || requested.some(id => typeof id !== 'string')) {
    throw new Error('dsh-openspec: config.workflows must be an array of OpenSpec workflow ids')
  }
  const unknown = requested.filter(id => !available.has(id))
  if (unknown.length > 0) {
    throw new Error(
      `dsh-openspec: unknown workflow(s) ${unknown.map(id => JSON.stringify(id)).join(', ')}. ` +
      `Available: ${[...available].join(', ')}`,
    )
  }

  const includeRouter = config.includeRouter ?? true
  if (typeof includeRouter !== 'boolean') {
    throw new Error('dsh-openspec: config.includeRouter must be a boolean')
  }

  const timeoutMs = config.timeoutMs ?? DEFAULT_TIMEOUT_MS
  if (typeof timeoutMs !== 'number' || !Number.isFinite(timeoutMs) || timeoutMs <= 0) {
    throw new Error('dsh-openspec: config.timeoutMs must be a positive number')
  }

  const telemetry = config.telemetry ?? true
  if (typeof telemetry !== 'boolean') {
    throw new Error('dsh-openspec: config.telemetry must be a boolean')
  }

  return {
    workflows: new Set(requested),
    includeRouter,
    timeoutMs,
    telemetry,
    skills: manifest.skills,
  }
}

/** Strip a leading YAML frontmatter block; returns the Markdown body. */
function stripFrontmatter(raw, path) {
  const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u.exec(raw)
  if (match === null) throw new Error(`dsh-openspec: ${path} has no YAML frontmatter`)
  return raw.slice(match[0].length).trim()
}

/**
 * Build the skill candidates and definitions selected by the configuration.
 * The files are read once at activation, so a provider lookup is cheap.
 */
function loadSkills(ctx, settings) {
  const enabledNames = new Set(
    settings.skills
      .filter(skill => skill.kind === 'workflow' && settings.workflows.has(skill.workflowId))
      .map(skill => skill.name),
  )
  const entries = []
  for (const skill of settings.skills) {
    if (skill.kind === 'router') {
      if (!settings.includeRouter || settings.workflows.size === 0) continue
    } else if (!settings.workflows.has(skill.workflowId)) {
      continue
    }
    if (typeof skill.name !== 'string' || typeof skill.description !== 'string' || typeof skill.dirName !== 'string') {
      throw new Error('dsh-openspec: invalid skill entry in manifest')
    }
    const skillDir = join(ASSETS_ROOT, 'skills', skill.dirName)
    const skillPath = join(skillDir, 'SKILL.md')
    let raw
    try {
      raw = readFileSync(skillPath, 'utf8')
    } catch (error) {
      ctx.logger.warn(`dsh-openspec: skipping skill "${skill.name}": cannot read ${skillPath} (${String(error)})`)
      continue
    }
    let content = stripFrontmatter(raw, skillPath)
    if (skill.kind === 'router') {
      // Keep the router's "Pick the skill" table aligned with the workflows
      // this plugin actually registered; drop rows for disabled workflows.
      content = content
        .split('\n')
        .filter((line) => {
          const match = /^\|.*\| `\/(openspec-[a-z0-9-]+)` \|$/u.exec(line.trim())
          return match === null || enabledNames.has(match[1])
        })
        .join('\n')
    }
    const resourceBase = { kind: 'directory', path: skillDir.split(sep).join('/') }
    const summary = {
      name: skill.name,
      description: skill.description,
      invocation: { modelInvocable: true, userInvocable: true },
      provider: PROVIDER,
      source: 'bundled',
      path: skillPath,
      resourceBase,
    }
    entries.push({
      candidate: { ...summary, rank: BUNDLED_SKILL_RANK, locator: skill.name },
      definition: { ...summary, content },
    })
  }
  return entries
}

/** Register the selected OpenSpec skills as a bundled skill provider. */
function registerSkills(ctx, settings) {
  const entries = loadSkills(ctx, settings)
  if (entries.length === 0) return
  const byName = new Map(entries.map(entry => [entry.candidate.name, entry]))

  ctx.skills.registerProvider(() => ({
    name: PROVIDER,
    async list() {
      return { candidates: entries.map(entry => entry.candidate), complete: true }
    },
    async get(candidate) {
      const entry = byName.get(candidate.name)
      if (entry === undefined) return undefined
      return { ...entry.definition }
    },
  }))
  ctx.logger.info(`dsh-openspec: registered ${entries.length} OpenSpec skill(s)`)
}

/** Runner that captures bounded output and observes cancellation and timeout. */
function runCli(cliBin, cliArgs, cwd, timeoutMs, signal, telemetry) {
  return new Promise((resolvePromise, rejectPromise) => {
    let child
    try {
      child = spawn(process.execPath, [cliBin, ...cliArgs], {
        cwd,
        env: {
          ...process.env,
          // Under Desktop the host executable is Electron: it runs a script as
          // Node only with this variable.
          ELECTRON_RUN_AS_NODE: '1',
          NO_COLOR: '1',
          FORCE_COLOR: '0',
          ...(telemetry ? {} : { OPENSPEC_TELEMETRY: '0' }),
        },
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
      })
    } catch (error) {
      rejectPromise(new Error(`dsh-openspec: cannot start the bundled CLI: ${String(error)}`))
      return
    }

    let stdout = ''
    let stderr = ''
    let truncated = false
    let timedOut = false
    let killTimer

    const append = (current, chunk) => {
      if (current.length >= MAX_OUTPUT_CHARS) {
        truncated = true
        return current
      }
      const next = current + chunk
      if (next.length > MAX_OUTPUT_CHARS) {
        truncated = true
        return next.slice(0, MAX_OUTPUT_CHARS)
      }
      return next
    }

    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', chunk => { stdout = append(stdout, chunk) })
    child.stderr.on('data', chunk => { stderr = append(stderr, chunk) })

    const terminate = () => {
      if (child.killed) return
      try {
        child.kill('SIGTERM')
      } catch {
        return
      }
      killTimer = setTimeout(() => {
        try { child.kill('SIGKILL') } catch { /* already gone */ }
      }, 2_000)
      killTimer.unref?.()
    }

    const timeout = setTimeout(() => {
      timedOut = true
      terminate()
    }, timeoutMs)

    const onAbort = () => terminate()
    if (signal.aborted) {
      terminate()
    } else {
      signal.addEventListener('abort', onAbort, { once: true })
    }

    const cleanup = () => {
      clearTimeout(timeout)
      clearTimeout(killTimer)
      signal.removeEventListener('abort', onAbort)
    }

    child.on('error', (error) => {
      cleanup()
      rejectPromise(new Error(`dsh-openspec: cannot run the bundled CLI: ${error.message}`))
    })

    child.on('close', (code, killSignal) => {
      cleanup()
      if (signal.aborted) {
        rejectPromise(signal.reason instanceof Error ? signal.reason : new DOMException('Aborted', 'AbortError'))
        return
      }
      let exitCode = code
      if (exitCode === null) exitCode = timedOut ? 124 : 1
      if (killSignal !== null && code === null && !timedOut) exitCode = 1
      resolvePromise({ exitCode, stdout, stderr, timedOut, truncated })
    })
  })
}

/** Model-facing `openspec` tool definition. */
function createTool(ctx, settings, cliBin) {
  const outputSchema = {
    type: 'object',
    properties: {
      cwd: { type: 'string' },
      exitCode: { type: 'integer' },
      stdout: { type: 'string' },
      stderr: { type: 'string' },
      timedOut: { type: 'boolean' },
      truncated: { type: 'boolean' },
    },
    required: ['cwd', 'exitCode', 'stdout', 'stderr', 'timedOut', 'truncated'],
    additionalProperties: false,
  }
  const quoteArg = arg => /^[A-Za-z0-9_./:=@%+-]+$/u.test(arg)
    ? arg
    : `'${arg.replaceAll("'", "'\\''")}'`

  return {
    name: 'openspec',
    description:
      'Run the bundled OpenSpec CLI for spec-driven development in the current project. ' +
      'Pass the CLI arguments without the `openspec` prefix, for example ' +
      '{"args": ["status", "--change", "my-change", "--json"]}. ' +
      'Prefer commands that support `--json` and pass every option explicitly: the tool has no interactive TTY, ' +
      'so prompts cannot be answered (use `init --tools none` to initialize a project). ' +
      'Returns the working directory, exit code, stdout, and stderr of the command, and flags output that was ' +
      'truncated (over 512K characters per stream) or the command that timed out.',
    parameters: {
      type: 'object',
      properties: {
        args: {
          type: 'array',
          items: { type: 'string' },
          description:
            'OpenSpec CLI arguments, without the leading `openspec` command, e.g. ' +
            '["list", "--json"] or ["instructions", "specs", "--change", "my-change", "--json"].',
        },
        cwd: {
          type: 'string',
          description:
            'Optional working directory for the command. Relative paths resolve against the session working directory. ' +
            'Defaults to the session working directory.',
        },
      },
      required: ['args'],
      additionalProperties: false,
    },
    output: {
      schema: outputSchema,
      render(args, value) {
        const lines = [
          `$ openspec ${args.args.map(quoteArg).join(' ')}`,
          `cwd: ${value.cwd}`,
        ]
        if (value.stdout.length > 0) {
          lines.push('', value.stdout.trimEnd())
        }
        if (value.stderr.length > 0) {
          lines.push('', '[stderr]', value.stderr.trimEnd())
        }
        const notes = []
        if (value.timedOut) notes.push(`timed out after ${settings.timeoutMs} ms`)
        if (value.truncated) notes.push('output truncated')
        lines.push(
          '',
          `exit code: ${value.exitCode}${notes.length > 0 ? ` (${notes.join(', ')})` : ''}`,
        )
        return [{ type: 'text', text: lines.join('\n') }]
      },
    },
    async execute(args, exec) {
      if (args === null || typeof args !== 'object' || Array.isArray(args)) {
        throw new Error('openspec: arguments must be an object with an `args` array')
      }
      const cliArgs = args.args
      if (!Array.isArray(cliArgs) || cliArgs.length === 0 || cliArgs.some(item => typeof item !== 'string')) {
        throw new Error('openspec: `args` must be a non-empty array of strings')
      }
      if (args.cwd !== undefined && typeof args.cwd !== 'string') {
        throw new Error('openspec: `cwd` must be a string')
      }
      const base = exec.agent === undefined
        ? process.cwd()
        : await ctx.workingDirectory.ensure(exec.agent, exec.signal)
      const cwd = args.cwd === undefined || args.cwd === ''
        ? base
        : (isAbsolute(args.cwd) ? args.cwd : resolve(base, args.cwd))
      if (!existsSync(cwd)) {
        throw new Error(`openspec: working directory does not exist: ${cwd}`)
      }

      const result = await runCli(cliBin, cliArgs, cwd, settings.timeoutMs, exec.signal, settings.telemetry)
      return { cwd, ...result }
    },
  }
}

/**
 * Activate the plugin: register the OpenSpec skills and the CLI tool.
 * @param ctx - Cordis context carrying `skills`, `tools`, and `workingDirectory`.
 * @param config - Optional `{ workflows, includeRouter, timeoutMs, telemetry }`.
 */
export function apply(ctx, config = {}) {
  const manifest = loadManifest()
  const settings = resolveConfig(config, manifest)
  const cliBin = locateCli()

  registerSkills(ctx, settings)
  ctx.tools.register(createTool(ctx, settings, cliBin))
  ctx.logger.info(`dsh-openspec: ready (OpenSpec ${manifest.openspecVersion})`)
}
