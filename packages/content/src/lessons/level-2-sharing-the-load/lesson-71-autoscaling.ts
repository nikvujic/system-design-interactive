import { LessonSchema } from "@sdi/schema";
import { clients, edge } from "../../problems/parts";
import { design } from "../designs";

/** Clients sending to a server group whose servers each finish about 340 requests a second. */
const scalingGroup = (rate: number, settings: object = {}) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      {
        id: "web",
        type: "server_group",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "lognormal", medianMs: 10, p99Ms: 40 },
        minServers: 2,
        maxServers: 10,
        targetUtilization: 0.6,
        bootSeconds: 30,
        ...settings,
      },
    ],
    [edge("users", "web")],
  );

export const AUTOSCALING = LessonSchema.parse({
  id: "lesson-71-autoscaling",
  title: "Servers that come and go",
  level: 2,
  summary:
    "How a server group starts servers when busy and stops them when idle, why it reacts late to a sudden rise, and what a lower target and a faster start-up buy.",
  concepts: ["autoscaling", "scaling-out", "capacity-planning"],
  unlockedComponents: [],
  startingDesign: scalingGroup(600),
  steps: [
    {
      title: "A sudden rise",
      body: `Traffic changes through the day, and paying for the busiest hour all day is wasteful. A server group, also called an auto scaling group, keeps the number of servers following the load: [[autoscaling]]. This one has 2 to 10 servers, each finishing about 340 requests a second. Every 10 seconds it checks how busy they are and aims for 60%. A new server takes 30 seconds to start.`,
      task: {
        instruction:
          "Press play. Then drag the traffic slider to 1,500 requests a second and watch the group for two minutes of simulated time; a faster speed helps.",
        done: {
          kind: "all",
          conditions: [
            { kind: "nodeMetric", type: "server_group", metric: "serversRunning", above: 6 },
            { kind: "runFor", seconds: 100 },
          ],
        },
        feedback: `It got there, but slowly. Two servers finish about 680 requests a second, so about half of the requests failed for the first 40 seconds. The next check started two servers, which took 30 seconds to start. With four, a tenth still failed; the next round started three more, and the one after that the eighth. Two minutes from the rise to enough servers.`,
        example: scalingGroup(1500),
      },
    },
    {
      title: "Why in rounds?",
      body: `At the first check, two servers were 100% busy.`,
      question: {
        prompt: "Why did the group not start all the servers it needed at once?",
        options: [
          {
            text: "At 100% busy, it could not see the requests turned away, so it started enough for what it could see.",
            correct: true,
            explanation:
              "Eight busy cores at a 60% target means four servers. Only when those four were full did it see more. Real groups behave the same way, which is why a group should rarely run near 100%.",
          },
          {
            text: "It may only start two servers at a time, so a large rise always takes several rounds.",
            correct: false,
            explanation:
              "It starts as many as its numbers call for, up to its most. In the second round it started three.",
          },
          {
            text: "It waits for a few checks in a row, to be sure that the rise is real and will last.",
            correct: false,
            explanation: "It acts at the next check. What it cannot see is how far over capacity it is.",
          },
        ],
      },
    },
    {
      title: "Room to rise",
      body: `A group running at 90% has little room: a rise fills it before new servers can start. At 60%, each server can take two thirds as much again while the next ones start.`,
      question: {
        prompt: "What does a lower target, such as 40%, cost and buy?",
        options: [
          {
            text: "More servers all the time, so a higher bill, but a faster rise fits without errors.",
            correct: true,
            explanation:
              "The target is the headroom: the share of each server kept free for the minutes it takes to start more. Choose it from how fast traffic can rise and how long a server takes to start.",
          },
          {
            text: "Fewer servers and a lower bill, since each one is asked to do less work.",
            correct: false,
            explanation: "Each server doing less work means more servers for the same traffic.",
          },
          {
            text: "Faster start-ups, since a server that is less busy is ready for requests sooner.",
            correct: false,
            explanation:
              "The start-up time is the machine's and the app's; the target only decides how many servers run.",
          },
        ],
      },
    },
    {
      title: "Start sooner, or start faster",
      body: `With a 90-second start-up, the same rise fails half of the requests for about 100 seconds instead of 40.`,
      question: {
        prompt: "Which of these make a group cope with a rise it knows is coming every morning?",
        options: [
          {
            text: "Raising the fewest servers on a schedule before the morning, and making servers start faster.",
            correct: true,
            explanation:
              "Scheduled scaling starts the servers before the rise, so there is no lag at all. A faster start-up shortens the lag for rises nobody predicted. Many teams also keep a few servers started but idle, ready to join.",
          },
          {
            text: "Checking every second instead of every 10, so that the group notices the rise at once.",
            correct: false,
            explanation:
              "That saves a few seconds of a lag that is mostly the start-up, and makes the group react to every short burst.",
          },
          {
            text: "Raising the most servers, so that the group has enough room to grow into in the morning.",
            correct: false,
            explanation: "The most is only a cap. Here the group never reached it; it was late, not limited.",
          },
        ],
      },
    },
  ],
});
