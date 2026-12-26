import { LessonSchema } from "@sdi/schema";
import { countedInWindows } from "../designs";
import { drawing } from "../drawing";

export const AD_CLICKS = LessonSchema.parse({
  id: "lesson-55-ad-clicks",
  title: "Case study: counting ad clicks",
  level: 9,
  summary:
    "Counting billions of clicks per ad per minute: a stream instead of database updates, windows with late events, counting each click once, and checking the totals afterwards.",
  concepts: ["stream-processing", "windows", "late-events", "idempotency", "hot-keys", "estimates"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user u 0,0 People clicking
      service s 1,0 Servers
      data d 2.4,0 Ad 42, 12:07: 8,113
      u > s : 12,000 a second
      s > d : add 1. Add 1. Add 1.
      note 2.4,0.8 One row for each ad and minute. A popular ad has thousands of clicks in one.
    `),
  steps: [
    {
      title: "How many clicks",
      body: `An ad network shows advertisers how often each ad was clicked, per minute, and bills them for it. Say there are a billion clicks a day. A day has about 86,000 seconds, so that is about 12,000 clicks a second on average, and several times that at the evening peak.`,
      question: {
        prompt:
          'Each click could update a row "ad 42, minute 12:07" in a database, adding 1. What goes wrong?',
        options: [
          {
            text: "Many updates land on a few rows, and each has to wait for the one before it.",
            correct: true,
            explanation:
              "A popular ad's current minute is one row that every one of its clicks must lock and change. Updates queue on it however many machines the database has. Counting in memory and writing one total per ad per minute turns thousands of updates into one.",
          },
          {
            text: "A database cannot add to a number safely while others are reading the same row.",
            correct: false,
            explanation: "They can; the trouble is how many updates hit the same rows at once.",
          },
          {
            text: "Nothing, as long as the database has enough disk space for a row per minute.",
            correct: false,
            explanation: "Space is not the limit here: contention on the busiest rows is.",
          },
        ],
      },
    },
    {
      title: "A stream of clicks",
      body: `Instead, each click is written once to a log, such as a partitioned [[eventLog|event log]], which takes appends very fast. Counters read the log, keep running totals in memory for each ad and minute, and write one row per ad per minute when the minute is done. This is [[streamProcessing|stream processing]]. The log also keeps every raw click for a few days.`,
      design: drawing(`
          service s 0,1 Clicks
          logs p1 0.9,0 Partition 1: ads 1, 4
          logs p2 0.9,1 Partition 2: ads 2, 5
          logs p3 0.9,2 Partition 3: ads 3, 6
          service c1 1.65,0 Counter 1
          service c2 1.65,1 Counter 2
          service c3 1.65,2 Counter 3
          data d 2.4,1 A row per ad, minute
          s > p1 : by ad id
          s > p2 : by ad id
          s > p3 : by ad id
          p1 > c1
          p2 > c2
          p3 > c3
          c1 > d
          c2 > d
          c3 > d
        `),
      question: {
        prompt: "Why partition the log by ad id?",
        options: [
          {
            text: "One counter gets all clicks for an ad, while other ads are counted in parallel.",
            correct: true,
            explanation:
              "Each counter owns some ads and needs no coordination with the others. Adding partitions and counters scales the counting out.",
          },
          {
            text: "Every counter then sees every click, so that any of them can take over.",
            correct: false,
            explanation: "That would make every counter do all the work; partitioning gives each a share.",
          },
          {
            text: "The clicks then stay in the order in which people really made them.",
            correct: false,
            explanation:
              "A partition keeps the order in which clicks arrived, which is not always the order they happened, as the next step shows.",
          },
        ],
      },
    },
    {
      title: "Late clicks",
      body: `A click has two times: when the user clicked and when it reached the counter. A phone that lost its connection sends its clicks later. If a minute's count should mean "clicks that happened in that minute", the counter must decide how long to wait for stragglers before publishing it. It tracks a [[watermark|watermark]]: the latest click time it has seen, minus the time it is willing to wait.

The diagram counts twelve clicks; the letters are the clicks, in the minute they were counted.`,
      widget: "windows",
      question: {
        prompt: "Counting by the minute users clicked, what does waiting 30 seconds instead of 0 change?",
        options: [
          {
            text: "No click is dropped as late, but the first minute's count appears 38 seconds later.",
            correct: true,
            explanation:
              "Waiting trades freshness for completeness. Counting by arrival time needs no waiting at all, but puts delayed clicks in the wrong minute, which is wrong for billing.",
          },
          {
            text: "More clicks are counted in the wrong minute, since the counter mixes two of them.",
            correct: false,
            explanation:
              "By [[eventTime|event time]], every click counted is in the minute it happened; waiting only decides whether late ones are counted at all.",
          },
          {
            text: "Nothing: the counts are the same either way, and only the time of publishing differs.",
            correct: false,
            explanation:
              "Without waiting, clicks d, h and j arrive after their minute was published and are dropped.",
          },
        ],
      },
    },
    {
      title: "Counting each click once",
      body: `Delivery between services is usually at least once: if a counter crashes after counting some clicks but before recording how far it read, it reads them again after restarting. A user's app may also send the same click twice when a request times out.`,
      design: drawing(`
          logs l 0,0 Log of clicks
          service c 1.35,0 Counter: restarted
          data t 2.49,0 Totals
          l > c : clicks 1 to 500, again?
          c > t
          note 0,0.8 The counter last noted that it had read as far as click 300.
          note 1.35,0.8 It had counted up to click 500 when it crashed.
        `),
      question: {
        prompt: "How can the counts stay right?",
        options: [
          {
            text: "Give each click an id, skip repeated ids, and save totals and position in one step.",
            correct: true,
            explanation:
              "Saving the totals and the read position together means a restart resumes exactly where the saved totals left off. The click id catches the app's own repeats. Together they make counting effectively once, which billing needs.",
          },
          {
            text: "Use a network connection that never delivers anything twice, and trust the totals.",
            correct: false,
            explanation: "No network promises that; duplicates have to be handled by the receiver.",
          },
          {
            text: "Count the clicks only once a day, in a batch, when all of them have surely arrived.",
            correct: false,
            explanation:
              "A daily batch still meets duplicates, and advertisers want to see their numbers within minutes.",
          },
        ],
      },
    },
    {
      title: "One ad goes viral",
      body: `Partitioning by ad id sends all of one ad's clicks to one counter. A single ad in a huge campaign can draw more clicks than one counter can handle: a [[hotKey|hot key]].`,
      design: drawing(`
          logs a 0,0 Ad 7: 40 a second
          logs b 0,1 Ad 42: 90,000 a second
          logs c 0,2 Ad 99: 15 a second
          service c1 1.4,0 Counter 1: idle
          service c2 1.4,1 Counter 2: far behind
          service c3 1.4,2 Counter 3: idle
          a > c1
          b > c2
          c > c3
          note 2.2,0.7 One counter can handle about 20,000 clicks a second.
        `),
      question: {
        prompt: "How can the hot ad's clicks be spread out?",
        options: [
          {
            text: "Add a random number from 0 to 9 to its key, and sum the ten totals at the end.",
            correct: true,
            explanation:
              "Counts can be added in any order, so splitting and adding back gives the same total. Only hot ads need the split, which keeps the rest simple.",
          },
          {
            text: "Give the counter that has the hot ad much more memory than the others have.",
            correct: false,
            explanation: "The limit is how many clicks one counter can process a second, not memory.",
          },
          {
            text: "Count only every tenth click of the hot ad, and multiply the total by ten.",
            correct: false,
            explanation: "Advertisers are billed on these counts; sampling would make them approximate.",
          },
        ],
      },
    },
    {
      title: "Checking the totals",
      body: `Streams are fast but complicated: a bug, a late spike beyond the waiting time or a replayed partition can leave a minute's count slightly off.`,
      design: drawing(`
          logs l 0,0 Log of raw clicks
          service s 0.78,0 Counters
          data r 1.7,0 Ad 42, 12:07: 8,113
          external b 2.49,0 Bill
          l > s
          s > r : within a minute
          r > b
          note 1.7,0.8 The true number is 8,120. A click or two came too late, and a counter restarted.
        `),
      question: {
        prompt: "How do ad systems usually make sure the billed numbers are right?",
        options: [
          {
            text: "A batch job recounts each day from the stored raw clicks and corrects any difference.",
            correct: true,
            explanation:
              "The stream gives fresh numbers within a minute; the batch gives final numbers once all late clicks are in. Advertisers see the fresh numbers and are billed on the final ones.",
          },
          {
            text: "They trust the stream, since it has seen every click and counted each of them once.",
            correct: false,
            explanation:
              "It saw every click that arrived in time, and only if the code had no bugs; raw data lets you check.",
          },
          {
            text: "They ask the advertisers for their own numbers, and use the average where they differ.",
            correct: false,
            explanation: "They cannot see the clicks; the network is the only one that can count them.",
          },
        ],
      },
    },
    {
      title: "How long to wait",
      body: `Here is a small version of the counter: 600 clicks a second, counted in windows of 10 seconds so that results come quickly. One click in ten is sent late, 4 seconds after it happened on average. The counter publishes each window as soon as it ends, and drops what comes later.`,
      design: countedInWindows(),
      task: {
        instruction:
          "Press play and watch what the counter drops. Then set its **Wait for late events** to 8 and watch for twenty seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 600 },
            { kind: "setting", type: "worker", field: "waitForLateSeconds", atLeast: 7, atMost: 12 },
            { kind: "runFor", seconds: 20 },
            { kind: "nodeMetric", type: "worker", metric: "lateDroppedShare", below: 0.012 },
            { kind: "nodeMetric", type: "worker", metric: "resultDelayMs", below: 13_000 },
          ],
        },
        feedback: `Without a wait, almost 4% of all clicks were missing from the counts. With 8 seconds it is about 0.5%, and every count comes out 8 seconds later. Another 4 seconds would leave about a third of that, so a wait never catches every click. That is one reason why the totals are recounted later.`,
        example: countedInWindows({ wait: 8 }),
      },
    },
    {
      title: "Late, or just behind?",
      body: `In the evening the clicks double to 1,200 a second. The counter reads 8 partitions, each at about 100 clicks a second.`,
      design: countedInWindows({ rate: 1200, wait: 8 }),
      task: {
        instruction:
          "Press play and watch how long after its window each count comes out. Then give the stream more **Partitions** and the counter as many **Cores**, until counts come out about 8 seconds after their window again.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 1200 },
            { kind: "setting", type: "worker", field: "waitForLateSeconds", atLeast: 7 },
            { kind: "setting", type: "stream", field: "partitions", atLeast: 13 },
            { kind: "runFor", seconds: 30 },
            { kind: "nodeMetric", type: "stream", metric: "completedPerSecond", above: 1000 },
            { kind: "nodeMetric", type: "stream", metric: "oldestJobAgeMs", below: 1000 },
            { kind: "nodeMetric", type: "worker", metric: "resultDelayMs", below: 10_000 },
          ],
        },
        feedback: `A counter that is behind does not drop more clicks: they were in the stream in time, so their window stays open until they are read. Every count just comes out later and later. Waiting longer would only add to that. Late events call for a wait, and a backlog calls for more reading.`,
        example: countedInWindows({ rate: 1200, wait: 8, partitions: 16, cores: 16 }),
      },
    },
  ],
});
