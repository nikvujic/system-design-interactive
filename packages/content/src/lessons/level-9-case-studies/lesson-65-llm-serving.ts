import { LessonSchema } from "@sdi/schema";
import { clients, edge, loadBalancer, server } from "../../problems/parts";
import { at, design } from "../designs";
import { drawing } from "../drawing";

/**
 * 16 chat messages a second, whose answers take about 5 seconds each, sent to servers with one GPU. A
 * server's 32 cores stand for the 32 answers its GPU writes at once. The third server is always placed;
 * `gpus` says how many of the three the load balancer uses.
 */
const chatAnswers = (gpus: 2 | 3) => {
  const ids = ["gpu-1", "gpu-2", "gpu-3"];
  return design(
    [
      { ...clients(16), writeShare: 0, ...at(0, 1) },
      { ...loadBalancer("least_connections"), ...at(1, 1) },
      ...ids.map((id, i) => ({
        ...server(id, 32),
        // Never full within a lesson: the step is about waiting without errors.
        queueCapacity: 10_000,
        serviceTime: { kind: "lognormal" as const, medianMs: 4500, p99Ms: 12_000 },
        ...at(2, i),
      })),
    ],
    [edge("users", "lb"), ...ids.slice(0, gpus).map((id) => edge("lb", id))],
  );
};

export const LLM_SERVING = LessonSchema.parse({
  id: "lesson-65-llm-serving",
  title: "Case study: serving a language model",
  level: 9,
  summary:
    "Answering chat requests with a large language model: streaming, batching many answers on one GPU, working out how many GPUs, reusing earlier work, and limits counted in tokens.",
  concepts: ["llm-serving", "batching", "streaming", "littles-law", "rate-limiting"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user u 0,0 Someone with a question
      service s 1.2,0 Backend
      service g 2.4,0 Model on a GPU
      u > s : a question
      s > g : the conversation
      note 2.4,0.8 Writes 50 tokens a second. An answer of 300 tokens takes 6 seconds.
      note 0,0.8 Looks at an empty screen.
    `),
  steps: [
    {
      title: "An answer that takes seconds",
      body: `"Design the backend of a chat assistant": people send a message, and a large language model writes the answer. The model reads the whole conversation, then writes the answer one [[token]] at a time, perhaps 50 tokens a second. An answer of 300 tokens takes 6 seconds, on a GPU that costs far more than an ordinary server.`,
      question: {
        prompt: "How can the app feel fast when a full answer takes 6 seconds?",
        options: [
          {
            text: "Send each piece of the answer as soon as it has been written.",
            correct: true,
            explanation:
              "This is streaming, over a connection that stays open. People read more slowly than the model writes, so what they notice is the time to the first token, often under a second. It also lets them stop an answer that is going wrong, which saves the rest of the work.",
          },
          {
            text: "Let many GPUs write one part of the answer each, all at once.",
            correct: false,
            explanation:
              "Each token depends on the ones before it, so the parts cannot be written at the same time.",
          },
          {
            text: "Keep the answers to all questions in a cache, and reuse them.",
            correct: false,
            explanation:
              "Most conversations are different from any before, so a whole answer can rarely be reused. Parts of the work can, as a later step shows.",
          },
        ],
      },
    },
    {
      title: "Many answers on one GPU",
      body: `Writing one answer uses only a small part of a GPU, so it writes many at once, adding one token to each in turn. The simplest way is fixed batches: take some requests, write all their answers, take the next ones.

The diagram has 12 requests waiting. Watch the gaps, then turn on [[continuousBatching|continuous batching]].`,
      widget: "batching",
      question: {
        prompt: "With 4 answers at once, why do fixed batches leave about half of the GPU's places unused?",
        options: [
          {
            text: "Short answers leave their places empty until the longest one is done.",
            correct: true,
            explanation:
              "Nobody knows beforehand how long an answer will be. Handing each free place to the next request finishes all twelve in 13 seconds instead of 24, on the same GPU.",
          },
          {
            text: "The GPU is too slow for 4 answers, so it works on only two at a time.",
            correct: false,
            explanation:
              "It writes at the same speed in both cases; with fixed batches it has less to write.",
          },
          {
            text: "There are not enough requests waiting to fill all four of the places.",
            correct: false,
            explanation: "Requests are waiting the whole time; they are just not let in.",
          },
        ],
      },
    },
    {
      title: "How many GPUs?",
      body: `Suppose 40 messages arrive a second at the busiest time, an answer takes 5 seconds on average, and one GPU writes 32 answers at once.`,
      design: drawing(`
          user u 0,0.7 40 messages a second
          gateway b 1.2,0.7 Load balancer
          service g1 2.4,0 GPU 1: 32 answers
          service g2 2.4,0.7 GPU 2: 32 answers
          service g3 2.4,1.4 How many more?
          u > b
          b > g1 : 5 seconds each
          b > g2 : 5 seconds each
          b > g3
        `),
      question: {
        prompt: "How many GPUs does the service need?",
        options: [
          {
            text: "At least 7, and 8 or 9 in practice.",
            correct: true,
            explanation:
              "By [[littlesLaw|Little's law]], 40 a second times 5 seconds is 200 answers open at once, and 200 / 32 is 6.25. Seven would be about 90% full, so short bursts would wait; eight or nine leave room for them and for a machine that fails.",
          },
          {
            text: "2, since one GPU writes 32 answers and 40 arrive a second.",
            correct: false,
            explanation:
              "That counts one second only. Each answer stays for five, so the arrivals of five seconds are open at once.",
          },
          {
            text: "40, one for each message a second.",
            correct: false,
            explanation: "That ignores batching, and would leave almost every place empty.",
          },
        ],
      },
    },
    {
      title: "The same conversation again",
      body: `The model must read everything said so far before it writes. What it works out while reading can be kept in the GPU's memory, so the next message in a conversation only needs its new part read. That memory holds a limited number of conversations.`,
      design: drawing(`
          user u 0,1 Ana's 9th message
          gateway b 0.75,1 Load balancer
          service g1 1.6,0 GPU server 1
          service g2 1.6,1 GPU server 2
          service g3 1.6,2 GPU server 3
          u > b
          b > g1 : ?
          b > g2 : ?
          b > g3 : ?
          note 2.35,0.8 Answered the 8th. It still has the whole conversation in its memory.
        `),
      question: {
        prompt:
          "Several GPU servers sit behind a load balancer. How should it pick one for the next message of a conversation?",
        options: [
          {
            text: "Prefer the server that gave the last answer, unless it is far busier than others.",
            correct: true,
            explanation:
              "That server probably still holds the earlier work, so the answer starts sooner and costs less. It must stay a preference: if the server is full or gone, any other can read the conversation again from the database and carry on.",
          },
          {
            text: "Take the next server in turn, so that all of them get the same number of messages.",
            correct: false,
            explanation:
              "With eight servers, the next message would usually land on one that has to read the whole conversation again.",
          },
          {
            text: "Always take the server that gave the last answer, and fail if it is down.",
            correct: false,
            explanation:
              "What it holds is only a shortcut. The conversation itself is in the database, so there is no reason to fail.",
          },
        ],
      },
    },
    {
      title: "Fair limits",
      body: `GPUs cannot be added in seconds, so demand above the plan has to be turned down fairly. One person asks for the capital of France; another pastes a whole book and asks for a summary.`,
      design: drawing(`
          user a 0,0 "Capital of France?"
          user b 0,1.4 A book: "Summarize"
          service l 1.39,0.7 Limit for each user
          service g 2.49,0.7 GPUs
          a > l : 10 tokens
          b > l : 150,000 tokens
          l > g
        `),
      question: {
        prompt: "What should each user's limit count?",
        options: [
          {
            text: 'Tokens read and written per minute, with a clear "try again later" beyond it.',
            correct: true,
            explanation:
              "The work grows with the tokens, so that is what [[rateLimiting|rate limiting]] has to count. When the service is full, refusing at once is kinder than a minute of silence, and paying or interactive users can go ahead of background jobs.",
          },
          {
            text: "Requests per minute, the same number for every user, whatever they ask for.",
            correct: false,
            explanation:
              "The book and the short question would count the same, though one is thousands of times more work.",
          },
          {
            text: "Nothing: every request is accepted, and waits in a queue until its turn comes.",
            correct: false,
            explanation:
              "In overload the queue only grows, until people give up before their answers start, and the GPUs write for nobody.",
          },
        ],
      },
    },
    {
      title: "Two GPUs are not enough",
      body: `Here 16 messages arrive a second and an answer takes about 5 seconds, so about 80 are being written at any moment. Each GPU has 32 places, shown as a server with 32 cores. Two GPUs have 64; the third is not in use yet.`,
      design: chatAnswers(2),
      task: {
        instruction:
          "Press play and watch the queues of gpu-1 and gpu-2. At 5× speed it takes a few seconds.",
        done: { kind: "nodeMetric", type: "server", metric: "queueLength", above: 10 },
        feedback: `Nothing fails, and that is the trap: the error rate says 0% while the queues grow by a few messages every second, and every new message waits longer than the one before. People looking at an empty screen feel this long before an alert on errors does. The wait for the first token is the number to watch.`,
      },
    },
    {
      title: "One more",
      body: `Three GPUs have 96 places for about 80 answers.`,
      task: {
        instruction: "Connect lb to gpu-3, then let it run for half a minute.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connectionBetween", from: "lb", to: "gpu-3", exists: true },
            { kind: "runFor", seconds: 30 },
            { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.6 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `The GPUs are mostly 80 to 95% busy and messages hardly ever wait: the answers take as long as the model needs to write them, and no longer. It is not much room, though. If one of the three fails, you are back at the step before, so a real service would plan for one more than the arithmetic asks for.`,
        example: chatAnswers(3),
      },
    },
  ],
});
