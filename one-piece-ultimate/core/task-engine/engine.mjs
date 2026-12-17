/**
 * engine.mjs — deterministic task DAG.
 *
 * Properties that matter:
 *   · stable order: ready tasks run in insertion order, so a run is reproducible
 *   · bounded: maxTasks, per-task timeout, bounded retries, no unbounded fan-out
 *   · honest failure: a failed task blocks its dependents instead of letting them run on a lie
 */
export class TaskEngine {
  constructor({ concurrency = 4, maxTasks = 24, timeoutMs = 120000, retries = 1, tracer, traceId } = {}) {
    this.concurrency = Math.max(1, Math.min(16, concurrency));
    this.maxTasks = maxTasks;
    this.timeoutMs = timeoutMs;
    this.retries = Math.max(0, retries);
    this.tracer = tracer;
    this.traceId = traceId || "trace";
    this.tasks = [];
  }

  add(task) {
    if (!task?.id) throw new Error("task needs an id");
    if (this.tasks.some((t) => t.id === task.id)) throw new Error(`duplicate task id: ${task.id}`);
    if (this.tasks.length >= this.maxTasks) throw new Error(`task limit reached (${this.maxTasks})`);
    this.tasks.push({ depends_on: [], role: "coder", prompt: "", critical: true, ...task });
    return this;
  }

  validate() {
    const ids = new Set(this.tasks.map((t) => t.id));
    for (const t of this.tasks) {
      for (const d of t.depends_on) if (!ids.has(d)) throw new Error(`task "${t.id}" depends on unknown "${d}"`);
      if (t.depends_on.includes(t.id)) throw new Error(`task "${t.id}" depends on itself`);
    }
    const state = new Map();
    const visit = (id, stack) => {
      if (state.get(id) === "done") return;
      if (state.get(id) === "visiting") throw new Error(`dependency cycle: ${[...stack, id].join(" -> ")}`);
      state.set(id, "visiting");
      const t = this.tasks.find((x) => x.id === id);
      for (const d of t.depends_on) visit(d, [...stack, id]);
      state.set(id, "done");
    };
    for (const t of this.tasks) visit(t.id, []);
    return this;
  }

  order() {
    const out = [];
    const done = new Set();
    const pending = [...this.tasks];
    while (pending.length) {
      const idx = pending.findIndex((t) => t.depends_on.every((d) => done.has(d)));
      if (idx === -1) throw new Error("dependency cycle or unresolved dependency");
      const [t] = pending.splice(idx, 1);
      out.push(t);
      done.add(t.id);
    }
    return out;
  }

  async run(executor, { onTask } = {}) {
    this.validate();
    const results = new Map();
    const blocked = [];
    const pending = [...this.tasks];
    const active = new Set();

    const settle = async (task) => {
      const span = this.tracer?.start(this.traceId, `task:${task.id}`, null, { role: task.role });
      let lastError = null;
      for (let attempt = 0; attempt <= this.retries; attempt++) {
        try {
          const out = await withTimeout(executor(task), this.timeoutMs, task.id);
          results.set(task.id, { ok: true, ...out, attempts: attempt + 1 });
          this.tracer?.end(span, "ok", { role: task.role, attempts: attempt + 1 });
          onTask?.(task.id, results.get(task.id));
          return;
        } catch (e) {
          lastError = e;
          this.tracer?.event(this.traceId, "task.retry", { task: task.id, attempt, error: String(e.message || e) });
        }
      }
      results.set(task.id, { ok: false, error: String(lastError?.message || lastError), attempts: this.retries + 1 });
      this.tracer?.end(span, "error", { role: task.role }, lastError);
      onTask?.(task.id, results.get(task.id));
    };

    while (pending.length || active.size) {
      let started = false;
      for (let i = 0; i < pending.length; i++) {
        const t = pending[i];
        if (!t.depends_on.every((d) => results.has(d))) continue;
        pending.splice(i, 1); i--; started = true;
        const failedDeps = t.depends_on.filter((d) => !results.get(d)?.ok);
        if (failedDeps.length) {
          blocked.push({ id: t.id, blocked_by: failedDeps });
          results.set(t.id, { ok: false, blocked_by: failedDeps, error: `blocked by ${failedDeps.join(",")}` });
          this.tracer?.event(this.traceId, "task.blocked", { task: t.id, blocked_by: failedDeps });
          continue;
        }
        if (active.size >= this.concurrency) { pending.splice(i + 1, 0, t); break; }
        active.add(t.id);
        settle(t).finally(() => active.delete(t.id));
      }
      if (!started && !active.size && pending.length) {
        throw new Error("deadlock: unresolved dependencies");
      }
      await new Promise((r) => setTimeout(r, 5));
    }

    const failed = [...results.entries()].filter(([, r]) => !r.ok);
    return { results, order: this.order().map((t) => t.id), blocked, failed: failed.map(([id, r]) => ({ id, error: r.error })), ok: failed.length === 0 };
  }
}

export function withTimeout(promise, ms, label = "task") {
  let timer;
  return Promise.race([
    promise.finally(() => clearTimeout(timer)),
    new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms); }),
  ]);
}
