import { type Lesson, LessonSchema } from "@sdi/schema";
import { design, paymentCallbacks } from "./designs";
import { drawing } from "./drawing";

/** Level 8: Putting it together. */
export const PUTTING_IT_TOGETHER: Lesson[] = [
  {
    id: "lesson-18-estimates",
    title: "Back-of-the-envelope estimates",
    level: 8,
    summary: "Turning users into requests per second, servers and storage with quick, rounded arithmetic.",
    concepts: ["estimation", "capacity-planning", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user one 0,0 50 requests a second
      service s 1.2,0 One small server
      one > s
      user many 0,1.5 50,000 a second
      service f1 1.2,1.2 Many servers
      service f2 1.2,1.9 More servers
      data d1 2.4,1.2 Shard 1
      data d2 2.4,1.9 Shard 2
      many > f1
      many > f2
      f1 > d1
      f2 > d2
    `),
    steps: [
      {
        title: "Why estimate",
        body: `Before drawing a design, it helps to know its size. 50 requests a second fits on one small server; 50,000 needs a fleet and probably a sharded database. A [[backOfTheEnvelope|back-of-the-envelope estimate]] finds which, with rounded numbers and a few minutes of arithmetic. Being within a factor of two or three is good enough: it is the order of magnitude that decides the design.

Two facts do most of the work. A day has 86,400 seconds, about 100,000. So 1 million requests a day is about 12 a second on average.`,
      },
      {
        title: "Users to requests",
        body: `Start from people and what they do, then divide by the seconds in a day.`,
        design: drawing(`
          user u 0,0 10 million people
          service r 1.24,0 Requests a day
          service s 2.49,0 Requests a second
          u > r : 50 requests each
          r > s : divided by 86,400
          note 1.24,0.8 One day has 24 × 60 × 60 = 86,400 seconds.
        `),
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
        design: drawing(`
          user avg 0,0 Average: 5,800/s
          user peak 0,1.4 Evening: 17,400/s
          service s 1.4,0.7 How many servers?
          avg > s
          peak > s : three times as many
          note 2.2,0.5 Each server: 1,600 a second when it has no time to spare at all.
        `),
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
        design: drawing(`
          user u 0,0 10 million people
          files d 1.29,0 New photos in a day
          files c1 2.49,-0.7 Copy 1
          files c2 2.49,0.2 Copy 2
          files c3 2.49,1.1 Copy 3
          u > d : 2 photos of 200 KB each
          d > c1
          d > c2
          d > c3
        `),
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
        body: `A few approximate figures make estimates faster; exact values depend on hardware, so treat them as orders of magnitude. Reading from memory takes about 100 nanoseconds. A random read from an SSD takes about 100 microseconds, a thousand times longer. A round trip between machines in one data center takes about half a millisecond, and between continents about 100 milliseconds or more.

So a request that makes ten database calls in sequence across a data center spends about 5 ms just waiting on the network, and a user on another continent waits at least 100 ms for any answer, which is why services put copies of data near their users.`,
        design: drawing(`
          service cpu 0,1.2 Server
          data mem 1.6,0 Memory: 100 ns
          data ssd 1.6,0.8 SSD: 100 µs
          service near 1.6,1.6 Same building: 0.5 ms
          service far 1.6,2.4 Next continent: 100 ms
          cpu > mem
          cpu > ssd : 1,000 × memory
          cpu > near : 5,000 × memory
          cpu > far : 1,000,000 × memory
        `),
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
              text: "Two posts from page 1 again, because everything moved down by two.",
              correct: true,
              explanation:
                "Skip 5 now skips the two new posts and three old ones, so posts 17 and 16 come back. A deleted post does the opposite: everything moves up and one post is never shown. Try it in the diagram.",
            },
            {
              text: "The two new posts at the top of page 2, and three older ones after them.",
              correct: false,
              explanation:
                "The new posts are at the very top of the feed, on page 1, which the reader already loaded.",
            },
            {
              text: "Exactly the five posts that come after the ones they have read.",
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
              text: "A deep offset makes the database read and throw away every row before the page.",
              correct: true,
              explanation:
                "Page 1,000 with an offset reads 5,000 rows to show 5, and it gets slower the deeper the reader goes. With a cursor, an index leads straight to the first row of the page, so every page costs the same.",
            },
            {
              text: "A cursor lets the reader jump straight to page 1,000 without loading the others.",
              correct: false,
              explanation:
                "That is the one thing offsets do better. A cursor can only continue from a page already seen, which suits infinite scrolling, not numbered pages.",
            },
            {
              text: "A cursor uses less of the network, since each page holds only what is new to the app.",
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
              text: "Add display_name next to it, move the apps over, and remove user_name last.",
              correct: true,
              explanation:
                "It is the same expand and contract as for a database column. Request logs show which app versions still read the old field; some APIs instead publish a new version, such as /v2/, and run both for a while.",
            },
            {
              text: "Rename it, and show everyone a message that asks them to update their app.",
              correct: false,
              explanation:
                "Many users update late or never; their app would break the moment the field disappears.",
            },
            {
              text: "Rename it in the database only, and keep the API exactly as it was before.",
              correct: false,
              explanation:
                "That changes the storage, not the API. It is often fine, but the question is how to change what apps see.",
            },
          ],
        },
      },
      {
        title: "Retries and limits",
        body: `Two more choices every API needs. Requests will be retried, by apps or by the network, so changes should be safe to repeat: an [[idempotency]] key on each payment or order lets the server recognize a repeat. And to protect the service, each client gets a quota, enforced by [[rateLimiting|rate limiting]], with a clear answer (HTTP 429) when it is used up.`,
        widget: "pagination",
        question: {
          prompt: "Many companies share one API. What stops one of them from slowing it down for everyone?",
          options: [
            {
              text: "A quota per company, enforced by a rate limiter, so each can use only its share.",
              correct: true,
              explanation:
                "This is the multi-tenant version of a bulkhead: each tenant's usage is capped, so a runaway script at one company cannot use up the capacity the others need. Large tenants can buy a bigger quota.",
            },
            {
              text: "More servers, added automatically whenever one of the companies sends more.",
              correct: false,
              explanation:
                "It helps until the next spike, and lets one company decide everyone's costs. A quota keeps each tenant within its share.",
            },
            {
              text: "The load balancer, which spreads each company's traffic over all the servers.",
              correct: false,
              explanation:
                "They spread it over the servers, but one company's flood still uses up the capacity of all of them.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-78-how-services-talk",
    title: "How clients and services talk",
    level: 8,
    summary:
      "What a new connection costs, when to use REST, gRPC or GraphQL, how a server can send news to a page, and why connections that stay open need care when you scale.",
    concepts: ["http", "grpc", "websockets", "polling", "load-balancing", "authentication"],
    unlockedComponents: [],
    startingDesign: drawing(`
      app phone 0,1.2 Phone
      service s1 1.73,0 Server
      service s2 1.73,0.8 Server
      service s3 1.73,1.6 Server
      service s4 1.73,2.4 Server
      phone > s1 : 1 connect (TCP): there and back
      phone > s2 : 2 encrypt (TLS): there and back
      phone > s3 : 3 the request: there and back
      note 2.41,-0.2 One and the same server, 100 ms away there and back.
      phone > s4 : 4 a second request
    `),
    steps: [
      {
        title: "Before the first byte",
        body: `Most requests travel over HTTP on top of TCP. TCP first agrees on a connection, which takes one round trip. [[tls|TLS]], which encrypts it, takes another in its current version. Only then does the request itself go out, for a third.`,
        question: {
          prompt:
            "A phone is 100 ms away from the server, there and back. The server answers in 5 ms. How long do a first and a second request on the same connection take?",
          options: [
            {
              text: "About 305 ms, then 105 ms.",
              correct: true,
              explanation:
                "The first pays three round trips, the second only its own. This is why apps and servers keep connections open and reuse them, and why a CDN helps even with answers it cannot keep: the setup happens with an edge nearby.",
            },
            {
              text: "About 105 ms for each of them.",
              correct: false,
              explanation:
                "That leaves out setting up the connection and the encryption, which cost two more round trips the first time.",
            },
            {
              text: "About 305 ms for each of them.",
              correct: false,
              explanation:
                "Only if the connection is closed after each request, which is what keeping it open avoids.",
            },
          ],
        },
      },
      {
        title: "Three styles of API",
        body: `**REST** has an address for each thing, such as /orders/42, and uses HTTP as it is: any client can call it and any cache can keep the answers. **[[grpc|gRPC]]** calls functions of another service with a shared definition of each message, in a compact binary form. With **[[graphql|GraphQL]]** the client writes which fields it wants, from several kinds of data, in one request.`,
        design: drawing(`
          app c1 0,0 Client
          service r 1.8,0 REST
          c1 > r : GET /orders/42
          service c2 0,1.2 Service
          service g 1.8,1.2 gRPC
          c2 > g : getOrder(42), in binary
          app c3 0,2.4 Client
          service q 1.8,2.4 GraphQL
          c3 > q : order 42: status, customer name
        `),
        question: {
          prompt:
            "Your own services call each other thousands of times a second, and a public API is used by hundreds of companies. What is the usual choice?",
          options: [
            {
              text: "gRPC between your own services, REST for the public.",
              correct: true,
              explanation:
                "Inside, both ends can share the definitions and gain from small, fast messages. Outside, what counts is that anyone can call it with any tool and read the answers. GraphQL earns its place when many different screens each need another mix of data.",
            },
            {
              text: "GraphQL for both, since it can answer any question in one request.",
              correct: false,
              explanation:
                "Between two services that know what they need, choosing fields adds work and no value. For the public, one request can ask for a huge amount, which makes limits harder.",
            },
            {
              text: "gRPC for both, since it is the fastest and has strict definitions.",
              correct: false,
              explanation:
                "Browsers cannot call it directly, and every outside company would need your definitions and tools.",
            },
          ],
        },
      },
      {
        title: "When the server has news",
        body: `HTTP waits for the client to ask. For news, the client can ask again and again (polling), ask once and let the server hold the request until there is something ([[longPolling|long polling]]), keep one answer open that the server adds to ([[serverSentEvents|server-sent events]]), or open a [[webSocket|WebSocket]], where both sides send at any time.`,
        design: drawing(`
          app a 0,0 Polling
          service s1 1.5,0 Server
          a > s1 : news? no. news? no. news?
          app b 0,1 Long polling
          service s2 1.5,1 Server
          b > s2 : news? ... wait ... yes
          app c 0,2 Server-sent events
          service s3 1.5,2 Server
          c > s3 : listening to one answer
          app d 0,3 WebSocket
          service s4 1.5,3 Server
          d > s4 : both send at any time
        `),
        question: {
          prompt: "A page shows live football scores to readers, who send nothing back. Which fits best?",
          options: [
            {
              text: "Server-sent events.",
              correct: true,
              explanation:
                "News flows one way, over ordinary HTTP, and the browser reconnects by itself. A WebSocket would work too, but its second direction goes unused, and you would write the reconnecting yourself.",
            },
            {
              text: "A WebSocket.",
              correct: false,
              explanation:
                "It is the right choice when both sides talk often, as in a chat, a game or a shared document. Here one side only listens.",
            },
            {
              text: "Polling every 100 ms.",
              correct: false,
              explanation:
                "Nearly every answer would say that nothing changed, at ten requests a second for each reader.",
            },
          ],
        },
      },
      {
        title: "What asking costs",
        body: `Polling is still the simplest: no open connections and nothing to reconnect. Whether it is good enough is a matter of arithmetic.`,
        design: drawing(`
          user u 0,0 100,000 open pages
          service s 1.4,0 Server
          data news 2.4,0 News: once a minute
          u > s : anything new? every 5 s
          s > news
        `),
        question: {
          prompt:
            "100,000 people keep a page open that asks for news every 5 seconds. News comes about once a minute. How much traffic is that, and how much of it is useful?",
          options: [
            {
              text: "20,000 requests a second, and about 1 in 12 brings news.",
              correct: true,
              explanation:
                "100,000 / 5 = 20,000. In a minute each page asks 12 times for one piece of news. Asking every 30 seconds cuts it to 3,300 a second, if news may be half a minute late. If not, open connections cost memory instead of requests.",
            },
            {
              text: "100,000 requests a second, all of them useful.",
              correct: false,
              explanation:
                "Each page asks once every 5 seconds, not every second, and most answers are empty.",
            },
            {
              text: "About 1,700 requests a second, one per page and minute.",
              correct: false,
              explanation: "That is how often there is news. The pages ask 12 times as often.",
            },
          ],
        },
      },
      {
        title: "Connections that stay",
        body: `A load balancer can work at two levels. At [[layer4Balancing|layer 4]] it shares out connections and does not look inside. At layer 7 it reads each request, so it can choose a server for every one of them, by address or by how busy the servers are.`,
        design: drawing(`
          service a 0,1.5 Orders service
          gateway lb 1.2,1.5 Layer 4 balancer
          service o1 2.4,0 Old server 1: full
          service o2 2.4,0.8 Old server 2: full
          service n1 2.4,1.8 New server 3
          service n2 2.4,2.6 New server 4
          service n3 2.4,3.4 New server 5
          a > lb : 2 connections, for days
          lb > o1
          lb > o2
        `),
        question: {
          prompt:
            "Two services talk gRPC over a few connections that stay open for days, through a layer 4 load balancer. You add three servers because the old ones are full. What happens?",
          options: [
            {
              text: "Nearly nothing: the open connections stay where they are, on the old servers.",
              correct: true,
              explanation:
                "A connection is assigned once. Balance the requests instead of the connections, with a layer 7 load balancer or in the client, or close connections now and then so that they are shared out again. Servers with many WebSockets have the same problem after a scale-up.",
            },
            {
              text: "The load spreads evenly over all of the servers within a few seconds.",
              correct: false,
              explanation:
                "It would if every request were assigned anew. At layer 4 only new connections are, and here there are none.",
            },
            {
              text: "The connections break, and the clients open new ones to all of the servers.",
              correct: false,
              explanation:
                "Adding servers does not touch existing connections, which is exactly the problem.",
            },
          ],
        },
      },
      {
        title: "Who is asking?",
        body: `Each request must prove who sent it. With a **session**, the client holds a random id and the server looks it up in a shared store. With a **[[signedToken|signed token]]**, such as a JWT, the user's id and an expiry time are in the token itself, and any server can check the signature without asking anyone.`,
        design: drawing(`
          app p1 0,0 Phone: session 8f2c
          service s1 1.2,0 Any server
          data store 2.4,0 Session store
          p1 > s1 : a random id
          s1 > store : whose is it?
          app p2 0,1.4 Phone: signed token
          service s2 1.2,1.4 Any server
          p2 > s2 : Ana, until 14:00
          note 1.9,1.3 Checks the signature by itself and asks nobody.
        `),
        question: {
          prompt: "A stolen phone must be logged out at once. Which is easier, and why?",
          options: [
            {
              text: "The session: delete it from the store, and the next request fails.",
              correct: true,
              explanation:
                "A signed token stays valid until it expires, wherever it is. That is why such tokens are given minutes to live, together with a longer-lived one that is looked up each time it is used to get the next: most requests need no lookup, and a logout takes effect within minutes.",
            },
            {
              text: "The signed token: set its expiry time to now, and it is over.",
              correct: false,
              explanation:
                "The token is on the phone, and changing it would break its signature. The server has no copy to edit.",
            },
            {
              text: "Neither: both of them stay valid until the time when they expire.",
              correct: false,
              explanation: "A session can: it lives in a store the servers read on every request.",
            },
          ],
        },
      },
      {
        title: "From a name to an address",
        body: `Before any of this, the browser has only a name, such as shop.example. The [[dns|DNS]] turns it into an address. The browser asks a resolver, usually run by the internet provider, which asks the servers responsible for the name and keeps the answer for as long as it may.`,
        design: drawing(`
  user b 0,0.7 Browser
  service r 1.1,0 Resolver
  service s 1.1,1.4 Load balancer
  service n 2.4,0 Servers for .example
  b > r : shop.example?
  r > n : who knows it?
  b > s : then: the request
`),
        question: {
          prompt:
            '"What happens when you open a web page?" is a well-known interview question. Which order is right?',
          options: [
            {
              text: "Look up the name, connect, agree on encryption, and send the request.",
              correct: true,
              explanation:
                "At every step, say what is kept so that it can be skipped the next time: the address, the connection, the files. The last step is often the longest, since a page refers to dozens of scripts and pictures.",
            },
            {
              text: "Agree on encryption, look up the name, connect, and send the request.",
              correct: false,
              explanation:
                "Encryption is agreed on with the server, so its address has to be known and a connection open.",
            },
            {
              text: "Send the request to the DNS, which looks up the server and passes it on.",
              correct: false,
              explanation:
                "The DNS only answers where the server is. The request itself never goes through it.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-85-webhooks",
    title: "Webhooks: being told when something happens",
    level: 8,
    summary:
      "Getting news from another company's system without asking all the time: answering at once, handling events that come twice, late or out of order, and knowing that they are real.",
    concepts: ["webhooks", "http", "idempotency", "retries", "background-work", "api-design"],
    unlockedComponents: ["queue", "worker"],
    startingDesign: drawing(`
      service shop1 0,0 Shop
      external p1 1.6,0 Payment provider
      shop1 > p1 : paid? paid? paid? 10,000 times
      external p2 0,1.4 Payment provider
      service shop2 1.6,1.4 Shop
      p2 > shop2 : transfer 81 has been paid
      note 2.4,-0.2 Asking.
      note 2.4,1.2 Being told: a webhook.
    `),
    steps: [
      {
        title: "Asking, or being told",
        body: `A shop takes payments through another company. A bank transfer can take from seconds to days, and the shop wants to ship as soon as the money is there. It could ask the provider about every open payment again and again. Or it gives the provider an address, and the provider sends a request there when something happens: a [[webhook]].`,
        question: {
          prompt:
            "10,000 transfers are open at any time, and each changes once in two days. Asking about all of them once a minute, how many answers bring news?",
          options: [
            {
              text: "About 1 in 3,000.",
              correct: true,
              explanation:
                "Two days are 2,880 minutes, so each transfer is asked about 2,880 times for one change. That is 170 requests a second to learn of about 200 changes an hour, each still up to a minute late. With a webhook there is one request per change, moments after it.",
            },
            {
              text: "About 1 in 60.",
              correct: false,
              explanation:
                "That would mean that every transfer changes once an hour. They change once in two days.",
            },
            {
              text: "About half of them.",
              correct: false,
              explanation:
                "Nearly every answer says that nothing has happened. That is the trouble with asking.",
            },
          ],
        },
      },
      {
        title: "The provider is waiting",
        body: `This shop does the work right away: for each event, its receiver books the order in a warehouse system, which takes most of a second, and only then answers. The provider sends 50 events a second. It waits one second for an answer, and sends an event again when none came.`,
        design: paymentCallbacks(false),
        task: {
          instruction:
            "Press play for ten seconds. Compare how many events the provider sends with how many bookings reach the warehouse.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", above: 10 },
            ],
          },
          feedback: `The provider has 50 events a second to tell, and the warehouse gets about 75 bookings. Whenever a booking takes longer than a second, the provider takes it for a failure and sends the event again, although the first booking goes through. The shop's own server is almost idle.`,
        },
      },
      {
        title: "Say thanks first",
        body: `The provider only wants to know that the event has arrived. So the receiver should store it somewhere safe, answer, and leave the work for later. A queue and a [[worker]] do that. The worker mostly waits for the warehouse, so each of its cores stands for one booking it can have open at a time.`,
        design: paymentCallbacks(false),
        task: {
          instruction:
            "Remove the connection from the receiver to the warehouse. Add a queue and a worker, and connect the receiver to the queue, the queue to the worker and the worker to the warehouse. Set the worker's cores to 100 and watch for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "queue" },
              { kind: "connection", from: "queue", to: "worker" },
              { kind: "connection", from: "worker", to: "external_service" },
              { kind: "connectionBetween", from: "receiver", to: "warehouse", exists: false },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", below: 1 },
              { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 1000 },
            ],
          },
          feedback: `The provider gets its answer in a few milliseconds and sends nothing twice, and the warehouse is as slow as before without anyone noticing. The answer now means "I have it", not "it is done", so the queue must keep what it is given.`,
          example: paymentCallbacks(true),
        },
      },
      {
        title: "The same event twice",
        body: `Answering fast makes repeats rare, not impossible. The receiver can store an event and lose the connection before its answer arrives. The provider cannot tell this from an event that was never received, so it sends it again: delivery is [[atLeastOnce|at least once]].`,
        question: {
          prompt: "How does the shop avoid shipping an order twice?",
          options: [
            {
              text: "It keeps the id of every event it has handled, and skips one it has seen.",
              correct: true,
              explanation:
                "Providers give each event an id that stays the same when it is sent again. Save the id in the same transaction as the change it causes, with a unique constraint, so that two copies arriving together cannot both get through. This makes the receiver [[idempotency|idempotent]].",
            },
            {
              text: "It skips an event that has the same contents as an earlier one.",
              correct: false,
              explanation:
                "A customer can really pay the same amount twice. Equal contents do not mean that it is the same event; the id does.",
            },
            {
              text: "It asks the provider to send each of the events exactly once.",
              correct: false,
              explanation:
                "Nobody can promise that over a network where answers get lost. The provider can only choose between maybe never and maybe twice.",
            },
          ],
        },
      },
      {
        title: "Events in the wrong order",
        body: `A payment succeeds and is refunded a minute later. The first event could not be delivered, and by the time it is tried again, the refund has already arrived. The shop handles "refunded" and then "succeeded".`,
        question: {
          prompt: "What is the safest way to end up with the right status?",
          options: [
            {
              text: "Treat an event as a hint that something changed, and ask the provider for the payment's current state.",
              correct: true,
              explanation:
                "Whatever the order of the events, the state that is fetched is the newest. If fetching each time is too much, compare a version or time in the event with what is stored, and ignore older ones.",
            },
            {
              text: "Store whatever the event that arrived last says, since it must be the newest one.",
              correct: false,
              explanation:
                "Then the refunded payment ends as succeeded, and the shop ships an order nobody paid for.",
            },
            {
              text: "Wait a few minutes before handling any event, so that late ones can catch up.",
              correct: false,
              explanation:
                "It makes every order slower, and an event can be late by hours when the receiver was down.",
            },
          ],
        },
      },
      {
        title: "Anyone can send a request",
        body: `The address of a webhook is on the public internet. Somebody who finds it can send "payment 4711 succeeded" for an order they never paid. So the provider and the shop share a secret. The provider computes a signature from the secret and the request's contents and sends it along, and the shop computes it again and compares.`,
        question: {
          prompt:
            "An attacker records a real, correctly signed event and sends it again a week later. What stops it?",
          options: [
            {
              text: "The time of sending is part of what is signed, and the shop refuses events older than a few minutes.",
              correct: true,
              explanation:
                "The attacker cannot change the time without breaking the signature, and the provider signs anew with every try of its own. Within those minutes, the list of handled ids catches the copy.",
            },
            {
              text: "The signature, which is valid only the first time that the shop has checked it.",
              correct: false,
              explanation:
                "The same contents and secret always give the same signature. By itself it proves who wrote the event, not that it is new.",
            },
            {
              text: "The encryption of the connection, which keeps others from sending on the same one.",
              correct: false,
              explanation:
                "It keeps others from reading along, which makes recording hard. But a copy that leaked in another way, such as through a log file, would be accepted.",
            },
          ],
        },
      },
      {
        title: "When the shop is down",
        body: `One night the shop's receiver is broken for six hours. The provider keeps trying, with longer and longer waits, and most providers go on for a day or more before they give up.`,
        question: {
          prompt: "How can the shop be sure that it has missed nothing, even after a longer outage?",
          options: [
            {
              text: "Once a day, it compares the provider's list of recent payments with its own.",
              correct: true,
              explanation:
                "This is called reconciliation. Webhooks make it fast, and the comparison makes it complete: it finds events given up on, and mistakes in the shop's own handling too. Any system that gets its news from another one needs such a safety net.",
            },
            {
              text: "It relies on the retries, since the provider repeats what was not confirmed.",
              correct: false,
              explanation:
                "They cover short outages. After the last try an event is gone, and nothing on the shop's side shows that it ever existed.",
            },
            {
              text: "It runs two receivers in different zones, so that one of them is always up.",
              correct: false,
              explanation:
                "It should, but a faulty release or a full database breaks both. How often something fails can be lowered, not made zero.",
            },
          ],
        },
      },
      {
        title: "On the sending side",
        body: `Now you are the provider, and 5,000 companies have given you an address. One of them has a server that takes 30 seconds to fail, and it is owed 40,000 events.`,
        question: {
          prompt: "All events go through one queue and 50 workers. What happens to the other companies?",
          options: [
            {
              text: "Their events wait, since most workers are busy waiting for the slow server.",
              correct: true,
              explanation:
                "Limit how many calls each company may have open, give up on an answer after a few seconds, and after many failures in a row stop trying for a while, as a [[circuitBreaker|circuit breaker]] does. Then one broken address costs only its owner. It is the same trouble as [[bulkhead|one part that hangs]] inside a system of your own.",
            },
            {
              text: "Nothing, because each of the events is a job of its own in the queue.",
              correct: false,
              explanation:
                "The jobs are separate, but the workers are shared. 50 calls that take 30 seconds each keep all of them busy.",
            },
            {
              text: "They get the slow company's events, since any worker takes any job.",
              correct: false,
              explanation:
                "Each job carries its own address. The events go to the right place, only much too late.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-82-signing-in",
    title: "Signing in and permissions",
    level: 8,
    summary:
      "How to store passwords, where to keep sessions, how signing in through another company works, and where to check what a user may do.",
    concepts: ["authentication", "authorization", "sessions", "passwords", "oauth", "encryption"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user ana 0,0.7 Ana, signed in
      service shop 1.2,0.7 Shop
      data o1 2.4,0 Order 42: Ana's
      data o2 2.4,1.4 Order 43: Ben's
      ana > shop : /orders/43
      shop > o1
      shop > o2
      note 1.2,1.6 Who is this? Ana. That question is answered.
    `),
    steps: [
      {
        title: "Two different questions",
        body: `Every request raises two questions. **Authentication** asks who is calling. **[[authorization|Authorization]]** asks whether that person may do this. A design that answers only the first one leaks data to its own users.`,
        question: {
          prompt:
            "Ana is signed in and opens /orders/42, her own order. She changes the address to /orders/43 and sees the order of a stranger. What is missing?",
          options: [
            {
              text: "A check that order 43 belongs to the user who asks for it.",
              correct: true,
              explanation:
                "The app knows who Ana is, and never asks whether the order is hers. This is one of the most common security holes in web services. Every read and write of an item needs the check, such as adding the user's id to the query.",
            },
            {
              text: "A stronger way of signing in, such as a second factor.",
              correct: false,
              explanation:
                "Ana signed in properly, and a second factor would confirm the same person. The app has to limit what that person can reach.",
            },
            {
              text: "Order numbers that are long, random and cannot be guessed.",
              correct: false,
              explanation:
                "Random ids make guessing harder, which is a useful extra. But ids end up in links, emails and logs, and whoever has one would still get in.",
            },
          ],
        },
      },
      {
        title: "Storing passwords",
        body: `A database can leak, so it never holds the passwords themselves. It holds a [[passwordHash|hash]] of each: easy to compute from the password, practically impossible to turn back. Each user gets a random **salt** that is mixed in, so that two people with the same password have different hashes.

The hash is slow on purpose. For someone who signs in, a quarter of a second is nothing. For someone who tries billions of guesses on a stolen copy, it is what stops them.`,
        design: drawing(`
          user ana 0,0 Ana: "sunflower"
          user ben 0,1.2 Ben: "sunflower"
          service h 1.2,0.6 Slow hash
          data ra 2.4,0 Ana: salt k3, 91f0...
          data rb 2.4,1.2 Ben: salt x8, 5ad2...
          ana > h : + salt k3
          ben > h : + salt x8
          h > ra
          h > rb
          note 1.15,1.5 250 ms of one CPU core for each.
        `),
        question: {
          prompt:
            "One hash takes 250 ms of a CPU core. On Monday morning, 80 people a second sign in. How many cores does that keep busy?",
          options: [
            {
              text: "20 cores",
              correct: true,
              explanation:
                "80 × 0.25 s = 20 seconds of work every second. Signing in can cost more CPU than the rest of an app, so it often gets its own servers and a limit on attempts, which also slows down password guessing.",
            },
            {
              text: "1 core",
              correct: false,
              explanation:
                "One core finishes 4 hashes a second. The request is small, the work behind it is not.",
            },
            {
              text: "320 cores",
              correct: false,
              explanation:
                "That multiplies by 4 instead of dividing: one core does 4 hashes a second, so 80 need 80 / 4.",
            },
          ],
        },
      },
      {
        title: "Where sessions live",
        body: `After signing in, the browser holds a random session id and sends it with every request. The server has to find the session that belongs to it.`,
        design: drawing(`
          user ana 0,1.2 Ana: session 8f2c
          gateway lb 1,1.2 Load balancer
          service s1 2.2,0 Server 1
          service s2 2.2,0.8 Server 2: has 8f2c
          service s3 2.2,1.6 Server 3
          service s4 2.2,2.4 Server 4
          ana > lb
          lb > s1 : any of the four
          lb > s2 : any of the four
          lb > s3 : any of the four
          lb > s4 : any of the four
        `),
        question: {
          prompt:
            "Each server keeps sessions in its own memory. A load balancer sends every request to any of four servers. What do users notice?",
          options: [
            {
              text: "They appear signed out on most requests, since three servers do not know them.",
              correct: true,
              explanation:
                "Sessions belong in a store that all servers share, usually an in-memory one. Always sending a user to the same server hides the problem, until that server restarts and signs out everyone on it.",
            },
            {
              text: "Nothing, since the browser sends the session id along with every request.",
              correct: false,
              explanation:
                "The id is only a key. A server that does not hold the session cannot tell whose it is.",
            },
            {
              text: "Requests get slower, since the servers have to ask each other for the session.",
              correct: false,
              explanation:
                "Servers do not do that by themselves. A server that does not find the session treats the user as signed out.",
            },
          ],
        },
      },
      {
        title: "When the session store stops",
        body: `Every request now depends on the session store. An app reads sessions from a cache that has no copy on disk and no replica.`,
        design: drawing(`
          user u 0,0 200,000 signed in
          service s 1.2,0 Servers
          data c 2.4,0 Session cache: empty
          u > s : every request
          s > c : whose session is this?
          note 2.4,0.8 In memory only, on one machine. It has just been restarted.
        `),
        question: {
          prompt: "The cache restarts empty. What happens, and what would prevent it?",
          options: [
            {
              text: "Everyone is signed out at once. Keep the sessions in a store with a replica.",
              correct: true,
              explanation:
                "This cache is the only place that has the data, so it is not really a cache. The wave of sign-ins makes it worse, because each one costs a slow password hash.",
            },
            {
              text: "Nothing that users notice. A cache fills itself again as requests come in.",
              correct: false,
              explanation:
                "It does when there is something behind it to read from. Here the sessions existed nowhere else.",
            },
            {
              text: "The first request of each user is slower. Fill the cache before it goes live.",
              correct: false,
              explanation:
                "That would be the case with a database behind the cache, which is one of the ways to fix this design.",
            },
          ],
        },
      },
      {
        title: "Signing in through another company",
        body: `"Sign in with…" uses [[oauth|OAuth]] together with OpenID Connect. The app sends the browser to the other company's page, where the user signs in and agrees. The browser returns with a short-lived **code**. The app's server exchanges the code for tokens, directly with the other company and with a secret that only the server knows.`,
        design: drawing(`
          app b 0,0.8 Browser
          external g 1.4,0 The other company
          service s 1.4,1.6 The app's server
          b > g : 1 signs in and agrees
          b > s : 2 brings back a code
          note 2.2,0.7 3 The server and the other company talk directly: code and secret for tokens.
        `),
        question: {
          prompt: "Why does the browser bring back a code, and not the token itself?",
          options: [
            {
              text: "What passes through the browser can leak. The code is useless without the server's secret.",
              correct: true,
              explanation:
                "The token travels from server to server. Apps without a server of their own, such as mobile apps, cannot keep a secret and prove in another way that they are the one who asked: with a random value made for each sign-in, called PKCE.",
            },
            {
              text: "The token is too long for an address in the browser, so a short code has to stand in for it.",
              correct: false,
              explanation:
                "It would usually fit. An older variant did send it that way, and is no longer recommended because it leaked.",
            },
            {
              text: "The app should never learn who the user is, and the token would tell it their name.",
              correct: false,
              explanation:
                "Learning that is the purpose. What the app never sees is the user's password at the other company.",
            },
          ],
        },
      },
      {
        title: "Where to check permissions",
        body: `Behind an [[apiGateway|API gateway]] there are many services. The gateway can check the session or token once, and pass on the id of the user.`,
        design: drawing(`
          user u 0,0.8 Ana
          gateway g 1,0.8 API gateway
          service d 2.2,0 Documents
          service b 2.2,0.8 Billing
          service s 2.2,1.6 Search
          u > g : edit document 9
          g > d : user 7, document 9
          g > b
          g > s
          note 1,1.6 Session checked: this is user 7.
        `),
        question: {
          prompt: "Who should decide whether this user may edit this document?",
          options: [
            {
              text: "The service that owns the documents.",
              correct: true,
              explanation:
                "It knows the owner, the people it was shared with and its state. The gateway answers who is calling and can turn away whole groups, such as visitors without an account from admin pages.",
            },
            {
              text: "The gateway, so that the check exists in one place only.",
              correct: false,
              explanation:
                "It would need the sharing rules of every document, from every service, and a change to any of them would mean changing the gateway.",
            },
            {
              text: "The page in the browser, by hiding the edit button.",
              correct: false,
              explanation:
                "That is good for the user and no protection at all: anyone can send the request without the page.",
            },
          ],
        },
      },
      {
        title: "Permissions that change",
        body: `Checking permissions on every request adds load, so services often [[cache]] the answers for a while.`,
        design: drawing(`
          user e 0,0.7 Dismissed at 12:00
          service s 1.2,0.7 Service
          data c 2.4,0 Cached: may read
          data p 2.4,1.4 Permissions: none
          e > s : 12:04, a request
          s > c : kept for 10 minutes
          s > p : only when not cached
        `),
        question: {
          prompt:
            "Answers are cached for 10 minutes. An employee is dismissed, and their access is removed at 12:00. What is the risk, and a sensible answer to it?",
          options: [
            {
              text: "They may keep access until 12:10. Clear the entry when access is removed.",
              correct: true,
              explanation:
                "A stale profile picture is harmless, a stale permission is not. The time an answer is kept is the longest time that removed access can still work, so it is a security decision as well as a performance one.",
            },
            {
              text: "They lose access at 12:00. The cache notices that the permission has changed.",
              correct: false,
              explanation:
                "A cache keeps what it has until the entry expires or something clears it. Nothing tells it by itself.",
            },
            {
              text: "They may keep access for good. Permissions must never be kept in a cache.",
              correct: false,
              explanation:
                "Access ends when the entry expires. Caching is reasonable with a short time, and the most sensitive actions can skip the cache.",
            },
          ],
        },
      },
      {
        title: "Encryption, and what it covers",
        body: `Data is encrypted **in transit**, with [[tls|TLS]] between client and server and also between services, so that nobody on the way can read it. It is encrypted **at rest**, on disks and in backups.

Services should not trust a request just because it comes from inside the network. Each one proves its identity to the others and gets only the access it needs, so that one broken service does not open all the rest.`,
        design: drawing(`
          app c 0,0 Client
          service a 1.2,0 App
          service b 2.4,0 Other service
          data d 2.4,1.4 Database
          c > a : TLS
          a > b : TLS, and who I am
          a > d : TLS, runs queries
          note 1.55,1.9 On disk, everything in this database is encrypted.
        `),
        question: {
          prompt:
            "The database is encrypted at rest. An attacker finds a bug in the app that lets them run their own queries. Does the encryption help?",
          options: [
            {
              text: "No: the database decrypts the data for any query that it accepts.",
              correct: true,
              explanation:
                "Encryption at rest protects a stolen disk or a copied backup. Against a broken app, what helps is an account with few rights, and encrypting the most sensitive fields with a key that this app does not hold.",
            },
            {
              text: "Yes: the attacker gets rows, but everything in them is encrypted.",
              correct: false,
              explanation:
                "The queries run through the app's own connection, and the database returns readable rows, as it does for the app.",
            },
            {
              text: "Yes, as long as the app's connection to the database uses TLS too.",
              correct: false,
              explanation:
                "TLS stops someone from listening between the app and the database. This attacker does not listen, they ask.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-98-attacks-and-abuse",
    title: "Attacks and abuse",
    level: 8,
    summary:
      "What a design must expect from people who mean harm: input that turns into commands, stolen passwords, floods, expensive requests, leaked keys, and bots that buy everything.",
    concepts: ["security", "rate-limiting", "authorization"],
    unlockedComponents: [],
    startingDesign: drawing(`
  user u 0,0 A visitor
  service a 1.1,0 App: joins text
  data d 2.4,0 Database
  u > a : name' or 'a' = 'a
  a > d : one piece of text
`),
    steps: [
      {
        title: "Text that becomes a command",
        body: `A page searches orders by name. The app builds its query by joining text: "… where name = '" + what the user typed + "'". Someone types a quote and then a piece of SQL.`,
        question: {
          prompt: "The page now lists all orders of all customers. What is the right fix?",
          options: [
            {
              text: "Send the query and the values separately, so that no value is read as a command.",
              correct: true,
              explanation:
                "These are parameterized queries, and every database library has them. The rule is the same for web pages, shell commands and file names: data from outside must not end up where code is expected. The attack is called **SQL injection**, and it is decades old and still common.",
            },
            {
              text: "Remove quotes and other special characters from everything that users type in.",
              correct: false,
              explanation:
                "Then O'Brien cannot search for their own name, and there are ways around such a filter. The mistake is mixing text and commands at all.",
            },
            {
              text: "Hide the search from visitors who are not signed in, so that each user is known.",
              correct: false,
              explanation: "An attacker can sign up. Every user would still be able to read all orders.",
            },
          ],
        },
      },
      {
        title: "Keys from another house",
        body: `Another website lost a million names with passwords. Many people use the same password everywhere, so attackers try all of them here. The tries come from 50,000 addresses, about 20 from each.`,
        design: drawing(`
  user a 0,0.7 50,000 addresses
  service s 1.3,0.7 Sign-in
  data d 2.49,0.7 Accounts
  a > s : 20 tries from each
  s > d
`),
        question: {
          prompt: "The sign-in allows 100 tries an hour from each address. What does help?",
          options: [
            {
              text: "Refusing passwords known to have leaked, and asking for a second factor.",
              correct: true,
              explanation:
                "No single address does anything unusual, so a limit for each address sees nothing. All together, failures jump from 5% to 95%, which an alert can catch. Then ask for a puzzle or a code by email, only while it lasts.",
            },
            {
              text: "A lower limit for each address, such as ten tries an hour instead of 100.",
              correct: false,
              explanation:
                "The attacker takes more addresses, and offices where hundreds of people share one address are locked out.",
            },
            {
              text: "Locking an account after three wrong tries, until its owner writes in.",
              correct: false,
              explanation:
                "Here each account is tried only once or twice. It would also let anyone lock out anyone else, by typing three wrong passwords.",
            },
          ],
        },
      },
      {
        title: "More than the line can carry",
        body: `Thousands of infected cameras and routers send 500 Gbit of nonsense a second to the shop's address. The shop's connection carries 10. This is a [[ddos|DDoS attack]].`,
        design: drawing(`
  user a 0,0 Attack: 500 Gbit/s
  user c 0,1.4 Customers
  service l 1.4,0.7 Line: 10 Gbit/s
  service s 2.49,0.7 Servers: idle
  a > l
  c > l
  l > s
`),
        question: {
          prompt: "Where can this be stopped?",
          options: [
            {
              text: "Before the line, by a network large enough to filter it, such as a CDN.",
              correct: true,
              explanation:
                "A CDN spreads the flood over hundreds of places and passes on only real requests. The shop's own address must then stay secret and accept nothing but the CDN, or the attacker goes around it. Arrange this before it is needed.",
            },
            {
              text: "At the servers, with a firewall in front that drops all of the nonsense.",
              correct: false,
              explanation:
                "The servers are not the trouble. The line in front of them is full, whatever happens behind it.",
            },
            {
              text: "At the load balancer, by adding servers until all of it can be answered.",
              correct: false,
              explanation: "They are idle already. Nothing useful reaches them.",
            },
          ],
        },
      },
      {
        title: "Few, but expensive",
        body: `Another attacker sends only 50 requests a second, no more than a busy customer. Each asks for a report over ten years, which takes 2 seconds of a database core. The database has 16 cores.`,
        design: drawing(`
  user a 0,0 50 requests a second
  service s 1.1,0 App
  data d 2.4,0 16 cores
  a > s
  s > d : 2 seconds of a core
`),
        question: {
          prompt: "The gateway counts requests and lets them all through. What protects the database?",
          options: [
            {
              text: "Limits that count what a request costs, and a fixed number of reports at once.",
              correct: true,
              explanation:
                "50 × 2 seconds are 100 cores' worth of work. Give each account a budget in which a report counts a thousand times as much as a page, let reports run in a small pool of their own, and set a limit on how long a query may take. The same limits help against customers who mean no harm.",
            },
            {
              text: "A limit of 1,000 requests a second for each of the addresses.",
              correct: false,
              explanation:
                "The attack stays far below it. Not the number is the trouble, but the price of each.",
            },
            {
              text: "Twice as many cores, so that the reports take half as long.",
              correct: false,
              explanation: "32 are as busy as 16 were, and the attacker only has to ask twice as often.",
            },
          ],
        },
      },
      {
        title: "An address from outside",
        body: `A messaging app shows a preview for every link: its server opens the address that a user typed and takes the title and a picture. Someone types an address that exists only inside the company's own network.`,
        design: drawing(`
  user u 0,0 A user
  service p 1.1,0 Preview server
  data i 2.4,0 Internal admin page
  u > p : a link
  p > i : opens it
`),
        question: {
          prompt: "Why is this dangerous, and what is the safest arrangement?",
          options: [
            {
              text: "The server can reach what the user cannot. Run previews apart from everything inside.",
              correct: true,
              explanation:
                "This is called server-side request forgery. Checking the address helps, but a harmless name can lead to an internal address, and a page can forward to one. A machine that cannot reach anything inside has nothing to give away.",
            },
            {
              text: "It is not dangerous, since the user only ever gets to see a title and a small picture.",
              correct: false,
              explanation:
                "Titles and error messages can already say a lot, and some internal addresses hand out keys to any machine that asks.",
            },
            {
              text: "The server might download something very large. Stop each download after a few megabytes.",
              correct: false,
              explanation: "It might, and needs a limit for that. The larger danger is what it can reach.",
            },
          ],
        },
      },
      {
        title: "A key in the code",
        body: `A developer put the key for the payment provider into the code by mistake and removed it an hour later. The code is on a public site for sharing code.`,
        design: drawing(`
  service d 0,0 Developer
  files r 1.2,0 Public code
  user x 2.4,0 Anyone
  d > r : key, one hour
  r > x : keeps every version
`),
        question: {
          prompt: "What has to happen first?",
          options: [
            {
              text: "Make the key useless at the provider and create a new one.",
              correct: true,
              explanation:
                "The old versions still hold it, and programs search public code for keys within minutes. After that, check what was done with it. Keys belong in a store for secrets, which gives them to the app when it starts, records who read them, and makes changing them routine.",
            },
            {
              text: "Delete the old versions from the history of the code.",
              correct: false,
              explanation: "That is good to do later. Whoever copied the key still has it.",
            },
            {
              text: "Nothing, since the key was gone after only an hour.",
              correct: false,
              explanation: "An hour is long. Automatic searches need only minutes.",
            },
          ],
        },
      },
      {
        title: "Customers who are none",
        body: `A shop sells 1,000 pairs of rare shoes at noon. By 12:00:02 they are gone, most to a few people with programs that ordered through hundreds of accounts. Each order was valid.`,
        design: drawing(`
  user b 0,0 Programs
  user p 0,1.4 People
  service s 1.4,0.7 1,000 pairs at noon
  b > s : in 2 seconds
  p > s : in 30 seconds
`),
        question: {
          prompt: "What makes this sale fairer?",
          options: [
            {
              text: "Let everyone enter for ten minutes, draw the winners, and allow one pair per card.",
              correct: true,
              explanation:
                "As long as the fastest wins, programs win. A draw takes the value out of speed, and a limit on things that are hard to have hundreds of takes the value out of many accounts. Nothing stops all abuse: the aim is to make it cost more than it brings.",
            },
            {
              text: "Use faster servers, so that people get through before the programs have it all.",
              correct: false,
              explanation: "The programs get faster along with them. People need seconds to click.",
            },
            {
              text: "Allow only one order a second for each account, which no person would exceed.",
              correct: false,
              explanation: "Each account orders only once. The programs have hundreds of them.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-83-one-app-or-many-services",
    title: "One application or many services",
    level: 8,
    summary:
      "What splitting an application into services gains and costs, how to divide the data, and how to move step by step.",
    concepts: ["microservices", "monolith", "service-discovery", "availability", "data-ownership"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service cat 0,0 Catalog
      service ord 1,0 Orders
      service pay 2,0 Payments
      area One application, released as a whole : cat ord pay
      service c2 0,2 Catalog
      service o2 1,2 Orders
      service p2 2,2 Payments
      o2 > p2 : over the network
      c2 > o2 : over the network
    `),
    steps: [
      {
        title: "Start with one",
        body: `A [[monolith]] is one application that is built and released as a whole. [[microservices|Microservices]] split the same work into small applications that are released separately and call each other over the network.

One application can still run on many servers. Splitting the code and adding copies are separate decisions.`,
        question: {
          prompt:
            "Five developers build a new shop that expects 50 requests a second. How should they start?",
          options: [
            {
              text: "One application with clear internal parts, on a few servers with one database.",
              correct: true,
              explanation:
                "The load is small, and nobody knows yet where the natural borders are. Moving code between two parts of one application takes an afternoon. Moving it between two services, each with its own data, takes weeks.",
            },
            {
              text: "One service each for users, products, carts, orders and payments, to be ready for growth.",
              correct: false,
              explanation:
                "Five people would run five services, five releases and the network between them, before the shop has a customer. One application can grow far beyond 50 requests a second by adding copies.",
            },
            {
              text: "One application on one server, since it cannot be copied.",
              correct: false,
              explanation:
                "It can: if the servers keep no state of their own, a load balancer spreads the requests over as many copies as needed.",
            },
          ],
        },
      },
      {
        title: "Good reasons to split",
        body: `A split pays off when parts of an application pull in different directions: different teams that wait for each other's releases, very different needs for hardware, or a part whose crash must not take the rest down.`,
        design: drawing(`
          service cat 0,0 Catalog
          service chk 1,0 Checkout
          service rep 0,1 Reports
          service vid 1,1 Video conversion
          area One application, on the same machines : cat chk rep vid
          note 2,-0.2 Three teams, one release a week.
          note 2,0.9 Which of these parts has a reason to leave?
        `),
        question: {
          prompt: "Which of these is the strongest reason to move a part into its own service?",
          options: [
            {
              text: "Video conversion sometimes uses up all the memory, which also stops the checkout.",
              correct: true,
              explanation:
                "It needs other hardware, grows separately and fails in a way that harms the rest. All three problems go away when it runs on its own.",
            },
            {
              text: "The code has become messy, and nobody dares to change the oldest parts any more.",
              correct: false,
              explanation:
                "Services do not tidy code. The same tangle comes back as calls over the network, which are harder to change.",
            },
            {
              text: "Each request should become faster, and small services answer sooner than a large one.",
              correct: false,
              explanation: "Usually the opposite: what was a function call becomes a trip over the network.",
            },
          ],
        },
      },
      {
        title: "Calls that can fail",
        body: `A function call inside an application nearly always works and takes almost no time. A call to another service takes a millisecond or more, and may fail, hang, or succeed without the answer arriving.`,
        design: drawing(`
          service page 0,2 Page
          service s1 1.2,0 Service 1: 99.9%
          service s2 1.2,0.8 Service 2: 99.9%
          service s3 1.2,1.6 Service 3: 99.9%
          service s4 1.2,2.4 Service 4: 99.9%
          service s5 1.2,3.2 Service 5: 99.9%
          service s6 1.2,4 Service 6: 99.9%
          page > s1
          page > s2
          page > s3
          page > s4
          page > s5
          page > s6
          note 2,1.9 The page works only while all six do.
        `),
        question: {
          prompt:
            "Showing a page now needs six services, and each is up 99.9% of the time, independently of the others. How often does the page work?",
          options: [
            {
              text: "About 99.4% of the time, or over 4 hours of failure a month.",
              correct: true,
              explanation:
                "0.999 multiplied by itself six times is 0.994. One service alone would fail for about 44 minutes. This is why services need timeouts, [[fallback|fallbacks]] and [[circuitBreaker|circuit breakers]], and why a page should still work without its less important parts.",
            },
            {
              text: "About 99.9% of the time, the same as for each one of them.",
              correct: false,
              explanation:
                "That would need all six to fail at the same moments. When they fail independently, their failures add up.",
            },
            {
              text: "Nearly 100%, since six services can stand in for each other.",
              correct: false,
              explanation:
                "Copies of the same service do that. These six do different work, and the page needs all of them.",
            },
          ],
        },
      },
      {
        title: "One after another",
        body: `How the calls are arranged decides how long the page takes.`,
        design: drawing(`
          service page 0,1.6 Page
          service s1 1.2,0 Prices
          service s2 1.2,0.8 Stock
          service s3 1.2,1.6 Reviews
          service s4 1.2,2.4 Pictures
          service s5 1.2,3.2 Suggestions
          page > s1 : 20 ms
          page > s2 : 30 ms
          page > s3 : 40 ms
          page > s4 : 50 ms
          page > s5 : 60 ms
        `),
        question: {
          prompt:
            "The page calls five services that take 20, 30, 40, 50 and 60 ms. None needs the answer of another. How long do the calls take one after another, and how long all at once?",
          options: [
            {
              text: "200 ms, and about 60 ms.",
              correct: true,
              explanation:
                "In a row the times add up; at once, the slowest decides. A long chain in which each service waits for the next is a sign that the borders are in the wrong place.",
            },
            {
              text: "200 ms, and about 40 ms, the average.",
              correct: false,
              explanation:
                "The page is complete only when the last answer is there, and that one takes 60 ms.",
            },
            {
              text: "60 ms both times.",
              correct: false,
              explanation:
                "One after another, each call starts only when the one before has finished, so all five times count.",
            },
          ],
        },
      },
      {
        title: "Who owns the data",
        body: `Each service keeps its own data, and the others reach it only through that service's API or the events it sends.`,
        design: drawing(`
          service o 0,0 Orders
          service s 0,1.4 Shipping
          data t 1.4,0.7 Shared tables
          o > t : reads and writes
          s > t : reads and writes
          note 2.2,0.5 Orders wants to rename a column on Monday.
        `),
        question: {
          prompt:
            "Orders and shipping are separate services that read and write the same tables. What goes wrong first?",
          options: [
            {
              text: "Neither can change a table without the other, so they are released together.",
              correct: true,
              explanation:
                "This is a **distributed monolith**: all the costs of the network and none of the independence. If two parts always need the same tables and change together, they are probably one service.",
            },
            {
              text: "The database refuses connections that come from two different applications.",
              correct: false,
              explanation: "It accepts them without complaint, which is why this happens so easily.",
            },
            {
              text: "Nothing: sharing the tables avoids copies, so it is the better design here.",
              correct: false,
              explanation:
                "It avoids copies and ties the services together. Inside one application, shared tables are fine; between services, they are a hidden contract that nobody wrote down.",
            },
          ],
        },
      },
      {
        title: "What the split takes away",
        body: `In one application with one database, creating an order and reducing the stock is a single [[transaction]], and a report can join both tables.`,
        design: drawing(`
          service one 0,0 One application
          data db 1.2,0 One database
          one > db : one transaction
          service o 0,1.4 Orders
          data od 1.2,1.4 Orders database
          service s 0,2.4 Stock
          data sd 1.2,2.4 Stock database
          o > od : its own transaction
          s > sd : its own transaction
        `),
        question: {
          prompt: "Orders and stock now have a database each. How does an order reduce the stock safely?",
          options: [
            {
              text: "Each service commits its own step, and another step undoes it if a later one fails.",
              correct: true,
              explanation:
                "This is a [[saga]]. For a moment, one side knows about the order and the other does not, and the product has to allow for that. An [[outbox]] makes sure that the message between the two is not lost. Reports read from copies of the data gathered in one place.",
            },
            {
              text: "With one transaction around both changes, just as it was done in the one application.",
              correct: false,
              explanation:
                "A database's transaction covers only its own tables. Two-phase commit can cover both, but it holds locks while waiting for the slowest side, and few systems accept that.",
            },
            {
              text: "The order service writes to the stock database directly, right after its own database.",
              correct: false,
              explanation:
                "That brings back the shared tables, and the two writes still do not commit together.",
            },
          ],
        },
      },
      {
        title: "Finding each other",
        body: `Copies of a service come and go with every release and every scale-up, so their addresses cannot be written into a configuration file. With [[serviceDiscovery|service discovery]], the callers ask for a name and get the copies that are healthy now. Often a load balancer or the platform does this for them.

Clients outside see none of this. They talk to an [[apiGateway|API gateway]], which knows which service handles which address.`,
        design: drawing(`
          app client 0,0.8 Clients
          gateway gw 1,0.8 API gateway
          service a 2.2,0 Orders, copy 1
          service b 2.2,0.8 Orders, copy 2
          service c 2.2,1.6 Copy 3: crashed
          client > gw : /orders/42
          gw > a
          gw > b
          gw > c
          note 1,1.7 Healthy copies of "orders": 1, 2, 3
        `),
        question: {
          prompt: "A copy crashes without signing off. How do callers stop sending requests to it?",
          options: [
            {
              text: "Its health checks fail, and it is taken off the list.",
              correct: true,
              explanation:
                "Until that happens, some calls still reach the dead copy, so callers also need a timeout and a retry on another copy.",
            },
            {
              text: "An operator notices it and removes its address.",
              correct: false,
              explanation:
                "With copies that change many times a day, nobody could keep up. The list has to maintain itself.",
            },
            {
              text: "It tells the others so, and they drop its address.",
              correct: false,
              explanation:
                "One that is shut down properly does. One that crashes says nothing, which is why something else has to check.",
            },
          ],
        },
      },
      {
        title: "Moving step by step",
        body: `A large application is not rewritten in one go. The gateway first sends everything to the old application. Then one part is built as a service, and the gateway sends the addresses of that part there, at first for a few users. If something is wrong, it sends them back.

In an interview, name the parts first and split only where there is a reason: a different load, different hardware, a separate team, or a failure that must stay contained.`,
        design: drawing(`
          user u 0,0.7 Users
          gateway gw 1,0.7 API gateway
          service old 2.3,0 The old application
          service new 2.3,1.4 First new service
          u > gw
          gw > old : everything else
          gw > new : one part, 5% of users
        `),
        question: {
          prompt: "Which part is a good first one to move?",
          options: [
            {
              text: "Sending notifications: few others depend on it, and an outage only delays them.",
              correct: true,
              explanation:
                "The first move is mostly about learning: releases, monitoring, calls that fail. A part at the edge, with little data of its own, keeps the mistakes cheap.",
            },
            {
              text: "The orders: they are the heart of the business, so moving them gains the most.",
              correct: false,
              explanation:
                "Nearly everything touches them, and a mistake costs money at once. They come later, when the way of moving has been tried.",
            },
            {
              text: "All of them together: the old application can then be switched off much sooner.",
              correct: false,
              explanation:
                "Then nothing works until everything does, and there is no way back for a single part.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-97-many-customers",
    title: "Many customers in one system",
    level: 8,
    summary:
      "Serving thousands of companies from one system: shared or separate databases, keeping their data apart, one that takes everything, limiting how far a failure spreads, and data that has to stay in a country.",
    concepts: ["multi-tenancy", "isolation", "rate-limiting"],
    unlockedComponents: [],
    startingDesign: drawing(`
  user a 0,0 1,997 small ones
  user b 0,1.4 3 very large ones
  service s 1.2,0.7 One application
  data d 2.4,0.7 One database, or many?
  a > s
  b > s
`),
    steps: [
      {
        title: "Together or apart",
        body: `A company sells accounting software to 2,000 other companies. Most have ten employees; three have more than ten thousand. Each customer, called a tenant, must see only its own data. This is [[multiTenancy|multi-tenancy]].`,
        question: {
          prompt: "How should the data be stored?",
          options: [
            {
              text: "Shared tables with the tenant's id in each row, and separate databases for the largest.",
              correct: true,
              explanation:
                "2,000 databases mean 2,000 backups and 2,000 schema changes for each release. Shared tables are cheap and easy to run. The largest tenants get their own, since each has as much data as hundreds of others, and often a contract that asks for it. The application reaches both in the same way.",
            },
            {
              text: "A database for each of the tenants, since nothing else keeps their data truly apart.",
              correct: false,
              explanation:
                "It separates them best and is right for a few dozen large customers. For 2,000 small ones, the work for each database is more than the customer is worth.",
            },
            {
              text: "Shared tables for all of them, without exceptions, so that there is one way to do it.",
              correct: false,
              explanation:
                "It is the simplest, until the import of one large tenant slows down everybody and its rows fill half the disk.",
            },
          ],
        },
      },
      {
        title: "One forgotten line",
        body: `Every query has to say which tenant it is for: "where tenant = 17". There are 600 queries in the code, and a new one is added every other day.`,
        design: drawing(`
  user u 0,0 Tenant 17
  service a 1,0 600 queries
  data d 2.2,0 Rows of everybody
  u > a
  a > d : where tenant = ?
`),
        question: {
          prompt: "What keeps a forgotten condition from showing another company's books?",
          options: [
            {
              text: "One place that adds it to every query, or a rule in the database itself.",
              correct: true,
              explanation:
                "Many databases can be told, for each connection, whose rows exist at all. A query without the condition then returns too little and never too much. Tests with two tenants that try to read each other's data are a good second net.",
            },
            {
              text: "A careful review of every change, by someone other than its author.",
              correct: false,
              explanation:
                "People overlook things, and one miss in 600 is enough. Review is good, but it is no lock.",
            },
            {
              text: "Tenant ids that are long and random, so that they cannot be guessed.",
              correct: false,
              explanation: "Nobody has to guess anything here: the query itself returns the rows of all.",
            },
          ],
        },
      },
      {
        title: "One takes everything",
        body: `All tenants share a queue for making PDF invoices, and the workers finish 100 a second. At the end of the month, one tenant orders 50,000 at once. A moment later, another tenant wants a single one.`,
        design: drawing(`
  user a 0,0 Tenant 1: 50,000
  user b 0,1.4 Tenant 2: 1
  data q 1.2,0.7 One queue
  service w 2.4,0.7 100 a second
  a > q
  b > q
  q > w
`),
        question: {
          prompt: "How long does the second tenant wait, and what would be fair?",
          options: [
            {
              text: "Over eight minutes. Give each tenant a queue, and take one job from each in turn.",
              correct: true,
              explanation:
                "50,000 / 100 is 500 seconds. In turns, the single invoice is next or the one after, and the large order takes hardly any longer. Such a tenant is called a noisy neighbor, and a limit on jobs at once for each does the same for databases and servers.",
            },
            {
              text: "Over eight minutes. Refuse orders of more than 1,000 invoices from any one tenant.",
              correct: false,
              explanation:
                "The large tenant needs its invoices, and nobody minds if they take ten minutes. What hurts is that others have to wait for them.",
            },
            {
              text: "Hardly any time, since it only wants a single invoice. It is fair as it is now.",
              correct: false,
              explanation: "The queue does not know that. The one job stands behind 50,000 others.",
            },
          ],
        },
      },
      {
        title: "How far a failure spreads",
        body: `One release with a bug, or one tenant with a strange file, can take the system down for all 2,000. More servers do not help, since they all run the same code on the same database.`,
        design: drawing(`
  service a 0,0 Cell 1: 200 tenants
  service b 0,0.7 Cell 2: 200 tenants
  service c 0,1.4 Cell 10: 200 tenants
  note 0.8,0.2 Each cell is a whole system, with servers, a queue and a database of its own.
`),
        question: {
          prompt:
            "The company builds ten such copies, called cells, with 200 tenants each. What does it gain?",
          options: [
            {
              text: "A failure reaches a tenth of the tenants, and a release can go to one cell first.",
              correct: true,
              explanation:
                "Nothing is shared between cells, apart from a thin layer that knows which tenant is where, so that layer must be simple. A cell also has a known size that can be tested, and growing means adding cells. The price is ten systems to run, which only works when everything is automated.",
            },
            {
              text: "Ten times the speed, since each tenant now shares its system with fewer others.",
              correct: false,
              explanation:
                "Together, the cells have about as much capacity as before. The gain is in what does not fail.",
            },
            {
              text: "No failures any more, since nine other cells can take over from a broken one.",
              correct: false,
              explanation:
                "There may even be more of them, since there are more parts. Each one hurts fewer people.",
            },
          ],
        },
      },
      {
        title: "Data that must stay",
        body: `Customers in the European Union ask for their data to be kept in the Union. A database in Frankfurt is quickly set up, and their rows are moved there.`,
        design: drawing(`
  data d 0,0 Database: Frankfurt
  files b 1.4,0 Backups: Virginia
  logs l 1.4,0.7 Logs: Virginia
  warehouse w 1.4,1.4 Reports: Virginia
  d > b
  d > l
  d > w
`),
        question: {
          prompt: "What is left to do?",
          options: [
            {
              text: "To find every copy: backups, logs, reports, caches, and the email provider.",
              correct: true,
              explanation:
                "Data travels along with everything a system does. Draw a map of where it goes before promising anything, and run the whole cell in the region rather than only the database. What exactly has to stay is a question for a lawyer.",
            },
            {
              text: "Nothing, since only the database counts and all of its rows have moved.",
              correct: false,
              explanation: "Last night's backup in Virginia holds the same rows.",
            },
            {
              text: "To encrypt what lies in Virginia, so that nobody there can read it.",
              correct: false,
              explanation:
                "It is a good idea, and may help with the rules. But the data is still there, and whoever has the key can read it.",
            },
          ],
        },
      },
      {
        title: "One tenant wants yesterday back",
        body: `At noon, a tenant deletes 3,000 projects by mistake. The shared database has a backup from each night, and the log of all changes since.`,
        design: drawing(`
  files b 0,0 Backup: all tenants
  data s 1.3,0 ?
  data l 2.49,0 Live: all tenants
  b > s
  s > l
  note 0,0.8 Everyone else has been working since.
`),
        question: {
          prompt: "How do they get the projects back?",
          options: [
            {
              text: "Restore the backup into a separate database, and copy this tenant's rows from there.",
              correct: true,
              explanation:
                "Restoring over the live database would take away everyone else's morning. Practice it before it is needed. For mistakes like this it is kinder to only mark things as deleted, and to remove them after 30 days.",
            },
            {
              text: "Restore last night's backup into the live database, while everyone is asleep.",
              correct: false,
              explanation:
                "That brings back 3,000 projects, and undoes half a day of work for 1,999 other companies.",
            },
            {
              text: "They cannot, since a backup is meant for disasters and holds all tenants together.",
              correct: false,
              explanation: "It takes some work, but the rows are in the backup.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-99-where-it-runs",
    title: "Where it all runs",
    level: 8,
    summary:
      "From a box in a diagram to something that runs: virtual machines, containers, managed services, functions and machines of your own, what each leaves for you to do, and what the boxes are called at the large providers.",
    concepts: ["hosting", "containers", "managed-services", "stateless"],
    unlockedComponents: [],
    startingDesign: drawing(`
  service a 1.2,0 Yours: 4 cores
  service b 1.2,0.8 Someone else's: 16
  service c 1.2,1.6 Someone else's: 8
  area One machine, 64 cores : a b c
  user u 0,0 You
  u > a : signs in
`),
    steps: [
      {
        title: "A machine made of software",
        body: `The servers in a design are rarely whole machines. A cloud provider divides a large one into many [[virtualMachine|virtual machines]], each with its own operating system, and rents them out by the second. At AWS the service is called EC2, at Google Compute Engine, at Azure Virtual Machines.`,
        question: {
          prompt: "You rent a virtual machine with 4 cores. What is still your work?",
          options: [
            {
              text: "All that runs on it: the operating system, its updates, the app and the logs.",
              correct: true,
              explanation:
                "The provider looks after the building, the power, the network and the hardware. If the machine below breaks, your virtual one stops, and starting another is up to you or to a rule you have set. Most ways to run an app differ in where this line is drawn.",
            },
            {
              text: "The hardware below it: you replace the disks and the memory when they fail.",
              correct: false,
              explanation: "That is what the rent pays for. You never see the hardware.",
            },
            {
              text: "Only the app's code: the provider installs, updates and watches everything else.",
              correct: false,
              explanation:
                "That describes a function or a platform for apps, which come later in this lesson.",
            },
          ],
        },
      },
      {
        title: "The app in a box",
        body: `An app needs more than its code: a language runtime, libraries, settings. A **[[container]]** packs all of it into one image. Containers on one machine share its operating system, so they start in about a second and take little room, where a virtual machine takes a minute or so.`,
        design: drawing(`
  files i 0,0.7 Image: app + libraries
  service l 1.4,0 A laptop
  service t 1.4,0.7 The test server
  service p 1.4,1.4 100 servers
  i > l
  i > t
  i > p : the same image
`),
        question: {
          prompt:
            "An app works on a laptop and fails on the server, which has an older library. What changes with containers?",
          options: [
            {
              text: "The app brings its own libraries, so it finds the same ones everywhere.",
              correct: true,
              explanation:
                "What was tested is what runs. It also lets two apps that need different versions share a machine. The walls between containers are thinner than those between virtual machines, so code from strangers gets a virtual machine or a stronger sandbox.",
            },
            {
              text: "The server gets the newest libraries whenever a container starts on it.",
              correct: false,
              explanation:
                "The image does not change after it was built, and that is its point. New libraries come with a new image.",
            },
            {
              text: "The app runs on a whole machine of its own, and nothing else can disturb it.",
              correct: false,
              explanation:
                "Containers share the machine and its operating system. A greedy one needs a limit.",
            },
          ],
        },
      },
      {
        title: "Who decides what runs where",
        body: `Two hundred containers on thirty machines are too many to place by hand. An **orchestrator** does it. You write down what should run, such as nine copies of the api, and it keeps comparing that with what does run. [[kubernetes|Kubernetes]] is the best known, and every large provider rents it out: EKS at AWS, GKE at Google, AKS at Azure.`,
        design: drawing(`
  service o 0,0.7 Wanted: 9 api copies
  service a 1.3,0 Machine 1: 3 copies
  service b 1.3,0.7 Machine 2: 3 copies
  service c 1.3,1.4 Machine 3: stopped
  o > a
  o > b
  o > c : 3 copies lost
`),
        question: {
          prompt: "A machine with three of the nine copies dies at night. What happens?",
          options: [
            {
              text: "It counts six where nine should run, and starts three on the other machines.",
              correct: true,
              explanation:
                "Nobody has to wake up, provided that the other machines have room. It also rolls out new versions a few copies at a time and stops when they do not become healthy. The price is a system of its own to learn and look after: for three servers, it is more trouble than it saves.",
            },
            {
              text: "It repairs the machine, and brings the three copies back once that is done.",
              correct: false,
              explanation: "It cannot repair hardware, and does not need to. Any machine with room will do.",
            },
            {
              text: "It sends a message to the team, which then decides where the copies go.",
              correct: false,
              explanation: "An alert is useful, but placing copies is just the work it takes over.",
            },
          ],
        },
      },
      {
        title: "Run it or rent it",
        body: `A database can run on a virtual machine that you look after, or you rent it **managed**: RDS at AWS, Cloud SQL at Google, Azure SQL Database. It costs about twice the bare machine. The provider then takes the backups, installs the updates, and moves to a replica when the primary fails.`,
        design: drawing(`
  user t 0,0.7 Your team
  data o 1.3,0 PostgreSQL on a VM
  data m 1.3,1.4 The same, managed
  t > o : everything
  t > m : what is left
`),
        question: {
          prompt: "What is left for the team with a managed database?",
          options: [
            {
              text: "The tables, the indexes, slow queries, its size, and trying out a restore.",
              correct: true,
              explanation:
                "The provider does not know what your queries are for. For a small team, the higher price is usually far below the hours it saves. It is worth running your own when you need something the managed one lacks, or at a size where the difference pays for people.",
            },
            {
              text: "Nothing at all, since looking after the database is what the price is for.",
              correct: false,
              explanation:
                "A missing index is as slow on a managed database, and a wrong DELETE deletes just as well.",
            },
            {
              text: "Its backups and its updates, since only you know when they are convenient.",
              correct: false,
              explanation: "Those are the provider's work. You choose the hour at which they happen.",
            },
          ],
        },
      },
      {
        title: "The right place for each part",
        body: `A shop's website is busy all day, with a few hundred requests a second. Its sellers upload about 200 photos a day, and each has to be made smaller, which takes 2 seconds.`,
        design: drawing(`
  user c 0,0 Customers
  service w 1.3,0 Website: busy all day
  user s 0,1 Sellers
  service r 1.3,1 Photos: 7 minutes a day
  c > w : 300 a second
  s > r : 200 a day
`),
        question: {
          prompt: "Where should the two parts run?",
          options: [
            {
              text: "The website on servers or containers, and the photos in a function.",
              correct: true,
              explanation:
                "200 × 2 seconds are under 7 minutes of work a day. A [[serverless|function]] (AWS Lambda, Azure Functions, Cloud Run functions) costs cents for that, where a server would wait all day. For steady traffic it is the other way round: a server that is always busy costs less than paying for each request, and has no cold starts.",
            },
            {
              text: "Both in functions, since then there are no servers left to look after.",
              correct: false,
              explanation:
                "It works, and some teams do it for that reason. With this much steady traffic, they pay more, and now and then a customer waits for a cold start.",
            },
            {
              text: "Both on a server of their own, so that neither can slow down the other.",
              correct: false,
              explanation:
                "Keeping them apart is right. But the photo server would do nothing for 99.5% of the day.",
            },
          ],
        },
      },
      {
        title: "Servers that keep nothing",
        body: `An app saves uploaded photos on the disk of the server that received them. It ran well on one server. Now it runs in a group that adds servers in the morning and removes them at night.`,
        design: drawing(`
  user u 0,0.7 Users
  service a 1.3,0 api-1: photos on disk
  service b 1.3,1.4 api-2: other photos
  u > a : upload
  u > b : photo not found
`),
        question: {
          prompt: "What goes wrong, and what is the fix?",
          options: [
            {
              text: "Photos are missing on other servers and vanish at night. Use object storage.",
              correct: true,
              explanation:
                "A server that keeps nothing of its own is called **[[stateless]]**: files go to object storage, sessions to a shared store, data to the database. Any server can then answer any request, and any of them can be replaced at any moment. Everything in this lesson that adds, moves or restarts servers depends on it.",
            },
            {
              text: "The disks fill up. Give each server a larger one, or delete the oldest photos.",
              correct: false,
              explanation:
                "Full disks may come later. The photos on a removed server are gone however large its disk was.",
            },
            {
              text: "Users reach a different server each time. Always send them to the same one.",
              correct: false,
              explanation:
                "These are called **sticky sessions**. They hide the trouble until that server is removed, others still cannot see the photos, and load no longer spreads evenly.",
            },
          ],
        },
      },
      {
        title: "What the internet can reach",
        body: `At a cloud provider, machines are placed in a private network, called a VPC or virtual network. Each part of it is either open to the internet or not.`,
        design: drawing(`
  user i 0,0.7 The internet
  service l 0.9,0.7 Load balancer
  service s 1.7,0.7 Servers
  data d 2.49,0.7 Database
  i > l
  l > s
  s > d
`),
        question: {
          prompt: "Which of these should have an address that the internet can reach?",
          options: [
            {
              text: "Only the load balancer. The others accept calls from within the network.",
              correct: true,
              explanation:
                "What cannot be reached cannot be attacked directly. Rules narrow it further: the database accepts only the servers, on one port. Servers that must call outside do so through a gateway that lets nothing in, and people get in through a VPN or a similar door that knows who they are.",
            },
            {
              text: "The load balancer and the database, so that the team can look things up.",
              correct: false,
              explanation:
                "Databases open to the internet are found within hours by programs that try passwords all day. Many large leaks began like this.",
            },
            {
              text: "All of them, as each asks for a password and encrypts its connections.",
              correct: false,
              explanation:
                "One weak password or one old version is then enough. Two walls are better than one.",
            },
          ],
        },
      },
      {
        title: "Written down, not clicked together",
        body: `The whole system was set up by hand on the provider's website, over two years. Now the company needs the same system in a second region.`,
        design: drawing(`
  user p 0,0.7 Hundreds of clicks
  service e 1.3,0 Region 1: works
  service w 1.3,1.4 Region 2: ?
  p > e : over two years
  p > w : again?
`),
        question: {
          prompt: "What would have made this easy?",
          options: [
            {
              text: "Files that describe every part, kept with the code and applied by a tool.",
              correct: true,
              explanation:
                "This is **infrastructure as code**, with tools such as Terraform, OpenTofu, Pulumi or a provider's own. A second region is then the same files with another name in them. Changes are reviewed like code, can be undone, and after a disaster the files say what there was.",
            },
            {
              text: "A document with a picture of every page, to be followed step by step.",
              correct: false,
              explanation:
                "It is out of date after the first change that nobody wrote down, and following it takes days.",
            },
            {
              text: "One person who has done it before, and who can do it once more by hand.",
              correct: false,
              explanation: "They will forget a setting, and they may be on holiday when a region is gone.",
            },
          ],
        },
      },
      {
        title: "Cloud or machines of your own",
        body: `A video company sends the same huge amount of data every day and keeps 2,000 servers busy around the clock. It pays a cloud provider for each hour and each gigabyte.`,
        design: drawing(`
  service c 0,0 Cloud: by the hour
  service o 0,1 Own: bought for years
  service n 1.3,0 Changes, new ideas
  service s 1.3,1 The same every day
  c > n : pays off for
  o > s : pays off for
`),
        question: {
          prompt: "When do machines of one's own pay off?",
          options: [
            {
              text: "When the load is large and steady, and there are people to run them.",
              correct: true,
              explanation:
                "Renting pays for the freedom to change your mind by the hour. Someone who needs the same 2,000 servers for years buys that freedom without using it. The price of owning is weeks to get a new machine, a spare for everything, and a team. Many companies do both: their own machines for the steady part, the cloud for the rest.",
            },
            {
              text: "From the start, since a bought machine is cheaper than a rented one.",
              correct: false,
              explanation:
                "A new product does not know yet whether it needs 2 servers or 200. Bought machines are cheap only while they are busy.",
            },
            {
              text: "Never, since providers buy in bulk and pass on the lower prices.",
              correct: false,
              explanation:
                "They do buy at low prices. They also earn well on it, above all on data sent out.",
            },
          ],
        },
      },
      {
        title: "The same boxes by other names",
        body: `The canvas shows an ordinary web shop with the names it would have at AWS. At other providers the boxes are the same and the names differ: S3 is called Cloud Storage at Google and Blob Storage at Azure.

In the Sandbox, select any component to see what it is called at three providers, and what to run on machines of your own. In an interview, say the kind first and the product second: "a [[messageQueue|message queue]], such as SQS". The kind shows that you know why it is there.`,
        design: drawing(`
  user u 0,0.7 Customers
  cdn c 0.8,0.7 CloudFront
  service l 1.6,0.7 Load Balancing (ALB)
  service e 2.4,0 ECS: containers
  files s 1.6,1.6 S3: photos
  data r 2.4,1.6 RDS: orders
  u > c
  c > l
  l > e
  c > s
`),
      },
    ],
  },
  {
    id: "lesson-100-what-it-costs",
    title: "What a system costs",
    level: 8,
    summary:
      "Where the money goes as traffic grows: machines, data sent to users, fees per request, traffic between zones and logs, and which change to a design lowers the bill.",
    concepts: ["cost", "estimation", "cdn", "trade-offs"],
    unlockedComponents: [],
    startingDesign: drawing(`
  user u 0,0.7 Users
  service l 0.9,0.7 Load balancer
  service s 1.7,0.7 Servers
  data d 2.49,0.7 Database
  l > s
  s > d
  u > l : what costs most?
`),
    steps: [
      {
        title: "The bill of a shop",
        body: `The diagram works out what a shop pays each month: machines that are large enough for the traffic, and the data it sends to its users. Data that comes in is usually free. Data that goes out has a price for every gigabyte.

Start with 10 requests a second and go up.`,
        widget: "monthlyBill",
        question: {
          prompt: "At 1,000 requests a second and 20 KB each, what costs the most?",
          options: [
            {
              text: "The data sent to users, about nine times as much as the servers and the database together.",
              correct: true,
              explanation:
                "1,000 × 20 KB is 20 MB a second, and a month of that is over 50,000 GB. Two small servers can produce it easily. That is why a design's traffic in bytes belongs in an estimate, next to its requests.",
            },
            {
              text: "The servers and the database, since they are what does all of the work for the requests.",
              correct: false,
              explanation:
                "They cost $480 of about $5,400. At 10 requests a second it is true: there the machines are nearly the whole bill, and mostly idle.",
            },
            {
              text: "The load balancer, since every single request and every answer has to pass through it.",
              correct: false,
              explanation:
                "It charges for that, about a tenth of what sending the same data to the internet costs.",
            },
          ],
        },
      },
      {
        title: "Making it smaller",
        body: `Now choose photos of 200 KB, at 1,000 requests a second. The bill is about $35,000 a month. Try the CDN as well.`,
        widget: "monthlyBill",
        question: {
          prompt: "Which change lowers this bill the most?",
          options: [
            {
              text: "Photos of half the size, in a newer format or fitted to the screen.",
              correct: true,
              explanation:
                "Half the bytes cost a little over half: about $17,000 for the data instead of $30,000. The pages also load faster. A CDN saves around a sixth here, mostly because its price per gigabyte is lower. Large customers of either negotiate, and some CDNs charge a flat price.",
            },
            {
              text: "A CDN in front, since it then answers nine out of ten requests.",
              correct: false,
              explanation:
                "It is worth having, and faster for users. But every photo still travels to a user, and the CDN charges for that too: about $29,000 in all.",
            },
            {
              text: "Servers of half the size, since they are far from being busy.",
              correct: false,
              explanation: "The servers are $240 of $35,000. Look for the largest line first.",
            },
          ],
        },
      },
      {
        title: "By the month or by use",
        body: `A job runs a million times a month and takes 0.1 seconds each time. A function costs $0.20 for a million runs and about $0.0000167 for each second it runs. A server with 4 cores costs $120 a month, used or not.`,
        design: drawing(`
  service j 0,0.7 A million runs a month
  service f 1.4,0 Function: by use
  service s 1.4,1.4 Server: $120
  j > f
  j > s
`),
        question: {
          prompt: "What does the job cost each way?",
          options: [
            {
              text: "About $2 as a function and $120 on the server, until it runs about 60 times as often.",
              correct: true,
              explanation:
                "100,000 seconds × $0.0000167 is $1.67, plus $0.20. At about 64 million runs a month, or 24 every second, both cost the same, and the server could do more still. Paying by use suits what is rare or comes in bursts. Paying by the month suits what is steady.",
            },
            {
              text: "About $20 as a function and $120 on the server, until it runs about 6 times as often.",
              correct: false,
              explanation: "Check the zeros: a million × 0.1 seconds is 100,000 seconds, at $0.0000167 each.",
            },
            {
              text: "About $170 as a function and $120 on the server, so the server is already cheaper.",
              correct: false,
              explanation: "That would be 10 million seconds. The job runs for 100,000.",
            },
          ],
        },
      },
      {
        title: "Paying for the peak",
        body: `A shop needs 20 servers at its evening peak, 12 during the day and 6 at night. It pays for 20 around the clock. The provider takes a third off the price of any server that is booked for a whole year.`,
        design: drawing(`
  service n 0,0.7 Night: 6 servers
  service d 1,0.7 Day: 12 servers
  service e 2,0.7 Evening: 20 servers
  n > d
  d > e
`),
        question: {
          prompt: "How should it buy its servers?",
          options: [
            {
              text: "Book 6 for the year, and let a group add and remove the others by the hour.",
              correct: true,
              explanation:
                "The 6 are busy day and night, so the lower price is safe. The others run only while they are needed. With work that can be interrupted, such as converting videos, there is a third way: leftover machines at a large discount, called spot or preemptible, which the provider can take back at short notice.",
            },
            {
              text: "Book all 20 for the year, since a third off is the best price that there is.",
              correct: false,
              explanation:
                "The last 8 are needed for a few hours a day. A third off a server that mostly idles is no saving.",
            },
            {
              text: "Book none, and let a group add and remove all of the servers by the hour.",
              correct: false,
              explanation:
                "Better than 20 all the time, but 6 of them never go away and could cost a third less.",
            },
          ],
        },
      },
      {
        title: "The toll between zones",
        body: `Data that crosses from one [[availabilityZone|zone]] to another costs about 2 cents per GB at some providers, counting both ends. A service reads 500 MB a second from a cache.`,
        design: drawing(`
  service a 0,0 Service in zone a
  data b 1.4,0 Cache in zone b
  service c 0,1.2 Service in zone a
  data d 1.4,1.2 Cache in zone a
  a > b : 500 MB a second
  c > d : 500 MB a second
`),
        question: {
          prompt: "What does it cost to have the cache in the other zone?",
          options: [
            {
              text: "About $26,000 a month. Read from a copy in the same zone if there is one.",
              correct: true,
              explanation:
                "500 MB × 2.6 million seconds is 1.3 million GB. Hardly anyone expects this line on the first bill. Copies in several zones are still right, for the day when one fails: let each service read from the nearest copy, and send only the writes across. Between regions the price is similar or higher, and the wait is far longer.",
            },
            {
              text: "About $260 a month, which is a fair price for being safe if a zone fails.",
              correct: false,
              explanation: "That is off by a hundred. 1.3 million GB at 2 cents each are $26,000.",
            },
            {
              text: "Nothing, since a provider charges only for what leaves its own network.",
              correct: false,
              explanation: "Many charge between zones too. Within a zone it is usually free.",
            },
          ],
        },
      },
      {
        title: "Paying to watch",
        body: `An app answers 1,000 requests a second and writes 20 log lines of 2 KB for each. The log service charges 50 cents for each GB it takes in.`,
        design: drawing(`
  service a 0,0.7 App: $500 a month
  logs l 1.4,0.7 Log service
  a > l : 40 MB a second
`),
        question: {
          prompt: "What happens to the bill?",
          options: [
            {
              text: "The logs cost about $50,000 a month. Keep all errors, and a sample of the rest.",
              correct: true,
              explanation:
                "40 MB × 2.6 million seconds is about 105,000 GB. One request in a hundred is enough to see what is normal, and errors and slow requests are kept in full. Numbers such as counts and latencies belong in metrics, which cost the same at any traffic. Set how long logs are kept, too.",
            },
            {
              text: "The logs cost about $500 a month. That is as much as the app, but worth it.",
              correct: false,
              explanation: "That would be 1,000 GB. The app writes that much every seven hours.",
            },
            {
              text: "The logs cost very little, as text compresses well and storage is cheap.",
              correct: false,
              explanation:
                "Storing them is cheap. The price is for taking them in and making them searchable.",
            },
          ],
        },
      },
      {
        title: "Is it too much?",
        body: `The bill rose from $20,000 to $30,000 a month within a year. In the same time, orders rose from 1 million to 2 million a month.`,
        design: drawing(`
  note 0,0 Last year: $20,000 for 1 million orders
  note 1.2,0 Now: $30,000 for 2 million orders
`),
        question: {
          prompt: "Should the team worry?",
          options: [
            {
              text: "No: an order costs 1.5 cents instead of 2. Watch that number, not the total.",
              correct: true,
              explanation:
                "A growing service costs more. The price for each order, user or video tells whether the design scales well, and whether the business can live on it. When it rises, find the largest line, and ask whose it is: labels that name the team or feature behind every part make that possible.",
            },
            {
              text: "Yes: costs rose by half, and a good design costs the same at any traffic.",
              correct: false,
              explanation: "No design does. Data and work grow with the orders. The question is how fast.",
            },
            {
              text: "Yes: it should have doubled with the orders, so something must be missing.",
              correct: false,
              explanation:
                "Some parts do not grow with traffic, and prices fall in bulk, so it is normal to grow more slowly.",
            },
          ],
        },
      },
      {
        title: "Cost in this app",
        body: `The cost shown under a design counts its machines, at prices in the range of what clouds charge. Targets are checked against that number.

While a simulation runs, click an empty spot on the canvas: the Inspect tab then also estimates what its traffic would add, for a size of answers that you choose. In an interview, two or three such numbers are plenty. "About 50 TB a month goes out, so data will cost more than the servers" is worth more than an exact price.`,
        design: drawing(`
  service m 0,0 Machines: per month
  service t 0,1 Traffic: per GB
  service r 0,2 Requests: per million
  service b 1.4,1 The bill
  m > b
  t > b
  r > b
`),
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
