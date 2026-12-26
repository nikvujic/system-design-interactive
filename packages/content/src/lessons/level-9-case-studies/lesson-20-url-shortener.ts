import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { cache, design } from "../designs";
import { drawing } from "../drawing";

/**
 * A URL shortener's redirect path: 6,000 redirects a second (1% are new links) over a million links
 * whose popularity is skewed, through five servers to a 2-core database, optionally with a cache.
 */
const urlShortener = (cacheItems?: number) => {
  const ids = ["api-1", "api-2", "api-3", "api-4", "api-5"];
  return design(
    [
      { ...clients(6000), dataItems: 1_000_000, popularitySkew: 1.1, writeShare: 0.01 },
      loadBalancer(),
      ...ids.map((id) => server(id, 4)),
      database(2),
      ...(cacheItems ? [cache(cacheItems)] : []),
    ],
    [
      edge("users", "lb"),
      ...ids.flatMap((id) => [edge("lb", id), edge(id, "db"), ...(cacheItems ? [edge(id, "cache")] : [])]),
    ],
  );
};

export const URL_SHORTENER = LessonSchema.parse({
  id: "lesson-20-url-shortener",
  title: "Case study: a URL shortener",
  level: 9,
  summary:
    "A classic interview question worked end to end: requirements, estimates, short codes, caching and analytics.",
  concepts: ["case-study", "estimation", "caching", "interviews"],
  unlockedComponents: ["clients", "server", "load_balancer", "database", "cache", "queue", "worker"],
  startingDesign: drawing(`
      user a 0,0 Someone sharing a link
      user b 0,1.4 Millions of readers
      service s 1.4,0.7 URL shortener
      data d 2.4,0.7 10 years of links
      a > s : 100 million a month
      b > s : 10 billion a month
      s > d
    `),
  steps: [
    {
      title: "The question and its scale",
      body: `"Design a URL shortener": a service that turns a long link into a short code of a few characters, and redirects anyone who opens the short link. After asking about scale, suppose the answers are: 100 million new links a month, 10 billion redirects a month, links kept for 10 years, and redirects must be fast and almost never fail.

A month has about 2.6 million seconds.`,
      question: {
        prompt: "10 billion redirects a month is roughly how many per second on average?",
        options: [
          {
            text: "About 400",
            correct: false,
            explanation: "10 billion ÷ 2.6 million seconds is about 3,900, ten times more.",
          },
          {
            text: "About 3,900",
            correct: true,
            explanation:
              "10,000,000,000 ÷ 2,600,000 ≈ 3,850 a second. With peaks perhaps one and a half times that, plan for around 6,000. Creating links is 100 times rarer: about 40 a second.",
          },
          {
            text: "About 39,000",
            correct: false,
            explanation: "Recheck the division: 10 billion ÷ 2.6 million is about 3,850.",
          },
        ],
      },
    },
    {
      title: "How short can the code be?",
      body: `Each link needs a unique code. Using letters and digits (a–z, A–Z, 0–9) gives 62 choices per character, so 6 characters allow 62⁶, about 57 billion codes.`,
      design: drawing(`
          service long 0,0 A long address
          service code 1.4,0 a b 3 X 9 ?
          long > code : gets a short code
          note 1.4,0.8 One character: 62 choices. Two: 62 × 62 = 3,844. Three: 238,328. And so on.
          note 0,0.8 100 million new links a month, for 10 years.
        `),
      question: {
        prompt: "Over 10 years at 100 million links a month, how many characters does the code need?",
        options: [
          {
            text: "5 characters",
            correct: false,
            explanation: "62⁵ is about 916 million codes, used up in under a year at 100 million a month.",
          },
          {
            text: "6 characters",
            correct: true,
            explanation:
              "10 years × 12 months × 100 million = 12 billion links, and 62⁶ ≈ 57 billion codes leaves plenty of room. Codes can come from a counter turned into base 62, or from a hash of the link, which then has to handle the rare collision.",
          },
          {
            text: "10 characters",
            correct: false,
            explanation:
              "It works, but 62¹⁰ is far more than needed, and the point of the service is short links.",
          },
        ],
      },
    },
    {
      title: "A first design",
      body: `Redirects are a read: look up the code and send the user on. Here is a first design: a load balancer, five 4-core servers and a 2-core database holding a million links. The users send 6,000 requests a second, 1% of them new links.`,
      design: urlShortener(),
      task: {
        instruction: "Press play and find the bottleneck.",
        done: { kind: "runFor", seconds: 5 },
        feedback: `The servers are about 70% busy, but the database is saturated and about half the redirects fail. Every redirect reads it, and 6,000 reads a second is more than 2 cores can answer.`,
      },
    },
    {
      title: "Fix the read path",
      body: `Redirects outnumber new links 100 to 1, and a small share of links gets most of the clicks. Both point to the same fix.`,
      task: {
        instruction: "Add a cache, give it room for 20,000 links, and connect every server to it.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "cache", every: true },
            { kind: "metric", metric: "errorRate", below: 0.001 },
            { kind: "metric", metric: "latencyP99Ms", below: 15 },
          ],
        },
        feedback: `The cache holds only 2% of the links, yet answers almost 80% of redirects, because popular links repeat. The database drops to under half busy, the errors are gone and the slowest redirects take under 10 ms, for about $28 a month more. In an interview, this is the moment to mention that a cached link can briefly outlive a deleted one.`,
        example: urlShortener(20_000),
      },
    },
    {
      title: "A viral link",
      body: `Interviewers often follow up with an extreme case.`,
      question: {
        prompt:
          "A celebrity shares one short link, and it suddenly gets 20% of all redirects. What happens to this design?",
        options: [
          {
            text: "Very little: one very popular link is the easiest case for the cache.",
            correct: true,
            explanation:
              "A hot key hurts when it all lands on one shard of a database. Here the link stays in the cache, so the database never sees those redirects. If even one cache node could not keep up, the link could be copied to several caches or kept in each server's memory.",
          },
          {
            text: "The database is overloaded, since a fifth of all redirects now asks for one row.",
            correct: false,
            explanation:
              "After the first redirect the link is in the cache, so later redirects for it never reach the database.",
          },
          {
            text: "Other redirects slow down, since the cache fills with copies of the viral link.",
            correct: false,
            explanation: "The cache stores each link once, however often it is read.",
          },
        ],
      },
    },
    {
      title: "Counting clicks",
      body: `A last common follow-up: the product team wants click counts per link.`,
      question: {
        prompt: "Where should clicks be counted?",
        options: [
          {
            text: "Each redirect puts an event on a queue, and workers write totals in batches.",
            correct: true,
            explanation:
              "The redirect stays as fast as before, the counting happens in the background, and batching turns thousands of tiny writes into a few larger ones. Counts appear a few seconds late, which is fine for analytics.",
          },
          {
            text: "Each redirect adds 1 to the link's row in the database before it answers.",
            correct: false,
            explanation:
              "That adds 6,000 writes a second to the database that the cache just protected, and every redirect waits for its write. Popular links would also see many writes to the same row at once.",
          },
          {
            text: "Each redirect adds 1 to a number in the cache, where it costs almost nothing.",
            correct: false,
            explanation:
              "Caches can drop items at any time to make room, so counts kept only there would be lost.",
          },
        ],
      },
    },
    {
      title: "Which kind of redirect",
      body: `A redirect is an answer without a page, only a new address. There are two kinds. After a **permanent** one (status 301), the browser may remember the address and go there by itself the next time. After a **temporary** one (302), it asks again every time.`,
      design: drawing(`
  app b 0,0.7 Browser
  service s 1.3,0 Shortener
  service l 1.3,1.4 The long address
  b > s : first click
  b > l : later clicks?
`),
      question: {
        prompt: "The product team counts clicks and lets people change where a link leads. Which one fits?",
        options: [
          {
            text: "Temporary, since every click then comes by and gets the current address.",
            correct: true,
            explanation:
              "The price is more requests, which the cache answers easily. A permanent redirect saves them, but the service never hears of the second click, and a browser may keep sending people to the old address for a long time.",
          },
          {
            text: "Permanent, since the browser then goes to the right page without a detour.",
            correct: false,
            explanation:
              "It is faster from the second click on. But those clicks are not counted, and a changed link is not noticed.",
          },
          {
            text: "Either of them, since the person sees the same page in both of the cases.",
            correct: false,
            explanation:
              "They see the same page today. The difference is what the browser does the next time.",
          },
        ],
      },
    },
  ],
});
