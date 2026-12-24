/**
 * Regenerates the bundled OpenSpec workflow skills from the installed
 * `@fission-ai/openspec` package.
 *
 * The generated skills are adapted for DeepSeek Harness:
 * - every Markdown file gets the harness preamble explaining that the CLI is
 *   invoked through the `openspec` tool;
 * - `/opsx:<workflow>` command references become DSH `/openspec-*` skill names;
 * - interactive-only guidance (config profile/update, CLI install checks,
 *   the TUI dashboard) is rewritten to match this plugin.
 *
 * Run with `npm run generate` after changing the OpenSpec dependency.
 */
import { mkdir, readFile, rm, writeFile } from 'node:fs/promises'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const require = createRequire(import.meta.url)
const openspecMain = require.resolve('@fission-ai/openspec')
const packageRoot = join(dirname(openspecMain), '..')
const openspecPackage = JSON.parse(await readFile(join(packageRoot, 'package.json'), 'utf8'))

// The package's exports map exposes only its entry point, so the skill
// template modules are loaded by file path from the installed package.
const { generateSkillFiles, getSkillTemplates } = await import(
  pathToFileURL(join(packageRoot, 'dist/core/shared/skill-generation.js')).href
)
const { CORE_WORKFLOWS } = await import(
  pathToFileURL(join(packageRoot, 'dist/core/profiles.js')).href
)

const ROUTER_WORKFLOW = 'router'

/** OpenSpec workflow id -> DSH skill name (from OpenSpec 2.4.2). */
const WORKFLOW_TO_SKILL = {
  explore: 'openspec-explore',
  new: 'openspec-new-change',
  continue: 'openspec-continue-change',
  apply: 'openspec-apply-change',
  update: 'openspec-update-change',
  ff: 'openspec-ff-change',
  sync: 'openspec-sync-specs',
  archive: 'openspec-archive-change',
  'bulk-archive': 'openspec-bulk-archive-change',
  verify: 'openspec-verify-change',
  onboard: 'openspec-onboard',
  propose: 'openspec-propose',
}

const HARNESS_NOTE = [
  '> **DeepSeek Harness integration.** The `openspec` CLI is bundled with this',
  'DeepSeek Harness plugin and exposed as the `openspec` tool. Wherever these',
  'instructions tell you to run `openspec <arguments>`, call the `openspec` tool',
  'with `{"args": ["<arguments>", ...]}` instead of running it in a shell, for',
  'example `{"args": ["status", "--change", "my-change", "--json"]}`. The tool',
  'runs in the session working directory and returns the exit code, stdout, and',
  'stderr. Do not assume `openspec` is on PATH. The tool has no interactive TTY,',
  'so pass every option explicitly: for initialization use',
  '`{"args": ["init", "--tools", "none"]}` because this plugin already supplies',
  'the skills to DeepSeek Harness. Which workflow skills are available in',
  'DeepSeek Harness is controlled by this plugin\'s `workflows` configuration,',
  'not by `openspec config profile` or `openspec update`; if a workflow skill is',
  'missing, tell the user which workflow id to enable in the plugin configuration.',
].join(' ')

const ONBOARD_INSTALL_BLOCK = [
  '```bash',
  '# Unix/macOS',
  'openspec --version 2>&1 || echo "CLI_NOT_INSTALLED"',
  '# Windows (PowerShell)',
  '# if (Get-Command openspec -ErrorAction SilentlyContinue) { openspec --version } else { echo "CLI_NOT_INSTALLED" }',
  '```',
  '',
  '**If CLI not installed:**',
  '> OpenSpec CLI is not installed. Install it first, then come back to `/opsx:onboard`.',
  '',
  'Stop here if not installed.',
].join('\n')

const ONBOARD_INSTALL_REPLACEMENT = [
  'Check that the `openspec` tool is available by calling it with `{"args": ["--version"]}`.',
  '',
  '**If the `openspec` tool is unavailable:**',
  '> The OpenSpec CLI is bundled with the DeepSeek Harness OpenSpec plugin, but the `openspec` tool is not available in this session. Enable the plugin, then come back to `/openspec-onboard`.',
  '',
  'Stop here if the tool is unavailable.',
].join('\n')

/** Exact rewrites applied before the `/opsx:` command rewrite. */
const BLOCK_REPLACEMENTS = [
  [ONBOARD_INSTALL_BLOCK, ONBOARD_INSTALL_REPLACEMENT],
]

/** Exact rewrites applied after the `/opsx:` command rewrite. */
const TEXT_REPLACEMENTS = [
  [
    'If the skill is unavailable, explain how to add it using `openspec config profile`, then `openspec update`.',
    'If the skill is unavailable, explain which workflow to enable in the DeepSeek Harness OpenSpec plugin configuration (`workflows`).',
  ],
  [
    'If Apply is unavailable, tell the user how to enable it with `openspec config profile` and `openspec update`, and pause the tutorial here.',
    'If Apply is unavailable, tell the user which workflow to enable in the DeepSeek Harness OpenSpec plugin configuration (`workflows`), and pause the tutorial here.',
  ],
  [
    '- If the required skill is unavailable, stop at that step and tell the user which skill to add using `openspec config profile`, then `openspec update`.',
    '- If the required skill is unavailable, stop at that step and tell the user which workflow to enable in the DeepSeek Harness OpenSpec plugin configuration (`workflows`).',
  ],
  [
    '- A dashboard of everything: `openspec view`.',
    '- A dashboard of everything: `openspec view` (interactive terminal only; the `openspec` tool has no TTY, so use `openspec list` and `openspec status` instead).',
  ],
  [
    '- Set up a project, or add an agent to it: `openspec init`.',
    '- Set up a project: `openspec init --tools none` through the `openspec` tool (the plugin already supplies the skills to DeepSeek Harness), or run bare `openspec init` in a terminal to also install project tool files.',
  ],
  [
    '- Choose which skills are installed: `openspec config profile`, then `openspec update` in each project.',
    '- Choose which skills OpenSpec installs for other tools: `openspec config profile <profile>`, then `openspec update`. In DeepSeek Harness, the workflows available as skills are controlled by this plugin\'s `workflows` configuration.',
  ],
]

function replaceAll(text, search, replacement) {
  return text.split(search).join(replacement)
}

function adaptBody(text) {
  let result = text
  for (const [search, replacement] of BLOCK_REPLACEMENTS) {
    result = replaceAll(result, search, replacement)
  }
  result = result.replace(/\/opsx:([a-z-]+)/g, (match, id) => {
    const skill = WORKFLOW_TO_SKILL[id]
    return skill === undefined ? match : `/${skill}`
  })
  for (const [search, replacement] of TEXT_REPLACEMENTS) {
    result = replaceAll(result, search, replacement)
  }
  return result
}

function adaptFile(relativePath, content) {
  if (!relativePath.endsWith('.md')) return content
  if (relativePath === 'SKILL.md') {
    const match = /^---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/u.exec(content)
    if (match === null) throw new Error(`generated SKILL.md has no YAML frontmatter`)
    const frontmatter = match[0].replace(/\r?\n$/, '')
    const body = adaptBody(content.slice(match[0].length)).trimStart()
    return `${frontmatter}\n\n${HARNESS_NOTE}\n\n${body}`
  }
  return `${HARNESS_NOTE}\n\n${adaptBody(content).trimStart()}`
}

const assetsRoot = fileURLToPath(new URL('../assets/', import.meta.url))
const skillsRoot = join(assetsRoot, 'skills')

await rm(skillsRoot, { recursive: true, force: true })

const entries = getSkillTemplates()
const workflows = []
const skills = []

for (const entry of entries) {
  const files = generateSkillFiles(entry.template, openspecPackage.version)
  const targetRoot = join(skillsRoot, entry.dirName)
  for (const [relativePath, content] of files) {
    const target = join(targetRoot, relativePath)
    await mkdir(dirname(target), { recursive: true })
    let adapted = adaptFile(relativePath, content)
    if (entry.workflowId === ROUTER_WORKFLOW && relativePath === 'SKILL.md') {
      // The table is filtered again at activation for the configured
      // workflows; the packaged file keeps every row for regeneration.
      adapted = replaceAll(
        adapted,
        'When the user asks for work, find the row that matches, then use that skill and follow its steps.',
        'When the user asks for work, find the row that matches, then use that skill and follow its steps. Rows for workflows not enabled in this plugin\'s `workflows` configuration are omitted from the loaded skill.',
      )
    }
    await writeFile(target, adapted, 'utf8')
  }
  if (entry.workflowId === ROUTER_WORKFLOW) {
    skills.push({
      name: entry.template.name,
      description: entry.template.description,
      dirName: entry.dirName,
      workflowId: entry.workflowId,
      kind: 'router',
    })
  } else {
    workflows.push(entry.workflowId)
    skills.push({
      name: entry.template.name,
      description: entry.template.description,
      dirName: entry.dirName,
      workflowId: entry.workflowId,
      kind: 'workflow',
    })
  }
}

await mkdir(assetsRoot, { recursive: true })
await writeFile(
  join(assetsRoot, 'manifest.json'),
  `${JSON.stringify({
    openspecVersion: openspecPackage.version,
    coreWorkflows: CORE_WORKFLOWS.filter(id => workflows.includes(id)),
    workflows,
    skills,
  }, null, 2)}\n`,
  'utf8',
)

console.log(`Generated ${skills.length} OpenSpec skills from @fission-ai/openspec@${openspecPackage.version}`)
