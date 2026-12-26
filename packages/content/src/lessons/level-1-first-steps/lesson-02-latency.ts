import { LessonSchema } from "@sdi/schema";
import { single } from "../designs";

/**
 * How the p99 of one 4-core server grows as it gets busier, measured in the simulator: clients sending
 * each rate in `LATENCY_CURVE_RATES` straight to the server, the median of seeds 1, 2 and 3, over the
 * last 10 seconds of a 40-second run. The content tests measure it again.
 */
const LATENCY_BY_UTILIZATION = {
  title: "Slowest requests as the server gets busier",
  caption:
    "One 4-core server, measured in the simulator at ten traffic levels (the middle result of three runs). How busy it is goes along the bottom; the p99 latency goes up the side.",
  x: { label: "Server utilization", unit: "%" },
  y: { label: "p99 latency", unit: "ms" },
  points: [
    { x: 24, y: 8.3 },
    { x: 48, y: 8.1 },
    { x: 60, y: 8.6 },
    { x: 72, y: 10.0 },
    { x: 78, y: 12.6 },
    { x: 84, y: 15.7 },
    { x: 87, y: 17.3 },
    { x: 90, y: 19.6 },
    { x: 93, y: 23.9 },
    { x: 96, y: 41.2 },
  ],
};

export const LATENCY = LessonSchema.parse({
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
});
