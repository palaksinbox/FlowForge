# runs slice

Running workflows. Owns the `runs` collection, used by the API (start, read, cancel, approve) and by the worker (claim, heartbeat, save, finish). Every worker write is fenced by the lease owner. The time limit counts execution only (`domain/budget.ts`). Web: the Run button, the run panel (history, live timeline, approval card, step output) and `useLiveRun` (Server-Sent Events with a polling fallback).
