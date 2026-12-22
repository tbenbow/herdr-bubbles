# Bubbles

A pane that sits beside a Claude Code terminal and shows the conversation as readable, rendered markdown instead of terminal text. When Claude asks questions, they become a form; your answers, a free-text message and any attached files go back to the terminal as one message.

![Bubbles](preview.png)

## What you see

Top to bottom, in a pane or side-panel block of any width (content is capped at 720 px and centred):

- **Header strip:** one dim 11 px line naming the terminal the pane is bound to and its title, with a bottom border.
- **Conversation:** the last 8 turns, newest at the bottom, in a vertical scroll area.
  - Each exchange opens with a thin rule with a small ornament and the time the human message was sent (`❦ 9:47 PM`; the date is added when it isn't today).
  - Human messages: a muted, rounded block, 13 px.
  - Claude's text: markdown in the UI font, 16 px at 1.7 line height.
  - Headings are drawn by the mod, not the markdown renderer: bold, 24 / 20 / 17 px for `#` / `##` / `###`, with a rule under the first two. A line that is only `**bold**` counts as a `###`.
  - Tool calls: consecutive calls collapse into one dim 12 px line, "Ran 3 tools", or the call's own description when there is one call that has one. No tool output and no thinking.
  - Answered question blocks: a rounded box listing each question, with the chosen option marked by a filled dot in the accent colour and the others dimmed; notes and open answers appear under the question.
- **Composer:** a bordered card at the end of the conversation.
  - If Claude's latest message ends with a questions block: each question, then radio-style options with an optional note field, or a single answer field for open questions.
  - A message box that grows from 2 to 12 rows.
  - Attached files as removable chips.
  - A row with an Attach button, a status or error line, and a Send button.

All colours come from the current theme.

## How it behaves

- **Which session:** given `props.terminal`, the pane stays on that terminal. Without it, it follows the focused terminal, and clears when you move to a tab whose terminal has no transcript label, so a message can never reach an agent in another tab.
- **Finding the transcript:** the terminal must carry a `claude.transcript` label holding the path of the Claude Code session file. A Claude Code `SessionStart` hook sets it (see the README). With no label the pane shows a short empty state.
- **Refreshing:** the transcript is re-read on a folder watch and on a timer, only while the window is active. The view sticks to the bottom only if you were already there.
- **Questions:** Claude writes them in a fenced block with the language `questions`: numbered lines are questions, indented `-` lines are options, a question without options is open-ended. The form appears only while the block is in the latest assistant turn and nothing follows it.
- **Send** (button, or the message box's submit key) builds one message: an `Answers:` block restating each answered question with its answer, then the free text, then an `Attached files:` list of paths. It is sent with `hc send`, which waits while the terminal holds an unfinished draft; the status line says so. Fields clear only after the send succeeds.
- **Attaching:** drop files on the pane, click Attach for the system picker, or paste an image (the clipboard image is saved to `/tmp/herdr-chat-<time>.png`).
- **Answers in history:** a human message that starts with an `Answers:` block has that block removed and shown on the question box above it instead.
- Agent status is not shown; the pane only reads the transcript.

## Built from

- One mod, `mods/bubbles/`: `main.js` (a `View`), `mod.json` (`"place": "none"`, a palette entry that runs `pane.split {direction: "right", mod: "bubbles"}`), `slim.jq`, and `chat.svg` (a tab-bar icon for layouts that want one).
- `gpui-kit`: `View`, `div`. `gpui-base`: `v_flex`, `h_flex`, `TextView.markdown`, `InputState` + `Input`, `TextareaState` + `Textarea`, `ScrollHandle`.
- `herdr`: `props`, `focused`, `terminals`, `exec`, `hc`, `theme`, `watchFolder`, `window`, `pickFiles`, `appHome`.
- Programs it runs: `sh`, `tail` and `jq` to read the transcript (`tail -n 1500 <file> | jq -c -f slim.jq`), `hc send` to deliver a message, and `osascript` (macOS) to save a pasted clipboard image.
- Files it reads outside its folder: the Claude Code transcript named by the label, under `~/.claude/projects/`. It writes pasted images to `/tmp`.
- No network access.

## Watch out

- **Read through `jq`, not a raw tail.** Transcripts hold base64 screenshots and large tool results; a byte-limited tail fills up with those and the conversation disappears. `slim.jq` keeps only human and assistant text plus tool-call stubs.
- **`TextView` has no per-element styling**, in markdown or HTML mode (HTML ignores `style` attributes and `<style>` blocks). To style a block type, cut it out of the markdown and draw it as native elements, as the headings are.
- **A scroll request only runs on the next layout**, and markdown settles over a few frames, so scroll-to-bottom is requested a few times after an update, each followed by a notify.
- **Props:** read them as `init`'s argument and fall back to `props()`.
- **Option rows need `flex_1().min_w(0)` on the text** or long options run off the card.
- **`hc send` always presses Enter**, so files travel as paths in the message text, not as native image attachments; Claude opens them from the path.
- **Session matching must not be guessed.** Several agents often share a working folder, so "newest transcript in the folder" picks the wrong one. Use the label.
- Messages sent this way arrive wrapped in `<pasted_content>` tags; strip them, and `<system-reminder>` blocks, from human messages.
- Not handled: Claude Code's permission prompts and its built-in question picker stay in the terminal.
- Clipboard image paste is macOS-only.
- **A mod cannot add its own tab-bar button.** The buttons belong to `sheet-tabs` and the panel to the layout; the README lists the edits to personal copies of both.

## Done when

- `herdr-app check mods/bubbles` passes.
- Opened beside a labelled Claude Code terminal, the pane shows the recent conversation with rendered markdown and stays at the bottom as new output arrives.
- A reply ending in a `questions` block shows a form; choosing options, typing a message, dropping a file and pressing Send delivers one message with `Answers:`, the text and `Attached files:` to that terminal, and nothing to any other.
- After answering, the question box shows the chosen option and the human message shows only the free text.
- In a tab whose terminal has no label, the pane shows the empty state and Send does nothing.
