import { type Lesson, LessonSchema } from "@sdi/schema";
import { design } from "./designs";

/** Level 8: Putting it together. */
export const PUTTING_IT_TOGETHER: Lesson[] = [
  {
    id: "lesson-18-estimates",
    title: "Back-of-the-envelope estimates",
    level: 8,
    summary: "Turning users into requests per second, servers and storage with quick, rounded arithmetic.",
    concepts: ["estimation", "capacity-planning", "interviews"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Why estimate",
        body: `Before drawing a design, it helps to know its size. 50 requests a second fits on one small server; 50,000 needs a fleet and probably a sharded database. A [[backOfTheEnvelope|back-of-the-envelope estimate]] finds which, with rounded numbers and a few minutes of arithmetic. Being within a factor of two or three is good enough: it is the order of magnitude that decides the design.

Two facts do most of the work. A day has 86,400 seconds, about 100,000. So 1 million requests a day is about 12 a second on average.`,
      },
      {
        title: "Users to requests",
        body: `Start from people and what they do, then divide by the seconds in a day.`,
        question: {
          prompt:
            "An app has 10 million daily active users, each making about 50 requests a day. About how many requests per second does it get on average?",
          options: [
            {
              text: "About 600",
              correct: false,
              explanation:
                "10 million × 50 is 500 million a day; divided by about 86,400 seconds that is nearer 5,800 a second, ten times more.",
            },
            {
              text: "About 5,800",
              correct: true,
              explanation:
                "10 million × 50 = 500 million requests a day, and 500 million ÷ 86,400 ≈ 5,800 a second. With the rounded 100,000 seconds, 5,000: close enough.",
            },
            {
              text: "About 58,000",
              correct: false,
              explanation:
                "That would be 500 requests per user per day. Check the zeros: 500 million ÷ about 100,000 is about 5,000.",
            },
          ],
        },
      },
      {
        title: "Plan for the peak",
        body: `Traffic is not flat: most apps are busiest in the evening and quietest at night. As a rough rule, peaks are often two to three times the average, and the design has to handle the peak. Servers also need headroom: the latency lesson showed the slowest requests suffer as a server passes about 70 to 80% busy.`,
        question: {
          prompt:
            "The same app peaks at three times its average, about 17,400 requests a second. Each server can handle about 1,600 a second at full use. How many servers should it plan for, keeping each under about 70% busy?",
          options: [
            {
              text: "About 4",
              correct: false,
              explanation:
                "That covers the average, 5,800 a second, at full use; the peak is three times that, and full use leaves no headroom.",
            },
            {
              text: "About 11",
              correct: false,
              explanation:
                "17,400 ÷ 1,600 ≈ 11 runs every server at 100% at the peak, where queues and slow requests pile up.",
            },
            {
              text: "About 16",
              correct: true,
              explanation:
                "At 70%, each server takes about 1,600 × 0.7 ≈ 1,100 a second, and 17,400 ÷ 1,100 ≈ 16. Teams usually add a little more so the system survives losing a server or two.",
            },
          ],
        },
      },
      {
        title: "Storage",
        body: `Storage estimates multiply how much is added per day by how long it is kept, and then by the number of copies kept for safety, often three.`,
        question: {
          prompt:
            "10 million users each upload 2 photos a day of about 200 KB. How much new photo storage is that per day, before copies?",
          options: [
            {
              text: "About 4 GB",
              correct: false,
              explanation:
                "20 million photos × 200 KB is 4 billion KB, which is 4 TB, a thousand times more.",
            },
            {
              text: "About 4 TB",
              correct: true,
              explanation:
                "10 million × 2 × 200 KB = 4,000,000,000 KB = 4 TB a day. Over a year that is about 1.5 PB, and with three copies about 4.4 PB: far beyond one machine, so the photos belong in object storage built for that.",
            },
            {
              text: "About 40 TB",
              correct: false,
              explanation: "Recount the zeros: 20 million × 200 KB = 4 billion KB = 4 TB.",
            },
          ],
        },
      },
      {
        title: "Numbers worth knowing",
        body: `A few approximate figures make estimates faster; exact values depend on hardware, so treat them as orders of magnitude. Reading from memory takes about 100 nanoseconds. A random read from an SSD takes about 100 microseconds, a thousand times longer. A round trip between machines in one data centre takes about half a millisecond, and between continents about 100 milliseconds or more.

So a request that makes ten database calls in sequence across a data centre spends about 5 ms just waiting on the network, and a user on another continent waits at least 100 ms for any answer, which is why services put copies of data near their users.`,
      },
    ],
  },
  {
    id: "lesson-19-interview-approach",
    title: "Approaching a design interview",
    level: 8,
    summary:
      "A way through an open-ended design question: requirements, estimates, a simple design, then its bottlenecks.",
    concepts: ["interviews", "requirements", "trade-offs"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "An open question",
        body: `Design interviews start with something like "design a URL shortener" and leave nearly everything open. The interviewer is less interested in one right answer than in how you reason: what you ask, what you assume, how you size the problem, and how you weigh trade-offs.

A common shape for the conversation: clarify requirements, estimate the scale, sketch the interface and data, draw a simple design that works, then find its bottlenecks and improve them, explaining each trade-off.`,
      },
      {
        title: "Start with questions",
        body: `Requirements come in two kinds. **Functional** ones say what the system does: shorten a link, redirect to it, maybe expire links or count clicks. **Non-functional** ones say how well: how many users, how fast redirects must be, whether a redirect can ever fail.`,
        question: {
          prompt: 'The interviewer says: "Design a URL shortener." What is the best first move?',
          options: [
            {
              text: "Ask how many links are created and followed per day, whether links expire or are custom, and how fast and available redirects must be.",
              correct: true,
              explanation:
                "These answers decide the design: a few thousand redirects a day fit one server, billions need caching and sharding. Asking also shows you design for requirements, not for a favourite architecture.",
            },
            {
              text: "Start drawing load balancers, caches and a sharded database right away.",
              correct: false,
              explanation:
                "Without knowing the scale, you might build far too much or too little, and the interviewer cannot see why you chose any of it.",
            },
            {
              text: "Choose the database product first.",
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
        question: {
          prompt:
            "Redirects for a URL shortener are read about 100 times for every link created, and some links are far more popular than others. Which improvement should come first, once the basic design is drawn?",
          options: [
            {
              text: "A cache in front of the database for redirects, since reads dominate and popular links repeat.",
              correct: true,
              explanation:
                "Reads outnumber writes 100 to 1 and popularity is skewed, which is exactly what a cache serves well. It cuts database load and redirect latency cheaply, as the caching lessons showed.",
            },
            {
              text: "Sharding the database by link id.",
              correct: false,
              explanation:
                "Sharding may come later for very large data, but it is costly; a cache solves the read load first.",
            },
            {
              text: "Multi-leader replication across regions.",
              correct: false,
              explanation:
                "It speeds up writes far from the leader at the cost of conflicts, and writes are the rare operation here.",
            },
          ],
        },
      },
      {
        title: "Talk about trade-offs",
        body: `Every choice gives something up, and naming what is the heart of a good answer: a cache adds staleness and a new failure mode; replicas add replication lag; sharding makes queries across shards harder. Saying "I would do X, which costs Y; if the requirement were Z, I would choose W instead" shows judgement.

The problems in this app follow the same path: each starts with a story and targets, and the check plays the role of the interviewer's follow-up questions with traffic that is a bit higher than the story's.`,
        question: {
          prompt:
            "You add read replicas to take load off the database. What is the most important trade-off to mention?",
          options: [
            {
              text: "Replicas trail the primary, so a user may not see their own change right away unless reads after a write go to the primary.",
              correct: true,
              explanation:
                "Replication lag is the core cost of replicas. Naming it, and how to handle read-your-writes, is what turns a list of components into a reasoned design.",
            },
            {
              text: "Replicas make writes faster.",
              correct: false,
              explanation:
                "Writes still all go to the primary, and each replica must apply every one of them; replicas help reads, not writes.",
            },
            {
              text: "Replicas remove the need for backups.",
              correct: false,
              explanation:
                "A replica copies mistakes too: a bad delete reaches every replica within moments. Backups protect against that; replicas do not.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-48-api-design",
    title: "Designing an API",
    level: 8,
    summary:
      "How to page through long lists without repeating or skipping items, and how to change an API without breaking the apps that already use it.",
    concepts: ["api-design", "pagination", "cursors", "versioning", "backward-compatibility"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Pages of a feed",
        body: `An [[api|API]] is the set of requests a service accepts, which apps are written against. Lists are returned in pages ([[pagination]]) so no answer is huge. The simplest way is an offset: page 2 is "skip 5, take 5".

The diagram loads page 1 of a newest-first feed, then two new posts arrive before page 2 loads.`,
        widget: "pagination",
        question: {
          prompt: "With an offset, two new posts arrive between the pages. What does the reader see?",
          options: [
            {
              text: "Two posts from page 1 again at the top of page 2, because everything moved down by two.",
              correct: true,
              explanation:
                "Skip 5 now skips the two new posts and three old ones, so posts 17 and 16 come back. A deleted post does the opposite: everything moves up and one post is never shown. Try it in the diagram.",
            },
            {
              text: "The two new posts on page 2.",
              correct: false,
              explanation:
                "The new posts are at the very top of the feed, on page 1, which the reader already loaded.",
            },
            {
              text: "Exactly the next five posts.",
              correct: false,
              explanation: "Only if nothing changed between the two requests, which on a busy feed is rare.",
            },
          ],
        },
      },
      {
        title: "Cursors",
        body: `[[cursorPagination|Cursor pagination]] asks for the next page by where the last one ended: "5 posts older than post 16". The answer carries a cursor, usually an opaque string, that the app sends back for the next page. Switch to the cursor in the diagram and try both changes.`,
        widget: "pagination",
        question: {
          prompt: "Why do large services prefer cursors, besides avoiding repeats?",
          options: [
            {
              text: "A deep offset makes the database read and throw away every row before the page; a cursor starts at the page through an index.",
              correct: true,
              explanation:
                "Page 1,000 with an offset reads 5,000 rows to show 5, and it gets slower the deeper the reader goes. With a cursor, every page costs the same.",
            },
            {
              text: "Cursors let the reader jump straight to page 1,000.",
              correct: false,
              explanation:
                "That is the one thing offsets do better. A cursor can only continue from a page already seen, which suits infinite scrolling, not numbered pages.",
            },
            {
              text: "Cursors use less network.",
              correct: false,
              explanation: "The pages are the same size either way.",
            },
          ],
        },
      },
      {
        title: "Changing an API",
        body: `Once apps use an API, changing it is like the schema migrations earlier: old app versions stay installed on phones for months. A change is [[backwardCompatible|backward compatible]] if those apps keep working: adding an optional field is; removing or renaming one is not.`,
        widget: "pagination",
        question: {
          prompt: "The team wants to rename the field user_name to display_name. How is it done safely?",
          options: [
            {
              text: "Add display_name next to user_name, move apps over, and remove user_name only once no supported app reads it.",
              correct: true,
              explanation:
                "It is the same expand and contract as for a database column. Request logs show which app versions still read the old field; some APIs instead publish a new version, such as /v2/, and run both for a while.",
            },
            {
              text: "Rename it, and ask users to update the app.",
              correct: false,
              explanation:
                "Many users update late or never; their app would break the moment the field disappears.",
            },
            {
              text: "Rename it in the database and keep the API as it is.",
              correct: false,
              explanation:
                "That changes the storage, not the API. It is often fine, but the question is how to change what apps see.",
            },
          ],
        },
      },
      {
        title: "Retries and limits",
        body: `Two more choices every API needs. Requests will be retried, by apps or by the network, so changes should be safe to repeat: an [[idempotency]] key on each payment or order lets the server recognise a repeat. And to protect the service, each client gets a quota, enforced by [[rateLimiting|rate limiting]], with a clear answer (HTTP 429) when it is used up.`,
        widget: "pagination",
        question: {
          prompt: "Many companies share one API. What stops one of them from slowing it down for everyone?",
          options: [
            {
              text: "A quota per company, enforced by a rate limiter, so each one can use only its share.",
              correct: true,
              explanation:
                "This is the multi-tenant version of a bulkhead: each tenant's usage is capped, so a runaway script at one company cannot use up the capacity the others need. Large tenants can buy a bigger quota.",
            },
            {
              text: "Adding servers whenever one company sends more.",
              correct: false,
              explanation:
                "It helps until the next spike, and lets one company decide everyone's costs. A quota keeps each tenant within its share.",
            },
            {
              text: "Nothing is needed; load balancers spread the traffic.",
              correct: false,
              explanation:
                "They spread it over the servers, but one company's flood still uses up the capacity of all of them.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
