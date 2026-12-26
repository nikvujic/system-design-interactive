import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const BATCH_JOBS = LessonSchema.parse({
  id: "lesson-95-batch-jobs",
  title: "One job on a hundred machines",
  level: 6,
  summary:
    "How a job over terabytes is split, why data then has to change machines, how to move less of it, one key that holds everything up, and slow or failed machines.",
  concepts: ["batch-jobs", "data-pipelines", "analytics"],
  unlockedComponents: [],
  startingDesign: drawing(`
  files f 0,0.7 20 TB of sales
  service a 1.4,0 Machine 1
  service b 1.4,0.7 Machine 2
  service c 1.4,1.4 Machine 100
  f > a : 200 GB
  f > b : 200 GB
  f > c : 200 GB
`),
  steps: [
    {
      title: "Too much for one",
      body: `A shop wants its sales per product for the last three years. The files hold 20 TB, and one machine reads 500 MB a second. The files are spread over many machines, so a hundred can each read a part.`,
      question: {
        prompt: "How long does the reading take on one machine, and how long on a hundred?",
        options: [
          {
            text: "About 11 hours, and about 7 minutes.",
            correct: true,
            explanation:
              "20 TB / 500 MB a second is 40,000 seconds, and a hundredth of that is 400. Reading splits perfectly, since no part needs another. What comes after it does not split as easily.",
          },
          {
            text: "About 11 hours, and about an hour.",
            correct: false,
            explanation:
              "A hundred machines read a hundred times as fast, as long as the files are spread out too.",
          },
          {
            text: "About 11 minutes, and about 7 seconds.",
            correct: false,
            explanation: "20 TB are 20 million MB. At 500 a second that is 40,000 seconds, which is hours.",
          },
        ],
      },
    },
    {
      title: "Bringing together",
      body: `Every machine now has some sales of every product. To add up one product, all its rows have to meet on one machine. So each row is sent to a machine chosen by a hash of its product. This step, in which every machine sends to every other, is the [[shuffle]].`,
      design: drawing(`
  service a 0,0 Machine 1: reads
  service b 0,1.4 Machine 2: reads
  service x 1.5,0 Machine 1: adds up
  service y 1.5,1.4 Machine 2: adds up
  a > x : tents
  a > y : lamps
  b > x : tents
  b > y : lamps
`),
      question: {
        prompt: "Why is this usually the slowest part of a job?",
        options: [
          {
            text: "The rows cross the network, while reading and adding up happen in place.",
            correct: true,
            explanation:
              "The model with these steps, read and prepare, shuffle, combine, became known as MapReduce. Today's engines keep more in memory and plan the steps from an SQL query, but the shuffle is still what to look for when a job is slow.",
          },
          {
            text: "A hash has to be computed for every one of the rows before it can be sent.",
            correct: false,
            explanation: "A hash takes nanoseconds. Moving the row takes thousands of times longer.",
          },
          {
            text: "Only one machine can send at a time, so all of the others wait their turn.",
            correct: false,
            explanation: "All send at once. That is why the network fills up.",
          },
        ],
      },
    },
    {
      title: "Send less",
      body: `The files hold 10 billion sales of 50,000 products. Before the shuffle, each of the 100 machines can add up its own rows for each product, and send only its sums.`,
      design: drawing(`
  service a 0,0.7 100 machines
  service b 1.6,0.7 Adding up
  a > b : rows, or sums?
  note 0,1.5 100 million rows on each.
`),
      question: {
        prompt: "How much is sent now?",
        options: [
          {
            text: "At most 5 million sums instead of 10 billion rows.",
            correct: true,
            explanation:
              "100 machines × 50,000 products. Sums of sums give the right total. The same works for counts, the largest and the smallest, and for an average if the sum and the count are sent.",
          },
          {
            text: "50,000 sums, one for each of the products that were sold.",
            correct: false,
            explanation:
              "That is the final result. Before the shuffle, each machine has a sum of its own for nearly every product.",
          },
          {
            text: "100 million rows, the share of one of the machines.",
            correct: false,
            explanation:
              "That is what one machine reads. After adding up, at most one line for each product is left on it.",
          },
        ],
      },
    },
    {
      title: "Not everything adds up",
      body: `Now the shop also wants the **median** price paid for each product: the price in the middle when all are sorted.`,
      design: drawing(`
  data a 0,0 Machine 1: 1, 2, 9
  data b 0,1 Machine 2: 3, 4, 5
  service c 1.5,0.5 Median of all?
  a > c
  b > c
`),
      question: {
        prompt:
          "Machine 1 has the prices 1, 2 and 9, machine 2 has 3, 4 and 5. Can each send only its own median?",
        options: [
          {
            text: "No: the medians 2 and 4 do not tell that the middle of all six is 3.5.",
            correct: true,
            explanation:
              "The middle depends on all values together. Either all of them are shuffled, or each machine sends a small summary from which the median can be estimated closely, which is enough for most reports.",
          },
          {
            text: "Yes: the median of the two medians is the median of all six prices.",
            correct: false,
            explanation: "That gives 3 here. With other values, it can be far off.",
          },
          {
            text: "Yes, if each also sends how many values it has, as for an average.",
            correct: false,
            explanation: "That helps with an average. For a median, the values themselves matter.",
          },
        ],
      },
    },
    {
      title: "One key holds everything up",
      body: `A job adds up page views per user on 100 machines. After 5 minutes, 99 are done. The last one runs for four more hours. Visitors who are not signed in all have the user id 0, and they make up a third of the views.`,
      design: drawing(`
  service a 0,0 99 machines
  service b 0,1.4 1 machine
  note 0.8,0 Done after 5 minutes.
  note 0.8,1.4 Four more hours: every view of user 0.
`),
      question: {
        prompt: "What helps?",
        options: [
          {
            text: "Leave user 0 out, or split it into 100 keys and add those up in a second step.",
            correct: true,
            explanation:
              "A shuffle sends equal keys to one machine, so one large key makes one long wait. It is the same [[hotKey|hot key]] as in a sharded database. Empty and default values are the usual cause, and often nobody needs their total.",
          },
          {
            text: "Twice as many machines, so that each of them has half as many users to add up.",
            correct: false,
            explanation: "199 would then be done early. User 0 is still one key on one machine.",
          },
          {
            text: "A faster network, so that the rows of the last machine reach it in less time.",
            correct: false,
            explanation: "The last machine is not waiting for data. It has a third of all the work.",
          },
        ],
      },
    },
    {
      title: "A large table and a small one",
      body: `Each sale holds a product id, and the report should show product groups. The sales are 5 TB, the table of products 50 MB. A join has to bring rows with the same product id together.`,
      design: drawing(`
  files s 0,0 Sales: 5 TB
  data p 0,1.4 Products: 50 MB
  service j 1.5,0.7 100 machines join
  s > j
  p > j
`),
      question: {
        prompt: "What is the cheapest way?",
        options: [
          {
            text: "Send a copy of the products to every machine, and leave the sales where they are.",
            correct: true,
            explanation:
              "100 copies of 50 MB are 5 GB on the network instead of 5 TB. This is called a broadcast join. Engines choose it by themselves when they know the sizes, so out-of-date statistics can make a job a hundred times slower.",
          },
          {
            text: "Shuffle both by product id, so that rows with the same product meet.",
            correct: false,
            explanation:
              "It gives the right result and moves 5 TB. That is the way when both tables are large.",
          },
          {
            text: "Load both into one large machine, so that no row has to be sent twice.",
            correct: false,
            explanation: "The products fit, the sales do not.",
          },
        ],
      },
    },
    {
      title: "Slow and broken machines",
      body: `With a hundred machines, one is often slow, and now and then one fails. The job is made of thousands of small tasks, and each writes a file of its own.`,
      design: drawing(`
  service c 0,0.7 Coordinator
  service a 1.3,0 Task 1711: slow
  service b 1.3,1.4 Task 1711: again
  files f 2.49,0.7 Result of 1711
  c > a : started first
  c > b : started later
  a > f
  b > f
`),
      question: {
        prompt:
          "The coordinator starts a second copy of a slow task elsewhere. Both may finish. How does the result stay right?",
        options: [
          {
            text: "Each writes to a temporary file, and only the first one's becomes the result.",
            correct: true,
            explanation:
              "A task reads the same input and gives the same output, so it does not matter which one wins, and a failed task is simply run again. For this to hold, tasks must not do anything else, such as send mails or add rows to a table.",
          },
          {
            text: "Both results are added up, and the coordinator then divides the sum by two.",
            correct: false,
            explanation: "Then every sale in that task would count twice.",
          },
          {
            text: "The first copy is stopped, and only then does the second one start its work.",
            correct: false,
            explanation: "The slow machine may not answer at all, so nobody can be sure that it has stopped.",
          },
        ],
      },
    },
    {
      title: "Exact later, or fresh now",
      body: `The nightly job is exact and hours late. A stream counts within seconds and may miss late events. Some teams run both and join the results: the stream for today, the batch for all days before. This is known as a **lambda architecture**.`,
      design: drawing(`
  logs e 0,0.7 Events
  service s 1.2,0 Stream: today
  service b 1.2,1.4 Batch: until yesterday
  user r 2.4,0.7 Report
  e > s
  e > b
  s > r
  b > r
`),
      question: {
        prompt: "What is its main drawback?",
        options: [
          {
            text: "The same logic exists twice, in two programs, and they slowly begin to differ.",
            correct: true,
            explanation:
              "The other way is to have only the stream, and to play the kept events through it again when the logic changes, known as a **kappa architecture**. Engines that run the same code on files and on streams make the choice smaller. If nobody needs today's numbers, the batch alone is the simplest.",
          },
          {
            text: "The report cannot join two results that come from different systems.",
            correct: false,
            explanation: "It can: days before today from one, today from the other.",
          },
          {
            text: "The stream makes the batch slower, since both read the same events.",
            correct: false,
            explanation: "They read the same events separately and do not get in each other's way.",
          },
        ],
      },
    },
  ],
});
