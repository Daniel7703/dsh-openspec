> **DeepSeek Harness integration.** The `openspec` CLI is bundled with this DeepSeek Harness plugin and exposed as the `openspec` tool. Wherever these instructions tell you to run `openspec <arguments>`, call the `openspec` tool with `{"args": ["<arguments>", ...]}` instead of running it in a shell, for example `{"args": ["status", "--change", "my-change", "--json"]}`. The tool runs in the session working directory and returns the exit code, stdout, and stderr. Do not assume `openspec` is on PATH. The tool has no interactive TTY, so pass every option explicitly: for initialization use `{"args": ["init", "--tools", "none"]}` because this plugin already supplies the skills to DeepSeek Harness. Which workflow skills are available in DeepSeek Harness is controlled by this plugin's `workflows` configuration, not by `openspec config profile` or `openspec update`; if a workflow skill is missing, tell the user which workflow id to enable in the plugin configuration.

# When the project check fails

If an OpenSpec JSON error has `recovery: agent`, follow its `fix`, tell the user what you did, and retry the failed command. If recovery fails or requires permissions you don't have, stop and report the error. If `recovery: user`, stop and show the user the error and its fix.

If `"root": null` and a `status` error message starts with `Declared in` or `Invalid store declaration in` and names this project's `openspec/config.yaml` (or `config.yml`), the project uses OpenSpec but its declared store cannot be resolved. Stop before writing and show the user that error's `message` and `fix`. Do not follow the branches below.

Otherwise, with no root, what happens next depends on how this workflow was reached:

- **Auto-selected**: you chose this workflow yourself, with no explicit OpenSpec request. Stop using OpenSpec and answer the request as you would with no OpenSpec installed, without mentioning OpenSpec setup.
- **Explicit OpenSpec request**: the user named OpenSpec, named this skill, or invoked this skill by name. Stop before writing and ask how to proceed: set this project up (`openspec init`), target a store they already have (`--store <id>`), or continue without OpenSpec for this request. Wait for their answer.

In both branches, never create the root as a side effect: do not hand-create `openspec/` files, and do not let a command such as `openspec new change` create it.