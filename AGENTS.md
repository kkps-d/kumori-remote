# AGENTS.md

## Code

- Use descriptive names and straightforward control flow. Let the code explain what it does. Comment on the reason behind a choice or a constraint when the code cannot explain it.
- Don't use nested ternaries.
- Run the formatter after every code edit. Run the relevant builds and tests for meaningful changes. Report any verification you could not complete.
- Keep changes within the task. If a refactor would materially improve the solution, stop before refactoring and propose its scope and trade-offs to the user.
- Keep platform boundaries clear. Share platform-independent logic and put platform-specific behavior in the module that owns that platform.
- Use Conventional Commits. Add the feature in parentheses when helpful, for example `feat(auth): add username sign-in`.

## Documentation

- Write short, readable docs. Keep the index README.md to contain the an overview of the project.
- Give each module their own README.md. Cover purpose, setup, features, and known issues in each of them.
- Give each module a `docs/` directory as well. Keep language-specific tooling and dependencies with the service. Document setup and design there. Use the root `docs/` for material shared across services.
- Maintain `WORK.md` with active requirements, decisions, and work in progress. Move completed or inactive items to `WORK-DONE.md`. Both of these files live in the root of the repository.
