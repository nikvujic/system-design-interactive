import { LessonSchema } from "@sdi/schema";
import { messageLog } from "../designs";
import { drawing } from "../drawing";

/** The message log at another rate of events. */
const messageLogAt = (rate: number, partitions: number) => {
  const log = messageLog(partitions);
  return {
    ...log,
    nodes: log.nodes.map((node) =>
      "requestsPerSecond" in node ? { ...node, requestsPerSecond: rate } : node,
    ),
  };
};

export const CLICKSTREAM = LessonSchema.parse({
  id: "lesson-79-clickstream",
  title: "Case study: a clickstream pipeline",
  level: 9,
  summary:
    "Collecting what millions of readers do in an app: a stream that feeds both live counts and a warehouse, catching up after an outage, small files, changing events and deleting a person's data.",
  concepts: ["data-engineering", "event-log", "estimates", "capacity-planning", "schema-changes", "privacy"],
  unlockedComponents: [],
  startingDesign: drawing(`
      app r 0,0 5 million readers
      service c 1.4,0 News app's servers
      r > c : 40 events each a day
      note 2.2,-0.2 view, reader 81, article 5512, 12:07:31. About 500 bytes.
    `),
  steps: [
    {
      title: "How much data",
      body: `A news app wants to know what people read. Every view, scroll and tap becomes an event with an id, a time, a user and an article. Say 5 million readers a day send 40 events each, about 500 bytes an event.`,
      question: {
        prompt: "How much is that?",
        options: [
          {
            text: "200 million events and 100 GB a day, about 2,300 events a second on average.",
            correct: true,
            explanation:
              "5 million × 40 = 200 million; × 500 bytes = 100 GB; / 86,400 seconds is about 2,300. One stream handles that easily. The storage adds up more: 36 TB a year before compression, so how long raw events are kept is a real decision.",
          },
          {
            text: "200 million events a second, which is about 100 GB of data in every second.",
            correct: false,
            explanation: "That is a whole day's events.",
          },
          {
            text: "5 million events and 2.5 GB a day, which is about 58 events a second.",
            correct: false,
            explanation: "That counts one event per reader instead of 40.",
          },
        ],
      },
    },
    {
      title: "Take them in",
      body: `The app sends events in small groups to a collector, which checks them, writes them to a partitioned [[eventLog|event stream]] and answers. Everything else reads from the stream, at its own pace.`,
      design: drawing(`
          app a 0,0.7 News app
          service c 0.84,0.7 Collector
          logs s 1.72,0.7 Event stream
          warehouse w 2.49,0 Warehouse
          service o 2.49,1.4 Other readers
          a > c : small groups
          c > s : checked events
          s > w
          s > o
        `),
      question: {
        prompt: "Why not let the collector write straight into the warehouse?",
        options: [
          {
            text: "The stream keeps accepting events while the warehouse is down, and others can read it too.",
            correct: true,
            explanation:
              "A warehouse prefers large loads over single rows, and it goes down for maintenance. With the stream in between, readers fall behind and catch up, and no event is lost as long as they catch up before the stream deletes old ones.",
          },
          {
            text: "A warehouse has no way to store events, only tables that were computed from them before.",
            correct: false,
            explanation: "They store them well, when they arrive in large pieces.",
          },
          {
            text: "A stream removes the duplicates, so that each event reaches the warehouse exactly once.",
            correct: false,
            explanation:
              "It does not: an app that retries sends the same event twice, and both are kept. A later step removes them by the event's id.",
          },
        ],
      },
    },
    {
      title: "One stream, two paths",
      body: `Editors want to see what is being read right now. Analysts want exact numbers for the month.`,
      design: drawing(`
          logs s 0,0.7 Event stream
          user e 1.6,0 Editors
          user a 1.6,1.4 Analysts
          s > e : what is read right now?
          s > a : exact numbers for a month
        `),
      question: {
        prompt: "How can one pipeline serve both?",
        options: [
          {
            text: "Two readers of one stream: one counts the last minutes, one writes files for the warehouse.",
            correct: true,
            explanation:
              "The live count may miss late events or count one twice, and nobody minds. The warehouse has all raw events and can be recomputed. Agree which one is right when they differ: it is the warehouse.",
          },
          {
            text: "One reader that fills the warehouse, which the editors' page then asks once every second.",
            correct: false,
            explanation:
              "Its data is minutes old, and running a large query each second is an expensive way to count.",
          },
          {
            text: "Two sets of events from the app: one for the editors, and one for the exact tables.",
            correct: false,
            explanation:
              "Twice the data from every phone, and two definitions of a view that slowly drift apart.",
          },
        ],
      },
    },
    {
      title: "Small files, slow queries",
      body: `The second reader writes a file per partition every few seconds, so that the data is fresh. After a month, the table is made of millions of tiny files, and queries take minutes although they read little.`,
      design: drawing(`
          logs s 0,0.8 Event stream
          service l 0.76,0.8 Writes files
          files a 1.56,0 12:00:00, 40 KB
          files b 1.56,0.8 12:00:05, 38 KB
          files c 1.56,1.6 12:00:10, 41 KB
          service q 2.49,0.8 Query: a month
          s > l
          l > a
          l > b
          l > c
          a > q : opens each file
          b > q : opens each file
          c > q : opens each file
        `),
      question: {
        prompt: "What helps?",
        options: [
          {
            text: "A job that merges each hour's small files into a few large ones.",
            correct: true,
            explanation:
              "Opening a file costs about as much as reading a good piece of it, so millions of small ones spend the time on opening. Writing less often helps too, at the price of [[freshness]]. It is the same idea as [[compaction]] in an LSM tree.",
          },
          {
            text: "More machines, so that more files can be opened at the same time.",
            correct: false,
            explanation:
              "It helps a little, at a cost for every query, and the number of files keeps growing.",
          },
          {
            text: "One file for the whole month, to which each new event is added.",
            correct: false,
            explanation:
              "It would have to be rewritten for each new event, and a query for one day could not skip the rest.",
          },
        ],
      },
    },
    {
      title: "Catching up",
      body: `The warehouse loader was down for an hour. Events arrive at 3,000 a second, and the loader can handle 4,000 a second.`,
      design: drawing(`
          service c 0,0 Collector
          logs s 0.85,0 Stream: 1 hour waiting
          service l 1.7,0 Loader: back again
          warehouse w 2.4,0 Warehouse
          c > s : 3,000/s
          s > l : 4,000/s
          l > w
        `),
      question: {
        prompt: "How long until it has caught up?",
        options: [
          {
            text: "3 hours: only 1,000 events a second are left over for those that wait.",
            correct: true,
            explanation:
              "New events keep arriving meanwhile, so only the spare capacity shrinks the backlog: 3,000 × 3,600 / 1,000 = 10,800 seconds. At 9,000 a second it would take 30 minutes. A pipeline sized for the average never recovers from anything, so plan for the time to catch up.",
          },
          {
            text: "45 minutes: it works through 10.8 million events at 4,000 a second.",
            correct: false,
            explanation: "That forgets the 3,000 new events that arrive each second while it works.",
          },
          {
            text: "An hour: it takes as long to catch up as the time that it was down.",
            correct: false,
            explanation: "Only if it had exactly twice the capacity it needs.",
          },
        ],
      },
    },
    {
      title: "Room to catch up",
      body: `Here 300 events a second go through a stream to three readers with 2 cores each. With 3 partitions they handle about 330 a second: enough, but with nearly nothing to spare. In the evening the traffic rises to 500.`,
      design: messageLog(3),
      task: {
        instruction:
          "Set the traffic of the users to 500 a second. Then give the stream enough partitions to keep up.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 500 },
            { kind: "setting", type: "stream", field: "partitions", atLeast: 5 },
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "stream", metric: "oldestJobAgeMs", below: 1000 },
            { kind: "nodeMetric", type: "stream", metric: "completedPerSecond", above: 400 },
          ],
        },
        feedback: `Each partition is read one event at a time, about 110 a second, so 500 need at least 5. The readers have 6 cores, so 6 partitions use all of them. For more room than that, add partitions and readers together.`,
        example: messageLogAt(500, 6),
      },
    },
    {
      title: "When the events change",
      body: `The app team renames the field article to content_id. The new version of the app is installed over several weeks, so both kinds of event arrive for a long time.`,
      design: drawing(`
          app a 0,0 Old app: article
          app b 0,1.4 New app: content_id
          service c 1.17,0.7 Collector
          warehouse t 2.49,0.7 Table: article
          a > c : 70% of the readers
          b > c : 30% of the readers
          c > t : ?
        `),
      question: {
        prompt: "What keeps the pipeline from breaking?",
        options: [
          {
            text: "An agreed description of each event, in which fields are added but never renamed.",
            correct: true,
            explanation:
              "The description is checked before a new version of the app is released. This is a [[backwardCompatible|backward compatible]] change, as with any API: send both names, move the readers over, and drop the old name when no app sends it any more. Events that do not match the description go to a [[deadLetterQueue|separate place]], where they can be repaired instead of being lost.",
          },
          {
            text: "A change to the loader, made on the same day on which the new app is released.",
            correct: false,
            explanation: "Old versions of the app keep sending the old name for weeks.",
          },
          {
            text: "Events stored as plain text, so that a field with any name can be loaded.",
            correct: false,
            explanation:
              "Nothing would fail, and that is the trouble: the reports would quietly count views without an article.",
          },
        ],
      },
    },
    {
      title: "Forgetting a reader",
      body: `A reader asks for their data to be deleted, as the law in many countries allows. Their events are spread over 700 days of files that cannot be changed in place.`,
      design: drawing(`
          user r 0,0.8 "Delete my data"
          service s 1.14,0.8 News app
          files a 2.49,0 Files of day 1
          files b 2.49,0.8 Files of day 2
          files c 2.49,1.6 Files of day 700
          r > s
          s > a : somewhere in here
          s > b : somewhere in here
          s > c : somewhere in here
        `),
      question: {
        prompt: "What makes this affordable?",
        options: [
          {
            text: "Store events under a random id, and delete the one row that links it to the person.",
            correct: true,
            explanation:
              "The events remain and count towards the totals, but no longer point to anyone, provided that no other field gives the person away. Raw events should also expire after a while: data that is gone needs no deleting.",
          },
          {
            text: "Rewrite the files of all 700 days for each request, without that person's events.",
            correct: false,
            explanation:
              "It works, and some teams do it once a month for all requests together. For each one alone, it reads and writes everything for a handful of rows.",
          },
          {
            text: "Leave the events as they are, since the analysts only ever look at the totals.",
            correct: false,
            explanation: "The personal data is still stored, which is what the request is about.",
          },
        ],
      },
    },
  ],
});
