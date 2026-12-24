> **DeepSeek Harness integration.** The `openspec` CLI is bundled with this DeepSeek Harness plugin and exposed as the `openspec` tool. Wherever these instructions tell you to run `openspec <arguments>`, call the `openspec` tool with `{"args": ["<arguments>", ...]}` instead of running it in a shell, for example `{"args": ["status", "--change", "my-change", "--json"]}`. The tool runs in the session working directory and returns the exit code, stdout, and stderr. Do not assume `openspec` is on PATH. The tool has no interactive TTY, so pass every option explicitly: for initialization use `{"args": ["init", "--tools", "none"]}` because this plugin already supplies the skills to DeepSeek Harness. Which workflow skills are available in DeepSeek Harness is controlled by this plugin's `workflows` configuration, not by `openspec config profile` or `openspec update`; if a workflow skill is missing, tell the user which workflow id to enable in the plugin configuration.

# Answers to common questions

Check an answer against the CLI's own help (`openspec <command> --help`) before you rely on a flag.

## Where things live

- `openspec/specs/<capability>/spec.md`: how the system behaves today, as requirements with scenarios.
- `openspec/changes/<name>/`: one planned change. Usually `proposal.md`, `specs/` (the spec updates), `design.md` (optional), and `tasks.md`.
- `openspec/changes/archive/`: finished changes.
- `openspec/config.yaml`: the project's schema, workflow guidance, and linked presets.

## Checking things

- What is in progress: `openspec list`. The specs: `openspec list --specs`.
- Where one change stands: `openspec status --change "<name>"`.
- Read a change or a spec: `openspec show "<name>"`.
- Check the files are well formed: `openspec validate "<name>"`, or `openspec validate --all`.
- A dashboard of everything: `openspec view` (interactive terminal only; the `openspec` tool has no TTY, so use `openspec list` and `openspec status` instead).

## Setting things up

- Set up a project: `openspec init --tools none` through the `openspec` tool (the plugin already supplies the skills to DeepSeek Harness), or run bare `openspec init` in a terminal to also install project tool files.
- Choose which skills OpenSpec installs for other tools: `openspec config profile <profile>`, then `openspec update`. In DeepSeek Harness, the workflows available as skills are controlled by this plugin's `workflows` configuration.
- Refresh the skills after upgrading OpenSpec: `openspec update`.
- See or change the artifact workflow: `openspec schemas` lists the schemas, `openspec templates` shows where each artifact's template comes from.
- Use the same setup in several projects: share it as a preset.

### Set up checks and actions

Configure `lifecycle` in the project's `openspec/config.yaml`, or in the selected store's config. Define each action under `actions` with `instructions` and an optional `title` and `description`. Under `triggers`, add `on`, `action` (the action ID), and `mode`.

Choose `on` based on when the user wants the action to run. Use `change.create.before` or `change.create.completed` for creation, `change.apply.before` or `change.apply.completed` for implementation, and `change.archive.before` or `change.archive.completed` for archiving. Create completes before the first planning artifact. Use `auto` to run the action automatically or `suggest` to ask first.

Preserve existing actions and triggers. Confirm the proposed configuration with the user before editing. Validate it with `openspec lifecycle actions`, adding `--store <id>` for a selected store.

## Stores

A store is a separate OpenSpec repository registered on this machine, for specs that live outside the code. `openspec store --help` lists its commands. Most commands accept `--store <id>` to work in a store instead of this project.

## Something is wrong

- Run `openspec doctor` and read what it reports.
- To tell the maintainers, use `openspec feedback "<message>"`, after the user approves the message.
