# Example designs

Design files for the command-line runner. Run one from the repository root:

```bash
pnpm sim run examples/two-servers.json
```

| File | What it shows |
|---|---|
| `two-servers.json` | Users → load balancer → two 4-core servers at 2,000 requests/second. Enough capacity: about 60% busy, no errors. |
| `one-server-overloaded.json` | The same traffic on a single 4-core server. Demand exceeds capacity, so the queue fills and requests are rejected. |
| `database-bottleneck.json` | Three servers sharing one 2-core database at 4,000 requests/second. The servers have capacity to spare, but the database is saturated and refuses about a fifth of the traffic. Giving the database 4 cores fixes it; adding servers does not. |
| `database-with-cache.json` | The same overloaded design with a cache that holds 10,000 of the 100,000 data items. Because some items are much more popular than others, it answers about 73% of lookups, and the 2-core database drops to about 35% busy with no errors. |
