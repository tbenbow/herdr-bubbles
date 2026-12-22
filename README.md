# Bubbles

A [Herdr](https://herdr.dev) mod: a readable chat view for a Claude Code terminal. Claude's replies render as markdown, its questions become a form, and your answers, message and attachments go back as one reply.

<img src="preview.png" alt="Bubbles" width="640">

## Install

Ask your agent in Herdr to add this mod from this repo's URL, or copy `mods/bubbles/` into `~/.config/herdr-app/mods/`.

Requires `jq` on your PATH. Clipboard image paste is macOS-only.

Open it from the command palette: **Bubbles** splits a pane to the right of the focused Claude terminal.

## Setup

Two things live outside the mod. Without the first, the pane stays empty.

### 1. Label each session with its transcript

Add this hook to `~/.claude/settings.json`. It runs when a Claude Code session starts or resumes inside Herdr, and tells the mod which transcript belongs to which terminal.

```json
{
  "hooks": {
    "SessionStart": [
      {
        "hooks": [
          {
            "type": "command",
            "command": "p=$(jq -r '.transcript_path // empty'); [ -n \"$HC_TERMINAL_ID\" ] && [ -n \"$p\" ] && hc label \"$HC_TERMINAL_ID\" \"claude.transcript=$p\" >/dev/null 2>&1; true"
          }
        ]
      }
    ]
  }
}
```

Sessions already running need a restart or `/resume` to pick it up.

### 2. Teach Claude the questions format

Add this to `~/.claude/CLAUDE.md` so questions arrive in a form the mod can turn into fields. Without it the reader still works; you just get no forms.

````markdown
## Questions

When a turn ends with questions or decisions for me, put them last in a fenced `questions` block. Numbered lines are questions; indented `-` lines are the options for a choice question; a question without options is open-ended. Keep each to one line.

```questions
1. Which auth approach?
   - A: server sessions
   - B: JWT
2. What should the table be called?
```

Ask every question you need answered through this block, not in prose. Put your recommended option first.

My reply restates each question with its answer.
````

## Optional: a side-panel toggle

To keep it in a side panel instead of a split pane, add a block with `"content": { "mod": "bubbles" }` to a personal layout and a button that shows it. Without `props.terminal`, the mod follows the focused terminal. `mods/bubbles/chat.svg` is an icon for the button.

## What it does on your machine

- Reads the Claude Code transcript of the terminal it is bound to (under `~/.claude/projects/`).
- Runs `tail`, `jq`, `hc send` and, for pasted images, `osascript`.
- Writes pasted images to `/tmp`.
- No network access.

See [RECIPE.md](RECIPE.md) for how it is built.
