/** Lazily starts Chrome only when a browser capability is actually used. */
import { BrowserEngine } from "./browser.mjs";

export class LazyBrowserEngine {
  constructor(options = {}) { this.options = options; this.instance = null; this.starting = null; }

  async #get() {
    if (this.instance) return this.instance;
    if (!this.starting) this.starting = BrowserEngine.launch(this.options).then((b) => (this.instance = b)).finally(() => { this.starting = null; });
    return this.starting;
  }

  async goto(...args) { return (await this.#get()).goto(...args); }
  async evaluate(...args) { return (await this.#get()).evaluate(...args); }
  async text(...args) { return (await this.#get()).text(...args); }
  async count(...args) { return (await this.#get()).count(...args); }
  async click(...args) { return (await this.#get()).click(...args); }
  async type(...args) { return (await this.#get()).type(...args); }
  async scroll(...args) { return (await this.#get()).scroll(...args); }
  async accessibility(...args) { return (await this.#get()).accessibility(...args); }
  async screenshot(...args) { return (await this.#get()).screenshot(...args); }
  async newTab(...args) { return (await this.#get()).newTab(...args); }
  async tabs(...args) { return (await this.#get()).tabs(...args); }
  consoleErrors() { return this.instance?.consoleErrors() || []; }
  networkFailures() { return this.instance?.networkFailures() || []; }
  downloads() { return this.instance?.downloads() || []; }
  async close() { if (this.starting) await this.starting.catch(() => {}); if (this.instance) await this.instance.close(); this.instance = null; }
  get started() { return Boolean(this.instance); }
}
