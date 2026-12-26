import { LessonSchema } from "@sdi/schema";
import { clients, edge, server } from "../../problems/parts";
import { design } from "../designs";

/**
 * A web crawler: newly found links arrive at `rate` a second, a scheduler puts each in the frontier
 * queue, and fetcher workers download the pages. A fetcher's 32 cores stand for the 32 pages it
 * downloads at once; a download mostly waits on the network, about 200 ms typically.
 */
const crawler = (rate: number, fetchers: number) => {
  const ids = Array.from({ length: fetchers }, (_, i) => `fetcher-${i + 1}`);
  return design(
    [
      { ...clients(rate), id: "links", writeShare: 0 },
      { ...server("scheduler", 2), serviceTime: { kind: "constant" as const, ms: 0.5 } },
      { id: "frontier", type: "queue" as const, maxDepth: 1_000_000 },
      ...ids.map((id) => ({
        id,
        type: "worker" as const,
        cores: 32,
        serviceTime: { kind: "lognormal" as const, medianMs: 200, p99Ms: 1000 },
      })),
    ],
    [edge("links", "scheduler"), edge("scheduler", "frontier"), ...ids.map((id) => edge("frontier", id))],
  );
};

export const CRAWLER = LessonSchema.parse({
  id: "lesson-51-crawler",
  title: "Case study: a web crawler",
  level: 9,
  summary:
    "Fetching a billion pages a month: sizing the fetchers from the numbers, staying polite to each website, and remembering which pages were already seen.",
  concepts: ["crawlers", "queues", "workers", "politeness", "bloom-filters", "estimates"],
  startingDesign: crawler(400, 1),
  steps: [
    {
      title: "The numbers",
      body: `A search engine wants to fetch about a billion web pages a month. A month has about 2.6 million seconds, so that is roughly **400 pages a second**, around the clock.

A crawler works like the background jobs earlier: each newly found link is put in a queue called the **frontier**, and fetcher workers take links from it and download the pages. A download mostly waits on the network, so here each fetcher's 32 cores stand for 32 pages it downloads at once. A download typically takes 200 ms.`,
      task: {
        instruction: "Press play and select the frontier queue.",
        done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 3000 },
        feedback: `One fetcher finishes about 126 pages a second, but 400 links arrive each second, so the frontier's [[backlog]] grows without end and links wait longer and longer.`,
      },
    },
    {
      title: "Enough fetchers",
      body: `Each fetcher downloads 32 pages at a time, each taking about a quarter of a second on average: about 126 pages a second per fetcher.`,
      task: {
        instruction:
          "Select fetcher-1 and press Duplicate in its toolbar to add fetchers until the backlog stops growing.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "worker", min: 4 },
            { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 50 },
          ],
        },
        feedback: `Four fetchers download about 400 pages a second at about 80% busy, and the frontier stays nearly empty. Three were not enough: about 375 a second, just short, so the backlog still grew. A real crawler adds more fetchers on more machines the same way.`,
        example: crawler(400, 4),
      },
    },
    {
      title: "Be polite",
      body: `400 pages a second sent to one website would look like an attack and could take a small site down. Crawlers limit themselves per site, often to one request every few seconds, and follow the site's robots.txt rules.`,
      question: {
        prompt: "How can the frontier stay fast overall while sending each site only a few requests?",
        options: [
          {
            text: "Keep a queue per website, and take from it only when the site's next time has come.",
            correct: true,
            explanation:
              "With millions of sites waiting, there is always some site ready, so the fetchers stay busy while each site sees a slow, steady trickle. It is per-site [[rateLimiting|rate limiting]] built into the queue.",
          },
          {
            text: "Fetch as fast as possible, but in random order, so that no site gets many in a row.",
            correct: false,
            explanation:
              "Random order still sends bursts to popular sites with many links, and some sites block crawlers that do.",
          },
          {
            text: "Use fewer fetchers, so that all of them together stay under what one site can take.",
            correct: false,
            explanation:
              "That slows the whole crawl, but one site can still receive all the requests at once.",
          },
        ],
      },
    },
    {
      title: "Seen before?",
      body: `Pages link to each other constantly, so most links found point to pages already fetched or already in the frontier. Checking a billion-entry list for every link is costly. A [[bloomFilter|Bloom filter]] answers "seen before?" in little memory: it never misses a page that was added, but sometimes says yes for a page that was not.`,
      widget: "bloomFilter",
      question: {
        prompt: "What does a Bloom filter's occasional wrong yes cost a crawler?",
        options: [
          {
            text: "A few new pages are skipped, as if they had already been seen.",
            correct: true,
            explanation:
              "Missing a small share of pages is usually acceptable, and they are often found again through other links. Sizing the filter (bits per entry, hash functions) sets how small that share is.",
          },
          {
            text: "Some pages are fetched twice, since the filter forgets them.",
            correct: false,
            explanation:
              "A Bloom filter never answers no for something that was added, so seen pages are always recognized. Its mistakes go the other way.",
          },
          {
            text: "Every check gets slower, since it has to be repeated.",
            correct: false,
            explanation:
              "A check is a few hash calculations and memory reads, much faster than a lookup in a large table.",
          },
        ],
      },
    },
    {
      title: "Traps and duplicates",
      body: `Some sites generate endless pages, such as a calendar with a "next month" link forever: a crawler trap. And the same content often lives at many addresses, with tracking parameters or mirror sites.`,
      question: {
        prompt: "Which pair of defenses handles both?",
        options: [
          {
            text: "Limit the pages fetched per site, and hash the content of pages to spot copies.",
            correct: true,
            explanation:
              "Per-site limits stop endless sites from eating the crawl; a content hash, compared against hashes already stored, catches the same page under a new address.",
          },
          {
            text: "Crawl only pages that load quickly, and skip a site after the first slow one.",
            correct: false,
            explanation: "Trap pages and duplicates usually load quickly; speed tells nothing about them.",
          },
          {
            text: "Fetch each page twice and compare the two, and drop those that have changed.",
            correct: false,
            explanation: "That doubles the work and still follows the trap's endless links.",
          },
        ],
      },
    },
  ],
});
