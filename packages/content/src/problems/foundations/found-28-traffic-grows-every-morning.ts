import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge } from "../parts";

/** A server group for an office app whose requests take about 100 ms; each server finishes about 34 a second. */
const officeApp = (
  scaling: { targetUtilization?: number; minServers?: number; maxServers?: number } = {},
  requestsPerSecond = 60,
) =>
  design(
    [
      { ...clients(requestsPerSecond), writeShare: 0 },
      {
        id: "web",
        type: "server_group" as const,
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "lognormal" as const, medianMs: 100, p99Ms: 400 },
        minServers: 2,
        maxServers: 10,
        targetUtilization: 0.9,
        bootSeconds: 30,
        ...scaling,
      },
    ],
    [edge("users", "web")],
  );

/** Fifteen minutes: quiet, a climb to the morning peak, the peak, and quiet again. */
const officeMorning = (name: string, peak: number, climbSeconds: number) => ({
  name,
  durationSeconds: 900,
  warmupSeconds: 30,
  events: [
    { atSeconds: 0, requestsPerSecond: 60 },
    { atSeconds: 180, requestsPerSecond: peak, rampSeconds: climbSeconds },
    { atSeconds: 600, requestsPerSecond: 60, rampSeconds: 60 },
  ],
});

export const TRAFFIC_GROWS_EVERY_MORNING = ProblemSchema.parse({
  id: "found-28-traffic-grows-every-morning",
  version: 1,
  title: "Traffic grows every morning",
  track: "foundations",
  difficulty: 5,
  concepts: ["autoscaling", "capacity-planning", "cost"],
  lessons: ["lesson-71-autoscaling"],
  unlockedComponents: ["server"],
  story: `Your office app is quiet at night and busy from nine. Its servers run in a server group, which starts servers when they get busy and stops them when they are idle; each takes 30 seconds to start. Every morning, users get errors for several minutes while the group catches up.

The check plays fifteen quiet, busy and quiet minutes: traffic climbs from 60 to 300 requests a second over five minutes, stays there, and falls again. Each request takes about 100 ms of a core. The hidden scenarios climb in three minutes, and to 330. Keep errors under 0.5% and the p99 under 1 second, for less than $1,150 a month. Running enough servers for the peak all day would cost about $1,340.

The servers themselves stay as they are. Select **web** to change how the group scales.`,
  startingDesign: officeApp(),
  // The request rate stays open for the traffic slider; the scenarios set every rate themselves.
  locks: [
    {
      node: "users",
      fields: ["dataItems", "popularitySkew", "writeShare", "retries", "networkRoundTripMs", "timeoutMs"],
    },
    { node: "web", fields: ["cores", "queueCapacity", "serviceTime", "bootSeconds"] },
  ],
  visibleScenario: officeMorning("A normal morning", 300, 300),
  hiddenScenarios: [
    officeMorning("A morning with a faster climb", 300, 200),
    officeMorning("A busier morning", 330, 300),
  ],
  targets: [
    { metric: "errorRate", max: 0.005 },
    { metric: "latencyP99Ms", max: 1000 },
    { metric: "monthlyCost", max: 1150 },
  ],
  hints: [
    "Press play and raise the traffic slider slowly towards 300. How busy are the servers when the group starts more, and what happens in the 30 seconds before they help?",
    "At the peak, 300 requests a second keep about 36 cores busy. How many servers of 4 cores is that at your target, and does the group allow that many?",
    "A lower target keeps room on every server for the climb, but every server costs money. The cost of a group counts the servers it ran on average.",
  ],
  referenceSolutions: [
    officeApp({ targetUtilization: 0.6, maxServers: 15 }),
    officeApp({ targetUtilization: 0.5, maxServers: 15 }),
  ],
  debrief: `Two settings were wrong, for different reasons.

The target was too high. At 90% busy, a server has almost no room left, so the climb filled every server long before the new ones had started. A group needs room for what arrives during a start-up: here traffic climbs by about 0.8 requests a second every second, so 30 seconds of start-up bring about 24 more each second, nearly a whole server's worth. At 60% each server can take two thirds as much again. The target is [[autoscaling]]'s safety margin, and it is paid for all day.

The most servers was too low. 330 requests a second need about 39 busy cores, which is 10 servers at nearly 100% or 15 at 65%. A cap protects the bill against a mistake, so it should sit above the busiest real day, not at it.

The group then costs less than enough fixed servers for the peak, because at night it runs only two. How much less depends on how much of the day is quiet. A morning rise that comes at the same time every day can also be met by scheduled scaling: raising the fewest servers just before nine, so nothing waits for a start-up at all.`,
  guide: [
    {
      title: "Watch a morning",
      body: `The group starts servers when its servers are busier than its target, 90% for now. Each new server takes 30 seconds to start.`,
      task: {
        instruction:
          "Press play and drag the traffic slider to 200 requests a second. Watch web for a minute.",
        done: {
          kind: "all",
          conditions: [{ kind: "nodeMetric", type: "server_group", metric: "serversStarting", above: 0 }],
        },
        feedback: `The group is starting servers, but only after its servers were full, and until they have started, the requests that do not fit are turned away.`,
        example: officeApp({}, 200),
      },
    },
    {
      title: "Leave room for the climb",
      body: `A lower target keeps part of every server free, so the climb has somewhere to go while new servers start. The peak needs more servers than the 10 the group allows, too.`,
      task: {
        instruction: 'Select web. Set "Target busy share" to 0.6 and "Most servers" to 15.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server_group", field: "targetUtilization", atMost: 0.65 },
            { kind: "setting", type: "server_group", field: "maxServers", atLeast: 13 },
          ],
        },
        feedback: `At 60%, each server can take two thirds as much again while the next ones start. Press **Check solution** to play the mornings.`,
        example: officeApp({ targetUtilization: 0.6, maxServers: 15 }),
      },
    },
    {
      title: "Why not 30%?",
      body: `Even more room would make the climb even safer.`,
      question: {
        prompt: "What would a target of 30% do here?",
        options: [
          {
            text: "It would need twice as many servers as 60% does, and cost more than fixed ones.",
            correct: true,
            explanation:
              "At the peak that is 30 servers, and more than the fewest all day. Below about 50%, the group here costs more than it saves.",
          },
          {
            text: "It would change nothing, since the group starts servers only when it needs them.",
            correct: false,
            explanation:
              "It starts them when the servers are busier than the target, so a lower target means more servers at every hour.",
          },
          {
            text: "It would make each new server start faster, so the mornings would go better.",
            correct: false,
            explanation: "The start-up time does not depend on the target.",
          },
        ],
      },
    },
  ],
});
