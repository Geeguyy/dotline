# AGENTS.md

Instructions for AI coding agents working with this repository.

dotline is a local web app for building, testing and versioning AI workflows. The backend is TypeScript run directly by Node.js, the pages are JavaScript, HTML and CSS, and data is stored in SQLite and local files. Its settings start with `DOTLINE_`.

## Install dotline

Follow these steps in order when the user asks you to install or start dotline. If a result differs from what is described, stop and tell the user what you saw.

### Rules

- Ask before installing or upgrading any program, including Node.js.
- Never stop another process to free a port. Use a different port.
- Never delete, move or overwrite an existing `~/dotline` data folder. It holds the user's accounts and projects.
- Never read, print or repeat the setup secret or a password. The user enters them.
- Do not create the account, accept a sign-in or connect an AI provider for the user.
- Never clone this repository into `~/dotline`. That folder is where the app keeps its data. Use a folder named `dotline-app`.
- Do not use `sudo`.

### 1. Check the computer

```bash
uname -s
node --version
git --version
test ! -d "$HOME/dotline" || ls -d "$HOME/dotline"
lsof -nP -iTCP:8983 -sTCP:LISTEN || true
```

- `uname -s` should print `Darwin` (macOS). Other systems have not been tested: tell the user and ask whether to go on.
- Node.js must be version 26 or later. If it is missing or older, ask the user how they want to install it.
- If `~/dotline` exists, it may hold data. Tell the user, suggest a backup, and ask before you start dotline with existing data, because a newer version updates that database and an older version may not open it afterwards. For a separate evaluation, use a new `DOTLINE_DATA_DIR` outside the repository instead.
- If `lsof` prints nothing, port 8983 is free. If it prints a process, use another free port, such as 9000, in the steps below.

### 2. Install

If the repository is not cloned yet:

```bash
git clone https://github.com/Geeguyy/dotline.git dotline-app
cd dotline-app
```

Then, from the root of the repository:

```bash
npm ci
```

It should finish without errors. Use `npm ci`, not `npm install`, so that `package-lock.json` stays unchanged.

### 3. Start

Run this as a background process, or in a terminal that stays open:

```bash
npm start
```

With another port:

```bash
DOTLINE_PORT=9000 npm start
```

The output should say `dotline is open at http://127.0.0.1:8983`, with the port you chose. The line `.env not found. Continuing without it.` is normal.

### 4. Check that it answers

```bash
curl -s -o /dev/null -w "%{http_code}\n" http://127.0.0.1:8983
```

Use the same port chosen in step 3. `200` or `302` means that dotline is running.

### 5. Hand over to the user

Stop here and tell the user to:

1. Open the address in their browser.
2. On a new install, run the `cat …/setup-secret.txt` command from the start output in their own terminal, and paste the secret into the Setup page. Give them the command, but do not run it yourself.
3. Create their account and name the workspace. The password needs at least 10 characters and cannot be recovered.
4. Connect Claude Code or Codex, or press **Skip for now**.
5. Press **Switch to Engineering**, then **New project**.

Also tell them how to stop dotline (`Ctrl+C`, or how to stop the process that you started) and that `npm start` opens it again.

## Work on the code

| Path | What it holds |
| :--- | :--- |
| `server/` | Backend and API |
| `studio/` | Engineering workspace pages |
| `web/` | Sign-in, setup and Platform Admin pages |
| `agents/` | The app's own agents |
| `mcp.ts` | MCP entry point |
| `tests/` | Server tests |
| `scripts/` | Maintenance and check scripts |

Run the tests:

```bash
npm test
npm run test:pages
```

`npm test` runs the whole server suite one file at a time and takes a while. For a small change, run the related file first: `node --test tests/<name>.test.ts`. Legacy database compatibility tests may fail if their old sample fixtures are absent. Report such failures separately; do not skip or weaken checks to hide them.

- Keep changes small and limited to the request. Do not refactor unrelated code.
- Add or update a test when behavior changes.
- Never weaken a check or a human approval step to make a test pass.
- When trying the app during development, use a separate data folder outside this repository: `DOTLINE_DATA_DIR=/path/to/test-data DOTLINE_PORT=9000 npm start`.
- Do not commit databases, `.env`, secrets or personal data. Run `npm run audit:repo` before committing.
- Ask before adding a dependency, pushing or merging.
