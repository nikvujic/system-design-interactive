import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const METRICS_MONITORING = LessonSchema.parse({
  id: "lesson-58-metrics-monitoring",
  title: "Case study: metrics and monitoring",
  level: 9,
  summary:
    "Collecting measurements from thousands of machines: storage built for time series, pushing or pulling, labels that multiply into millions of series, keeping years of history, and alerts worth waking up for.",
  concepts: ["monitoring", "time-series", "cardinality", "downsampling", "alerting", "observability"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service m 0,0 10,000 machines
      service c 0.8,0 Collectors
      data s 1.65,0 Storage: ?
      user e 2.45,0 Engineer
      m > c
      c > s : 500,000/s
      s > e : last hour
      note 0,0.8 Each sends 500 numbers every 10 seconds.
    `),
  steps: [
    {
      title: "Half a million samples a second",
      body: `A company runs 10,000 machines, and each reports 500 measurements (CPU, memory, requests, latencies, errors) every 10 seconds. That is 10,000 × 500 / 10 = 500,000 samples a second, each a number with a time stamp, almost never changed after it is written, and mostly read as recent ranges for charts.`,
      question: {
        prompt: "What kind of storage suits that?",
        options: [
          {
            text: "A time-series store, which appends samples in time order and compresses them.",
            correct: true,
            explanation:
              "Consecutive samples of a [[timeSeries|time series]] are close in time and value, so storing only the differences squeezes them to a byte or two each. Appending in order makes writes cheap, and charts read one contiguous range.",
          },
          {
            text: "A relational table with one row for each sample, and an index on the time.",
            correct: false,
            explanation:
              "It works at small scale, but 500,000 indexed row inserts a second, at tens of bytes each, costs far more disk and work than compressed appends.",
          },
          {
            text: "A cache, since the same recent numbers are read again and again by dashboards.",
            correct: false,
            explanation:
              "Recent data is often cached, but the history has to be stored durably somewhere first.",
          },
        ],
      },
    },
    {
      title: "Push or pull",
      body: `Machines can send their measurements to the collectors (push), or collectors can fetch them from every machine on a schedule (pull, sometimes called scraping).`,
      design: drawing(`
          service a 0,0 Machine
          service b 1.4,0 Collector
          a > b : here are my numbers
          note 2.2,-0.2 Push: the machine decides when.
          service c 0,1.4 Collector
          service d 1.4,1.4 Machine
          c > d : what are your numbers?
          note 2.2,1.2 Pull: the collector decides when.
        `),
      question: {
        prompt: "What does pulling give the monitoring system?",
        options: [
          {
            text: "It sets the pace itself, and notices at once when a machine stops answering.",
            correct: true,
            explanation:
              "A collector that pulls cannot be flooded by a misbehaving machine, and a failed fetch is itself a signal. A batch job that runs for 20 seconds may finish between fetches, so it pushes its results, often to a small gateway that is pulled in turn.",
          },
          {
            text: "It gets its numbers faster, since nothing has to wait for a machine to send.",
            correct: false,
            explanation: "Speed is similar; the differences are who sets the pace and what a silence means.",
          },
          {
            text: "It needs nothing from the machines, which do not have to offer their numbers.",
            correct: false,
            explanation:
              "With pulling they must: each serves its current numbers for the collector to fetch.",
          },
        ],
      },
    },
    {
      title: "Labels multiply",
      body: `A metric such as "request latency" carries labels, such as the endpoint, status code and host, so charts can be filtered and grouped. Each combination of label values is stored as its own series.`,
      widget: "cardinality",
      question: {
        prompt:
          "A developer wants to add the user id as a label, to see each customer's latency. What happens?",
        options: [
          {
            text: "The series multiply by the number of users, and the index and its memory give out.",
            correct: true,
            explanation:
              "Labels should have a small, bounded set of values. Per-user detail belongs in logs or traces, which are stored per event and searched when needed, not kept as a series per user.",
          },
          {
            text: "One more series is stored for the new label, next to those that already exist.",
            correct: false,
            explanation: "A label multiplies the series by its number of values; it does not add one.",
          },
          {
            text: "Nothing much, since most of the users are not active at any given moment.",
            correct: false,
            explanation:
              "Every user who sends even one request creates a series, and series stay in the index long after their last sample.",
          },
        ],
      },
    },
    {
      title: "Months and years of history",
      body: `Ten-second samples are vital for debugging this morning's incident, but nobody needs them to see how traffic grew over two years.`,
      design: drawing(`
          data a 0,0 Today: every 10 s
          data b 1.2,0 Last month: every 10 s
          data c 2.4,0 2 years ago: every 10 s
          note 0,0.8 Read all day, to find out what is wrong now.
          note 2.4,0.8 Read twice a year, to see how traffic has grown.
          note 1.2,1.8 43 billion samples are added every day.
        `),
      question: {
        prompt: "How do metrics systems keep long history affordable?",
        options: [
          {
            text: "Keep raw samples for weeks, minute summaries for months, and hour summaries for years.",
            correct: true,
            explanation:
              "[[downsampling|Downsampling]] keeps the average, maximum, minimum and count for each period, so year-long charts stay accurate enough at a sliver of the space. Old summaries can move to cheaper storage.",
          },
          {
            text: "Keep every raw sample forever, since disks are cheap and samples are only a few bytes.",
            correct: false,
            explanation:
              "At half a million samples a second, raw history grows by terabytes a month, and long-range charts would read billions of points.",
          },
          {
            text: "Delete everything that is older than a week, since nobody debugs last month's problems.",
            correct: false,
            explanation: "Then nobody can compare with last month or plan capacity for next year.",
          },
        ],
      },
    },
    {
      title: "Alerts worth waking up for",
      body: `An alert pages an engineer, possibly at night. One that fires when CPU briefly passes 90% will fire many times a week for nothing, and soon people stop reacting to alerts at all.`,
      design: drawing(`
          data m 0,0 Metrics
          service r 1,0 Alert rule
          user e 2.2,0 Engineer, asleep
          m > r
          r > e : 03:12: CPU at 91%
          note 2.2,0.8 The seventh time this week. The first six were nothing.
        `),
      question: {
        prompt: "Which alert is most useful?",
        options: [
          {
            text: "One on what users feel, such as too many errors for 5 minutes, with a runbook.",
            correct: true,
            explanation:
              "Alerting on symptoms users notice, sustained for a few minutes, avoids flapping on brief spikes. Causes such as high CPU go on dashboards for diagnosis instead of paging anyone.",
          },
          {
            text: "One for every metric that crosses its threshold, so that nothing can be missed.",
            correct: false,
            explanation: "That buries the alert that matters under dozens that do not.",
          },
          {
            text: "None: the engineers on duty watch the dashboards, and judge for themselves.",
            correct: false,
            explanation: "Nobody watches dashboards at 3 a.m.; alerts are how problems find people.",
          },
        ],
      },
    },
    {
      title: "Who watches the watcher",
      body: `During a big outage, the monitoring system is what engineers rely on most.`,
      design: drawing(`
          service a 0,0 Shop
          service b 0,0.8 Payments
          service m 0,1.6 Monitoring
          area No power : a b m
          user e 1.4,1.6 Engineer
          m > e : silence
          note 1.4,0.2 All three run in the same data center.
        `),
      question: {
        prompt: "What should not happen?",
        options: [
          {
            text: "It runs in the same place as what it watches, and goes down together with it.",
            correct: true,
            explanation:
              "Monitoring is usually kept in a separate failure domain, and a small outside check confirms that it is itself alive, so silence never looks like good news.",
          },
          {
            text: "It runs on more than one server, so that two of them may show different numbers.",
            correct: false,
            explanation:
              "It should be replicated like anything critical; the issue is what it shares with the systems it watches.",
          },
          {
            text: "Engineers open its dashboards during an outage, and add to the load on it.",
            correct: false,
            explanation: "That is exactly when it is needed.",
          },
        ],
      },
    },
  ],
});
