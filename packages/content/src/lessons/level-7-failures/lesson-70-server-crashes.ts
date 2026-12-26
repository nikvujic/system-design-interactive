import { LessonSchema } from "@sdi/schema";
import { server } from "../../problems/parts";
import { balanced } from "../designs";

/** 1,200 requests a second to two servers of 4 cores, either of which could carry them alone. */
const crashPair = (
  algorithm: "round_robin" | "least_connections" = "round_robin",
  healthCheckIntervalMs = 0,
  ejectAfterErrors = 0,
) => {
  const pair = balanced(1200, [server("api-1", 4), server("api-2", 4)], algorithm);
  return {
    ...pair,
    nodes: pair.nodes.map((node) =>
      (node as { type: string }).type === "load_balancer"
        ? { ...node, healthCheckIntervalMs, ejectAfterErrors }
        : node,
    ),
  };
};

/** The crash pair with health checks every second, api-1 in zone a and api-2 in `api2Zone`. */
const zonedPair = (api2Zone: "a" | "b") => {
  const pair = crashPair("round_robin", 1000);
  return {
    ...pair,
    nodes: pair.nodes.map((node) => {
      const id = (node as { id: string }).id;
      if (id === "api-1") return { ...node, zone: "a" };
      if (id === "api-2") return { ...node, zone: api2Zone };
      return node;
    }),
  };
};

export const SERVER_CRASHES = LessonSchema.parse({
  id: "lesson-70-server-crashes",
  title: "When a server crashes",
  level: 7,
  summary:
    "Why two servers are not safe until the load balancer notices a crash, how health checks find one, how outlier detection catches a server that is slow, and why the servers left need room for the load.",
  concepts: ["redundancy", "health-checks", "load-balancing"],
  unlockedComponents: [],
  startingDesign: crashPair(),
  steps: [
    {
      title: "One crash, half the errors",
      body: `Servers crash: a bad release, a full disk, a machine that fails. Two servers behind a load balancer are meant to make that harmless. Here, 1,200 requests a second go to two servers that could each carry them alone.`,
      task: {
        instruction:
          "Press play and let it run for a few seconds. Then select api-1 and, in the Inspect tab, press Crash it.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", type: "server" },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `Half of all requests fail, though api-2 is only about a third busy. The load balancer does not know api-1 is gone, so it keeps sending it every other request, and api-1 refuses them all.`,
      },
    },
    {
      title: "Worse with least connections",
      body: `Least connections sends each request to the server with the fewest requests in progress. That sounds like it should steer traffic away from a server in trouble.`,
      task: {
        instruction:
          "Select the load balancer and set its algorithm to least connections. Crash api-1 again if it is not down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
            { kind: "outage", type: "server" },
            { kind: "metric", metric: "errorRate", above: 0.6 },
          ],
        },
        feedback: `Now three in four requests fail. A crashed server refuses each request at once, so it never has any in progress, and it always looks like the least busy server. A server that fails fast looks just like a fast server.`,
        example: crashPair("least_connections"),
      },
    },
    {
      title: "Health checks",
      body: `A [[healthCheck|health check]] is a small request the load balancer sends to each server at a fixed interval. A server that fails a set number of checks in a row gets no more traffic until it passes one again. Here that number is 2.`,
      task: {
        instruction:
          'Select the load balancer and set "Health check every" to 1,000 ms. Crash api-1 again if it is not down.',
        done: {
          kind: "all",
          conditions: [
            {
              kind: "setting",
              type: "load_balancer",
              field: "healthCheckIntervalMs",
              atLeast: 100,
              atMost: 2000,
            },
            { kind: "outage", type: "server" },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Within two seconds of a crash, api-1 fails two checks and the load balancer shows it out of rotation. Everything goes to api-2, which is now about 70% busy, and nothing fails. Bring api-1 back: one passed check, and it gets traffic again.`,
        example: crashPair("round_robin", 1000),
      },
    },
    {
      title: "How quickly?",
      body: `Until a crash is found, the crashed server still gets its share. With checks every 5 seconds, a common default, and two failures needed, that can last ten seconds.`,
      question: {
        prompt: "Why not check every 100 ms and take a server out after a single failed check?",
        options: [
          {
            text: "One slow or lost check would take a healthy server out and load the others more.",
            correct: true,
            explanation:
              "A busy server sometimes answers a check late, and a network sometimes drops one. Needing a few failures in a row tells a crash from bad luck. Frequent checks from many load balancers to many servers also add up to real traffic.",
          },
          {
            text: "Health checks cannot run more often than once a second on most load balancers.",
            correct: false,
            explanation:
              "They can; the interval is a setting. The question is what a faster, stricter check costs.",
          },
          {
            text: "It would find crashes more slowly, since each of the checks would take up time.",
            correct: false,
            explanation:
              "It would find them sooner. The cost is in false alarms: healthy servers taken out for one late answer.",
          },
        ],
      },
    },
    {
      title: "Room to spare",
      body: `With both servers up, each was about 35% busy; alone, api-2 was about 70% busy. Health checks only help if the servers that are left can carry the load. Having enough servers that any one of them can fail is [[redundancy]], often called N+1.`,
      question: {
        prompt:
          "What would a crash do at 2,000 requests a second, with the same two servers and health checks?",
        options: [
          {
            text: "The server left would need about 120% of what it can do. A third server fixes it.",
            correct: true,
            explanation:
              "Each server finishes about 1,650 requests a second. Two at 60% become one at 120%. Three servers at 40% each become two at 60%, which leaves room. The spare costs money every month, for the night it is needed.",
          },
          {
            text: "Nothing: health checks take the crashed server out, and users notice none of it.",
            correct: false,
            explanation:
              "They stop sending to the crashed server. Its share then lands on the other one, which has to have room for it.",
          },
          {
            text: "The same as without health checks: half of the requests fail until api-1 returns.",
            correct: false,
            explanation:
              "Fewer fail than that, since the remaining server finishes about 1,650 of the 2,000 a second. But it is overloaded, its queue fills and the latency climbs.",
          },
        ],
      },
    },
    {
      title: "Slow, not dead",
      body: `Servers also fail by getting slow: a failing disk, a busy neighbor on the same machine, a long pause. The load balancer here checks every second, and the servers share the traffic in turn again.`,
      design: crashPair("round_robin", 1000),
      task: {
        instruction: "Press play. Select api-1 and, in the Inspect tab, press Slow it down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "api-1", slow: true },
            { kind: "metric", metric: "errorRate", above: 0.2 },
          ],
        },
        feedback: `api-1 still answers, so it passes every health check and stays in rotation. But each request now takes ten times as long, so it can finish only a fraction of its half: its queue fills and it turns the rest away. About a third of all requests fail, and the slowest that get through take most of a second.`,
      },
    },
    {
      title: "Let the counting notice",
      body: `Least connections sends each request to the server with the fewest requests in progress.`,
      task: {
        instruction:
          "Select the load balancer and set its algorithm to least connections. Slow api-1 again if it is back to normal.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
            { kind: "outage", node: "api-1", slow: true },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `No errors. api-1's requests stay open ten times longer, so it always has more in progress, and least connections sends it only what it can finish, about 150 a second; api-2 takes the rest. The counting that made a crashed server look free makes a slow one look busy. Real load balancers add [[outlierDetection|outlier detection]] for this: taking out servers whose answers are slow or failing, not only the ones that stop answering.`,
        example: crashPair("least_connections", 1000),
      },
    },
    {
      title: "Out for its errors",
      body: `[[outlierDetection|Outlier detection]] is the other answer. The load balancer watches the answers to the requests it sends anyway, and a server that answers several in a row with an error is taken out of rotation for a while. No extra check requests are needed, and it catches servers that are up but failing.`,
      task: {
        instruction:
          'Select the load balancer, set its algorithm back to round robin and set "Out after errors in a row" to 5. Slow api-1 again if it is back to normal.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "load_balancer", field: "algorithm", equals: "round_robin" },
            { kind: "setting", type: "load_balancer", field: "ejectAfterErrors", atLeast: 1, atMost: 10 },
            { kind: "outage", node: "api-1", slow: true },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Within a moment of its queue filling, api-1 turns away five requests in a row and goes out of rotation for 10 seconds. Then it gets its turn again, fills up and goes out again. About one request in 1,500 fails, and p99 is around 17 ms, lower than least connections managed, because the slow server gets almost nothing. The count has to be "in a row": api-1 still finishes some requests between its errors, and with 20 needed, its successes keep resetting the count, so it stays in and a third of its requests fail.`,
        example: crashPair("round_robin", 1000, 5),
      },
    },
    {
      title: "Never all of them",
      body: `The load balancer here never takes out more than half of its servers for errors, whatever they answer.`,
      question: {
        prompt: "Why stop at half, when the other servers are failing too?",
        options: [
          {
            text: "The fault is then usually further down, and nothing would be left to serve once it is fixed.",
            correct: true,
            explanation:
              "Outlier detection assumes one bad server among good ones. If they all fail together, the servers are not the problem. Real load balancers have the same kind of limit, often a percentage of the hosts.",
          },
          {
            text: "Taking out more than half would save too little money to be worth the extra failed requests.",
            correct: false,
            explanation:
              "It would save nothing at all: a server out of rotation still runs and still costs the same.",
          },
          {
            text: "Half of the servers are enough to carry all of the traffic, so the others can be spared.",
            correct: false,
            explanation:
              "Not always: that depends on how much room the servers have. The limit is about faults further down, not capacity.",
          },
        ],
      },
    },
    {
      title: "A whole zone fails",
      body: `A cloud region is made of [[availabilityZone|availability zones]]: separate data centers a millisecond or two apart, each with its own power and network. Here both servers run in zone a.`,
      design: zonedPair("a"),
      task: {
        instruction: "Press play. Select api-1 and, in the Inspect tab, press Take zone a down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "api-1" },
            { kind: "outage", node: "api-2" },
            { kind: "metric", metric: "errorRate", above: 0.9 },
          ],
        },
        feedback: `Both servers crash together. The health checks take them out, and the load balancer has nothing left to send to. Two servers protect against one machine failing, not against the data center they share.`,
      },
    },
    {
      title: "Spread over zones",
      body: `The same two servers, back up, both in zone a again.`,
      design: zonedPair("a"),
      task: {
        instruction:
          'Press play. Select api-2 and set its "Zone" to Zone b. Then select api-1 and press Take zone a down.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "zone", equals: "b" },
            { kind: "outage", node: "api-1" },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Zone a takes only api-1 with it. Within two seconds the health checks take it out, and api-2 in zone b carries everything at about 70% busy. Spreading copies over zones is how a region survives a data center failing; its servers still need room for the load, as before.`,
        example: zonedPair("b"),
      },
    },
    {
      title: "Zones or regions?",
      body: `Regions protect against a whole region failing, as a later lesson shows. Zones protect against one data center failing.`,
      question: {
        prompt: "Why do most systems spread over zones first, and over regions only when they must?",
        options: [
          {
            text: "Zones are a millisecond or two apart, so servers in all of them can share one database.",
            correct: true,
            explanation:
              "Across zones, a synchronous copy adds a couple of milliseconds to each write; across an ocean it adds about 90. That is why the usual setup is a database copied synchronously within a region, across zones, and asynchronously to other regions.",
          },
          {
            text: "Regions are more likely to fail than zones, so spreading over them brings less safety.",
            correct: false,
            explanation:
              "A whole region failing is rarer than one data center failing. Regions cost more because of distance, not because they fail more.",
          },
          {
            text: "A zone outage cannot affect a database, so only the servers have to be spread out.",
            correct: false,
            explanation:
              "It can take down any machine in that zone, the database included. That is why databases also keep a copy in another zone.",
          },
        ],
      },
    },
  ],
});
