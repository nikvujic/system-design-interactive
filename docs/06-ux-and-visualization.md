# 6. UX & Visualization

## 6.1 Layout (desktop)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Problem: "One Server Isn't Enough"     ▶ Run  ⏸  ⏩ 1× ▾  ⟲ Reset   Submit  │
├────────────┬──────────────────────────────────────────────┬──────────────────┤
│ Components │                                              │  Inspector       │
│ ──────────  │      [Users 2000rps] ──●●●──► [LB] ─●●─► [S1] │  (selected node) │
│  ▢ Server  │                               └──●●─► [S2] │  Tier: Medium ▾  │
│  ▢ LB      │                                              │  vCPU 4  Mem 8GB │
│  ▢ Cache   │          canvas (pan/zoom, minimap)          │  Threads 200     │
│  ▢ DB      │                                              │  ── live ──      │
│  🔒 Queue  │                                              │  CPU  ▇▇▇▇▆ 71%  │
│            │                                              │  Queue 12        │
├────────────┴──────────────────────────────────────────────┴──────────────────┤
│ Metrics:  p50 42ms  p99 180ms  ✓   errors 0.02% ✓   throughput 1,998/s   $310/mo ✓ │
│ [ latency chart ][ throughput/errors chart ][ per-node utilization ]  [Traces] [Events] │
└──────────────────────────────────────────────────────────────────────────────┘
```

Left panel collapses to a story/problem tab in Problem mode.

**Problem mode (implemented so far):** a switch in the top bar moves between the Sandbox and the problems.
Problems shows the list of problems, with the solved ones checked; opening one shows its brief in the left
panel (story, targets, what Check solution runs, hints revealed one at a time, concepts) and, on a second tab,
only the components the problem unlocks. Each problem keeps its own design, saved on the device and separate
from the Sandbox's; switching never carries undo history across. Nodes and settings the problem locks show
"Set by problem": they stay readable, with a dashed outline instead of controls, and cannot be removed or
changed from the canvas, the toolbar or the side panel. The problem's traffic is locked in the run dock. The
top bar offers going back to the starting design (undoable) instead of New, examples and Import.

**Check solution** is the problem's one primary button. It runs in its own Web Worker, so the editor stays
responsive, and opens a result sheet over the editor. A rule broken (a locked node changed, a component the
problem does not use) or a design that cannot run is reported first, without running anything. Otherwise the
sheet lists each scenario with its worst values over the seeds next to the targets; a failed check names the
bottleneck of its worst run in a sentence and offers the problem's hints one at a time; a passed check shows
the debrief, records the problem as solved and offers the next problem.

During the practice run, the metric tiles show the problem's targets: each tile with a target gets a top
line, an icon and the words "target < …" in cyan while the latest metrics window meets it, or in vermillion
with "missed" while it does not. These live values come from the practice run; only Check solution decides
whether the problem is solved. A problem with a job wait target swaps the throughput tile for one showing how long the
oldest waiting job has waited right now; Check solution measures the longest wait over the whole run. A problem with a failed-jobs target adds a tile for the share of jobs whose work failed in the latest window, such as writes an overloaded database refused.

**Implemented so far (Sandbox):**

- **Top bar:** undo and redo, New, an example list, Import and Export.
- **Left panel:** the component palette, grouped by role (traffic, edge, compute, data), with each
  component's monthly price at its starting size. A component is dragged onto the canvas and placed where
  it is dropped; clicking one adds it to the right of the design. Components from later catalog waves are listed as
  arriving later.
- **Under the canvas:** the run dock (restart, play and pause, speed, a traffic slider per clients node,
  simulated time), metric tiles (p99 latency, error rate, throughput, cost, each with a short trend line)
  and a charts drawer. The drawer is closed by default and shows one chart at a time.
- **Right panel:** always present, so selecting a node never opens or closes a panel and the canvas never
  shifts. With a node selected it shows the node's name, live numbers, settings and cost. The name can be
  edited in place (lower-case letters, digits and dashes, unique in the design), except for components that
  come with a lesson or problem, whose steps refer to them by name; with nothing selected
  it shows an overview of the design (cost per component and how to work with the canvas). It folds to a
  narrow strip to give the canvas the full width. Both side panels can be resized by dragging their inner border (or with the
  arrow keys once it has focus); double-clicking the border restores the default width. Widths are saved
  on the device. During a lesson the panel has a Lesson tab beside Inspect (§6.7). On screens narrower than
  1,100 px the side panels are capped at 200 and 280 px and cannot be dragged, the top bar's buttons show
  icons only, the run controls wrap onto a second row and the metric tiles reflow; the editor targets
  laptop and tablet widths, not phones.
- **Canvas:** node cards with an icon, name, kind, a load bar with its percentage, and served and rejected
  rates (a queue shows jobs waiting and how long the oldest has waited; a worker, how busy it is and jobs done
  per second; a sharded database adds one small column per shard, filled and colored by that shard's load, so
  a hot shard stands out, and a NoSQL database one per machine, marked when that machine is down, with how many copies reads (R) and writes (W) need, and a search index one per shard with how far its results are behind; a stream does the same per partition with its unread events, and says how far its
  readers are behind; a serverless function shows its instances busy and warm, cold starts and throttled requests). **Annotations** explain or organize a design without being simulated: a note is text edited in
  place, and a boundary is a labelled, resizable dashed box drawn behind components (such as "Region: Europe"). A **planned component** stands in for a part the engine does not simulate (DNS, a mobile app, a data warehouse or logging; planned CDNs, object storage, API gateways, search indexes and external services in older designs still show, but the palette now offers the simulated ones): a dashed card with its icon and an editable name, so a sketch of a larger system reads like a real architecture. Dragging from or to a planned component draws a dashed **link**. Links are saved in the design file apart from the connections (`links` next to `edges`), so the simulation never sees them, and a link always has a planned component at one end. A selected link shows a field on the line for a short label (up to 40 characters), such as what travels along it; a labelled link keeps showing its label. Databases and caches send no traffic on, so their cards have a dashed handle on the right that only draws links to planned components, such as a database feeding a data warehouse.
  The palette's Annotate group adds them; a new boundary surrounds the whole design, and a new note goes below it.
  They are saved with the design and ignored by the simulation and by problem rules. Loading a design fits it into view, and so does adding a node that would land outside the view. The view keeps refitting when the canvas resizes until the user pans or zooms it. While a problem or lesson is being chosen, the canvas is dimmed behind a hint and the breadcrumb says what to do. The selected node gets a small toolbar above it that steps its
  main setting (cores for servers and databases, capacity for caches), duplicates it (a copy with the same settings,
  placed below and connected to and from the same components; a second connection from users is not made, and a copied database, cache, queue or stream is left for the learner to connect, since a server, server group,
  function or worker uses only one of each) and deletes it. Connections thicken under the pointer;
  clicking one selects it, and the side panel shows what travels along it (requests, queries, cache
  lookups, searches, changes on their way to a search index, calls to an outside service, jobs, or events published to and read from a stream), its live traffic and the share turned away, with a button to remove it.

## 6.2 Visual language on the canvas

| Signal | Encoding |
|---|---|
| Traffic | A connection with traffic is a thin animated dashed line; an idle one is a plain line. Dashes stop while paused. A label on the connection shows its requests per second; where several connections share an end, their labels move toward the other end so they do not stack. See [ADR 0002](adr/0002-traffic-shown-on-connections.md). |
| Failures | Shown as numbers: the connection label adds the share of its traffic that failed ("fail"): rejected there or further along, or answered after the client gave up. How labels and node boxes show traffic state visually is still open. |
| Following one request | Later, with traces: a sampled request's trip through the system, colored by outcome (in flight, success returning, slow, error, retry). |
| Node load | Node border/fill heat from utilization: calm → amber at 70% → red at 90%+ |
| Queue build-up | A small queue bar on the node |
| Node down | Greyed out, broken-link icon, edges dashed |
| Bottleneck | Pulsing outline on the node the bottleneck detector flags |
| Cache | Hit/miss split: hits return early (green short loop), misses continue to DB |
| Live badge | Small per-node text: `1.2k/s · p99 45ms` (updated once a second, not every frame) |

**Layout:** nodes keep the position saved in the design. Nodes without a saved position (for example in a
hand-written or imported file) are placed automatically, in columns by distance from the traffic source, left to
right. Dragging a node saves its new position. Positions do not affect the simulation, so moving nodes never
restarts a run.

**Accessibility:** color is never the only signal. Errors also use shape (× marks), and status uses icons.

**Theme:** "Clay", warm near-black greys with warm off-white text and a clay orange accent for the primary
button, selection and focus (tokens in `apps/web/src/ui/tokens.css`). Each kind of component has its own hue on
its icon and the left edge of its card (clients clay, load balancers teal, servers and workers blue, databases
violet, caches pink, queues sand), so a design reads at a glance; load states keep their own colors (green, amber,
red) with text labels. Delete buttons are red wherever they appear. Chart lines come from the theme too
(`--series-1` to `--series-8`), chosen for contrast on the panel and separation with color blindness.

## 6.3 Time controls

- Play / pause / step (advance 100 ms of sim time).
- Speed: 0.1×, 0.5×, 1×, 5×, 20×, Max (no animation, compute as fast as possible, then show results).
- **Timeline scrubber** showing scenario events (spike at 30s, failure at 60s) as markers.
- **Editing and runs:** the Sandbox checks the design with the same rules as everywhere else. While the design
  cannot run (for example a load balancer with nothing to send to), the run controls are disabled and the
  canvas lists what to fix. Changing a setting, such as cores, a queue's size, a cache's size or time to
  live, connection limits, service times or the clients' retries and write share, applies to the running
  simulation at the current simulated time: queues, cache contents and requests in flight stay, and the
  numbers move as a real system's would (`LiveRun.retune`). Adding or removing components or connections,
  or changing a setting that decides how the simulation is built (read replicas, shards, data items,
  popularity, the load balancer's algorithm), starts a new run with empty queues and caches; if the
  previous run was playing, the new one keeps playing at the same speed. After such an edit the charts and
  the clock carry on from the previous run, with a dashed line where the design changed, so the effect of
  adding a server shows next to what came before; loading a design, a lesson step's or a problem's,
  starts them again. Engine state is not carried over: a running simulation cannot gain or lose nodes,
  because requests in flight and scheduled events refer to them. Moving nodes changes nothing in the run.
  Restart starts again paused, at normal speed, with the clients' current traffic.
- **Targets of one's own:** in the Sandbox, the design overview (the Inspect tab with nothing selected) sets
  targets for the design (p99 latency, error rate, monthly cost), which the metric tiles then show, and **Check
  against targets** runs a minute of the design's own traffic three times and opens the same result sheet as Check
  solution ([ADR 0022](adr/0022-targets-of-ones-own.md)). **Make a problem** below it opens a form that turns Sandbox
  designs into a problem ([ADR 0025](adr/0025-problems-made-in-the-app.md)).
- **Share** (top bar, once the design can run) makes a link to the design, or to the run so far with every change made
  during it, and the HTML to embed it in a page ([ADR 0026](adr/0026-shared-runs-in-links.md)). The link opens a viewer:
  the canvas without editing, the run controls, the metric tiles and the charts. A recorded run lists what happens
  and when over the canvas and has no traffic slider; a design alone does. "Edit a copy" puts it in the Sandbox as
  one edit that undo takes back. Opening a link changes nothing saved on the device.
- **Traffic control during a run:** change a clients node's request rate while the simulation runs and
  watch queues, latency and errors respond. The traffic slider is the clients node's request rate: while
  it is dragged the running simulation follows it, and on release the rate is saved in the design as one
  undoable edit. Traffic changes, from the slider or the side panel, apply to the running simulation
  without starting a new run, and later runs start with the current rate. Runs continue until stopped, and metrics cover the last few
  seconds of simulated time.
- **Live editing during a run** (Sandbox): change replicas or cache size mid-run and watch the system react.
  It's a strong learning experience ("I added a server and the queue drained"). The engine supports
  reconfiguration as a scheduled event, so it stays deterministic and replayable.

## 6.4 Metrics panel

- Headline SLO tiles with pass/fail against problem targets.
- Charts (uPlot), sim time on the x-axis, scenario events as vertical markers:
  - Latency p50/p95/p99 over time
  - Throughput vs errors (stacked by error type: timeout, rejected, 5xx)
  - Utilization per node (small multiples)
  - Queue depth per node
  - Cost rate

  The Sandbox currently shows three of these: latency (p50 and p99), completed against rejected requests
  per second, and utilization per server. Each point is the metrics window's average (the last few seconds
  of simulated time), and the charts keep about the last ten minutes of samples. Lines use a fixed color
  order, and the legend names every line with its value under the cursor, or its latest value, so no line is
  identified by color alone.
- **Click a node → its own dashboard** (like a Grafana panel for that service).
- **Traces tab:** list of sampled requests (slowest first, failed first). Click → waterfall view showing
  time spent per hop (queueing vs compute vs network). This answers *"where did the 900 ms go?"*

  **Implemented so far:** a Requests tab in the charts drawer. The simulation follows 5 requests per simulated
  second from each traffic source, and the tab shows one of those from the last 10 seconds: the slowest
  answered, a typical one (the median) or the latest failure. Its waterfall has a row per component visited,
  indented for components called by another, split into waiting for a core, working, and waiting for what it
  called; network and gateway time is drawn as two halves at the ends. A sentence above sums up where the time
  went. A legend names every kind of stretch, and each stretch has its duration as a tooltip. A list of all
  sampled requests is not built yet.

## 6.5 Editor interactions (pro-tool expectations)

- Drag from palette, connect by dragging handles, multi-select, copy/paste, align/snap to grid.
- Undo/redo (Ctrl+Z / Ctrl+Shift+Z) for everything. A number typed in the side panel applies shortly after
  typing stops; everything applied during one visit to a field is one undo step.
- Keyboard shortcuts and a command palette (Ctrl+K: "add cache", "run", "set replicas 3").
- Region/AZ **group boxes**: drag nodes into a region and latency updates.
- Inline validation: red marker on misconfigured nodes with fix suggestions.
- Autosave to local storage, with design export/import.
- **Pattern presets** when connecting nodes (e.g. Server→Cache prompts "Cache-aside / Write-through").

**Implemented so far:** dragging components from the palette, connecting by dragging handles, Delete or
Backspace to remove, Escape to clear the selection, undo and redo (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y), Space
to play or pause and R to restart, autosave and export/import. Run shortcuts are ignored while a form control has focus.

## 6.6 Onboarding: the first 3 minutes

1. Landing → "Try it now" without an account (problem 1 runs fully client-side).
2. Problem 1 opens already running: traffic flowing, the server turning red, error counter climbing.
   **The user sees failure before reading anything.**
3. A coach mark points to the palette: "Drag a Load Balancer here."
4. They add an LB and a second server, press run, everything turns green → success screen with the concept explanation.
5. Offer to save the design locally or export it.

**Implemented so far:** a first visit opens the Sandbox with an example design and a greeting over it that offers the
first lesson, the first problem, or a look around. It does not block the canvas, and goes away for good once it is
closed, the design is changed, or a lesson or problem is opened. The first lesson plays the part of the coach marks.

## 6.7 Learning layer

- **Lessons** (format in [Problems & grading §5.8](05-problems-and-grading.md)): the mode switch in the top
  bar has Sandbox, Lessons and Problems. Lessons mode lists the lessons grouped by level under a search box, with which ones are
  finished and how far a started one got (clicking a lesson's number marks it finished or not by hand); an
  open lesson shows its title, summary and the components it uses on the left, and its current step in the
  right panel's Lesson tab: the explanation, the task, a "Show me" button that puts a design completing the
  task on the canvas (as one edit, so it can be undone), and Back and Next in a bar at the top of the panel
  with the step count, which stays in view while the step scrolls. Next waits until the task is
  done, which the app detects from the design and the live run; the step's comment then appears below the
  task. The current task also shows in a banner at the top of the canvas, so it stays in view while the
  panel shows something else. The panel follows the learner: selecting a node or connection switches to
  Inspect, and a new step or a completed task switches back to Lesson. A step can bring its own design
  (a "phase", such as a system with a flaw to fix), loaded the first time the learner reaches it. Each
  lesson keeps its own design and progress on the device, and can be started over.
  Lessons taught through questions and diagrams alone (no components unlocked) say so in the left panel,
  which then offers only notes and boundaries. The canvas, which they do not otherwise use, shows the current
  step's diagram at full size below any banners, with a pointer to it in the step; it can be hidden to reach notes underneath, and each step starts its diagram with fresh settings. Steps without a diagram show the lesson's title.
- **Lesson list:** lessons are grouped by level, and each level folds under its heading with how many of its lessons
  are finished; only the level the learner is on starts open. Once something is begun, a Continue button at the
  top opens the lesson in progress, or else the first unfinished one.
- **Problem list:** problems are grouped by difficulty (1 to 3, 4 and 5, 6 and up) in the same folding groups. Once a
  lesson is finished or a problem solved, "Try next" offers the easiest unsolved problem whose lessons are all
  finished, or else the easiest unsolved one. A last group, "Your problems", holds problems made in the Sandbox or
  opened from a file, each with buttons to edit it in the Sandbox's form (when the form can hold it), to save it as a file and to
  remove it.
- **Search in both lists:** results come as one list, title matches first, then topics, then mentions in the text; a
  lesson found only by its text names the step. Below them are up to five matches from the other list, so searching
  lessons for "sharding" also finds the problems that practise it.
- **Questions:** a step can ask a multiple-choice question instead of a canvas task. The options are shown in a mixed order
  that stays the same for each question, whatever order the lesson lists them in. Choosing an option shows
  why it is right or wrong; a wrong one can be followed by another try, and a right one completes the step.
- **Interactive diagrams:** a step can show a widget for ideas that are better played with than simulated as
  traffic. Each computes what it shows from a small tested model in `apps/web/src/widgets`. The first is a
  quorum diagram: steppers for N, W and R, a row of replicas marking which got the latest write and which a
  read asks, and whether R + W > N holds. A consistent-hashing diagram places 10,000 keys on a hash ring, with an
  option for 100 virtual nodes per server, and compares the keys moved by adding a server with hash mod N. A shard-key diagram shows traffic per shard for a
  key with many values, one with few, and one with a hot value, against a fair-share line. A retries diagram plays out 1,000 requests
  failing together in a 2-second outage under a chosen retry policy and an optional retry budget, as attempts
  per 100 ms against the service's capacity. A lost-update diagram steps through two transactions adding to one
  balance under no protection, an atomic update, a row lock or a version check. A rate-limit diagram runs a token
  bucket with adjustable size and refill rate over traffic with a burst and a busy spell. A fan-out diagram
  compares the feed writes and reads per second of fan-out on write, on read and a hybrid, on a logarithmic scale. A nearby-drivers map divides 6 km of city into 1 km cells; the learner places the rider and compares a search of the rider's cell alone with one that adds the eight neighbouring cells, seeing which drivers were measured and whether a closer driver sat in a skipped cell. A Bloom filter diagram holds 20 names with adjustable bits per name and hash functions, shows the bits a looked-up name maps to, and compares the measured false-positive rate with the textbook formula. An LSM tree diagram writes keys into a memory table that flushes into sorted files, compacts them, and reads a chosen key, outlining the memory table and files the read had to check (with optional Bloom filters) and counting entries written to disk per write. A replication diagram writes a comment to a leader with a nearby and a distant follower (optionally under load) under asynchronous, semi-synchronous or synchronous replication, and shows on a timeline when the write is confirmed, when each follower has it, and whether the author's reload finds it. A partition diagram splits five replicas into two sides, with a customer on each booking the last seat, and shows which sides accept when the system stays consistent (only a majority side) or available (both), and what the system holds when the network heals. A circuit breaker diagram calls a service 10 times a second through a 10-second hang, with or without a breaker that opens after 5 failures in a row for an adjustable time, and marks each call as answered, timed out, failed at once or a trial call, with the time callers spent waiting. A version vector diagram keeps a shopping cart on two replicas: items are added on either and synced in either direction, showing each version's vector, concurrent versions kept side by side, and items lost when last write wins is chosen instead. An outbox diagram places one order under three ways of saving it and announcing it (save then publish, publish then save, or an outbox with a relay) and a chosen failure (a crash between the steps, the queue refusing messages, or the relay crashing before marking an event sent), stepping through what exists after each step and ending with whether the database and other services agree. An availability diagram chains a load balancer, an app server and a database, each with an adjustable availability and number of copies, and shows the path's availability and monthly downtime. An error budget diagram spends a month's budget for a chosen target on a chosen set of incidents, each weighted by the share of requests it failed. An event ordering diagram writes nine events about three orders (placed, paid, shipped) to a log of three partitions, each with its own consumer, spread round robin, by order id or onto one partition, and shows when each event is handled, which orders were handled out of sequence, and how long the batch took. A schema migration diagram renames a column while a rolling deploy runs old and new app versions side by side, under four plans (rename in one step, expand and contract, and expand and contract without a backfill or with the backfill too early), stepping through the table's columns, the versions running and what breaks for users at each step. A bulkhead diagram plays ten seconds of a shop whose recommendations service hangs, with a bulkhead, a timeout and a fallback to switch on, showing the checkouts that succeed each second and what happened to every checkout and product page. A tail latency diagram sets how many backends a page waits on, how often each is slow and whether slow calls are hedged, and shows the share of pages that come out slow (1 − (1 − p)^N). A regions diagram compares nightly backups, an asynchronous or synchronous standby region and active-active, with a choice of replication lag and DNS TTL, and shows the writes lost, the time users are cut off and the time added to every write when the main region fails. A pagination diagram loads two pages of a newest-first feed with offset or cursor pagination, with new posts or a deletion in between, highlighting repeated and skipped posts and the rows a deep page reads. A storage layout diagram runs "show one order" and "total sales per country" against a row store and a column store, highlighting the values each reads in a small sketch of the table, with the bytes read and places visited for 10 million orders. A chunking diagram syncs a short note cut into fixed-size or content-defined chunks after an edit (a changed word, an insert at the start or an addition at the end), highlighting the chunks the server lacks and counting what is uploaded. A windows diagram counts twelve clicks, some arriving late, per minute by the time they happened (with a choice of how long to wait for late clicks) or by the time they arrived, showing each minute's count and when it was published, the clicks dropped as late and the clicks counted in the wrong minute. A count-min sketch diagram feeds 50,000 plays of 5,000 songs into a sketch of a chosen width and depth and compares its estimates for the real top five songs with their true plays, with whether its own top five are right and how many counters it used. A collaborative editing diagram has two people edit the same text at the same moment (in different places, at the same place, or one deleting before the other's typing) and shows both copies after each applies the other's edit as sent or transformed. A cardinality diagram puts labels on a request latency metric (endpoint, status code, region, host and user id) and shows how many time series that makes and their storage per day. A jitter diagram starts 1,200 two-second jobs scheduled for 2:00 with a random delay of up to 0, 10, 30 or 60 seconds, charting the jobs starting each second and the most running at once. An inverted index diagram searches six posts for one or more words, showing each word's list of posts, the posts on every list, and how many index entries were read against a scan of every post. A consumer group diagram spreads a topic's partitions (1 to 12) over a group of consumers (1 to 12), showing which partitions each reads, its messages per second against what one consumer can process, and which consumers are idle or falling behind. A tile pyramid diagram counts a web map's tiles at a chosen zoom level and at every level up to it, with the storage to draw them all ahead of time. An order book diagram matches a new buy or sell order (a chosen limit price and size) against a small book by price-time priority, listing the trades and the book afterwards. A booking diagram plays two fans booking the last seat at once under check-then-insert, a unique constraint or a conditional update, step by step, ending with who holds the seat.
- **Figures:** a step can show a small line chart below its text. Pointing at a point shows its values, and
  "Show the numbers" lists them as a table for anyone who cannot use the chart.
- **Problem guides:** a problem's brief offers "Walk me through it" after the hints. It opens a Guide tab in
  the right panel that works like a lesson's steps, on the problem's own canvas, and ends with Check
  solution. The guide can be closed at any time.
- **Learn cards:** short (≤ 200 words), concept explanations with an embedded mini-simulation where
  possible. Linked from components, failures and hints.
- **Contextual explanations for every choice:** components, settings and pattern presets (e.g. Cache-aside)
  each carry a short inline explanation with expandable detail: what it is, how requests flow, and what it changes.
- **Guidance levels:** explanation content is stored as data, separate from UI components, and rendered
  according to a guidance level (full / minimal / off). Problems can set the level, so a future challenge mode
  can hide help without changes to the editor.
- **Glossary:** a Glossary button in the top bar opens every term used in lessons and problems, with a search
  over terms and definitions; terms whose names match come first.
- **Explain this number:** hover any metric ("p99") → tooltip definition plus a link to the glossary.
  Implemented for the metric tiles and the side panel's load, queue, hit-rate and replica figures: an
  "i" beside the number shows what it measures and what it tells you, on hover or keyboard focus. The
  text comes from `packages/content`. Glossary links come with the learning layer.
- **Post-solve debrief:** what you did, what the reference did, the trade-offs, the real-world examples.
- **"What would break next?"** after solving: a teaser for the next problem. ("Your design handles 2k
  RPS. At 20k, the DB will be the problem.")

## 6.8 Visual design direction

Calm, technical, high-contrast dark theme (the only theme). Think Linear/Vercel
dashboard rather than a game. Icons: neutral, vendor-agnostic shapes (no AWS icon set: licensing,
plus we're vendor-neutral). Motion is purposeful: traffic on connections and node heat, no decorative animation.

**Implemented so far:** the dark theme, from design tokens (colors, type, spacing, radii and panel sizes)
in `apps/web/src/ui/tokens.css`. Light-theme values are defined with the same token names; a theme switch
is not built yet. Interface text uses IBM Plex Sans and every changing number IBM Plex Mono with tabular
figures, served with the app rather than from a font service. Status uses three hues, each paired with an
icon and a word: cyan for healthy, amber for Busy (70% of cores or more), vermillion for Saturated (90% or
more, or a full queue). Violet is reserved for guidance. Chart lines use a fixed eight-color order
validated for color-blind separation and contrast against the panel color.
