# 6. UX & Visualization

## 6.1 Layout (desktop)

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ Sandbox  Lessons  Problems           ↶ ↷  New  Examples  Import  Export  Share │
├────────────┬──────────────────────────────────────────────┬──────────────────┤
│ Components │                                              │  Inspect         │
│  Clients   │   [Users] ──2,000/s──► [LB] ──1,000/s──► [S1]  │  api-1 (Server)  │
│  Server    │                          └───1,000/s──► [S2]  │  Load 60%        │
│  Cache     │                                              │  Cores        4  │
│  Database  │            canvas (pan and zoom)             │  Queue size 100  │
│  ...       │                                              │  Cost $120/month │
├────────────┴──────────────────────────────────────────────┴──────────────────┤
│ ⟲ ▶ 1×   Traffic ───●─── 2,000/s                                      0:42.0 │
│ p99 latency 9 ms │ Error rate 0% │ Throughput 2,000/s │ Cost $260/month        │
│ Charts: Latency · Throughput & errors · Utilization · Requests               │
└──────────────────────────────────────────────────────────────────────────────┘
```

**Problem mode:** a switch in the top bar moves between the Sandbox and the problems.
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

During the practice run, the metric tiles show the problem's targets: each tile with a target gets a top line, an icon
and the words "target < …" in green while the latest metrics window meets it, or in red with "missed" while it does
not. These live values come from the practice run; only Check solution decides whether the problem is solved. A
problem with a job wait target swaps the throughput tile for one showing how long the oldest waiting job has waited
right now; Check solution measures the longest wait over the whole run. A problem with a failed-jobs target adds a
tile for the share of jobs whose work failed in the latest window, such as writes an overloaded database refused.

**Sandbox:**

- **Top bar:** undo and redo, New, an example list, Import, Export and Share. They are hidden while a list of lessons or
  problems is open, since the design behind it cannot be seen.
- **Left panel:** the component palette, grouped by role (traffic, edge, compute, data), with each
  component's monthly price at its starting size. A component is dragged onto the canvas and placed where
  it is dropped; clicking one adds it to the right of the design.
- **Under the canvas:** the run dock (restart, play and pause, speed, a traffic slider per clients node,
  simulated time), metric tiles (p99 latency, error rate, throughput, cost, each with a short trend line)
  and a charts drawer. The drawer is closed by default and shows one chart at a time.
- **Right panel:** always present, so selecting a node never opens or closes a panel and the canvas never
  shifts. With a node selected it shows the node's name, live numbers, settings and cost. The name can be
  edited in place (lower-case letters, digits and dashes, unique in the design), except for components that
  come with a lesson or problem, whose steps refer to them by name; with nothing selected
  it shows an overview of the design (cost per component, what traffic would add, and how to work with the canvas). It folds to a
  narrow strip to give the canvas the full width. Both side panels can be resized by dragging their inner border (or with the
  arrow keys once it has focus); double-clicking the border restores the default width. Widths are saved
  on the device. During a lesson the panel has a Lesson tab beside Inspect (§6.7). On screens narrower than
  1,100 px the side panels are capped at 200 and 280 px and cannot be dragged, the top bar's buttons show
  icons only, the run controls wrap onto a second row and the metric tiles reflow; the editor targets
  laptop and tablet widths, not phones.
- **Canvas:** node cards with an icon, name, kind, a load bar with its percentage, and served and rejected rates (a
  queue shows jobs waiting and how long the oldest has waited; a worker, how busy it is, jobs done per second, when it
  runs next if it is on a schedule, and, when it counts in windows of time, how late its counts come out and what they
  miss; a
  sharded database adds one small column per shard, filled and colored by that shard's load, so a hot shard stands
  out, and a NoSQL database one per machine, marked when that machine is down, with how many copies reads (R) and
  writes (W) need, and a search index one per shard with how far its results are behind; a stream does the same per
  partition with its unread events, and says how far its readers are behind; a serverless function shows its instances
  busy and warm, cold starts and throttled requests). **Annotations** explain or organize a design without being
  simulated: a note is text edited in place, and a boundary is a labeled, resizable dashed box drawn behind
  components (such as "Region: Europe"). A **planned component** stands in for a part the engine does not simulate
  (a mobile app, a data warehouse or logging; planned versions of components that are now simulated, such as a CDN,
  still show in older designs): a dashed card with
  its icon and an editable name, so a sketch of a larger system reads like a real architecture. Dragging from or to a
  planned component draws a dashed **link**. Links are saved in the design file apart from the connections (`links`
  next to `edges`), so the simulation never sees them, and a link always has a planned component at one end. A
  selected link shows a field on the line for a short label (up to 40 characters), such as what travels along it; a
  labeled link keeps showing its label. Databases and caches send no traffic on, so their cards have a dashed handle
  on the right that only draws links to planned components, such as a database feeding a data warehouse. The palette's
  Annotate group adds them; a new boundary surrounds the whole design, and a new note goes below it. They are saved
  with the design and ignored by the simulation and by problem rules. Loading a design fits it into view, and so does
  adding a node that would land outside the view. The view keeps refitting when the canvas resizes until the user pans
  or zooms it. While a problem or lesson is being chosen, the canvas is dimmed behind a hint and the breadcrumb says
  what to do. The selected node gets a small toolbar above it that steps its main setting (cores for servers and
  databases, capacity for caches), duplicates it (a copy with the same settings, placed below and connected to and
  from the same components; a second connection from users is not made, and a copied database, cache, queue or stream
  is left for the learner to connect, since a server, server group, function or worker uses only one of each) and
  deletes it. Connections thicken under the pointer; clicking one selects it, and the side panel shows what travels
  along it (requests, queries, cache lookups, searches, changes on their way to a search index, calls to an outside
  service, jobs, or events published to and read from a stream), its live traffic and the share turned away, with a
  button to remove it.

## 6.2 Visual language on the canvas

| Signal | How it is shown |
|---|---|
| Traffic | A connection with traffic is a thin animated dashed line; an idle one is a plain line. Dashes stop while paused. A label shows its requests per second; where several connections share an end, their labels move toward the other end so they do not stack ([ADR 0002](adr/0002-traffic-shown-on-connections.md)) |
| Failures | The connection's label adds the share of its traffic that failed: rejected there or further along, or answered after the client gave up |
| Load | A bar with a percentage on the card. From 70% the card says "Busy" in amber, and from 90%, or with a full queue, "Saturated" in red |
| Trouble that is not load | A label in the same place, such as "Down", "Slowed ×3" or "Breaker open" |
| Queues | The jobs or requests waiting, and how long the oldest has waited |
| Following one request | The Requests tab under the canvas (§6.4) |

Numbers on the canvas change once a second, not every frame.

**Layout:** nodes keep the position saved in the design. Nodes without a saved position (for example in a
hand-written or imported file) are placed automatically, in columns by distance from the traffic source, left to
right. Dragging a node saves its new position. Positions do not affect the simulation, so moving nodes never
restarts a run.

**Accessibility:** color is never the only signal: every state also has a word or an icon.

**Theme:** "Clay", warm near-black grays with warm off-white text and a clay orange accent for the primary
button, selection and focus (tokens in `apps/web/src/ui/tokens.css`). Each kind of component has its own hue on
its icon and the left edge of its card (clients clay, load balancers teal, servers and workers blue, databases
violet, caches pink, queues sand), so a design reads at a glance; load states keep their own colors (green, amber,
red) with text labels. Delete buttons are red wherever they appear. Chart lines come from the theme too
(`--series-1` to `--series-8`), chosen for contrast on the panel and separation with color blindness.

## 6.3 Time controls

- Play, pause and restart, and a speed from 0.5× to 20× real time.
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
- **Traffic control during a run:** change a clients node's request rate while the simulation runs and watch queues,
  latency and errors respond. The traffic slider is the clients node's request rate: while it is dragged the running
  simulation follows it, and on release the rate is saved in the design as one undoable edit. Traffic changes, from
  the slider or the side panel, apply to the running simulation without starting a new run, and later runs start with
  the current rate. Runs continue until stopped, and metrics cover the last few seconds of simulated time.

## 6.4 Metrics panel

- **Tiles:** p99 latency, error rate, throughput and monthly cost, each with a short trend line, and with whether it
  meets its target when there is one.
- **Charts** (uPlot), with simulated time on the horizontal axis: latency (p50 and p99), completed against rejected
  requests per second, and utilization per server, database and cache. Each point is the metrics window's average (the
  last few seconds of simulated time), and the charts keep about the last ten minutes of samples. Lines use a fixed
  color order, and the legend names every line with its value under the cursor, or its latest value, so no line is
  identified by color alone.
- **One component:** selecting it shows its own live numbers in the side panel.
- **Requests tab:** answers *where did the time go?* for a single request. The simulation follows 5 requests per simulated
  second from each traffic source, and the tab shows one of those from the last 10 seconds: the slowest
  answered, a typical one (the median) or the latest failure. Its waterfall has a row per component visited,
  indented for components called by another, split into waiting for a core, working, and waiting for what it
  called; network and gateway time is drawn as two halves at the ends. A sentence above sums up where the time
  went. A legend names every kind of stretch, and each stretch has its duration as a tooltip.

## 6.5 Editor interactions

- Components are dragged from the palette, or added with a click, and connected by dragging between their handles. Only
  connections that make sense can be made.
- Delete or Backspace removes the selection, and Escape clears it.
- Every edit can be undone and redone (Ctrl+Z, Ctrl+Shift+Z or Ctrl+Y). A number typed in the side panel applies shortly
  after typing stops; everything applied during one visit to a field is one undo step.
- Space plays or pauses and R restarts, except while a form control has focus.
- While a design cannot run, the canvas lists what to fix, in plain words.
- The design is saved in the browser on every change, and can be exported to a file and imported.

## 6.6 The first visit

The app opens ready to use, with nothing to sign up for: the Sandbox with an example design, and a greeting over it that
offers the first lesson, the first problem, or a look around. The greeting does not block the canvas, and goes away for
good once it is closed, the design is changed, or a lesson or problem is opened. The first lesson introduces the editor
by having the learner build a design on an empty canvas.

## 6.7 Learning layer

- **Lessons** (format in [Problems & grading §5.8](05-problems-and-grading.md)): the mode switch in the top bar has
  Sandbox, Lessons and Problems. Lessons mode lists the lessons grouped by level under a search box, with which ones
  are finished and how far a started one got (clicking a lesson's number marks it finished or not by hand); an open
  lesson shows its title, summary and the components it uses on the left, and its current step in the right panel's
  Lesson tab: the explanation, the task, a "Show me" button that puts a design completing the task on the canvas (as
  one edit, so it can be undone), and Back and Next in a bar at the top of the panel with the step count, which stays
  in view while the step scrolls. Next waits until the task is done, which the app detects from the design and the
  live run; the step's comment then appears below the task. The current task also shows in a banner at the top of the
  canvas, so it stays in view while the panel shows something else. The panel follows the learner: selecting a node or
  connection switches to Inspect, and a new step or a completed task switches back to Lesson. A step can bring its own
  design (a "phase", such as a system with a flaw to fix) or drawing, loaded the first time the learner reaches it. Going
  back or forth later brings back what each step is about, with the tasks up to there solved, unless the learner has
  changed the canvas: their work is never replaced, and the step then offers its drawing with a button. In a lesson's drawing the boxes leave out the "not simulated" mark, since nothing there runs,
  and three kinds of box exist only for drawings: a user, a service and a data store. Each lesson
  keeps its own design and progress on the device, and can be started over. Lessons taught through questions and
  diagrams alone (no components unlocked) say so in the left panel, which then offers only notes and boundaries. The
  canvas shows the drawing of a step that has one, and otherwise the current step's diagram at full size below any banners, with a
  pointer to it in the step; it can be hidden to reach notes underneath, and each step starts its diagram with fresh
  settings. Steps without a diagram show the lesson's title.
- **Lesson list:** lessons are grouped by level, and each level folds under its heading with how many of its lessons
  are finished; only the level the learner is on starts open. Once something is begun, a Continue button at the
  top opens the lesson in progress, or else the first unfinished one.
- **Problem list:** problems are grouped by difficulty (1 to 3, 4 and 5, 6 and up) in the same folding groups. Once a
  lesson is finished or a problem solved, "Try next" offers the easiest unsolved problem whose lessons are all
  finished, or else the easiest unsolved one. A last group, "Your problems", holds problems made in the Sandbox or
  opened from a file, each with buttons to edit it in the Sandbox's form (when the form can hold it), to save it as a
  file and to remove it.
- **Search in both lists:** results come as one list, title matches first, then topics, then mentions in the text; a
  lesson found only by its text names the step. Below them are up to five matches from the other list, so searching
  lessons for "sharding" also finds the problems that practice it.
- **Questions:** a step can ask a multiple-choice question instead of a canvas task. The options are shown in a mixed order
  that stays the same for each question, whatever order the lesson lists them in. Choosing an option shows
  why it is right or wrong; a wrong one can be followed by another try, and a right one completes the step.
- **Interactive diagrams:** a step can show a widget for ideas that are better played with than simulated as traffic. Each
  computes what it shows from a small tested model in `apps/web/src/widgets`. There are fifty-one:

  | Subject | Diagrams |
  |---|---|
  | Copies and agreement | Quorums, replication modes, network partitions, version vectors, a log agreed on by five machines |
  | Splitting data | Consistent hashing, shard keys, hot keys, event order in partitions, consumer groups |
  | Storage | LSM trees, Bloom filters, row and column layouts, inverted indexes, an index over meanings, file chunking, map tiles, what a full cache drops, copies in browsers and CDNs, an object kept as copies or pieces, a customer table that keeps history |
  | Changing data safely | Lost updates, two transfers that wait for each other, booking the last seat, the outbox, an account kept as events, schema migrations, auctions, collaborative editing |
  | Failures | Retries, circuit breakers, bulkheads, losing a region, tail latency, availability of a path, error budgets, rollouts |
  | Shaping traffic | Rate limits, jitter, fan-out of a feed, live comments, batching on a GPU, pagination, a monthly bill |
  | Counting and matching | Time windows, trying products against showing the best, count-min sketches, HyperLogLog, label cardinality, nearby drivers, order books |

- **Figures:** a step can show a small line chart below its text. Pointing at a point shows its values, and
  "Show the numbers" lists them as a table for anyone who cannot use the chart.
- **Problem guides:** a problem's brief offers "Walk me through it" after the hints. It opens a Guide tab in
  the right panel that works like a lesson's steps, on the problem's own canvas, and ends with Check
  solution. The guide can be closed at any time.
- **Explanations in place:** every component and setting carries a short description of what it is and what it changes,
  from the schema, so a new setting is explained wherever it appears.
- **Glossary:** a Glossary button in the top bar opens every term used in lessons and problems, with a search
  over terms and definitions; terms whose names match come first.
- **Explain this number:** for the metric tiles and the side panel's load, queue, hit-rate and replica figures, an
  "i" beside the number shows what it measures and what it tells you, on hover or keyboard focus. The
  text comes from `packages/content`.
- **After solving:** the result sheet shows the problem's debrief, what it taught and how it applies to real systems, and
  offers the next problem.

## 6.8 Visual design direction

Calm, technical and high in contrast, with one dark theme (§6.2) whose colors, type, spacing and panel sizes are tokens in
`apps/web/src/ui/tokens.css`. Icons are neutral shapes rather than a cloud provider's set, for licensing reasons and
because the designs are not tied to one provider. Motion has a purpose (traffic on connections); nothing moves for
decoration.

Interface text uses IBM Plex Sans, and every changing number IBM Plex Mono with tabular figures, both served with the app
rather than from a font service. Violet is reserved for guidance.
