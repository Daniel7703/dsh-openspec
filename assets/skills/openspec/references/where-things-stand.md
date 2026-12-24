> **DeepSeek Harness integration.** The `openspec` CLI is bundled with this DeepSeek Harness plugin and exposed as the `openspec` tool. Wherever these instructions tell you to run `openspec <arguments>`, call the `openspec` tool with `{"args": ["<arguments>", ...]}` instead of running it in a shell, for example `{"args": ["status", "--change", "my-change", "--json"]}`. The tool runs in the session working directory and returns the exit code, stdout, and stderr. Do not assume `openspec` is on PATH. The tool has no interactive TTY, so pass every option explicitly: for initialization use `{"args": ["init", "--tools", "none"]}` because this plugin already supplies the skills to DeepSeek Harness. Which workflow skills are available in DeepSeek Harness is controlled by this plugin's `workflows` configuration, not by `openspec config profile` or `openspec update`; if a workflow skill is missing, tell the user which workflow id to enable in the plugin configuration.

# Where things stand

Use this when the user asks where things stand or what to do next. Look before you answer:

- `openspec list --json` lists the changes in progress.
- `openspec status --change "<name>" --json` shows which parts of a change's plan exist and what comes next. `openspec status --all --json` does this for every change.
- `openspec show "<name>"` prints a change or a spec.
- If the user names a store, add `--store <id>` to each of these. `openspec store list --json` lists the stores.

Say where things stand in a sentence or two, name the next step and the skill that does it, and offer to do it. Do not start it until they say so.
