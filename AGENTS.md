# AGENTS.md

## Infrastructure access

- If `.infra/` exists, read its `README.md` and connection details before accessing project infrastructure. Keep machine-specific details and credentials out of tracked files.

## Code

- Use descriptive names and straightforward control flow. Let the code explain what it does. Comment on the reason behind a choice or a constraint when the code cannot explain it.
- Don't use nested ternaries.
- Run the formatter after every code edit. Run the relevant builds and tests for meaningful changes. Report any verification you could not complete.
- Keep changes within the task. If a refactor would materially improve the solution, stop before refactoring and propose its scope and trade-offs to the user.
- Keep platform boundaries clear. Share platform-independent logic and put platform-specific behavior in the module that owns that platform.
- Use Conventional Commits. Add the feature in parentheses when helpful, for example `feat(auth): add username sign-in`.

## Documentation

- Keep the root README as a short project overview. Add module documentation when someone needs it to build, run, troubleshoot, or integrate the module.
- Record shared contracts once. Keep local implementation rationale beside the code. Omit file tours, UI inventories, and routine verification logs.
- Track active requirements, decisions, and open work in the root `STATUS.json` (run `python3 tools/status/generate.py` to validate and rebuild `.local/status.html`). Summarize completed outcomes briefly in `WORK-DONE.md`.
- For documentation cleanups, use the [trimming guide](docs/trimming.md).
