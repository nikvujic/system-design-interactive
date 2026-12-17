import { type Lesson, LessonSchema } from "@sdi/schema";
import { clients, server } from "../problems/parts";
import { design, LATENCY_BY_UTILIZATION, single } from "./designs";

/** Level 1: First steps. */
export const FIRST_STEPS: Lesson[] = [
  {
    id: "lesson-00-first-design",
    title: "Your first design",
    level: 1,
    summary: "How to put components on the canvas, connect them and run the simulation.",
    concepts: ["components", "connections", "simulation"],
    unlockedComponents: ["clients", "server"],
    startingDesign: design([], []),
    steps: [
      {
        title: "An empty canvas",
        body: `A design is built from **components**, the boxes on the canvas, joined by **connections** that show where requests go. The simulation then sends traffic through the design and measures what happens.

Start with the people using your app. The **Clients** component stands for all of them together.`,
        task: {
          instruction:
            "Drag Clients from the list on the left onto the canvas. Clicking it in the list works too.",
          done: { kind: "node", type: "clients" },
          feedback: `The clients send 1,000 [[rps|requests per second]] to begin with. The traffic slider under the canvas changes that, even while the simulation runs.`,
          example: design([clients(1000)], []),
        },
      },
      {
        title: "Something to answer",
        body: `Requests need something to answer them. A **server** is a machine that runs your app's code: it takes a [[request]], works on it, and sends back the answer.`,
        task: {
          instruction: "Add a Server the same way.",
          done: { kind: "node", type: "server" },
          feedback: `The server has 4 [[core|cores]]. Its card will show how busy it is once traffic reaches it, but nothing does yet: the two are not connected.`,
          example: design([clients(1000), server("api", 4)], []),
        },
      },
      {
        title: "Connect them",
        body: `A connection shows where requests go. Each component has a small handle on its right edge, for what it sends, and one on its left edge, for what it receives.`,
        task: {
          instruction:
            "Drag from the handle on the right edge of the clients to the left edge of the server.",
          done: {
            kind: "all",
            conditions: [{ kind: "connection", from: "clients", to: "server" }, { kind: "runs" }],
          },
          feedback: `The design is complete, so the warning that it cannot run is gone. Selecting a connection shows what travels along it, and Delete or Backspace removes it.`,
          example: single(1000, 4),
        },
      },
      {
        title: "Run it",
        body: `The controls under the canvas start and pause the simulation. Simulated time passes at real speed to begin with; the speed menu makes it faster.`,
        task: {
          instruction: "Press play (or the Space key) and let it run for a few seconds.",
          done: { kind: "runFor", seconds: 3 },
          feedback: `The tiles under the canvas show results for the whole design: how long requests take, how many fail, how many are answered each second, and what the machines would cost a month. Select the server to see its own numbers in the Inspect tab. The next lesson explains what they mean.`,
        },
      },
    ],
  },
  {
    id: "lesson-01-capacity",
    title: "Requests, servers and capacity",
    level: 1,
    summary: "What a server's capacity is, what happens near it, and what happens past it.",
    concepts: ["requests", "capacity", "utilization", "queues"],
    unlockedComponents: ["clients", "server"],
    startingDesign: single(1000, 4),
    steps: [
      {
        title: "Users send requests",
        body: `On the canvas, **users** stands for everyone using your app. Each time someone loads a page or taps a button, their device sends a [[request]] to your server. Together they send 1,000 [[rps|requests per second]].

The server answers each request with its [[core|cores]]. It has 4, so it can work on 4 requests at the same moment; a request takes about 2 milliseconds, though a few take much longer.`,
        task: {
          instruction: "Press play (or the Space key) and let the simulation run for a few seconds.",
          done: { kind: "runFor", seconds: 3 },
          feedback: `The dashes moving along the connection are requests on their way. The numbers on the server show how many it finished per second and how busy it is: about 60% at this traffic.`,
        },
      },
      {
        title: "How busy is busy?",
        body: `The bar on the server is its [[utilization]]: the share of time its cores are working. At 60% there is usually a free core when a request arrives.

The more traffic, the busier the server gets. In this app a component is marked **Busy** from 70% and **Saturated** from 90%.`,
        task: {
          instruction: "Drag the traffic slider under the canvas up until the server shows Busy.",
          done: { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.7 },
          feedback: `Busy means requests now often find every core taken and have to wait. Nothing fails yet, but some answers come back later than before.`,
          example: single(1300, 4),
        },
      },
      {
        title: "Past the limit",
        body: `Every server has a [[capacity]]: the most requests per second it can finish. For this one it is about 1,670, set by its 4 cores and how long requests take.

Requests that arrive while every core is busy wait in the server's [[queue]]. If they keep arriving faster than the server can finish them, the queue fills up.`,
        task: {
          instruction: "Push the traffic well past 1,700 requests per second and watch the error rate tile.",
          done: { kind: "metric", metric: "errorRate", above: 0.01 },
          feedback: `Once the queue is full, the server has nowhere to put new requests, so it turns them away and they fail. That is what the [[errorRate|error rate]] counts. Notice the server still finishes as many requests as it can; the rest are simply lost.`,
          example: single(2500, 4),
        },
      },
      {
        title: "More cores",
        body: `The simplest fix is a bigger machine: more cores means more requests at once, so more capacity. This is called [[scalingUp|scaling up]].`,
        task: {
          instruction:
            "Select the server and give it more cores (the toolbar above it has a + button) until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "cores", atLeast: 6 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With enough cores, the server can finish requests as fast as they arrive, so its queue stays short and nothing is turned away. The cost tile went up too: capacity costs money, which is the trade-off behind most of system design.`,
          example: single(2500, 8),
        },
      },
    ],
  },
  {
    id: "lesson-02-latency",
    title: "Latency and percentiles",
    level: 1,
    summary: "How to measure how long requests take, and why the slowest ones matter most.",
    concepts: ["latency", "percentiles", "queueing"],
    unlockedComponents: ["clients", "server"],
    startingDesign: single(1000, 4),
    steps: [
      {
        title: "How long a request takes",
        body: `[[latency|Latency]] is how long one request takes, from the moment it is sent until its answer arrives. It is the time the server spends working on it plus any time it waits in a queue first.

Requests do not all take the same time, so one average hides a lot. Instead we use [[percentile|percentiles]]: the [[p50]] is the time half of requests stay under, and the [[p99]] the time 99 of every 100 stay under.`,
        task: {
          instruction:
            "Press play and look at the Latency p99 tile under the canvas, and the p50 written below it.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The p50 is around 2 ms: a typical request. The p99 is several times higher, around 9 ms, because a few requests are naturally slow. The p99 describes what your unluckiest users experience, so it is the number most targets are set on.`,
        },
      },
      {
        title: "Waiting makes it worse",
        body: `When the server is busy, some requests arrive while every core is taken and wait. Waiting adds to their latency. The busier the server, the more requests wait, and for longer.`,
        task: {
          instruction:
            "Raise the traffic until the p99 is above 12 ms, but stop before the error rate climbs above 1%.",
          done: {
            kind: "all",
            conditions: [
              { kind: "metric", metric: "latencyP99Ms", above: 12 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Look at how busy the server is: around 90%. Nothing fails, and the typical request is still quick, but the slowest requests now spend more time waiting than being processed. Latency starts to climb well before a server is full.`,
          example: single(1550, 4),
        },
      },
      {
        title: "Headroom",
        body: `To keep the slowest requests fast, a server needs room to spare, or **headroom**, so that a burst of requests rarely finds every core busy. Many teams aim to keep servers well below full during normal traffic.

The chart shows why. Up to about 60% busy, the p99 barely moves. After that it climbs faster and faster: it doubles between 60% and 87%, and doubles again before 96%.`,
        figure: LATENCY_BY_UTILIZATION,
        task: {
          instruction: "Without lowering the traffic, add cores until the p99 is below 10 ms again.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "cores", atLeast: 5 },
              { kind: "metric", metric: "latencyP99Ms", below: 10 },
            ],
          },
          feedback: `With more cores the server is about 60% busy, so requests rarely wait and the p99 drops back to what processing alone takes. You paid for capacity you do not use most of the time; that headroom is what keeps responses fast and predictable.`,
          example: single(1550, 6),
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
