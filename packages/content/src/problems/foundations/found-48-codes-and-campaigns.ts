import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, edge, server } from "../parts";

/**
 * Text messages for two kinds of senders: logins -> accounts and campaign -> marketing, both into the queue
 * `messages`, from which `sender` hands them to the provider. With `codeCores`, codes have a queue and a sender
 * of their own.
 */
const texting = ({ senderCores = 50, codeCores }: { senderCores?: number; codeCores?: number } = {}) => {
  const work = { kind: "lognormal" as const, medianMs: 2, p99Ms: 8 };
  return design(
    [
      { ...clients(20), id: "logins", writeShare: 1 },
      { ...clients(2000), id: "campaign", writeShare: 1 },
      server("accounts", 2),
      server("marketing", 8),
      { id: "messages", type: "queue" as const, maxDepth: 100_000 },
      { id: "sender", type: "worker" as const, cores: senderCores, serviceTime: work },
      ...(codeCores
        ? [
            { id: "codes", type: "queue" as const, maxDepth: 100_000 },
            { id: "code-sender", type: "worker" as const, cores: codeCores, serviceTime: work },
          ]
        : []),
      {
        id: "texts",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 100, p99Ms: 200 },
        rateLimitPerSecond: 500,
      },
    ],
    [
      edge("logins", "accounts"),
      edge("campaign", "marketing"),
      edge("marketing", "messages"),
      edge("messages", "sender"),
      edge("sender", "texts"),
      ...(codeCores
        ? [edge("accounts", "codes"), edge("codes", "code-sender"), edge("code-sender", "texts")]
        : [edge("accounts", "messages")]),
    ],
  );
};

/** A minute and a half in which marketing hands over 2,000 messages a second for this many seconds. */
const campaignOf = (name: string, seconds: number) => ({
  name,
  durationSeconds: 90,
  warmupSeconds: 5,
  events: [
    { clients: "campaign", atSeconds: 0, requestsPerSecond: 0 },
    { clients: "campaign", atSeconds: 10, requestsPerSecond: 2000 },
    { clients: "campaign", atSeconds: 10 + seconds, requestsPerSecond: 0 },
  ],
});

export const CODES_AND_CAMPAIGNS = ProblemSchema.parse({
  id: "found-48-codes-and-campaigns",
  version: 1,
  title: "The code that came too late",
  track: "foundations",
  difficulty: 5,
  concepts: ["queues", "background-work", "bulkheads", "rate-limits", "priorities"],
  lessons: ["lesson-52-notifications", "lesson-45-bulkheads", "lesson-10-background-work"],
  unlockedComponents: ["queue", "worker"],
  story: `"Design a notification system" is a classic interview question, and this is the part most answers forget.

Your company sends text messages. People who sign in get a code, about 20 a second. Now and then marketing sends a campaign: 12,000 messages, handed over within six seconds. All go through one queue to one sender, and on to a provider that accepts 500 messages a second and refuses the rest.

During a campaign, people wait 20 seconds for their code, and give up.

Send every code within 3 seconds of its request. A campaign may take up to a minute. Fewer than 1% of the messages may fail. The check plays a campaign of 12,000 and one of 14,000.

The two servers, the first queue and the provider stay as they are.`,
  startingDesign: texting(),
  locks: ["logins", "campaign", "accounts", "marketing", "messages", "texts"].map((node) => ({ node })),
  visibleScenario: campaignOf("A campaign", 6),
  hiddenScenarios: [campaignOf("A larger campaign", 7)],
  targets: [
    { metric: "jobWaitMs", max: 60_000 },
    { metric: "jobWaitMs", max: 3000, clients: "logins" },
    { metric: "jobErrorRate", max: 0.01 },
    { metric: "errorRate", max: 0.01 },
  ],
  hints: [
    "Press play and look at the queue. A new code goes to its end. How many messages are in front of it?",
    "A sender with more cores empties the queue sooner. What does the provider do with more than 500 a second?",
    "A code does not have to stand in the same line as a campaign. What would it need to have a line of its own?",
  ],
  referenceSolutions: [
    texting({ senderCores: 50, codeCores: 5 }),
    texting({ senderCores: 40, codeCores: 5 }),
    texting({ senderCores: 25, codeCores: 25 }),
  ],
  debrief: `The provider's limit makes the campaign take more than 20 seconds, whatever you build. The question was only who waits. In a shared queue everyone does. With a queue of their own, the codes pass by.

A second queue alone is not enough. It also needs a sender of its own: one that serves both would be busy with the campaign when a code arrives. That is a [[bulkhead]], which keeps one kind of work from using up what another needs. And the two senders share the provider's limit, so the large one has to leave room. If it used all 500 a second, codes would be refused.

Real systems often have three or four such lines: codes and alarms, messages from people, receipts, and advertising. Some use another provider for codes, or one queue whose readers take the urgent messages first. In an interview, ask early which messages are urgent. The answer shapes the whole design.`,
  guide: [
    {
      title: "At the end of the line",
      body: `In a live run the campaign never ends, so the queue only grows. A code that arrives now is sent after everything in front of it.`,
      task: {
        instruction: "Press play and watch the queue for fifteen seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 15 },
            { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 5000 },
          ],
        },
        feedback: `The oldest message has waited for many seconds, and each new one will wait longer. The codes stand in the same line.`,
      },
    },
    {
      title: "Send faster?",
      body: `The sender has 50 cores. Each message holds one for about a tenth of a second, so it sends a little under 500 a second.`,
      question: {
        prompt: "What would 100 cores do?",
        options: [
          {
            text: "The provider would refuse about half, and those messages would be lost.",
            correct: true,
            explanation:
              "It accepts 500 a second, however many are offered. The queue would be empty sooner, because many of its messages failed.",
          },
          {
            text: "The campaign would go out in half the time, and codes would wait half as long.",
            correct: false,
            explanation: "It would, if the provider accepted 1,000 a second. Its limit is 500.",
          },
          {
            text: "Nothing at all, since a queue hands out only one message at a time.",
            correct: false,
            explanation: "It hands one to every free core. The limit is further on, at the provider.",
          },
        ],
      },
    },
    {
      title: "A line of their own",
      body: `The campaign can wait and the codes cannot, so they should not share a queue, or a sender.`,
      task: {
        instruction:
          "Remove the connection from **accounts** to **messages**. Add a queue and a worker with 5 cores. Connect accounts to the new queue, the queue to the new worker, and the worker to **texts**. Let it run for ten seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "queue", min: 2 },
            { kind: "node", type: "worker", min: 2 },
            { kind: "connection", from: "server", to: "queue", nodes: ["accounts"] },
            { kind: "connectionBetween", from: "accounts", to: "messages", exists: false },
            { kind: "connection", from: "queue", to: "worker", every: true },
            { kind: "connection", from: "worker", to: "external_service", every: true },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "jobErrorRate", below: 0.01 },
          ],
        },
        feedback: `The new queue stays empty: every code goes out at once, while the campaign waits in the other one. Press **Check solution**.`,
        example: texting({ senderCores: 50, codeCores: 5 }),
      },
    },
  ],
});
