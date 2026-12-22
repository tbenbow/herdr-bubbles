// Bubbles: renders a Claude Code transcript beside its terminal; questions become a form.
import { View, div } from "gpui-kit";
import { v_flex, h_flex, InputState, Input, TextareaState, Textarea, TextView, ScrollHandle } from "gpui-base";
import { props, focused, terminals, exec, hc, theme, watchFolder, window, pickFiles, appHome } from "herdr";

// --- pure ---
const TURNS = 8;
const LABEL = "claude.transcript";

function parseTranscript(text) {
  const turns = [];
  let ai = null;
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    let o;
    try { o = JSON.parse(line); } catch { continue; }
    if (!o || o.isSidechain || o.isMeta) continue;
    if (o.type !== "user" && o.type !== "assistant") continue;
    const c = o.message?.content;
    const blocks = typeof c === "string" ? [{ type: "text", text: c }] : Array.isArray(c) ? c : [];
    if (o.type === "user") {
      const txt = blocks.filter((b) => b?.type === "text").map((b) => b.text)
        .join("\n").replace(/<system-reminder>[\s\S]*?<\/system-reminder>/g, "").replace(/<\/?pasted_content[^>]*>/g, "").trim();
      if (!txt) continue;
      // Answers sent from the form are shown on the questions they answer, not repeated here.
      const m = ai && txt.match(/^Answers:\n((?:\d+\. .*? → .*(?:\n|$))+)([\s\S]*)$/);
      let text = txt;
      if (m) {
        ai.answers = {};
        m[1].trim().split("\n").forEach((l) => { const a = l.match(/^(\d+)\. .*? → (.*)$/); if (a) ai.answers[a[1] - 1] = a[2]; });
        text = m[2].trim();
      }
      turns.push({ role: "user", text, ts: o.timestamp });
      ai = null;
      continue;
    }
    for (const b of blocks) {
      if (b?.type === "text" && b.text?.trim()) {
        if (!ai) turns.push(ai = { role: "assistant", parts: [] });
        ai.parts.push({ type: "text", text: b.text });
      } else if (b?.type === "tool_use") {
        if (!ai) turns.push(ai = { role: "assistant", parts: [] });
        let last = ai.parts[ai.parts.length - 1];
        if (last?.type !== "tools") ai.parts.push(last = { type: "tools", n: 0, desc: null });
        last.n++;
        last.desc = last.n === 1 && b.input?.description ? String(b.input.description) : null;
      }
    }
  }
  return turns;
}

// Splits text into markdown segments and parsed ```questions blocks.
function splitQuestions(text) {
  const out = [];
  const re = /```questions[ \t]*\n([\s\S]*?)(?:\n[ \t]*```|$)/g;
  let at = 0, m;
  while ((m = re.exec(text))) {
    if (m.index > at) out.push({ type: "md", text: text.slice(at, m.index) });
    const items = [];
    for (const l of m[1].split("\n")) {
      let x;
      if ((x = l.match(/^\s*\d+[.)]\s+(.*\S)\s*$/))) items.push({ q: x[1], options: [] });
      else if ((x = l.match(/^\s*[-*]\s+(.*\S)\s*$/)) && items.length) items[items.length - 1].options.push(x[1]);
    }
    out.push({ type: "questions", items });
    at = re.lastIndex;
  }
  if (at < text.length) out.push({ type: "md", text: text.slice(at) });
  return out.filter((s) => s.type === "questions" || s.text.trim());
}

// TextView has no heading styles, so headings (and standalone **bold** lines) render as their own elements.
function splitHeadings(text) {
  const out = [];
  let buf = [], fence = false;
  const flush = () => { if (buf.join("\n").trim()) out.push({ md: buf.join("\n") }); buf = []; };
  for (const line of text.split("\n")) {
    if (/^\s*(```|~~~)/.test(line)) fence = !fence;
    const m = !fence && (line.match(/^(#{1,6})\s+(.+?)\s*#*$/) || line.match(/^()\*\*([^*]+)\*\*:?$/));
    if (m) { flush(); out.push({ h: m[1].length || 3, text: m[2].replace(/[*`]/g, "") }); }
    else buf.push(line);
  }
  flush();
  return out;
}

// "10:52 AM", with the date in front when it isn't today.
function when(ts) {
  const d = new Date(ts);
  if (!ts || isNaN(d)) return "";
  const time = `${d.getHours() % 12 || 12}:${String(d.getMinutes()).padStart(2, "0")} ${d.getHours() < 12 ? "AM" : "PM"}`;
  const day = d.toDateString() === new Date().toDateString() ? "" : `${d.toDateString().slice(4, 10)} · `;
  return day + time;
}

function composeAnswers(items, answers) {
  const lines = [];
  items.forEach((it, i) => {
    const a = answers[i] || {};
    const note = (a.text || "").trim();
    let ans;
    if (it.options.length) {
      const pick = it.options[a.choice];
      ans = [pick, note && `(note: ${note})`].filter(Boolean).join(" ");
    } else ans = note;
    if (ans) lines.push(`${i + 1}. ${it.q} → ${ans}`);
  });
  return lines.length ? "Answers:\n" + lines.join("\n") : "";
}

// The latest assistant turn's last questions block, if nothing follows it.
function pendingForm(turns) {
  const t = turns[turns.length - 1];
  if (t?.role !== "assistant") return null;
  let found = null;
  t.parts.forEach((p, pi) => {
    if (p.type !== "text") return;
    splitQuestions(p.text).forEach((s, si) => { if (s.type === "questions" && s.items.length) found = { pi, si, items: s.items }; });
  });
  return found;
}
// --- end pure ---

export { parseTranscript, splitQuestions, splitHeadings, composeAnswers, pendingForm };

export default class Chat extends View {
  init(p, cx) {
    this.turns = [];
    this.raw = null;
    this.form = null;
    this.dirty = true;
    this.last = 0;
    this.fixed = (p ?? props())?.terminal || null;
    this.terminal = this.fixed || null;
    this.scroll = ScrollHandle.new();
    this.files = [];
    this.msg = TextareaState.new({ placeholder: "Message Claude… (drop or paste images)", rows: 2 });
    this.msg.set_auto_grow(2, 12);
    this.msg.on("submit", (_e, cx) => this.submit(cx));
    this.msg.on("paste_other", (_e, cx) => this.pasteImage(cx));
    this.pick(cx);
    cx.timer.every(700, (cx) => this.tick(cx));
    cx.spawn(async (cx) => {
      for (;;) {
        const dir = this.dir;
        if (!dir) { await cx.sleep(1000); continue; }
        try {
          this.watching = watchFolder(dir);
          const paths = await this.watching;
          if (paths.some((x) => x === this.path || x === "/" || x === dir)) this.dirty = true;
        } catch { await cx.sleep(2000); }
      }
    });
  }

  label() {
    return this.terminal ? terminals().find((t) => t.address === this.terminal)?.labels?.[LABEL] || null : null;
  }

  // Without props, follow the focused terminal whenever it has a transcript.
  pick() {
    if (!this.fixed) {
      const fo = focused(), f = fo?.terminal, all = terminals();
      if (f && all.find((t) => t.address === f)?.labels?.[LABEL]) this.terminal = f;
      // Never show (or send to) an agent from another tab.
      else if (fo?.tab && all.find((t) => t.address === this.terminal)?.labels?.["herdr.tab"] !== fo.tab) this.terminal = null;
    }
    const path = this.label();
    if (path !== this.path) {
      this.path = path;
      this.dir = path ? path.slice(0, path.lastIndexOf("/")) || "/" : null;
      this.watching?.cancel?.();
      this.raw = null;
      this.dirty = true;
    }
  }

  tick(cx) {
    this.pick();
    if (window()?.active === false && this.raw !== null) return;
    this.tickN = (this.tickN || 0) + 1;
    if (this.tickN % 5 === 0) this.dirty = true;
    if (!this.dirty || this.loading) return;
    this.dirty = false;
    if (!this.path) { if (this.turns.length) { this.turns = []; cx.notify(); } return; }
    this.loading = true;
    const path = this.path;
    cx.spawn(async (cx) => {
      try {
        // jq drops images and tool output, which otherwise crowd the conversation out of any tail.
        const r = await exec("sh", ["-c", 'tail -n 1500 "$0" | jq -c -f "$1"', path, `${appHome()}/mods/bubbles/slim.jq`]);
        if (path === this.path && r.code === 0 && r.stdout !== this.raw) {
          this.turns = parseTranscript(r.stdout).slice(-TURNS);
          const s = this.scroll, first = this.raw === null;
          const atEnd = first || s.offset().y + s.viewport_size().height >= s.content_size().height - 40;
          this.raw = r.stdout;
          this.syncForm();
          cx.notify();
          // Markdown settles over a few frames; a request only runs on the next layout.
          for (let i = 0; atEnd && i < 3; i++) {
            await cx.sleep(150);
            s.scroll_to_item(this.last);
            cx.notify();
          }
        }
      } catch (e) { this.error = String(e); }
      this.loading = false;
    });
  }

  syncForm() {
    const f = pendingForm(this.turns);
    const key = f ? JSON.stringify(f.items) : null;
    if (key === this.form?.key) { if (f) Object.assign(this.form, { pi: f.pi, si: f.si }); return; }
    this.form?.inputs.forEach((i) => i.release());
    this.form = f && { ...f, key, choice: {}, inputs: f.items.map((it) => InputState.new({ placeholder: it.options.length ? "Note (optional)" : "Answer" })) };
  }

  async send(text, cx) {
    if (!text || !this.terminal || this.sending) return false;
    this.sending = true;
    this.error = null;
    cx.notify();
    let r;
    try { r = await hc(["send", this.terminal, text]); } catch (e) { r = { code: 1, stderr: String(e) }; }
    this.sending = false;
    if (r.code !== 0) this.error = (r.stderr || r.stdout || "Send failed").trim();
    this.dirty = true;
    cx.notify();
    return r.code === 0;
  }

  // One message: question answers, then the free text, then attached file paths.
  submit(cx) {
    const f = this.form, parts = [];
    const answers = f && composeAnswers(f.items, f.items.map((_, i) => ({ choice: f.choice[i], text: f.inputs[i].value() })));
    if (answers) parts.push(answers);
    const msg = this.msg.value().trim();
    if (msg) parts.push(msg);
    if (this.files.length) parts.push("Attached files:\n" + this.files.map((x) => `- ${x}`).join("\n"));
    if (!parts.length) return;
    cx.spawn(async (cx) => {
      if (!(await this.send(parts.join("\n\n"), cx))) return;
      if (f) { f.choice = {}; f.inputs.forEach((i) => i.set_value("")); }
      this.msg.set_value("");
      this.files = [];
      cx.notify();
    });
  }

  attach(cx) {
    cx.spawn(async (cx) => {
      const picked = await pickFiles({ prompt: "Attach", multiple: true });
      if (picked?.length) { this.files.push(...picked); cx.notify(); }
    });
  }

  // A paste with no text is probably an image: save the clipboard's PNG and attach it.
  pasteImage(cx) {
    const path = `/tmp/herdr-chat-${Date.now()}.png`;
    cx.spawn(async (cx) => {
      const r = await exec("osascript", ["-e", `set f to open for access POSIX file "${path}" with write permission`,
        "-e", "write (the clipboard as «class PNGf») to f", "-e", "close access f"]);
      if (r.code === 0) this.files.push(path); else this.error = "No image on the clipboard.";
      cx.notify();
    });
  }

  md(id, text, t) {
    return TextView.markdown(id, text).selectable(true).text_size(16).line_height(1.7).text_color(t.foreground);
  }

  readOnlyList(items, t, answers) {
    return v_flex().gap(8).p(10).rounded(8).bg(t.raised).children(items.map((it, i) => {
      const ans = answers?.[i];
      const picked = ans == null ? null : it.options.find((o) => ans.startsWith(o));
      const extra = ans == null ? "" : picked ? ans.slice(picked.length).trim() : ans;
      return v_flex().gap(2).child(div().text_color(t.foreground).child(`${i + 1}. ${it.q}`))
        .children(it.options.map((o) => div().pl(16).text_color(o === picked ? t.accent : answers ? t.dim : t.muted)
          .when(o === picked, (e) => e.font_semibold()).child(`${!answers ? "-" : o === picked ? "●" : "○"} ${o}`)))
        .when(Boolean(extra), (e) => e.child(div().pl(16).text_color(t.foreground).child(extra)));
    }));
  }

  composer(t) {
    const f = this.form;
    const box = v_flex().gap(14).p(14).rounded(8).border_1().border_color(t.border).bg(t.raised);
    f?.items.forEach((it, i) => {
      const q = v_flex().gap(6).child(div().font_semibold().text_color(t.foreground).child(`${i + 1}. ${it.q}`));
      it.options.forEach((o, oi) => {
        const on = f.choice[i] === oi;
        q.child(h_flex().id(`o-${i}-${oi}`).gap(8).items_start().px(6).py(3).rounded(6).hover((s) => s.bg(t.hover))
          .on_click((_e, cx) => { f.choice[i] = on ? undefined : oi; cx.notify(); })
          .child(div().size(14).mt(2).flex_none().rounded(7).border_1().border_color(on ? t.accent : t.input).flex().items_center().justify_center()
            .when(on, (e) => e.child(div().size(8).rounded(4).bg(t.accent))))
          .child(div().flex_1().min_w(0).text_color(t.foreground).child(o)));
      });
      q.child(Input.new(f.inputs[i]).h(30).px(8).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(13).text_color(t.foreground));
      box.child(q);
    });
    box.child(Textarea.new(this.msg).px(8).py(6).rounded(6).border_1().border_color(t.border).bg(t.background).text_size(14).text_color(t.foreground));
    if (this.files.length) {
      box.child(h_flex().flex_wrap().gap(6).children(this.files.map((x, i) =>
        h_flex().gap(6).px(8).py(3).rounded(6).bg(t.background).text_size(12).text_color(t.muted).child(x.split("/").pop())
          .child(div().id(`fx-${i}`).px(2).hover((s) => s.text_color(t.foreground)).on_click((_e, cx) => { this.files.splice(i, 1); cx.notify(); }).child("×")))));
    }
    const note = this.error || (this.sending ? "Sending… (waits while the terminal has an unfinished draft)" : "");
    return box.child(h_flex().gap(10).items_center()
      .child(div().id("attach").px(14).py(6).rounded(6).border_1().border_color(t.border).text_color(t.muted).hover((s) => s.opacity(0.85)).on_click((_e, cx) => this.attach(cx)).child("Attach"))
      .child(div().flex_1().min_w(0).text_size(12).text_color(this.error ? t.blocked : t.dim).child(note))
      .child(div().id("submit").px(14).py(6).rounded(6).bg(t.solid).text_color(t.solid_foreground).font_semibold().hover((s) => s.opacity(0.85)).on_click((_e, cx) => this.submit(cx)).child("Send")));
  }

  turnView(turn, ti, t) {
    if (turn.role === "user") {
      if (!turn.text) return div();
      return div().id(`u-${ti}`).px(12).py(8).rounded(8).bg(t.raised).text_size(13).text_color(t.muted).child(turn.text);
    }
    const col = v_flex().gap(10);
    const latest = ti === this.turns.length - 1;
    turn.parts.forEach((p, pi) => {
      if (p.type === "tools") {
        col.child(div().text_size(12).text_color(t.dim).child(p.desc || `Ran ${p.n} tool${p.n > 1 ? "s" : ""}`));
        return;
      }
      splitQuestions(p.text).forEach((s, si) => {
        if (s.type === "md") splitHeadings(s.text).forEach((b, bi) => col.child(b.md
          ? this.md(`a-${ti}-${pi}-${si}-${bi}`, b.md, t)
          : div().pt(b.h < 3 ? 10 : 4).font_bold().text_size(b.h === 1 ? 24 : b.h === 2 ? 20 : 17).text_color(t.foreground)
            .when(b.h < 3, (e) => e.pb(4).border_b_1().border_color(t.border)).child(b.text)));
        else if (!(latest && this.form && this.form.pi === pi && this.form.si === si)) col.child(this.readOnlyList(s.items, t, turn.answers));
      });
    });
    return col;
  }

  render(cx) {
    const t = theme();
    const root = v_flex().id("chat").size_full().bg(t.background).text_size(13)
      .on_drop((e, cx) => { this.files.push(...e.paths); cx.notify(); });
    if (!this.path) {
      return root.items_center().justify_center().p(20).text_color(t.muted)
        .child(this.terminal ? `No claude.transcript label on ${this.terminal}.` : "No labelled Claude session in this tab. Sessions get labelled when they start or resume.");
    }
    const list = v_flex().id("chat-scroll").flex_1().min_h(0).overflow_y_scrollbar().track_scroll(this.scroll)
      .items_center().gap(14).px(14).py(12);
    const line = () => div().flex_1().h(1).bg(t.border);
    this.turns.forEach((turn, ti) => {
      // A rule opens each exchange, so it's easy to find your place again.
      if (turn.role === "user") {
        list.child(h_flex().w_full().max_w(720).pt(18).pb(4).gap(12).items_center().child(line())
          .child(div().text_size(11).text_color(t.dim).child(`❦  ${when(turn.ts)}`)).child(line()));
      }
      list.child(div().w_full().max_w(720).child(this.turnView(turn, ti, t)));
    });
    list.child(div().w_full().max_w(720).child(this.composer(t))).child(div().h(1));
    this.last = this.turns.length + this.turns.filter((x) => x.role === "user").length + 1;
    const term = terminals().find((x) => x.address === this.terminal);
    return root.child(div().px(14).py(6).text_size(11).text_color(t.dim).border_b_1().border_color(t.border)
      .child(`${this.terminal} · ${term?.title || ""}`)).child(list);
  }
}
