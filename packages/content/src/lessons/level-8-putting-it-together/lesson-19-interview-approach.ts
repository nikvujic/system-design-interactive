import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const INTERVIEW_APPROACH = LessonSchema.parse({
  id: "lesson-19-interview-approach",
  title: "Approaching a design interview",
  level: 8,
  summary:
    "A way through an open-ended design question: requirements, estimates, a simple design, then its bottlenecks.",
  concepts: ["interviews", "requirements", "trade-offs"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service a 0,0 1 Requirements
      service b 1,0 2 Scale
      service c 2,0 3 Interface and data
      service d 0,1.6 4 A simple design
      service e 1,1.6 5 Bottlenecks
      a > b
      b > c
      d > e
      note 0,0.6 What must it do, and how well?
      note 1,0.6 How many requests, how much data?
      note 2,0.6 Which calls, which tables?
      note 0,2.2 The least that works.
      note 1,2.2 What breaks first, and what does the fix cost?
    `),
  steps: [
    {
      title: "An open question",
      body: `Design interviews start with something like "design a URL shortener" and leave nearly everything open. The interviewer is less interested in one right answer than in how you reason: what you ask, what you assume, how you size the problem, and how you weigh trade-offs.

A common shape for the conversation: clarify requirements, estimate the scale, sketch the interface and data, draw a simple design that works, then find its bottlenecks and improve them, explaining each trade-off.`,
    },
    {
      title: "Start with questions",
      body: `Requirements come in two kinds. **Functional** ones say what the system does: shorten a link, redirect to it, maybe expire links or count clicks. **Non-functional** ones say how well: how many users, how fast redirects must be, whether a redirect can ever fail.`,
      design: drawing(`
          user u 0,0 Someone with a link
          service s 1.2,0 URL shortener
          data d 2.4,0 ?
          u > s : a long address
          s > d
          note 0,0.8 Functional: what does it do?
          note 1.2,0.8 Non-functional: how well?
        `),
      question: {
        prompt: 'The interviewer says: "Design a URL shortener." What is the best first move?',
        options: [
          {
            text: "Ask how many links are created and followed per day, and how fast redirects must be.",
            correct: true,
            explanation:
              "These answers decide the design: a few thousand redirects a day fit one server, billions need caching and sharding. Asking also shows you design for requirements, not for a favorite architecture.",
          },
          {
            text: "Start drawing the load balancers, the caches and a sharded database right away.",
            correct: false,
            explanation:
              "Without knowing the scale, you might build far too much or too little, and the interviewer cannot see why you chose any of it.",
          },
          {
            text: "Choose the database product first, since every other part of the design follows from it.",
            correct: false,
            explanation:
              "The product follows from the requirements: read and write rates, data size and consistency needs come first.",
          },
        ],
      },
    },
    {
      title: "A simple design first",
      body: `Once the scale is known, draw the simplest design that meets the requirements, then improve it. Starting simple gives a working baseline to reason from, and every addition then has a reason you can state.`,
      design: drawing(`
          user a 0,0 Creates a link
          user b 0,1.4 Follows a link
          service s 1.2,0.7 App server
          data d 2.2,0.7 Database
          a > s : 1
          b > s : 100 times as often
          s > d
        `),
      question: {
        prompt:
          "Redirects for a URL shortener are read about 100 times for every link created, and some links are far more popular than others. Which improvement should come first, once the basic design is drawn?",
        options: [
          {
            text: "A cache in front of the database, since popular links are read again and again.",
            correct: true,
            explanation:
              "Reads outnumber writes 100 to 1 and popularity is skewed, which is exactly what a cache serves well. It cuts database load and redirect latency cheaply, as the caching lessons showed.",
          },
          {
            text: "Sharding the database by link id, so that the reads are spread over machines.",
            correct: false,
            explanation:
              "Sharding may come later for very large data, but it is costly; a cache solves the read load first.",
          },
          {
            text: "Multi-leader replication across regions, so that each read stays close to its user.",
            correct: false,
            explanation:
              "It speeds up writes far from the leader at the cost of conflicts, and writes are the rare operation here.",
          },
        ],
      },
    },
    {
      title: "Talk about trade-offs",
      body: `Every choice gives something up, and naming what is the heart of a good answer: a cache adds staleness and a new failure mode; replicas add replication lag; sharding makes queries across shards harder. Saying "I would do X, which costs Y; if the requirement were Z, I would choose W instead" shows judgment.

The problems in this app follow the same path: each starts with a story and targets, and the check plays the role of the interviewer's follow-up questions with traffic that is a bit higher than the story's.`,
      design: drawing(`
          service api 0,0.7 App server
          data p 1.2,0 Primary
          data r 2.4,0.7 Replica
          api > p : writes
          api > r : reads
          p > r : a moment later
          note 1.1,1.6 "I would do X, which costs Y. If the requirement were Z, I would choose W."
        `),
      question: {
        prompt:
          "You add read replicas to take load off the database. What is the most important trade-off to mention?",
        options: [
          {
            text: "Replicas trail the primary, so a user may not see their own change right away.",
            correct: true,
            explanation:
              "Replication lag is the core cost of replicas. Naming it, and how to handle read-your-writes, is what turns a list of components into a reasoned design.",
          },
          {
            text: "Replicas cost more, but they also make writes faster, since they share them.",
            correct: false,
            explanation:
              "Writes still all go to the primary, and each replica must apply every one of them; replicas help reads, not writes.",
          },
          {
            text: "Replicas take up space, but they also remove the need for making backups.",
            correct: false,
            explanation:
              "A replica copies mistakes too: a bad delete reaches every replica within moments. Backups protect against that; replicas do not.",
          },
        ],
      },
    },
  ],
});
