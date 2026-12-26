import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, server } from "../../problems/parts";
import { design } from "../designs";

/** Users 40 ms away, a roomy server, and a database of 2 cores at about 90% busy. */
const busyDatabaseFarUsers = () =>
  design(
    [
      { ...clients(1500), writeShare: 0, networkRoundTripMs: 40 },
      server("api", 8),
      {
        ...database(2),
        maxConnections: 200,
        readTime: { kind: "lognormal", medianMs: 1, p99Ms: 4 },
      },
    ],
    [edge("users", "api"), edge("api", "db")],
  );

export const TAIL_LATENCY = LessonSchema.parse({
  id: "lesson-46-tail-latency",
  title: "The slow tail, and seeing it",
  level: 7,
  summary:
    "Why a page that waits on many backends is slow far more often than any one of them, how hedged requests trim that tail, and which signals show where the time went.",
  concepts: ["tail-latency", "fan-out", "hedged-requests", "observability", "tracing"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Waiting on many",
      body: `A search page asks many backends at once, each holding part of the index, and can only answer when the last one has. So the page is as slow as its slowest backend.

Each backend is slow only 1% of the time: its [[p99]]. Drag the slider in the diagram to see how often the page is slow as it waits on more of them.`,
      widget: "tail",
      question: {
        prompt:
          "Each backend is slow 1% of the time. A page waits on 100 of them. About how often is the page slow?",
        options: [
          {
            text: "About 63% of the time.",
            correct: true,
            explanation:
              "The page is fast only if all 100 are fast: 0.99 multiplied by itself 100 times, about 37%. So about 63% of pages wait on at least one slow answer. The backends' rare [[tailLatency|tail latency]] becomes the page's usual latency.",
          },
          {
            text: "1% of the time, like each backend.",
            correct: false,
            explanation:
              "That holds for one backend. With 100, the chance that at least one is slow adds up.",
          },
          {
            text: "100% of the time.",
            correct: false,
            explanation: "Some pages get lucky: about 37% find all 100 backends fast.",
          },
        ],
      },
    },
    {
      title: "Hedged requests",
      body: `A [[hedgedRequest|hedged request]] is a second copy of a call, sent to another replica of the same backend when the first has not answered in the usual time, say by the 95th percentile. Whichever answers first wins, so a call is slow only if both copies are. Turn on hedging in the diagram.`,
      widget: "tail",
      question: {
        prompt: "Hedging cuts slow pages from 63% to about 1%. What does it cost?",
        options: [
          {
            text: "About 5% more calls to the backends, one for each that is late.",
            correct: true,
            explanation:
              "Because copies go out only for the slowest 5% of calls, the extra load is small. Sending two copies of every call from the start would trim the tail a little more, but double the load.",
          },
          {
            text: "Twice the load, since every call is now sent to two backends.",
            correct: false,
            explanation: "Only calls that are already late get a copy, about 5% of them.",
          },
          {
            text: "Nothing: the copy that comes back second is simply thrown away.",
            correct: false,
            explanation:
              "The copies are real work for the backends. If backends are slow because they are overloaded, hedging adds to the load, so it is usually capped.",
          },
        ],
      },
    },
    {
      title: "Seeing where the time went",
      body: `To fix a slow tail, someone first has to see it. [[observability|Observability]] comes from three kinds of signal: **metrics**, numbers over time such as the p99 of each service; **logs**, records of individual events; and [[distributedTrace|traces]], which follow one request through every service with the time each step took.`,
      widget: "tail",
      question: {
        prompt:
          "The search page's p99 jumped to 2 seconds. Which signal shows which backend made a slow page slow?",
        options: [
          {
            text: "A trace of a slow page, which shows each backend call and how long it took.",
            correct: true,
            explanation:
              "Metrics show that the p99 went up, and for which service, but averaged over many requests. A trace of one slow request points at the exact call that held it up.",
          },
          {
            text: "The average latency of every backend, next to that of the page itself.",
            correct: false,
            explanation:
              "An average hides the tail: a few very slow requests barely move it. That is why services track percentiles.",
          },
          {
            text: "The CPU usage of the servers, since a busy one answers more slowly.",
            correct: false,
            explanation:
              "It may hint at a busy machine, but it does not tie a slow request to the call that made it slow.",
          },
        ],
      },
    },
    {
      title: "What to alert on",
      body: `Alerts wake people up, so they should fire when users are affected. A useful rule is to alert on symptoms users feel, such as the error rate or the p99 breaking an [[slo|SLO]], and to keep causes, such as CPU or memory, on dashboards for diagnosis.`,
      widget: "tail",
      question: {
        prompt: "Which alert is most worth waking someone up for?",
        options: [
          {
            text: "The checkout p99 has been above its SLO for 10 minutes.",
            correct: true,
            explanation:
              "Users are affected, and for long enough that it is not a blip. The on-call engineer then uses dashboards and traces to find the cause.",
          },
          {
            text: "One server's CPU has been above 90% for the last 10 minutes.",
            correct: false,
            explanation:
              "That may be fine: a busy server that still answers quickly needs no one at night. It is a cause to look at, not a symptom.",
          },
          {
            text: "A single checkout request took 5 seconds instead of 200 ms.",
            correct: false,
            explanation:
              "One slow request among millions is noise. Alerts look at rates and percentiles over a window.",
          },
        ],
      },
    },
    {
      title: "Follow one request",
      body: `A trace follows one request through the system and shows where its time went. The app traces a few requests a second. Here, users are 40 ms away from a server that reads from a busy database.`,
      design: busyDatabaseFarUsers(),
      task: {
        instruction:
          "Press play. Open Charts at the bottom and choose Requests. Compare the typical request with the slowest one.",
        done: { kind: "runFor", seconds: 10 },
        feedback: `A typical request takes about 45 ms, 40 of them the users' network round trip, drawn as two halves at the ends. The slowest takes 55 to 75 ms: the same 40 ms of network, and then up to half as much again waiting for a core in the database, which is about 90% busy.`,
      },
    },
    {
      title: "Where to look",
      body: `The tail is made of the requests that were unlucky somewhere. The trace shows where.`,
      question: {
        prompt: "What would make the slowest requests here faster?",
        options: [
          {
            text: "More database cores, or a cache in front: they waited for a free core.",
            correct: true,
            explanation:
              "At about 90% busy, a free core is often a wait away, and the unlucky requests wait longest. Less load on the database shortens exactly that wait.",
          },
          {
            text: "More servers, since each of the requests spends its time on a server.",
            correct: false,
            explanation:
              "The server's own work is a few milliseconds. The waiting happens in the database, which more servers would only call more.",
          },
          {
            text: "Moving the servers closer to the users, since the trip takes 40 ms.",
            correct: false,
            explanation:
              "That takes the same 40 ms off every request, fast and slow alike. It helps, but the gap between typical and slowest stays.",
          },
        ],
      },
    },
  ],
});
