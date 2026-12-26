import { LessonSchema } from "@sdi/schema";
import { clients, edge, loadBalancer, server } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/**
 * Clients sending `rate` requests a second through an API gateway with this rate limit (0: none) to
 * a load balancer and two 4-core servers, which can finish about 3,000 a second together.
 */
const gatewayInFront = (rate: number, rateLimitPerSecond: number) =>
  design(
    [
      { ...clients(rate), writeShare: 0 },
      { id: "gateway", type: "api_gateway" as const, rateLimitPerSecond, burst: 200, overheadMs: 1 },
      loadBalancer(),
      server("api-1", 4),
      server("api-2", 4),
    ],
    [edge("users", "gateway"), edge("gateway", "lb"), edge("lb", "api-1"), edge("lb", "api-2")],
  );

export const RATE_LIMITING = LessonSchema.parse({
  id: "lesson-21-rate-limiting",
  title: "Rate limiting with a token bucket",
  level: 7,
  summary: "Protecting a service from clients that send too much, while still allowing normal bursts.",
  concepts: ["rate-limiting", "token-bucket", "distributed-limits"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Too many requests",
      body: `A buggy script, an eager customer or an attacker can send far more requests than a service should take from one client. [[rateLimiting|Rate limiting]] caps each client, and a common way is a [[tokenBucket|token bucket]]: the bucket holds up to a fixed number of tokens and refills at a steady rate. Each request spends one token; when none is left, the request is rejected straight away, usually with HTTP status 429, "too many requests".

The diagram limits one client that normally sends 10 requests a second, with a burst of 40 at 3 seconds and a busy spell of 30 a second from 6 to 8 seconds.`,
      widget: "rateLimit",
      question: {
        prompt:
          "With a bucket of 10 tokens refilled at 10 a second, what happens to the burst of 40 at 3 seconds?",
        options: [
          {
            text: "About 10 pass at once, and the others are rejected.",
            correct: true,
            explanation:
              "The steady traffic uses tokens exactly as fast as they refill, so the bucket is full when the burst arrives. Its 10 tokens let 10 requests through; the others find it empty.",
          },
          {
            text: "All 40 pass, since the average stays near 10 a second.",
            correct: false,
            explanation:
              "The bucket only knows its tokens: at most 10 can be spent at once, whatever the average is.",
          },
          {
            text: "None pass, since the burst as a whole is over the limit.",
            correct: false,
            explanation: "Requests are allowed one by one while tokens last, so the first 10 get through.",
          },
        ],
      },
    },
    {
      title: "Size and rate",
      body: `The two settings do different jobs: the bucket's size is the biggest burst allowed at once, and the refill rate is the most allowed over time. Try a bigger bucket and then a faster refill.`,
      widget: "rateLimit",
      question: {
        prompt:
          "A mobile app syncs by sending about 30 requests at once each minute, and averages well under one request a second. Which limit suits it?",
        options: [
          {
            text: "A bucket of about 30 to 40 tokens, refilled at about 1 a second.",
            correct: true,
            explanation:
              "The bucket lets each sync burst through at once, and by the next minute it has refilled. A client that tried to keep sending 30 a second would be held to about 1.",
          },
          {
            text: "A bucket of 1 token, refilled at about 30 a second.",
            correct: false,
            explanation:
              "Each burst would be cut to one request at a time, while a client sending a steady 30 a second, far more than this app needs, would get through.",
          },
          {
            text: "No limit at all, since the app's average is so low.",
            correct: false,
            explanation:
              "The limit is there for clients that misbehave, such as a bug that loops; well-behaved ones never notice a well-chosen limit.",
          },
        ],
      },
    },
    {
      title: "A flood at the front door",
      body: `Here users send 4,000 requests a second through an [[apiGateway|API gateway]] with no limit, to two servers that can finish about 3,300 a second together.`,
      design: gatewayInFront(4000, 0),
      task: {
        instruction: "Press play and select one of the servers.",
        done: { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.95 },
        feedback: `Both servers are full and their queues stay full: every request waits in line, so half of them take about 60 ms instead of 3, and about one in six is refused anyway because the queues have no room. The servers finish as much as they can, but slowly for everyone.`,
      },
    },
    {
      title: "A limit just under capacity",
      body: `The gateway can refuse what goes over a rate limit before it reaches any server, using a token bucket like the one above.`,
      task: {
        instruction: "Select the gateway and set its rate limit to 3,000 requests a second.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "api_gateway", field: "rateLimitPerSecond", atLeast: 1, atMost: 3100 },
            { kind: "metric", metric: "latencyP99Ms", below: 15 },
          ],
        },
        feedback: `The gateway now refuses about a quarter of the requests at once, and the servers, about 90% busy, keep almost no queue: the requests let through take about 4 ms instead of 60. The system finishes a little less (3,000 a second instead of about 3,400), but every request it takes is fast, and the refused ones can be told when to try again. A limit just below capacity trades a little throughput for predictable latency; set it much lower and you refuse work the servers could have done.`,
        example: gatewayInFront(4000, 3000),
      },
    },
    {
      title: "Many servers, one limit",
      body: `In a real deployment, the API runs on many servers behind a load balancer, and the question is where each user's bucket lives.`,
      question: {
        prompt:
          "An API runs on 10 servers, and each keeps its own bucket allowing a user 100 requests a minute. The load balancer spreads each user's requests over all of them. What limit does a user actually get?",
        options: [
          {
            text: "Up to about 1,000 a minute, since each server allows 100 on its own count.",
            correct: true,
            explanation:
              "Each server only sees a tenth of the user's requests. Keeping the counts in one shared store, or routing each user to the same server, makes the limit apply once. Many systems accept a small error from local counts in exchange for speed.",
          },
          {
            text: "Exactly 100 a minute, since that is the limit set on every one of the servers.",
            correct: false,
            explanation:
              "Each server counts only the requests it sees, so the user's requests are counted ten times over, a tenth at a time.",
          },
          {
            text: "About 10 a minute, since the limit of 100 is divided between the 10 servers.",
            correct: false,
            explanation: "Nothing divides the limit; each server applies its own full 100.",
          },
        ],
      },
    },
    {
      title: "Clients on the other side",
      body: `A rejected request should tell the client when to come back, for example with a Retry-After header, and well-behaved clients back off with jitter instead of retrying at once, as the retries lesson showed. Rate limits usually sit at the edge of a system, in an API gateway or load balancer, so rejected requests cost almost nothing to turn away.`,
    },
    {
      title: "Counting by the minute",
      body: `A token bucket is one way to limit. A simpler one is a **fixed window**: allow 100 requests in each minute of the clock, and start again from 0 when the next minute begins.`,
      design: drawing(`
  user c 0,0.7 One client
  service a 1.3,0 12:00:59 sends 100
  service b 1.3,1.4 12:01:00 sends 100
  service r 2.49,0.7 Limit: 100 a minute
  c > a
  c > b
  a > r
  b > r
`),
      question: {
        prompt: "A client sends 100 requests at 12:00:59 and 100 more at 12:01:00. What happens?",
        options: [
          {
            text: "All 200 pass within two seconds, since they count for two different minutes.",
            correct: true,
            explanation:
              "Around the change of a window, twice the limit can get through. It is easy to build, one number for each client, and often good enough for a daily quota. It is a poor protection for a server that cannot take 200 at once.",
          },
          {
            text: "The first 100 pass, and the others are refused until a minute has gone by.",
            correct: false,
            explanation: "That is what a sliding window does. A fixed one forgets everything at 12:01:00.",
          },
          {
            text: "All of them are refused, since 200 are more than are allowed in a minute.",
            correct: false,
            explanation: "Neither minute has more than 100, and each is counted by itself.",
          },
        ],
      },
    },
    {
      title: "A window that moves",
      body: `A **sliding window** looks at the last 60 seconds, whenever a request comes. Storing the time of every request is exact but takes memory. The usual shortcut keeps two numbers, for this minute and the one before, and counts the earlier one only for the part of it that lies within the last 60 seconds.`,
      design: drawing(`
  data p 0,0 12:00: 80 requests
  data n 0,1 12:01: 30 requests
  service r 1.4,0.5 Now: 12:01:15
  p > r : for 45 seconds
  n > r : all of them
`),
      question: {
        prompt: "The limit is 100. At 12:01:15, how many requests does it count?",
        options: [
          {
            text: "About 90: three quarters of the 80, and the 30",
            correct: true,
            explanation:
              "The last 60 seconds cover 45 seconds of the minute before: 80 × 0.75 = 60, plus 30. It assumes that the 80 were spread evenly, so it is slightly off at times. Two numbers for each client are enough, and there is no jump at the full minute.",
          },
          {
            text: "About 50: a quarter of the 80, and the 30",
            correct: false,
            explanation:
              "15 seconds of the new minute have passed, so 45 seconds of the old one still count.",
          },
          {
            text: "110: all of the 80, and the 30 on top",
            correct: false,
            explanation: "The requests from the first 15 seconds of 12:00 are more than a minute old.",
          },
        ],
      },
    },
    {
      title: "An even pace",
      body: `A **leaky bucket** puts requests in a short queue and lets them out at a steady rate, however they came in. When the queue is full, more are refused.

So there are four common ways: the token bucket, which allows bursts; the leaky bucket, which evens them out; the fixed window, which is the simplest; and the sliding window, which is the fairest over time.`,
      design: drawing(`
  user a 0,0.7 50 at once
  service q 1.2,0.7 Limiter
  service p 2.4,0.7 Partner: 10 a second
  a > q
  q > p : how fast?
`),
      question: {
        prompt: "An app calls a partner that refuses more than 10 calls in any second. Which way fits?",
        options: [
          {
            text: "A leaky bucket: the calls go out one every 100 ms, and bursts wait.",
            correct: true,
            explanation:
              "Here the limit is on what you send, and waiting is better than being refused. The last of 50 calls waits for 5 seconds, so it suits work in the background and not a page that someone is looking at.",
          },
          {
            text: "A token bucket of 50: bursts pass at once, and the average is right.",
            correct: false,
            explanation: "The burst would reach the partner in one go, and 40 of the calls would be refused.",
          },
          {
            text: "A fixed window of 600 a minute, which is 10 a second on average.",
            correct: false,
            explanation: "It would let all 600 through in the first second of the minute.",
          },
        ],
      },
    },
  ],
});
