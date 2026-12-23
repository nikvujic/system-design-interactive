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
  {
    id: "lesson-78-how-services-talk",
    title: "How clients and services talk",
    level: 8,
    summary:
      "What a new connection costs, when to use REST, gRPC or GraphQL, how a server can send news to a page, and why connections that stay open need care when you scale.",
    concepts: ["http", "grpc", "websockets", "polling", "load-balancing", "authentication"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Before the first byte",
        body: `Most requests travel over HTTP on top of TCP. TCP first agrees on a connection, which takes one round trip. [[tls|TLS]], which encrypts it, takes another in its current version. Only then does the request itself go out, for a third.`,
        question: {
          prompt:
            "A phone is 100 ms away from the server, there and back. The server answers in 5 ms. How long do a first and a second request on the same connection take?",
          options: [
            {
              text: "About 305 ms and 105 ms.",
              correct: true,
              explanation:
                "The first pays three round trips, the second only its own. This is why apps and servers keep connections open and reuse them, and why a CDN helps even with answers it cannot keep: the setup happens with an edge nearby.",
            },
            {
              text: "About 105 ms each.",
              correct: false,
              explanation:
                "That leaves out setting up the connection and the encryption, which cost two more round trips the first time.",
            },
            {
              text: "About 305 ms each.",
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
              text: "GraphQL for both, since it can do everything.",
              correct: false,
              explanation:
                "Between two services that know what they need, choosing fields adds work and no value. For the public, one request can ask for a huge amount, which makes limits harder.",
            },
            {
              text: "gRPC for both, since it is the fastest.",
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
              text: "A WebSocket, since the page is live.",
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
        question: {
          prompt:
            "Two services talk gRPC over a few connections that stay open for days, through a layer 4 load balancer. You add three servers because the old ones are full. What happens?",
          options: [
            {
              text: "Nearly nothing: the open connections stay on the old servers, and the new ones get no requests.",
              correct: true,
              explanation:
                "A connection is assigned once. Balance the requests instead of the connections, with a layer 7 load balancer or in the client, or close connections now and then so that they are shared out again. Servers with many WebSockets have the same problem after a scale-up.",
            },
            {
              text: "The load spreads evenly within seconds.",
              correct: false,
              explanation:
                "It would if every request were assigned anew. At layer 4 only new connections are, and here there are none.",
            },
            {
              text: "The connections break.",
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
              text: "The signed token: change its expiry time.",
              correct: false,
              explanation:
                "The token is on the phone, and changing it would break its signature. The server has no copy to edit.",
            },
            {
              text: "Neither can be ended before it expires.",
              correct: false,
              explanation: "A session can: it lives in a store the servers read on every request.",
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
    startingDesign: design([], []),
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
              text: "Order numbers that cannot be guessed.",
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
              text: "About 1 core, since signing in is a small request.",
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
        question: {
          prompt:
            "Each server keeps sessions in its own memory. A load balancer sends every request to any of four servers. What do users notice?",
          options: [
            {
              text: "They appear signed out on most requests, because three of the four servers do not know their session.",
              correct: true,
              explanation:
                "Sessions belong in a store that all servers share, usually an in-memory one. Always sending a user to the same server hides the problem, until that server restarts and signs out everyone on it.",
            },
            {
              text: "Nothing, since the browser sends the session id every time.",
              correct: false,
              explanation:
                "The id is only a key. A server that does not hold the session cannot tell whose it is.",
            },
            {
              text: "Requests get slower, since the servers ask each other.",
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
        question: {
          prompt: "The cache restarts empty. What happens, and what would prevent it?",
          options: [
            {
              text: "Everyone is signed out at once and signs in again together. Keep the sessions in a store with a replica, or in the database behind the cache.",
              correct: true,
              explanation:
                "This cache is the only place that has the data, so it is not really a cache. The wave of sign-ins makes it worse, because each one costs a slow password hash.",
            },
            {
              text: "Nothing: a cache fills itself again.",
              correct: false,
              explanation:
                "It does when there is something behind it to read from. Here the sessions existed nowhere else.",
            },
            {
              text: "Everyone stays signed in, but the first request is slower.",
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
        question: {
          prompt: "Why does the browser bring back a code, and not the token itself?",
          options: [
            {
              text: "What passes through the browser can leak through history, logs or extensions. The code works once, for a short time, and only together with the server's secret.",
              correct: true,
              explanation:
                "The token travels from server to server. Apps without a server of their own, such as mobile apps, cannot keep a secret and prove in another way that they are the one who asked: with a random value made for each sign-in, called PKCE.",
            },
            {
              text: "The token is too long for an address.",
              correct: false,
              explanation:
                "It would usually fit. An older variant did send it that way, and is no longer recommended because it leaked.",
            },
            {
              text: "So that the app never learns who the user is.",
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
        question: {
          prompt:
            "Answers are cached for 10 minutes. An employee is dismissed, and their access is removed at 12:00. What is the risk, and a sensible answer to it?",
          options: [
            {
              text: "They may keep access until 12:10. Cache for less time, and clear the entry when access is removed.",
              correct: true,
              explanation:
                "A stale profile picture is harmless, a stale permission is not. The time an answer is kept is the longest time that removed access can still work, so it is a security decision as well as a performance one.",
            },
            {
              text: "None: the cache notices the change.",
              correct: false,
              explanation:
                "A cache keeps what it has until the entry expires or something clears it. Nothing tells it by itself.",
            },
            {
              text: "They may keep access forever. Never cache permissions.",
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
        question: {
          prompt:
            "The database is encrypted at rest. An attacker finds a bug in the app that lets them run their own queries. Does the encryption help?",
          options: [
            {
              text: "No: the database decrypts the data for any query it accepts.",
              correct: true,
              explanation:
                "Encryption at rest protects a stolen disk or a copied backup. Against a broken app, what helps is an account with few rights, and encrypting the most sensitive fields with a key that this app does not hold.",
            },
            {
              text: "Yes: the attacker sees only encrypted data.",
              correct: false,
              explanation:
                "The queries run through the app's own connection, and the database returns readable rows, as it does for the app.",
            },
            {
              text: "Only if the connection uses TLS too.",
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
    id: "lesson-83-one-app-or-many-services",
    title: "One application or many services",
    level: 8,
    summary:
      "What splitting an application into services gains and costs, how to divide the data, and how to move step by step.",
    concepts: ["microservices", "monolith", "service-discovery", "availability", "data-ownership"],
    unlockedComponents: [],
    startingDesign: design([], []),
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
        question: {
          prompt: "Which of these is the strongest reason to move a part into its own service?",
          options: [
            {
              text: "Video conversion needs machines with graphics cards and sometimes uses up all the memory, which also stops the checkout.",
              correct: true,
              explanation:
                "It needs other hardware, grows separately and fails in a way that harms the rest. All three problems go away when it runs on its own.",
            },
            {
              text: "The code has become messy.",
              correct: false,
              explanation:
                "Services do not tidy code. The same tangle comes back as calls over the network, which are harder to change.",
            },
            {
              text: "Services make each request faster.",
              correct: false,
              explanation: "Usually the opposite: what was a function call becomes a trip over the network.",
            },
          ],
        },
      },
      {
        title: "Calls that can fail",
        body: `A function call inside an application nearly always works and takes almost no time. A call to another service takes a millisecond or more, and may fail, hang, or succeed without the answer arriving.`,
        question: {
          prompt:
            "Showing a page now needs six services, and each is up 99.9% of the time, independently of the others. How often does the page work?",
          options: [
            {
              text: "About 99.4% of the time, which is over 4 hours of failure a month.",
              correct: true,
              explanation:
                "0.999 multiplied by itself six times is 0.994. One service alone would fail for about 44 minutes. This is why services need timeouts, [[fallback|fallbacks]] and [[circuitBreaker|circuit breakers]], and why a page should still work without its less important parts.",
            },
            {
              text: "99.9%, the same as each of them.",
              correct: false,
              explanation:
                "That would need all six to fail at the same moments. When they fail independently, their failures add up.",
            },
            {
              text: "Nearly 100%, since six services back each other up.",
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
        question: {
          prompt:
            "Orders and shipping are separate services that read and write the same tables. What goes wrong first?",
          options: [
            {
              text: "Neither can change a table without the other, so they still have to be released together.",
              correct: true,
              explanation:
                "This is a **distributed monolith**: all the costs of the network and none of the independence. If two parts always need the same tables and change together, they are probably one service.",
            },
            {
              text: "The database refuses connections from two applications.",
              correct: false,
              explanation: "It accepts them without complaint, which is why this happens so easily.",
            },
            {
              text: "Nothing: sharing tables avoids copies, so it is the better design.",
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
        question: {
          prompt: "Orders and stock now have a database each. How does an order reduce the stock safely?",
          options: [
            {
              text: "Each service commits its own step, and a later failure is undone by another step, such as cancelling the order.",
              correct: true,
              explanation:
                "This is a [[saga]]. For a moment, one side knows about the order and the other does not, and the product has to allow for that. An [[outbox]] makes sure that the message between the two is not lost. Reports read from copies of the data gathered in one place.",
            },
            {
              text: "With one transaction, as before.",
              correct: false,
              explanation:
                "A database's transaction covers only its own tables. Two-phase commit can cover both, but it holds locks while waiting for the slowest side, and few systems accept that.",
            },
            {
              text: "The order service writes to the stock database directly.",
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
              text: "An operator removes its address.",
              correct: false,
              explanation:
                "With copies that change many times a day, nobody could keep up. The list has to maintain itself.",
            },
            {
              text: "The crashed copy tells the others.",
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
        question: {
          prompt: "Which part is a good first one to move?",
          options: [
            {
              text: "Sending notifications: few others depend on it, and a short outage only delays messages.",
              correct: true,
              explanation:
                "The first move is mostly about learning: releases, monitoring, calls that fail. A part at the edge, with little data of its own, keeps the mistakes cheap.",
            },
            {
              text: "The orders, because they are the heart of the business.",
              correct: false,
              explanation:
                "Nearly everything touches them, and a mistake costs money at once. They come later, when the way of moving has been tried.",
            },
            {
              text: "All parts together, so that the old application can be switched off sooner.",
              correct: false,
              explanation:
                "Then nothing works until everything does, and there is no way back for a single part.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
