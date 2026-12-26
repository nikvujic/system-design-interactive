import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/** Clients that retry each failed request this many times, 100 ms apart, sending straight to one server. */
const retrying = (rate: number, cores: number, retries: number) =>
  design([{ ...clients(rate), retries }, server("api", cores)], [edge("users", "api")]);

export const RETRIES = LessonSchema.parse({
  id: "lesson-14-retries",
  title: "Retries without a storm",
  level: 7,
  summary:
    "How retrying failed requests can keep a service down, and how backoff, jitter and budgets prevent it.",
  concepts: ["retries", "exponential-backoff", "jitter", "retry-budgets", "idempotency"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Retry right away?",
      body: `Requests fail now and then, and trying again is often the right answer: a [[retry]] gets past a brief glitch. The diagram replays a worse moment: a service goes down for 2 seconds and 1,000 requests fail at once. Each client retries up to 8 times. After the outage the service can take 120 attempts per 100 milliseconds.

Start with the simplest policy: retry after 100 ms.`,
      widget: "retries",
      question: {
        prompt: "With a retry every 100 ms, what happens to the 1,000 requests?",
        options: [
          {
            text: "All of them give up before the service is back, after 8 attempts each.",
            correct: true,
            explanation:
              "Eight attempts 100 ms apart are used up within a second, while the outage lasts two. The retries achieved nothing except 8,000 attempts against a service that was down.",
          },
          {
            text: "They all get through as soon as the service is back, a little later.",
            correct: false,
            explanation: "By the time it is back, every client has used its 8 attempts.",
          },
          {
            text: "Half of them get through, since the service recovers halfway.",
            correct: false,
            explanation: "No attempt lands after the outage: they are all within its first second.",
          },
        ],
      },
    },
    {
      title: "Back off",
      body: `[[exponentialBackoff|Exponential backoff]] doubles the wait after each failure: 100 ms, 200 ms, 400 ms and so on. The waits now add up to longer than the outage. Choose it in the diagram.`,
      widget: "retries",
      question: {
        prompt: "With backoff, clients outlast the outage, but most still fail. Why?",
        options: [
          {
            text: "They failed at the same moment and wait the same times, so they return together.",
            correct: true,
            explanation:
              "All 1,000 come back in the same 100 ms, over 8 times the capacity. Most fail again, back off again, and return together again: a [[thunderingHerd|thundering herd]].",
          },
          {
            text: "The waits grow too long, so most of the clients give up before the service is back.",
            correct: false,
            explanation:
              "Look at the chart: the attempts arrive in tall spikes after the outage, not too late. They fail because they all arrive at once.",
          },
          {
            text: "The service is still down when they return, since the retries keep it from recovering.",
            correct: false,
            explanation:
              "It is back after 2 seconds. The spikes after that are the clients arriving together.",
          },
        ],
      },
    },
    {
      title: "Add jitter",
      body: `[[jitter|Jitter]] makes each client wait a random time up to the backoff delay instead of exactly that delay. Choose it.`,
      widget: "retries",
      question: {
        prompt: "What does jitter change?",
        options: [
          {
            text: "Retries spread over time, so they arrive at a rate that the service can serve.",
            correct: true,
            explanation:
              "The same clients and the same outage, but the random waits turn spikes into a trickle under the capacity line. Almost every request succeeds.",
          },
          {
            text: "Clients retry fewer times, so the service has less to do once it is back up.",
            correct: false,
            explanation: "The number of allowed attempts is the same; only when they happen changes.",
          },
          {
            text: "The outage ends sooner, since fewer requests reach the service while it is down.",
            correct: false,
            explanation:
              "The service is down for the same 2 seconds; jitter only changes how clients come back.",
          },
        ],
      },
    },
    {
      title: "A retry budget",
      body: `Retries multiply load: in the diagram, the service saw up to 8 attempts per request. When a service is overloaded rather than down, that extra load can keep it overloaded. A [[retryBudget|retry budget]] caps it: retries may be at most 20% of requests, and beyond that, failures are returned at once. Turn it on.`,
      widget: "retries",
      question: {
        prompt:
          "With the budget, no request gets through this 2-second outage. Why would a team want it anyway?",
        options: [
          {
            text: "It caps the extra load at 1.2 times the requests, so retries can never multiply it.",
            correct: true,
            explanation:
              "During a long, total outage no retry policy helps. The budget keeps retries from turning an overload into a collapse, and clients get a fast error instead of waiting through attempts that cannot succeed.",
          },
          {
            text: "It makes more requests succeed in the end, though it cannot show it in this outage.",
            correct: false,
            explanation:
              "Here it makes fewer succeed. Its value is limiting the harm retries can do, not rescuing more requests.",
          },
          {
            text: "It removes the need for backoff, since there are too few retries left to spread out.",
            correct: false,
            explanation:
              "They work together: backoff and jitter spread the retries out, and the budget caps how many there are.",
          },
        ],
      },
    },
    {
      title: "Is it safe to retry?",
      body: `A request can fail after doing its work: the server charged the card, then the answer was lost on the way back. The client only sees a timeout. Retrying is safe only for [[idempotency|idempotent]] operations, where doing it twice changes nothing, such as setting a profile name.`,
      design: drawing(`
          app phone 0,0 Phone
          service pay 1.34,0 Payments
          data card 2.49,0 Card: $20 taken
          phone > pay : 1 charge $20
          pay > card : 2 works
          note 1.28,0.8 3 The answer is lost on the way back.
          note 0,0.8 4 No answer for 10 seconds. Try again?
        `),
      question: {
        prompt: 'A client times out on "charge $20" and retries. What can go wrong, and how is it prevented?',
        options: [
          {
            text: "A double charge. The client sends an idempotency key, and the server remembers it.",
            correct: true,
            explanation:
              "A timeout does not mean the charge failed. With a unique key per payment, the server recognizes the retry and does not charge again.",
          },
          {
            text: "Nothing. A timeout means that the first attempt failed, so the retry is harmless.",
            correct: false,
            explanation:
              "A timeout only says the answer did not arrive. The charge may well have gone through.",
          },
          {
            text: "A slow answer. The client should retry at once, without any backoff in between.",
            correct: false,
            explanation:
              "Backoff is still right; the danger is doing the charge twice, which only an idempotency key prevents.",
          },
        ],
      },
    },
    {
      title: "Retries in the simulation",
      body: `The simulation's users can retry too. Here 3,000 requests a second reach a server that can answer about 1,700, so about 44% fail. Select the users: their **Retries**, **Retry delay** and **Backoff** settings decide what the app does after a failure.`,
      design: retrying(3000, 4, 0),
      task: {
        instruction: "Press play, then set the users' Retries to 3.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "retries", atLeast: 3 },
            { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", above: 1000 },
          ],
        },
        feedback: `Almost 6,000 retries a second, and the error rate is still 44%. The server was already full: it answers the same 1,700 a second and now turns away over 7,000 tries a second instead of 1,300. The only change users notice is that failures take longer, and the p99 rises from about 70 ms to over 350 ms.`,
        example: retrying(3000, 4, 3),
      },
    },
    {
      title: "Retries cannot add capacity",
      body: `Retries help when failures are brief and the server has room soon after, as after the 2-second outage earlier. Under steady overload there is no later moment with room to spare.`,
      question: {
        prompt: "Traffic stays above what the server can answer. What actually reduces the failures?",
        options: [
          {
            text: "More capacity, or turning some work away on purpose, so that the rest succeeds.",
            correct: true,
            explanation:
              "Only capacity raises the number of requests answered. A [[retryBudget|retry budget]] at least stops retries from multiplying the load on a server that is already full.",
          },
          {
            text: "Exponential backoff with jitter, so that the retries spread out and get through.",
            correct: false,
            explanation:
              "Backoff spreads retries out in time, which helps after a brief failure. With overload that never ends, the retries still arrive while the server is full.",
          },
          {
            text: "More retries, so that each request has more chances to find the server free.",
            correct: false,
            explanation: "Each extra retry is another try the full server must turn away.",
          },
        ],
      },
    },
  ],
});
