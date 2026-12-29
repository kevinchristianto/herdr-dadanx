# Dadanx, The Orchestrator: design

Date: 2026-12-28. The user chose option B and asked to start building.

## Why

The user runs many projects at once in the Herdr app and forgets each one's milestone, last change and last chat. They want one chat (Dadanx) that hands work to a separate agent per project, with no context mix-ups, plus a right sidebar called "Summary".

## Approaches considered

- A. Everything through Dadanx: one chat, but project details pile up in one context.
- **B. Short tagged reports through Dadanx, full detail in the project's tab. Chosen by the user.**
- C. Handoff only, no reports back.

## Parts

```
~/.dadanx/
  system-prompt.md      Dadanx's prompt (written by the lead)
  project-agent.md      prompt added to project agents (written by the lead)
  config.json           search roots, model for Dadanx, remembered projects
  dadanx.mjs            the command: Node, no dependencies
  collect.mjs           data for the Summary (may be a module of dadanx.mjs)
  pricing.json          USD per million tokens by model, with source and date
  .claude/settings.json settings for Dadanx's own session only
  state/                ledger.jsonl (tasks, reports), session id, parse cache
  backup/               copies of every existing file changed
~/.local/bin/dadanx, dadanx.exe     starters (Git Bash; PowerShell and cmd). The exe is built from
                                    ~/.dadanx/dadanx.cs: a .cmd would let cmd.exe interpret & and %NAME%
~/.config/herdr-app/mods/dadanx/           left card with switch
~/.config/herdr-app/mods/dadanx-summary/   right sidebar
```

Edited, all personal clones: `layouts/herdr-glass.json`, `mods/herdr-glass-spaces`, `mods/herdr-glass-agents`, `keys.json`. Shipped mods are never edited.

### Command

- `projects`: the remembered ones, in config. Seeded only with names a search can't find: ACME = acme-warehouse-system, LAB = lab-numbering, DEPOT = depot-v2 in WSL (its space "DEPOT" is mapped by name, since that space sits at `D:\Projects`).
- Resolution is by exact key, name, alias or location, case-insensitive. Unknown or ambiguous: exit nonzero and list candidates with locations. Never pick one.
- `find <words>`: searches folder names on demand under the roots, `D:\Projects` and `/home/me/Projects` in WSL Ubuntu, both at once, a few seconds at most. Direct children first, two levels deeper only when that finds nothing, skipping node_modules, .git and similar. Lists candidates, locations and why each fits. Dadanx uses a single exact folder name (ignoring case, spaces, dashes, underscores) and says which; anything else it asks the user.
- `add <location> [--name N] [--alias A]`: any form of path, Windows or WSL (`D:\...`, `/home/...`, `/mnt/d/...`, `\\wsl$\...`, `\\wsl.localhost\...`). Checks the folder exists and normalizes it. The same folder again updates its entry. `forget <project>` removes the entry, never files, and refuses while its agent is live.
- A remembered folder that is gone is an error that says to find or ask, never a fallback.
- `send <project> [--new]`: refuses a brief without `Goal:`, `User's words:`, `Context:`, `Done when:` and `Limits:`. Saves the brief, logs it, delivers it to the project's Dadanx agent, else starts one. Must confirm delivery (`first_message.sent` or the `hc send` result) and say so plainly when it failed. No blind resends. `--new` retires the running agent and is refused while that agent is busy.
- Project agents start with a Stop hook (`dadanx stop-check`) that asks once for a report if a brief has none yet.
- WSL agents use `wsl/bash` as their shell (`CLAUDE_CODE_SHELL`), which drops `-l`: login shells there take over a minute because `~/.profile` appends to itself.
- Agent identity is the terminal label `dadanx.project=<key>`. One live agent per project. Claude sessions the user opened themselves are never written to; `status` lists them, and `send` warns when one is working in the same folder.
- Project agents: interactive `claude` in the project folder with the user's normal settings and model, plus `--append-system-prompt-file project-agent.md`. They go in the project's existing space (matched by live terminal folder, not space name), else a new space, without stealing focus. They outlive Dadanx.
- WSL projects: the agent is WSL's own `claude`, started through `wsl.exe` in a normal Herdr terminal. `HC_TERMINAL_ID` is passed in, so `dadanx report` still knows its project; the Windows shim is on WSL's PATH. Nothing is installed or changed in WSL. `find` and `send` may start WSL; the Summary may not.
- `reply <project>`: to the live agent only. A clear error when there is none or it is blocked on a permission prompt. Never `--force`.
- `report`: run by a project agent. The project comes from its own terminal label, never from an argument. Always logged; forwarded to Dadanx as `[Name] status: ...` when it is running. Unforwarded reports are delivered when Dadanx next starts, or shown by `status`.
- `on` / `off`: start or resume Dadanx's own session (same session id, so the chat survives), or stop only its terminal. `off` refuses while Dadanx is working. Project agents and history are untouched by both. Both are idempotent.
- `summary`: one JSON object for the sidebar.

### Dadanx's session

- Its own space "Dadanx", folder `~/.dadanx`, last in the space order so `alt-1..9` keep their meaning.
- Restricted tools: enough to run `dadanx`, read its own folder and ask questions. No Edit or Write. Only `dadanx` commands are pre-approved. No MCP servers.
- The user's global CLAUDE.md, plugins and session hooks (delegation rules, caveman, superpowers, ponytail) must not reach it, since they conflict with its prompt. It must still report agent status to Herdr and keep the user's sign-in.
- Model: `sonnet` by default, set in config.json.

### Summary data

- Read only. Sources: Claude logs in `~/.claude/projects/**` including subagent logs, git, the ledger, and `~/.cache/ccstatusline/usage-*.json` for limits (never read or print `tokenHash`).
- Incremental: cache by file size and offset. A warm run must take about a second.
- WSL: the same scan runs inside WSL, only while it is already running and at most every three minutes (longer than WSL's idle timeout, so it can't keep it awake), or each time while a WSL agent runs. Otherwise the last known data is shown with its age.
- Shows remembered projects and those under the roots with Claude or git activity in the last 30 days.
- Count each API response once: a message id repeats across log lines. Price input, output, cache writes (5m and 1h) and cache reads separately. An unknown model is shown as unpriced, never as zero.
- Prices come from Anthropic's current docs, not memory.
- Milestone, first that exists and is newest: a `report` milestone, a session recap (`away_summary`), the latest session title with the last user prompt, the last commit. Say which, and how old. No model calls.
- Logs may hold secrets: show only short snippets, locally, and strip control characters.

### Summary sidebar

Last child of `work-body` in `herdr-glass`, below the tab bar so the window buttons keep their corner. About 320 px, styled like `panel`. Id `summary`, hidden by default. Cards, top to bottom:

1. **Now:** agents working, needing you, idle; active projects.
2. **Limits:** session and weekly use as bars, each with its reset countdown. Say when the data is stale.
3. **Cost:** today, 7 days, this month. Labelled as an estimate at API prices, not a bill.
4. **Projects:** one card each, needs-you first, then by last activity. Name, status, milestone, next step, age, branch and uncommitted count, 7-day cost. Click goes to its space. Expands to last prompt, last commit and open question. Projects idle over 30 days are folded.

### Left sidebar

- A Dadanx card between the brand row and Spaces: name, "The Orchestrator", status, switch. Click opens the chat. It works on the 44 px rail too. Off: a quiet row with the switch.
- Spaces: an agent status mark on each row. The Dadanx space is not listed.
- Agents: Dadanx is not listed, and its project agents show under their own space, not nested under it. A small mark shows which ones Dadanx runs.

### Switch

One switch on the card, also in the command palette. On: start Dadanx, show Summary. Off: hide Summary, stop Dadanx, and the left lists look as they did before. Keys, in the `herdr-glass` section only: `ctrl-shift-d` opens the chat, `ctrl-shift-u` shows or hides Summary. Check both are free first.

### Rules added after review
- **Proof:** a label alone proves nothing, because Herdr brings a terminal back after a reboot as a shell with its labels. Ours is: the label, live, and our own prompt file in the terminal's `argv`. The command and all mods use this test. A leftover terminal is never written to; `send` starts a new agent beside it and says so.
- **Locks:** Windows named pipes, for the project list, each project, and Dadanx itself. Windows frees them when a process ends, so none can go stale. Waiting has a limit and a clear error.
- **Briefs:** each has an ID, logged before delivery with the result after it. Reports name it with `--task`. `status` shows briefs whose delivery was never confirmed, and an identical open brief isn't sent twice.
- **Agents' limits:** a project agent can't run send, reply, add, alias, forget, on or off. Every further line of a report is indented, so it can't pose as another project's report.
- **config.json:** defaults only when the file doesn't exist. A broken file is refused and left alone.
- **forget:** a later project with the same key starts with no history.

### Dadanx Glass
The layout `dadanx-glass` is described in DESIGN-GLASS.md. It uses the same mods as `herdr-glass`, switched by layout props: `projects` (Spaces), `bar` (Tabs, Dadanx), `glass` (Summary), `roomy` (Pane). `dadanx limits` feeds its bar.

## Not doing

Codex, Pi and OpenCode support; other layouts; remote machines (WSL folders on this computer are supported); model-written summaries; alerts beyond Herdr's own.

## Success criteria

1. `herdr-app check` passes for every new or changed mod, and `herdr-app status` shows no errors.
2. Automated tests (`node --test`) cover project resolution, brief validation, response dedupe and pricing, incremental parsing, and milestone choice.
3. Real end-to-end run on two throwaway projects at once: each agent gets only its own brief, does it, and its report arrives under the right name.
4. Ambiguous and unknown project names are refused.
5. Off, then on, keeps Dadanx's chat, and project agents keep running.
6. Cost and limits agree with an independent count and with the status line.
7. Screenshots of on, off, and the narrow rail look right.
8. WSL: a throwaway WSL project gets its brief, shows its status in Herdr, and its report arrives. Its data is in the Summary, without starting WSL to refresh.
9. Finding: exact, partial, none, the same name on both sides, every path form, a missing and a gone folder are tested. Dadanx, asked about a made-up project, asks where it is.
