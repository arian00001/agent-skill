# ARCHITECTURE

```
request
  └─ Orchestrator.run()
       ├─ 1 understand   classify + recall project memory + constraints      [span]
       ├─ 2 plan         provider → JSON plan → validated DAG                [span]
       ├─ 3 execute      TaskEngine (bounded, deterministic) → AgentRunner   [span per task]
       │                    └─ role contract → tools → policy → engines
       ├─ 4 verify       TestRunner → real command, real exit code           [span]
       └─ 5 deliver      report + files + limitations + memory write         [span]
```

Every layer has one job and one boundary:

| Layer | Owns | Cannot |
|---|---|---|
| orchestrator | phases, budget, reporting | call a tool directly |
| task-engine | order, retries, timeouts | know what a role is |
| agent runner | one role, its tools, its contract | exceed its step cap or repeat a call |
| tools | the only callable surface | bypass policy |
| policy | jail, SSRF, command guard, redaction | be skipped |
| engines | terminal, browser, sandbox | be reached except through tools |

## Why this beats a prompt collection

A prompt collection asks a model to behave. This system measures what happened: exit codes,
span durations, acceptance verdicts, redacted audit trails, and a feature matrix that refuses
to mark anything IMPLEMENTED without a test behind it.
