import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/**
 * A checkout that calls a payment provider for each of 300 requests a second. Most calls take about
 * 150 ms, but a few hang for seconds, and the server can have 100 requests open at once. `timeoutMs`
 * is how long it waits for the provider; 0 waits as long as it takes.
 */
const hangingProvider = (timeoutMs: number) =>
  design(
    [
      { ...clients(300), writeShare: 0 },
      { ...server("checkout", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "payments",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 150, p99Ms: 5000 },
        timeoutMs,
      },
    ],
    [edge("users", "checkout"), edge("checkout", "payments")],
  );

/**
 * A shop whose product pages, 300 a second, ask a recommendations service that has stopped answering.
 * The server gives up after a second and shows the page without them; it can have 100 requests open at
 * once. `breakerFailures` in a row make it stop asking for 5 seconds; 0 for never.
 */
const hangingExtra = (breakerFailures: number) =>
  design(
    [
      { ...clients(300), writeShare: 0 },
      { ...server("shop", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "recommendations",
        type: "external_service" as const,
        responseTime: { kind: "constant" as const, ms: 20_000 },
        timeoutMs: 1000,
        onFailure: "go_without" as const,
        breakerFailures,
        breakerOpenMs: 5000,
      },
    ],
    [edge("users", "shop"), edge("shop", "recommendations")],
  );

/**
 * Users whose app gives up after 200 ms and retries twice, sending 1,700 requests a second to one
 * 4-core server that finishes about 1,690 a second, with room for `queueCapacity` waiting requests.
 */
const timeoutQueue = (queueCapacity: number) =>
  design(
    [
      { ...clients(1700), writeShare: 0, timeoutMs: 200, retries: 2 },
      { ...server("api", 4), queueCapacity },
    ],
    [edge("users", "api")],
  );

export const TIMEOUTS_AND_BREAKERS = LessonSchema.parse({
  id: "lesson-25-timeouts-and-breakers",
  title: "Timeouts and circuit breakers",
  level: 7,
  summary: "Keeping one slow dependency from taking everything down with it.",
  concepts: ["timeouts", "circuit-breakers", "cascading-failures", "graceful-degradation"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user u 0,0 Shoppers
      service c 1,0 Checkout
      external f 2.2,0 Fraud check: hanging
      data db 2.2,1.4 Orders database
      u > c : 100 a second
      c > f : no answer, no error
      c > db : works fine
      note 1,1.2 Each request holds a thread here until it is done. There are 200 threads.
    `),
  steps: [
    {
      title: "Waiting forever",
      body: `Services call other services. A dependency that fails quickly is easy to handle; one that hangs, answering nothing, is far worse. A [[timeout]] limits how long a caller waits.`,
      question: {
        prompt:
          "A checkout service calls a fraud-check service that starts hanging, with no timeout set. What happens to checkout?",
        options: [
          {
            text: "Its waiting requests use up its threads, and it stops answering anything at all.",
            correct: true,
            explanation:
              "Every waiting request holds resources. Once they are all taken, checkout fails as well, and services calling checkout start failing next: a [[cascadingFailure|cascading failure]].",
          },
          {
            text: "Checkout slows down a little while it waits, but it keeps working for everyone.",
            correct: false,
            explanation:
              "Without a timeout, waiting requests never give up, so they accumulate until nothing is left to serve new ones.",
          },
          {
            text: "The fraud check soon recovers, since the waiting requests send it no new calls.",
            correct: false,
            explanation:
              "Nothing about checkout's waiting helps the fraud service; it only drags checkout down with it.",
          },
        ],
      },
    },
    {
      title: "Full, with nothing to do",
      body: `This checkout server calls a payment provider, a service run by another company. Most calls take about 150 ms, but a few hang for seconds. The server can have 100 requests open at once, each holding a thread, and it waits for the provider as long as it takes.`,
      design: hangingProvider(0),
      task: {
        instruction:
          "Press play and watch the checkout server: how busy it is, and how many requests are open.",
        done: { kind: "metric", metric: "errorRate", above: 0.15 },
        feedback: `The server turns checkouts away while its cores are hardly used. Nearly all of its 100 open requests are waiting for the provider, and the ones that hang keep their thread the longest. More cores would not help: the server is not short of processing, but of room to wait.`,
      },
    },
    {
      title: "Give up in time",
      body: `A [[timeout]] on the call gives the thread back after a set wait. The checkouts that were waiting fail, but they make room for others.`,
      task: {
        instruction: 'Select payments and set "Callers give up after" to 1,000 ms.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "external_service", field: "timeoutMs", atLeast: 500, atMost: 2000 },
            { kind: "metric", metric: "errorRate", below: 0.15 },
          ],
        },
        feedback: `Failures drop from about 30% to about 10%. What is left are the calls that took longer than a second; the rest go through, because the hanging ones no longer hold every thread. The value matters: at 500 ms, many calls that would have succeeded are cut off, and failures rise again. A common choice is a little above the slowest normal answer.`,
        example: hangingProvider(1000),
      },
    },
    {
      title: "Answers nobody waits for",
      body: `Here the users' app gives up on a request after 200 ms (a [[timeout]]) and retries it twice. The server is just over capacity, and its queue holds up to 1,000 waiting requests.`,
      design: timeoutQueue(1000),
      task: {
        instruction: "Press play and select the server.",
        done: { kind: "metric", metric: "errorRate", above: 0.5 },
        feedback: `The server is fully busy and finishes about 1,700 requests a second, yet most requests fail. Each waits about half a second in the queue, far past the 200 ms the app waits, so the server spends its time on answers nobody is waiting for any more, and the retries pile on more of them. Only about 200 a second reach a user still waiting.`,
      },
    },
    {
      title: "A queue shorter than the timeout",
      body: `A queue only helps if callers are still there when their turn comes. Here a full queue of 1,000 takes over half a second to work through.`,
      task: {
        instruction: "Select the server and set its queue size to 100.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "queueCapacity", atMost: 100 },
            { kind: "metric", metric: "errorRate", below: 0.05 },
          ],
        },
        feedback: `Now no request waits more than about 60 ms, well inside the timeout. The few that do not fit are refused at once and retried a moment later, and nearly every answer the server produces reaches someone waiting for it: the same busy server, about eight times as many useful answers. Never let work wait longer than the caller will.`,
        example: timeoutQueue(100),
      },
    },
    {
      title: "Stop calling for a while",
      body: `A timeout still waits the full timeout on every call. A [[circuitBreaker|circuit breaker]] goes further: after enough failures it opens, and calls fail immediately without trying the dependency. After a pause it lets a few calls through to test, and closes again if they succeed.

On the diagram, a service is called 10 times a second and hangs for 10 seconds. Compare the calls with and without a breaker, then change how long it stays open.`,
      widget: "breaker",
      question: {
        prompt: "What does an open circuit breaker achieve?",
        options: [
          {
            text: "The caller answers quickly instead of waiting, and the dependency can recover.",
            correct: true,
            explanation:
              "Fast failures keep the caller's resources free, and not sending traffic to a struggling service avoids keeping it overloaded, much as retry budgets do.",
          },
          {
            text: "It repairs the dependency, by restarting it after a number of failed calls.",
            correct: false,
            explanation: "It only stops sending it requests; recovery happens in the dependency itself.",
          },
          {
            text: "It repeats each of the failed calls in the background until it succeeds.",
            correct: false,
            explanation: "That is the opposite: an open breaker sends fewer calls, not more.",
          },
        ],
      },
    },
    {
      title: "Fail softly",
      body: `When a call fails fast, the caller still has to decide what to show. Often a part of the page can simply be left out.`,
      question: {
        prompt: "A product page's recommendations service is down. What should the page do?",
        options: [
          {
            text: "Show the product without recommendations, or with a simple list of best sellers.",
            correct: true,
            explanation:
              "Buying the product is what matters; recommendations are extra. [[gracefulDegradation|Graceful degradation]] keeps the main function working while a part is missing.",
          },
          {
            text: "Show an error page, so that nobody buys without seeing them.",
            correct: false,
            explanation: "That turns a broken extra into a broken store.",
          },
          {
            text: "Wait until the recommendations service answers, then show the page.",
            correct: false,
            explanation: "That is the hanging call again: the whole page waits on its least important part.",
          },
        ],
      },
    },
    {
      title: "Separate compartments",
      body: `Ships are divided into watertight compartments, or [[bulkhead|bulkheads]], so one leak does not sink the ship. Services do the same with their resources.`,
      question: {
        prompt: "Why give calls to each dependency their own limited pool of connections or threads?",
        options: [
          {
            text: "A slow dependency can only use up its own pool, and the others keep working.",
            correct: true,
            explanation:
              "With one shared pool, a single slow dependency can hold every connection. Separate pools are called bulkheads, after the ship compartments.",
          },
          {
            text: "Each call gets faster, since it does not share its connection with others.",
            correct: false,
            explanation: "Calls are no faster; the point is that one dependency's trouble stays contained.",
          },
          {
            text: "Timeouts are no longer needed, since a pool can never hold too many calls.",
            correct: false,
            explanation:
              "Timeouts are still needed so the calls inside each pool give up; bulkheads limit how much a slow dependency can take.",
          },
        ],
      },
    },
    {
      title: "Soft, but still slow",
      body: `This shop fails softly: its product pages go without recommendations when the service does not answer within a second. The recommendations service has now stopped answering altogether. The server can have 100 requests open at once.`,
      design: hangingExtra(0),
      task: {
        instruction: "Press play and watch the shop's server.",
        done: { kind: "metric", metric: "errorRate", above: 0.4 },
        feedback: `More than half the pages fail, though none of them needs the recommendations. Every page still waits a full second to find out that they are not coming. 300 pages a second, each open for a second, need 300 places, and the server has 100 ([[littlesLaw|Little's law]]). Each page goes without the extra, but only after paying for it.`,
      },
    },
    {
      title: "Stop asking",
      body: `After twenty timeouts in a row, the twenty-first call is not worth a second of waiting. A [[circuitBreaker|circuit breaker]] notices and stops calling, so the page goes without the recommendations at once. Every few seconds it lets one call through, to see whether the service is back.`,
      task: {
        instruction: "Select recommendations and set its circuit breaker to 20 failures in a row.",
        done: {
          kind: "all",
          conditions: [
            {
              kind: "setting",
              type: "external_service",
              field: "breakerFailures",
              atLeast: 1,
              atMost: 100,
            },
            { kind: "metric", metric: "errorRate", below: 0.01 },
            { kind: "metric", metric: "latencyP99Ms", below: 100 },
          ],
        },
        feedback: `The pages are whole except for the extra, and as fast as ever. The server now makes one call every few seconds instead of hundreds. All three parts were needed: the timeout to notice, going without to survive, and the breaker to stop paying for it. To see it recover, set the response time to 50 ms: within a few seconds the recommendations are back.`,
        example: hangingExtra(20),
      },
    },
  ],
});
