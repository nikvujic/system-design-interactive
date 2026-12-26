import { LessonSchema } from "@sdi/schema";
import { clients, edge } from "../../problems/parts";
import { design } from "../designs";

/** Clients sending straight to a serverless function whose work takes about 20 ms, with these settings. */
const functionApi = (rate: number, settings: object = {}) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      {
        id: "api",
        type: "function" as const,
        serviceTime: { kind: "lognormal" as const, medianMs: 20, p99Ms: 80 },
        ...settings,
      },
    ],
    [edge("users", "api")],
  );

export const SERVERLESS = LessonSchema.parse({
  id: "lesson-73-serverless",
  title: "Serverless functions",
  level: 4,
  summary:
    "How a serverless function runs one instance per request and bills by use, what a cold start costs at a sudden rise, what instances kept always warm buy, and where its limit and its price stop it.",
  concepts: ["serverless", "cold-starts", "cost"],
  unlockedComponents: [],
  startingDesign: functionApi(20),
  steps: [
    {
      title: "Paid per request",
      body: `A [[serverless|serverless function]] is code the provider runs for you. There are no servers to size: each request gets an instance of its own, and the bill counts requests and the seconds instances run, not machines. Here a quiet internal tool sends 20 requests a second to a function whose work takes about 20 ms.`,
      task: {
        instruction: "Press play and let it run for ten seconds. Look at the cost.",
        done: { kind: "runFor", seconds: 10 },
        feedback: `About $35 a month. Two of the smallest servers, enough to survive one failing, would cost $240 and sit almost idle all day. For light or uneven traffic, paying by use is hard to beat.`,
      },
    },
    {
      title: "Busy all day",
      body: `The same function at 2,000 requests a second costs about $3,500 a month: $0.20 for every million requests, plus every second an instance runs.`,
      question: {
        prompt: "What would servers cost for the same steady 2,000 requests a second?",
        options: [
          {
            text: "Less: about 17 servers of 4 cores do the same work for some $2,000 a month.",
            correct: true,
            explanation:
              "2,000 requests a second at about 24 ms each keep about 48 cores busy. At 70% busy that is 17 servers of 4 cores at $120. At high, steady traffic, paying per request costs more than machines kept busy.",
          },
          {
            text: "More: servers cost more than functions, since they are paid for around the clock.",
            correct: false,
            explanation:
              "Only when they sit idle. A function's price per second of work is higher than a busy server's.",
          },
          {
            text: "The same: the work is the same, and providers price it alike whoever runs it.",
            correct: false,
            explanation:
              "The work is the same, but it is priced differently: per machine-month or per request and second.",
          },
        ],
      },
    },
    {
      title: "A sudden rise",
      body: `An instance that finishes stays warm for a while and takes the next request at once. A request that finds no idle warm instance starts a new one first: a [[coldStart|cold start]], here 500 ms. This function gets 50 requests a second.`,
      design: functionApi(50),
      task: {
        instruction: "Press play. After a few seconds, drag the traffic up to 1,000 requests a second.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 900 },
            { kind: "nodeMetric", type: "function", metric: "instancesWarm", above: 60 },
          ],
        },
        feedback: `For a moment the p99 jumps past half a second: every request that arrived before enough instances were warm waited for one to start, about 60 of them each second. A second or two later the new instances are warm and the p99 is back under 100 ms, and the card shows far more instances idle and warm than the traffic needs, each started by one waiting request. Servers that scale are slower to react, but a function's users pay the start-up one request at a time.`,
        example: functionApi(1000),
      },
    },
    {
      title: "Kept warm",
      body: `[[provisionedConcurrency|Always-warm instances]] are kept running whether used or not, so a rise starts on them.`,
      design: functionApi(50),
      task: {
        instruction:
          'Select the function and set "Always warm" to 40. Press play, then drag the traffic up to 1,000 requests a second.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "function", field: "alwaysWarm", atLeast: 40 },
            { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 900 },
            { kind: "runFor", seconds: 3 },
            { kind: "metric", metric: "latencyP99Ms", below: 150 },
          ],
        },
        feedback: `No spike: about 24 instances are busy on average at 1,000 requests a second, and 40 warm ones cover the rise. They cost about $11 each a month, $440 in all, at night too. Always-warm instances are a way to pay for being ready, like the spare servers of a group with a low target.`,
        example: functionApi(1000, { alwaysWarm: 40 }),
      },
    },
    {
      title: "The limit",
      body: `Every function has a limit on instances at once, and so does every account. A request that finds them all busy is refused at once: it is [[throttling|throttled]], not queued. Here the limit is 10.`,
      design: functionApi(1000, { maxConcurrency: 10 }),
      task: {
        instruction:
          'Press play. Then select the function and raise "Most at once" until nothing is throttled.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "function", field: "maxConcurrency", atLeast: 40 },
            { kind: "runFor", seconds: 3 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `With 10, six requests in ten were refused. 1,000 requests a second at about 24 ms each keep 24 instances busy on average ([[littlesLaw|Little's law]]), and moments busier than that need more, so 40 is enough. On a real account the limit is shared by every function, so one busy function can throttle another.`,
        example: functionApi(1000, { maxConcurrency: 40 }),
      },
    },
    {
      title: "Many instances, many connections",
      body: `A function that reads from a database usually opens its own connection in each instance.`,
      question: {
        prompt: "Why do functions often overwhelm a database that a few servers used without trouble?",
        options: [
          {
            text: "At a rise, hundreds of new instances each open a connection of their own.",
            correct: true,
            explanation:
              "A database accepts only so many connections, and setting each one up costs it work too. Common fixes are a connection proxy shared by the instances, or a concurrency limit low enough for the database.",
          },
          {
            text: "Functions send larger queries than servers, since they keep nothing in memory.",
            correct: false,
            explanation: "The queries are the same; the number of connections is what changes.",
          },
          {
            text: "Functions run closer to the database, so their queries reach it all at once.",
            correct: false,
            explanation:
              "The distance makes little difference. What overwhelms it is the number of connections, since each instance opens its own.",
          },
        ],
      },
    },
  ],
});
