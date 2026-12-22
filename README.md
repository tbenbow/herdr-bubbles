# Bubbles

A [Herdr](https://herdr.dev) mod: a readable chat view for a Claude Code terminal. Claude's replies render as markdown, its questions become a form, and your answers, message and attachments go back as one reply.

![Bubbles](preview.png)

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

## Optional: a Bubbles button in the tab bar

Herdr mods can't add a button to the tab bar on their own: the buttons next to Files and Changes are drawn by the `sheet-tabs` mod, and the panel they open is a block in the layout. So the button is wired into a personal copy of each. Ask your agent to "add the Bubbles panel button from the README", or do it by hand. These steps are written against Herdr's stock `main` layout.

1. **Work on personal copies.** If you are still on the shipped layout, clone it and its tab bar, then point the clone at the copied tab bar (replace `"mod": "sheet-tabs"` with `"mod": "my-sheet-tabs"` in `layouts/my-main.json`):

   ```sh
   herdr-app do layout.clone '{"name":"main","as":"my-main"}'
   herdr-app do mod.clone '{"name":"sheet-tabs","as":"my-sheet-tabs"}'
   ```

2. **Add the panel to the layout.** In `layouts/my-main.json`, find the stack with `"id": "panel-body"` and add a child after `changes`:

   ```json
   { "id": "bubbles", "type": "block", "content": { "mod": "bubbles" } }
   ```

3. **Add the button.** In `mods/my-sheet-tabs/main.js`:

   - Make the panel always available. Change
     `const enabled = shared("workspace.panels") ?? ["files", "changes"];` to
     `const enabled = [...(shared("workspace.panels") ?? ["files", "changes"]), "bubbles"];`
   - Reserve room for the label: add `+ 84` to the end of the `panelWidths` sum, and add `|| panel === "bubbles"` to the `iconWidths` filter.
   - Draw it. After the `panelButton("changes", …)` line, add:

     ```js
     .when(panelIcons, el => el.child(panelButton("bubbles", "Bubbles", "mods/bubbles/chat.svg")))
     ```

4. **Check both mods:** `herdr-app check mods/my-sheet-tabs` and `herdr-app check mods/bubbles`.

The button toggles the side panel like Files and Changes do. In the panel the mod has no `terminal` prop, so it follows the Claude session in the tab you are looking at.

Line contents in `sheet-tabs` can change between Herdr versions; if a line above no longer matches, apply the same three changes wherever the Files and Changes buttons are defined.

## What it does on your machine

- Reads the Claude Code transcript of the terminal it is bound to (under `~/.claude/projects/`).
- Runs `tail`, `jq`, `hc send` and, for pasted images, `osascript`.
- Writes pasted images to `/tmp`.
- No network access.

See [RECIPE.md](RECIPE.md) for how it is built.
