/**
 * sandbox.mjs — the filesystem boundary agents work inside.
 *
 * Every read and write resolves through jail(), so an agent cannot escape the workspace with
 * ../ or an absolute path. Reads and writes are size-capped.
 */
import { readFileSync, writeFileSync, mkdirSync, readdirSync, statSync, lstatSync, existsSync, unlinkSync, realpathSync } from "node:fs";
import { dirname, join, relative, sep, resolve } from "node:path";
import { jail, PolicyError } from "../security/policy.mjs";

export class Sandbox {
  constructor({ root = "./workspace", maxReadBytes = 200000, maxWriteBytes = 400000 } = {}) {
    mkdirSync(root, { recursive: true });
    this.root = realpathSync(root);
    this.maxReadBytes = maxReadBytes;
    this.maxWriteBytes = maxWriteBytes;
    mkdirSync(this.root, { recursive: true });
  }

  resolve(path) {
    const target = jail(this.root, path);
    // Reject symlinks in every existing path component. Lexical path checks alone
    // do not stop a workspace symlink from pointing outside the workspace.
    const rel = relative(this.root, target);
    let cursor = this.root;
    for (const part of rel.split(sep).filter(Boolean)) {
      cursor = join(cursor, part);
      try {
        if (lstatSync(cursor).isSymbolicLink()) throw new PolicyError(`symlink paths are not allowed in the workspace: ${path}`);
      } catch (error) {
        if (error instanceof PolicyError) throw error;
        if (error.code === "ENOENT") break;
        throw error;
      }
    }
    return target;
  }

  read(path) {
    const p = this.resolve(path);
    if (!existsSync(p)) throw new PolicyError(`no such file: ${path}`);
    const st = statSync(p);
    if (st.isDirectory()) throw new PolicyError(`is a directory: ${path}`);
    if (st.size > this.maxReadBytes) throw new PolicyError(`file too large to read: ${path}`);
    return { path, content: readFileSync(p, "utf8"), bytes: st.size };
  }

  write(path, content) {
    const p = this.resolve(path);
    const body = String(content ?? "");
    if (Buffer.byteLength(body) > this.maxWriteBytes) throw new PolicyError(`write too large: ${path}`);
    mkdirSync(dirname(p), { recursive: true });
    this.resolve(path); // re-check after parent creation before writing
    writeFileSync(p, body);
    return { path, bytes: Buffer.byteLength(body) };
  }

  append(path, content) {
    const p = this.resolve(path);
    const body = String(content ?? "");
    if (Buffer.byteLength(body) > this.maxWriteBytes) throw new PolicyError(`append too large: ${path}`);
    mkdirSync(dirname(p), { recursive: true });
    this.resolve(path);
    const existing = existsSync(p) ? statSync(p).size : 0;
    if (existing + Buffer.byteLength(body) > this.maxWriteBytes) throw new PolicyError(`resulting file too large: ${path}`);
    writeFileSync(p, body, { flag: "a" });
    return { path, appended: Buffer.byteLength(body) };
  }

  list(dir = ".", { depth = 2 } = {}) {
    const base = this.resolve(dir);
    const rootLen = this.resolve(".").length + 1;
    const out = [];
    const walk = (d, level) => {
      if (level > depth) return;
      for (const name of readdirSync(d).sort()) {
        if (name === "node_modules" || name === ".git" || name === ".trace") continue;
        const full = join(d, name);
        const rel = full.slice(rootLen);
        const rawStat = lstatSync(full);
        if (rawStat.isSymbolicLink()) continue;
        const safe = this.resolve(rel);
        const st = rawStat;
        out.push({ path: rel, dir: st.isDirectory(), bytes: st.isDirectory() ? 0 : st.size });
        if (st.isDirectory()) walk(safe, level + 1);
        if (out.length > 400) return;
      }
    };
    walk(base, 0);
    return out;
  }

  remove(path) { const p = this.resolve(path); if (existsSync(p)) unlinkSync(p); return { removed: path }; }

  search(pattern, { dir = ".", maxHits = 60 } = {}) {
    const re = new RegExp(pattern, "i");
    const hits = [];
    for (const f of this.list(dir, { depth: 6 })) {
      if (f.dir) continue;
      if (!/\.(mjs|js|ts|tsx|jsx|json|md|txt|html|htm|css|sql|py|yml|yaml|sh|conf|env|toml|ini)$/.test(f.path)) continue;
      if (f.bytes > this.maxReadBytes) continue;
      let content = "";
      try { content = readFileSync(this.resolve(f.path), "utf8"); } catch { continue; }
      content.split("\n").forEach((line, i) => {
        if (hits.length < maxHits && re.test(line)) hits.push({ file: f.path, line: i + 1, text: line.trim().slice(0, 200) });
      });
      if (hits.length >= maxHits) break;
    }
    return hits;
  }
}
