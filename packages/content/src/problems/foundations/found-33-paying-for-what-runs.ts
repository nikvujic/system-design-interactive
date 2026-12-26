import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, loadBalancer, server, steady } from "../parts";

/** About 20 ms of work a request, as the internal tool's handlers take. */
const toolWork = { kind: "lognormal" as const, medianMs: 20, p99Ms: 80 };

/** An internal tool's users sending to two 4-core servers behind a load balancer. */
const toolOnServers = (rate: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      loadBalancer(),
      { ...server("tool-1", 4), serviceTime: toolWork },
      { ...server("tool-2", 4), serviceTime: toolWork },
    ],
    [edge("users", "lb"), edge("lb", "tool-1"), edge("lb", "tool-2")],
  );

/** The tool as one serverless function. */
const toolAsFunction = (rate: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      { id: "tool", type: "function" as const, serviceTime: toolWork },
    ],
    [edge("users", "tool")],
  );

/** The tool on a server group of `cores`-core servers, from `minServers` to `maxServers`. */
const toolOnGroup = (rate: number, cores: number, minServers: number, maxServers: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      {
        id: "tool",
        type: "server_group" as const,
        cores,
        queueCapacity: 100,
        serviceTime: toolWork,
        minServers,
        maxServers,
        targetUtilization: 0.7,
        bootSeconds: 90,
      },
    ],
    [edge("users", "tool")],
  );

export const PAYING_FOR_WHAT_RUNS = ProblemSchema.parse({
  id: "found-33-paying-for-what-runs",
  version: 1,
  title: "Paying for what runs",
  track: "foundations",
  difficulty: 4,
  concepts: ["serverless", "cost", "autoscaling"],
  lessons: ["lesson-73-serverless", "lesson-71-autoscaling"],
  unlockedComponents: ["load_balancer", "server", "server_group", "function"],
  story: `Your team's internal tool gets about 20 requests a second during the day, and each takes about 20 ms of work. It runs on two servers behind a load balancer, so that one can fail, for $260 a month, and they sit almost idle.

Keep the p99 under 150 ms and errors under 1%, for less than $100 a month. The check also plays a busy afternoon of 50 requests a second.`,
  startingDesign: toolOnServers(20),
  locks: [{ node: "users" }],
  visibleScenario: steady("A usual day", 20),
  hiddenScenarios: [steady("A busy afternoon", 50)],
  targets: [
    { metric: "latencyP99Ms", max: 150 },
    { metric: "errorRate", max: 0.01 },
    { metric: "monthlyCost", max: 100 },
  ],
  hints: [
    "Press play and select a server. How busy is it, for $120 a month?",
    "One server alone would cost $120, still over the budget. What is billed only for the work it does?",
  ],
  referenceSolutions: [toolAsFunction(20)],
  phases: [
    {
      title: "Everyone uses it",
      story: `The tool spread across the company and then to customers: 2,000 requests a second, all day. The function still keeps up, but its bill has grown with every request.

Keep the p99 under 150 ms and errors under 1%, now for less than $2,500 a month. The check also runs with 10% more traffic.`,
      traffic: { users: 2000 },
      visibleScenario: steady("Today's traffic", 2000),
      hiddenScenarios: [steady("10% more traffic", 2200)],
      targets: [
        { metric: "latencyP99Ms", max: 150 },
        { metric: "errorRate", max: 0.01 },
        { metric: "monthlyCost", max: 2500 },
      ],
      hints: [
        "Press play and look at the cost. What does a function's bill grow with?",
        "2,000 requests a second at about 24 ms each keep about 48 cores busy. What would servers with room for that cost?",
        "A server group follows the load; give it enough servers from the start that it never has to catch up.",
      ],
      referenceSolutions: [toolOnGroup(2000, 8, 8, 14), toolOnGroup(2000, 4, 18, 30)],
      guide: [
        {
          title: "A bill that follows traffic",
          body: `A function is billed per request and per second of work, so a hundred times the traffic costs about a hundred times as much.`,
          task: {
            instruction: "Press play and look at the cost.",
            done: { kind: "runFor", seconds: 10 },
            feedback: `About $3,300 a month, over the budget. Busy all day, the function pays its higher price per second of work every second.`,
          },
        },
        {
          title: "Servers again",
          body: `A server group of 8-core servers, at least 8 of them, follows the load from there.`,
          task: {
            instruction:
              'Delete the function. Add a server group, connect the users to it, and set "Cores per server" to 8, "Fewest servers" to 8, "Most servers" to 14 and "Target busy share" to 0.7. Then press **Check solution**.',
            done: {
              kind: "all",
              conditions: [
                { kind: "connection", from: "clients", to: "server_group" },
                { kind: "setting", type: "server_group", field: "cores", atLeast: 8 },
                { kind: "setting", type: "server_group", field: "minServers", atLeast: 8 },
                { kind: "runs" },
              ],
            },
            feedback: `Eight servers of 8 cores carry the traffic at about 75% busy, for about $2,100 a month. At this traffic, machines kept busy cost less than paying per request. Press **Check solution**.`,
            example: toolOnGroup(2000, 8, 8, 14),
          },
        },
      ],
    },
  ],
  debrief: `Paying per request is cheapest when there is little work: an internal tool that two idle servers kept running for $260 a month costs about $35 as a [[serverless|serverless function]]. It also needs no servers sized for a crash, since the provider starts instances as needed.

The same price works against you when the work grows. A function's price per second of work is higher than a busy server's, so at 2,000 requests a second all day it costs over $3,300 a month, and servers that are kept busy cost about $2,100. The crossover depends on how busy the servers would be: traffic that is high and steady favors machines, traffic that is low or spiky favors functions.

Teams often keep both: functions for the quiet or bursty parts of a system, and servers for the steady, heavy ones.`,
  guide: [
    {
      title: "Two idle servers",
      body: `Each server has 4 cores, and 20 requests a second at about 24 ms each keep about half a core busy.`,
      task: {
        instruction: "Press play and select one of the servers. Look at how busy it is, and at the cost.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `Each server is a few percent busy, and the design costs $260 a month. Most of that pays for cores that wait.`,
      },
    },
    {
      title: "Billed for the work",
      body: `A serverless function is billed per request and per second of run time, and starts instances when requests come.`,
      task: {
        instruction:
          "Delete the load balancer and both servers. Add a function, connect the users to it, and run for a while.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "function" },
            { kind: "runs" },
            { kind: "runFor", seconds: 10 },
          ],
        },
        feedback: `About $35 a month, with the p99 under 100 ms once its instances are warm. Press **Check solution**.`,
        example: toolAsFunction(20),
      },
    },
  ],
});
