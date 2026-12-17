/**
 * manager.mjs — context and token budgeting.
 *
 * The rule: a system message is never dropped, the newest turn is never dropped, and anything
 * dropped is replaced by a one-line summary so the model knows something was removed.
 */
export function estimateTokens(text) {
  return Math.ceil(String(text ?? "").length / 4);
}

export class ContextManager {
  constructor({ budgetTokens = 24000, keepRecent = 8 } = {}) {
    this.budgetTokens = budgetTokens;
    this.keepRecent = keepRecent;
    this.entries = [];
    this.dropped = [];
  }

  add(role, content, meta = {}) {
    const entry = { role, content: String(content ?? ""), meta, tokens: estimateTokens(content), at: Date.now() };
    this.entries.push(entry);
    return entry;
  }

  get size() { return this.entries.length; }
  get tokens() { return this.entries.reduce((n, e) => n + e.tokens, 0); }

  /** returns { messages, dropped, tokens } trimmed to the budget */
  build({ budgetTokens = this.budgetTokens } = {}) {
    const system = this.entries.filter((e) => e.role === "system");
    const rest = this.entries.filter((e) => e.role !== "system");
    let used = system.reduce((n, e) => n + e.tokens, 0);
    const kept = [];
    const dropped = [];

    for (let i = rest.length - 1; i >= 0; i--) {
      const e = rest[i];
      const isRecent = rest.length - i <= this.keepRecent;
      if (used + e.tokens <= budgetTokens || isRecent && kept.length < this.keepRecent) {
        kept.unshift(e); used += e.tokens;
      } else {
        dropped.unshift(e);
      }
    }

    this.dropped = dropped;
    const messages = [...system.map((e) => ({ role: e.role, content: e.content }))];
    if (dropped.length) {
      const kinds = [...new Set(dropped.map((d) => d.role))].join(", ");
      messages.push({ role: "system", content: `[context] ${dropped.length} earlier message(s) trimmed to fit the budget (${kinds}).` });
    }
    for (const e of kept) messages.push({ role: e.role, content: e.content });
    return { messages, dropped: dropped.length, tokens: used };
  }

  /** extractive summary: first sentence of each dropped entry, capped */
  summary(maxChars = 600) {
    const parts = [];
    for (const d of this.dropped) {
      const first = String(d.content).split(/(?<=[.!?])\s/)[0];
      if (first) parts.push(`${d.role}: ${first.slice(0, 120)}`);
      if (parts.join(" | ").length > maxChars) break;
    }
    return parts.join(" | ");
  }
}
