import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { cache, design } from "../designs";

/**
 * A shop's product pages in a load test: testers -> two servers -> cache and database. `dataItems` is how many
 * different products the test asks for.
 */
const loadTest = (requestsPerSecond: number, dataItems: number) =>
  design(
    [
      {
        ...clients(requestsPerSecond),
        id: "testers",
        dataItems,
        popularitySkew: 0.8,
        writeShare: 0,
      },
      loadBalancer(),
      server("shop-1", 4),
      server("shop-2", 4),
      cache(10_000),
      {
        ...database(2),
        maxConnections: 200,
        readTime: { kind: "lognormal", medianMs: 1.5, p99Ms: 6 },
      },
    ],
    [
      edge("testers", "lb"),
      edge("lb", "shop-1"),
      edge("lb", "shop-2"),
      edge("shop-1", "cache"),
      edge("shop-2", "cache"),
      edge("shop-1", "db"),
      edge("shop-2", "db"),
    ],
  );

/**
 * Product pages that show reviews from another service and are meant to do without them when it fails. The server
 * waits `timeoutMs` for the reviews; 0 waits as long as it takes.
 */
const optionalReviews = (timeoutMs: number) =>
  design(
    [
      { ...clients(400), writeShare: 0 },
      { ...server("shop", 4), queueCapacity: 50, maxInProgress: 100 },
      {
        id: "reviews",
        type: "external_service" as const,
        responseTime: { kind: "lognormal" as const, medianMs: 50, p99Ms: 150 },
        timeoutMs,
        onFailure: "go_without" as const,
      },
    ],
    [edge("users", "shop"), edge("shop", "reviews")],
  );

export const LOAD_TESTS_AND_DRILLS = LessonSchema.parse({
  id: "lesson-89-load-tests-and-drills",
  title: "Load tests and failure drills",
  level: 7,
  summary:
    "Finding a system's limits before its users do: how far to push, how a test can mislead, which kinds of test find what, and breaking parts on purpose to check that the rest keeps working.",
  concepts: ["load-testing", "capacity", "failure-drills", "timeouts", "graceful-degradation"],
  unlockedComponents: [],
  startingDesign: loadTest(1_000, 100),
  steps: [
    {
      title: "Find the limit",
      body: `A shop expects a busy sale and wants to know how much traffic its product pages can take. A **[[loadTest|load test]]** answers that before the sale does: it sends made-up traffic, raises it step by step, and watches where answers slow down.

Here the testers ask for product pages at 1,000 requests a second.`,
      task: {
        instruction:
          "Press play. Drag the traffic slider up in steps, giving each a few seconds, until the p99 passes 40 ms.",
        done: { kind: "metric", metric: "latencyP99Ms", above: 40 },
        feedback: `Up to about 2,500 requests a second almost nothing changes: the p99 stays below 10 ms. At 3,000 it is about 15 ms, at 3,200 it swings between 20 and 30, and by 3,400 it is near 70 and the servers turn requests away. The useful answer is not that last number but the one before the curve bends: about 2,500 a second with room to spare. The servers are the first part to run out; the database has done nothing at all, which should look suspicious.`,
        example: loadTest(3_400, 100),
      },
    },
    {
      title: "Too kind a test",
      body: `The test asked for the same 100 products again and again. All of them fit in the cache, so the database was never asked. Real visitors look at far more: this shop sells 100,000 products.`,
      design: loadTest(2_500, 100),
      task: {
        instruction:
          'The testers now send 2,500 requests a second, which looked safe. Select them, set "Data items" to 100,000 and run for about 15 seconds.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "dataItems", atLeast: 100_000 },
            { kind: "runFor", seconds: 15 },
            { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
          ],
        },
        feedback: `The same rate now overloads the database. The cache answers a little under half of the requests, the rest reach the database, and some 8% of requests fail. With realistic products the trouble starts near 2,000 a second, not past 3,000, and a different part sets the limit. A load test is only as good as its traffic: the spread of items, the mix of reads and writes, and the amount of stored data should all look like the real thing.`,
        example: loadTest(2_500, 100_000),
      },
    },
    {
      title: "Testers who wait",
      body: `Many load testing tools imitate a fixed number of users. Each sends a request, waits for the answer, and only then sends the next. Take 100 such users. While answers take 50 ms, each sends 20 requests a second, 2,000 in all.`,
      question: {
        prompt: "The system gets into trouble and answers now take 1 second. What does the test do?",
        options: [
          {
            text: "It drops to 100 requests a second, so it eases off just when the system struggles.",
            correct: true,
            explanation:
              "Each of the 100 users now sends one request a second. Real visitors do not wait for each other: new ones keep arriving at the same rate however slow the site is. To test for that, use a tool that sends at a set rate whatever the answers do, as the traffic in this simulator does. The results then look better than a real sale would.",
          },
          {
            text: "It keeps on sending 2,000 a second, and the requests that are not answered pile up.",
            correct: false,
            explanation:
              "That is what real visitors would do. These testers cannot: each has only one request open at a time, so there are never more than 100 open.",
          },
          {
            text: "It sends more than before, since users try again when a page takes too long.",
            correct: false,
            explanation:
              "Real users often do, which makes things worse. These testers only send the next request after an answer.",
          },
        ],
      },
    },
    {
      title: "Short, long and too much",
      body: `One test does not find everything. Common kinds are a test at the **expected peak**, a **sudden jump** in traffic, a **long run** at a normal rate for many hours, and a test **beyond the limit**, to see how the system fails and whether it recovers.`,
      question: {
        prompt:
          "A new version passes a 10-minute test at peak traffic. In production every server runs out of memory after about two days. Which test would have found it?",
        options: [
          {
            text: "A long run at a normal rate, watching the memory.",
            correct: true,
            explanation:
              "Something is kept that should be let go, a little with every request. Ten minutes are too short to notice; over many hours the line on the memory chart climbs and never comes down. Full disks, growing logs and connections that are never closed show up the same way.",
          },
          {
            text: "A run at twice the peak rate, for 10 minutes.",
            correct: false,
            explanation:
              "This shows what happens beyond the limit. The leak would grow twice as fast, but in 10 minutes that is still a tiny part of two days' worth.",
          },
          {
            text: "A sudden jump from no traffic at all to the peak.",
            correct: false,
            explanation:
              "This finds slow starts: empty caches, new servers that take minutes to arrive. A leak needs time, not a jump.",
          },
        ],
      },
    },
    {
      title: "Where to test",
      body: `A test needs a system to run against. A copy of the system is safe but rarely the same size as the real one, or holds as much data. The real system gives true answers, with real customers on it.`,
      question: {
        prompt:
          "The copy has 1 server and a database with 1% of the data. It handles 500 requests a second. The real system has 10 servers. What does this say about it?",
        options: [
          {
            text: "Little about the total, though it shows whether a new version is slower than the last.",
            correct: true,
            explanation:
              "The real limit needs a test at full size, such as on the real system at a quiet hour, raised slowly and stopped at the first trouble. Ten servers may share one database, and a query that is quick on 1% of the data can be slow on all of it. When testing the real system, mark the test traffic, so that it sends no emails, charges no cards and stays out of the sales reports.",
          },
          {
            text: "The real system can take about 5,000 requests a second, since it has ten times the servers.",
            correct: false,
            explanation:
              "Only if everything grew tenfold, and the shared parts, such as the database, did not. The first two steps showed that the part that runs out first can change with the traffic alone.",
          },
          {
            text: "Nothing at all: a test on a copy says nothing about the real system, whatever is compared.",
            correct: false,
            explanation:
              "Run for every new version, the same test on the same copy finds the change that made things slower, before customers do.",
          },
        ],
      },
    },
    {
      title: "Break it on purpose",
      body: `Load is one thing to test; failure is another. This product page shows reviews from a separate service. They are optional: when a call for them fails, the page is meant to appear without them. That is an expectation, and nobody has checked it. A **[[failureDrill|failure drill]]** does: it breaks a part on purpose and compares what happens with what was expected.

Expected: without reviews, every page still loads.`,
      design: optionalReviews(0),
      task: {
        instruction:
          "Press play and let it run for a few seconds. Then select reviews and, in the Inspect tab, press Take it down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "reviews" },
            { kind: "metric", metric: "errorRate", above: 0.5 },
          ],
        },
        feedback: `Not one page loads. The service does not answer with an error; it does not answer at all, and the shop waits for it as long as it takes. Each waiting page holds one of the server's 100 places, so within a second all are taken and new visitors are turned away. The page could do without the reviews, but it never found out that it had to. Better to learn that in a drill than during a sale.`,
      },
    },
    {
      title: "Fix it, and drill again",
      body: `The shop needs a [[timeout]]: after a set wait, the call counts as failed and the page appears without reviews. Normally reviews take about 50 ms, and nearly always less than 150 ms.

How long to wait is worth working out. With 400 pages a second, a wait of 0.3 seconds means 400 × 0.3 = 120 pages open at once ([[littlesLaw|Little's law]]).`,
      task: {
        instruction:
          'Select reviews and set "Callers give up after" so that pages keep loading. Then run the same drill: let it run for a few seconds, take reviews down, and see whether errors stay near zero.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "external_service", field: "timeoutMs", atLeast: 100 },
            { kind: "outage", node: "reviews" },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `With 200 ms, about 80 pages are open at once, which fits in the server's 100 places, and every page loads, a little slower and without reviews. With 300 ms the drill would still have failed: 120 do not fit, and about a sixth of the visitors are turned away. A timeout looked like the fix in both cases; only the drill tells them apart. A [[circuitBreaker|circuit breaker]] would go further and stop asking, so pages would not wait at all.`,
        example: optionalReviews(200),
      },
    },
    {
      title: "Drills on a real system",
      body: `Some teams run such drills on the live system, since only that shows whether the alarms ring, whether the instructions are right and whether the people know what to do. The practice is also called **chaos engineering**, though a good drill is anything but chaotic.`,
      question: {
        prompt: "A team wants to run its first drill on the live system. Which plan is best?",
        options: [
          {
            text: "Write down what should happen, tell those on duty, and break one server for a few users in working hours.",
            correct: true,
            explanation:
              "Agree beforehand when to stop, and how. A written expectation turns the drill into a test with a result. A small share of users and a quick way back limit the harm if the expectation is wrong. Once small drills pass, larger ones follow, such as a whole zone, and they are repeated, because the system keeps changing.",
          },
          {
            text: "Switch off a random database at night without telling anyone, since real failures give no warning either.",
            correct: false,
            explanation:
              "Surprise drills suit teams that have passed many planned ones. As a first drill it risks a long outage with few people awake to end it, and with nothing written down there is no expectation to check.",
          },
          {
            text: "Wait until the system has had no failures for a year, and drill then.",
            correct: false,
            explanation:
              "A year without failures leaves the backups, alarms and instructions untested for a year. That is the time when a drill is needed most, not a sign that it is safe to skip.",
          },
        ],
      },
    },
  ],
});
