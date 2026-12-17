/**
 * policy.mjs — the boundary every other module goes through.
 *
 *   jail(root, path)   resolve inside the workspace, refuse traversal and absolute escapes
 *   guardUrl(url)      refuse private ranges, metadata endpoints, non-http schemes (SSRF)
 *   guardCommand(cmd)  deny-list, approval-list, and a destructive-shape check
 *   redact(text)       strip anything that looks like a credential before it is logged or stored
 *
 * Pure functions, so they are testable without a server, a browser or a model.
 */
import { resolve, relative, isAbsolute } from "node:path";

export class PolicyError extends Error {
  constructor(msg) { super(msg); this.name = "PolicyError"; }
}

const PRIVATE_V4 = [
  [/^10\./, "10/8"], [/^127\./, "loopback"], [/^169\.254\./, "link-local"],
  [/^172\.(1[6-9]|2\d|3[01])\./, "172.16/12"], [/^192\.168\./, "192.168/16"],
  [/^0\./, "0/8"], [/^100\.(6[4-9]|[7-9]\d|1[01]\d|12[0-7])\./, "carrier-nat"],
];
const BLOCKED_HOSTS = new Set(["localhost", "metadata.google.internal", "metadata", "instance-data"]);

export function jail(root, target, { allowAbsolute = false } = {}) {
  if (typeof target !== "string" || !target.length) throw new PolicyError("empty path");
  if (target.includes("\0")) throw new PolicyError("null byte in path");
  const base = resolve(root);
  const resolved = isAbsolute(target) ? resolve(target) : resolve(base, target);
  if (!allowAbsolute) {
    const rel = relative(base, resolved);
    if (rel.startsWith("..") || isAbsolute(rel)) throw new PolicyError(`path escapes the workspace: ${target}`);
  }
  return resolved;
}

export function guardUrl(input, { allowPrivate = false } = {}) {
  let u;
  try { u = new URL(input); } catch { throw new PolicyError(`not a URL: ${input}`); }
  if (!["http:", "https:"].includes(u.protocol)) throw new PolicyError(`scheme not allowed: ${u.protocol}`);
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, "");
  // a privileged port is refused even when private addresses are allowed
  if (u.port && Number(u.port) < 1024 && !["80", "443"].includes(u.port)) {
    throw new PolicyError(`port not allowed: ${u.port}`);
  }
  if (!allowPrivate) {
    if (BLOCKED_HOSTS.has(host)) throw new PolicyError(`host blocked: ${host}`);
    if (host === "::1" || host === "0.0.0.0") throw new PolicyError(`host blocked: ${host}`);
    if (/^\d+\.\d+\.\d+\.\d+$/.test(host)) {
      for (const [re, label] of PRIVATE_V4) if (re.test(host)) throw new PolicyError(`private range blocked (${label}): ${host}`);
    }
    if (/^f[cd][0-9a-f]{2}:/i.test(host)) throw new PolicyError(`private ipv6 blocked: ${host}`);
    if (u.port && !["80", "443"].includes(u.port)) throw new PolicyError(`port not allowed: ${u.port}`);
  }
  return u;
}

const DESTRUCTIVE = [
  /\brm\s+-[rf]{1,2}\s+\/(?!\w)/,
  /\bgit\s+push\b/,
  /\bnpm\s+publish\b/,
  /\bdocker\b/,
  /\bDROP\s+TABLE\b/i,
  /\bTRUNCATE\b/i,
];

export function guardCommand(cmd, config = {}) {
  if (typeof cmd !== "string" || !cmd.trim()) throw new PolicyError("empty command");
  if (cmd.includes("\0")) throw new PolicyError("null byte in command");
  for (const pat of config.deny || []) if (cmd.includes(pat)) throw new PolicyError(`command denied by policy: ${pat}`);
  const listed = (config.require_approval || []).some((p) => cmd.includes(p));
  const shape = DESTRUCTIVE.some((re) => re.test(cmd));
  const needsApproval = listed || shape;
  return { command: cmd, needsApproval, reason: shape ? "destructive shape" : listed ? "approval list" : null };
}

const SECRET_PATTERNS = [
  /\bsk-[A-Za-z0-9_-]{16,}/g,
  /\bghp_[A-Za-z0-9]{20,}/g,
  /\bxox[baprs]-[A-Za-z0-9-]{10,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{5,}/g,
  /\bpostgres(?:ql)?:\/\/[^\s"']+/g,
  /\bmongodb(?:\+srv)?:\/\/[^\s"']+/g,
  /([?&](?:api[_-]?key|token|secret)=)[^&\s"']+/gi,
];

export function redact(input, extra = []) {
  let out = String(input ?? "");
  for (const re of SECRET_PATTERNS) out = out.replace(re, (m, pre) => (pre ? `${pre}«redacted»` : "«redacted»"));
  for (const e of extra) if (e) out = out.split(e).join("«redacted»");
  return out;
}

export function containsSecret(text) {
  return SECRET_PATTERNS.some((re) => { re.lastIndex = 0; return re.test(String(text)); });
}
