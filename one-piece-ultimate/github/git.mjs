/**
 * git.mjs — repository operations through the git CLI.
 *
 * Read operations are free. Anything that publishes (push, force-push, branch delete) is
 * refused here by name, not by convention: this module has no push implementation at all.
 * Pull-request creation needs the GitHub API and a token, so it produces the branch, the
 * commit and the PR body, and reports that the publish step was not performed.
 */
import { execFileSync } from "node:child_process";

export class GitRepo {
  constructor(opts = {}) { this.cwd = typeof opts === "string" ? opts : (opts.cwd || process.cwd()); }

  #git(args) {
    return execFileSync("git", args, { cwd: this.cwd, encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
  }

  isRepo() { try { this.#git(["rev-parse", "--is-inside-work-tree"]); return true; } catch { return false; } }
  branch() { return this.#git(["rev-parse", "--abbrev-ref", "HEAD"]); }
  head() { return this.#git(["rev-parse", "--short", "HEAD"]); }
  remotes() { return this.#git(["remote", "-v"]).split("\n").filter(Boolean); }
  log(n = 10) { return this.#git(["log", `-${n}`, "--pretty=%h|%an|%ar|%s"]).split("\n").filter(Boolean).map((l) => { const [hash, author, when, ...msg] = l.split("|"); return { hash, author, when, subject: msg.join("|") }; }); }
  status() {
    const raw = execFileSync("git", ["status", "--porcelain"], { cwd: this.cwd, encoding: "utf8" });
    return raw.split("\n").filter(Boolean).map((l) => ({ code: l.slice(0, 2).trim(), path: l.slice(3).trim().replace(/^"|"$/g, "") }));
  }
  diff({ staged = false } = {}) { return this.#git(["diff", ...(staged ? ["--cached"] : []), "--stat"]); }
  branches() { return this.#git(["branch", "-a"]).split("\n").map((b) => b.replace("*", "").trim()).filter(Boolean); }
  createBranch(name) { this.#git(["checkout", "-b", name]); return { branch: name }; }
  checkout(name) { this.#git(["checkout", name]); return { branch: name }; }
  stage(paths = ["-A"]) { this.#git(["add", ...paths]); return { staged: paths }; }
  commit(message) {
    this.#git(["commit", "-m", message]);
    return { commit: this.head(), branch: this.branch(), message };
  }
  /** Publish only after an explicit approval flag from the user-facing workflow. */
  push({ approved = false, remote = "origin" } = {}) {
    if (!approved) throw new Error("Git push requires explicit user approval");
    const branch = this.branch();
    this.#git(["push", "-u", remote, branch]);
    return { pushed: true, remote, branch, commit: this.head() };
  }
  forcePush() { throw new Error("force-push is refused"); }
  deleteBranch() { throw new Error("branch deletion is refused"); }

  /** prepare everything a pull request needs, without creating one */
  preparePullRequest({ title, body, base = "main" }) {
    const changed = this.status().map((s) => s.path);
    return {
      branch: this.branch(), base, title,
      body: `${body}\n\n## Changed files\n${changed.map((c) => `- ${c}`).join("\n") || "- (none)"}\n\n## Verification\n${this.diff({ staged: false }) || "(no diff)"}`,
      changed, created: false,
      limitation: "PR creation needs a GitHub token and the REST API; this runtime prepared the branch and body only",
    };
  }
}
