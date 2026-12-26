import { type Lesson, LessonSchema } from "@sdi/schema";
import {
  chatAnswers,
  codeJudge,
  commentServers,
  countedInWindows,
  crawler,
  design,
  driverLocations,
  fileSync,
  handedOff,
  lostCache,
  mapTiles,
  messageLog,
  messageLogAt,
  notifications,
  productSearch,
  rollingDeploy,
  stockEngines,
  suggestions,
  topList,
  transcoding,
  urlShortener,
} from "./designs";
import { drawing } from "./drawing";

/** Level 9: Case studies, each a whole system from requirements to its hardest parts. */
export const CASE_STUDIES: Lesson[] = [
  {
    id: "lesson-20-url-shortener",
    title: "Case study: a URL shortener",
    level: 9,
    summary:
      "A classic interview question worked end to end: requirements, estimates, short codes, caching and analytics.",
    concepts: ["case-study", "estimation", "caching", "interviews"],
    unlockedComponents: ["clients", "server", "load_balancer", "database", "cache", "queue", "worker"],
    startingDesign: drawing(`
      user a 0,0 Someone sharing a link
      user b 0,1.4 Millions of readers
      service s 1.4,0.7 URL shortener
      data d 2.4,0.7 10 years of links
      a > s : 100 million a month
      b > s : 10 billion a month
      s > d
    `),
    steps: [
      {
        title: "The question and its scale",
        body: `"Design a URL shortener": a service that turns a long link into a short code of a few characters, and redirects anyone who opens the short link. After asking about scale, suppose the answers are: 100 million new links a month, 10 billion redirects a month, links kept for 10 years, and redirects must be fast and almost never fail.

A month has about 2.6 million seconds.`,
        question: {
          prompt: "10 billion redirects a month is roughly how many per second on average?",
          options: [
            {
              text: "About 400",
              correct: false,
              explanation: "10 billion ÷ 2.6 million seconds is about 3,900, ten times more.",
            },
            {
              text: "About 3,900",
              correct: true,
              explanation:
                "10,000,000,000 ÷ 2,600,000 ≈ 3,850 a second. With peaks perhaps one and a half times that, plan for around 6,000. Creating links is 100 times rarer: about 40 a second.",
            },
            {
              text: "About 39,000",
              correct: false,
              explanation: "Recheck the division: 10 billion ÷ 2.6 million is about 3,850.",
            },
          ],
        },
      },
      {
        title: "How short can the code be?",
        body: `Each link needs a unique code. Using letters and digits (a–z, A–Z, 0–9) gives 62 choices per character, so 6 characters allow 62⁶, about 57 billion codes.`,
        design: drawing(`
          service long 0,0 A long address
          service code 1.4,0 a b 3 X 9 ?
          long > code : gets a short code
          note 1.4,0.8 One character: 62 choices. Two: 62 × 62 = 3,844. Three: 238,328. And so on.
          note 0,0.8 100 million new links a month, for 10 years.
        `),
        question: {
          prompt: "Over 10 years at 100 million links a month, how many characters does the code need?",
          options: [
            {
              text: "5 characters",
              correct: false,
              explanation: "62⁵ is about 916 million codes, used up in under a year at 100 million a month.",
            },
            {
              text: "6 characters",
              correct: true,
              explanation:
                "10 years × 12 months × 100 million = 12 billion links, and 62⁶ ≈ 57 billion codes leaves plenty of room. Codes can come from a counter turned into base 62, or from a hash of the link, which then has to handle the rare collision.",
            },
            {
              text: "10 characters",
              correct: false,
              explanation:
                "It works, but 62¹⁰ is far more than needed, and the point of the service is short links.",
            },
          ],
        },
      },
      {
        title: "A first design",
        body: `Redirects are a read: look up the code and send the user on. Here is a first design: a load balancer, five 4-core servers and a 2-core database holding a million links. The users send 6,000 requests a second, 1% of them new links.`,
        design: urlShortener(),
        task: {
          instruction: "Press play and find the bottleneck.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The servers are about 70% busy, but the database is saturated and about half the redirects fail. Every redirect reads it, and 6,000 reads a second is more than 2 cores can answer.`,
        },
      },
      {
        title: "Fix the read path",
        body: `Redirects outnumber new links 100 to 1, and a small share of links gets most of the clicks. Both point to the same fix.`,
        task: {
          instruction: "Add a cache, give it room for 20,000 links, and connect every server to it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "cache", every: true },
              { kind: "metric", metric: "errorRate", below: 0.001 },
              { kind: "metric", metric: "latencyP99Ms", below: 15 },
            ],
          },
          feedback: `The cache holds only 2% of the links, yet answers almost 80% of redirects, because popular links repeat. The database drops to under half busy, the errors are gone and the slowest redirects take under 10 ms, for about $28 a month more. In an interview, this is the moment to mention that a cached link can briefly outlive a deleted one.`,
          example: urlShortener(20_000),
        },
      },
      {
        title: "A viral link",
        body: `Interviewers often follow up with an extreme case.`,
        question: {
          prompt:
            "A celebrity shares one short link, and it suddenly gets 20% of all redirects. What happens to this design?",
          options: [
            {
              text: "Very little: one very popular link is the easiest case for the cache.",
              correct: true,
              explanation:
                "A hot key hurts when it all lands on one shard of a database. Here the link stays in the cache, so the database never sees those redirects. If even one cache node could not keep up, the link could be copied to several caches or kept in each server's memory.",
            },
            {
              text: "The database is overloaded, since a fifth of all redirects now asks for one row.",
              correct: false,
              explanation:
                "After the first redirect the link is in the cache, so later redirects for it never reach the database.",
            },
            {
              text: "Other redirects slow down, since the cache fills with copies of the viral link.",
              correct: false,
              explanation: "The cache stores each link once, however often it is read.",
            },
          ],
        },
      },
      {
        title: "Counting clicks",
        body: `A last common follow-up: the product team wants click counts per link.`,
        question: {
          prompt: "Where should clicks be counted?",
          options: [
            {
              text: "Each redirect puts an event on a queue, and workers write totals in batches.",
              correct: true,
              explanation:
                "The redirect stays as fast as before, the counting happens in the background, and batching turns thousands of tiny writes into a few larger ones. Counts appear a few seconds late, which is fine for analytics.",
            },
            {
              text: "Each redirect adds 1 to the link's row in the database before it answers.",
              correct: false,
              explanation:
                "That adds 6,000 writes a second to the database that the cache just protected, and every redirect waits for its write. Popular links would also see many writes to the same row at once.",
            },
            {
              text: "Each redirect adds 1 to a number in the cache, where it costs almost nothing.",
              correct: false,
              explanation:
                "Caches can drop items at any time to make room, so counts kept only there would be lost.",
            },
          ],
        },
      },
      {
        title: "Which kind of redirect",
        body: `A redirect is an answer without a page, only a new address. There are two kinds. After a **permanent** one (status 301), the browser may remember the address and go there by itself the next time. After a **temporary** one (302), it asks again every time.`,
        design: drawing(`
  app b 0,0.7 Browser
  service s 1.3,0 Shortener
  service l 1.3,1.4 The long address
  b > s : first click
  b > l : later clicks?
`),
        question: {
          prompt: "The product team counts clicks and lets people change where a link leads. Which one fits?",
          options: [
            {
              text: "Temporary, since every click then comes by and gets the current address.",
              correct: true,
              explanation:
                "The price is more requests, which the cache answers easily. A permanent redirect saves them, but the service never hears of the second click, and a browser may keep sending people to the old address for a long time.",
            },
            {
              text: "Permanent, since the browser then goes to the right page without a detour.",
              correct: false,
              explanation:
                "It is faster from the second click on. But those clicks are not counted, and a changed link is not noticed.",
            },
            {
              text: "Either of them, since the person sees the same page in both of the cases.",
              correct: false,
              explanation:
                "They see the same page today. The difference is what the browser does the next time.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-26-news-feed",
    title: "Case study: a news feed",
    level: 9,
    summary: "Building every user's feed from the people they follow, and the celebrity problem.",
    concepts: ["case-study", "fan-out", "caching", "interviews"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Copy on write",
        body: `"Design a news feed": each user sees recent posts from the accounts they follow. The diagram sizes one app: 10 million users following 200 accounts each, posting twice and loading their feed 20 times a day.

The first approach precomputes feeds: when someone posts, the post is copied into the stored feed of each follower ([[fanout|fan-out]] on write). Loading a feed is then one read.`,
        widget: "fanout",
        question: {
          prompt: "With fan-out on write, what happens when a celebrity with 5 million followers posts?",
          options: [
            {
              text: "One post triggers 5 million feed writes, so some followers see it minutes later.",
              correct: true,
              explanation:
                "Average costs look fine, around 46,000 feed writes a second, but celebrities make the work very uneven: one post equals a day of posting by thousands of ordinary users.",
            },
            {
              text: "Nothing special: a post is written once, so each one costs the same as any other.",
              correct: false,
              explanation:
                "Each post costs one write per follower, so a post by someone with 5 million followers costs 5 million writes.",
            },
            {
              text: "The celebrity's followers have to load their feeds twice before the post shows up.",
              correct: false,
              explanation: "Feed loads stay one read; the cost is on the writing side.",
            },
          ],
        },
      },
      {
        title: "Gather on read",
        body: `The opposite approach stores each post once and builds a feed when it is loaded, by fetching recent posts from every followed account and merging them. Choose it in the diagram.`,
        widget: "fanout",
        question: {
          prompt: "Why is pure fan-out on read expensive for this app?",
          options: [
            {
              text: "Loads are ten times more frequent than posts, and each fetches from 200 accounts.",
              correct: true,
              explanation:
                "About 2,300 loads a second × 200 accounts is over 460,000 lookups a second, all on the path a user is waiting for. Posting became cheap, but posting is the rarer operation.",
            },
            {
              text: "Each post has to be written into the feed of every follower as soon as it is made.",
              correct: false,
              explanation: "That is fan-out on write; with fan-out on read, a post is written once.",
            },
            {
              text: "The posts of a celebrity cannot be fetched this way, so they need a second system.",
              correct: false,
              explanation: "It shows them fine: a celebrity is just one of the 200 accounts fetched.",
            },
          ],
        },
      },
      {
        title: "Both, depending on the account",
        body: `Most large feeds combine the two. Choose the hybrid.`,
        widget: "fanout",
        question: {
          prompt: "How does the hybrid keep both costs down?",
          options: [
            {
              text: "Ordinary posts are pushed into feeds; the celebrities' are merged in at load time.",
              correct: true,
              explanation:
                "Ordinary posts have few followers, so pushing them is cheap and loads stay one read. Celebrities are few, so merging their posts at load time adds only a handful of lookups, and a celebrity post costs one write.",
            },
            {
              text: "Posts are pushed during the day, when people read, and pulled together at night.",
              correct: false,
              explanation:
                "The split is by account, not by time: whether pushing a post is cheap depends on how many followers its author has.",
            },
            {
              text: "The posts of celebrities are left out of feeds, and shown only on their profiles.",
              correct: false,
              explanation:
                "They are still shown; they are just added when the feed is loaded instead of copied in advance.",
            },
          ],
        },
      },
      {
        title: "Where feeds live",
        body: `Precomputed feeds are read constantly, so where they are stored matters.`,
        design: drawing(`
          app u 0,0.7 Someone opens the app
          service s 1,0.7 Feed service
          data f 2.2,0 Ready-made feeds: ?
          data p 2.2,1.4 Posts database
          u > s
          s > f : a list of post ids
          s > p : the posts themselves
        `),
        question: {
          prompt: "Where should each user's precomputed feed be kept?",
          options: [
            {
              text: "In memory, keyed by user, with only the most recent few hundred entries.",
              correct: true,
              explanation:
                "Almost all loads want the newest posts, so a short list per user covers them from memory. Users who stop visiting can have their feed dropped and rebuilt when they return. Older posts come from the database when someone scrolls that far.",
            },
            {
              text: "In the main database, with one row for every feed entry, kept forever.",
              correct: false,
              explanation:
                "Tens of thousands of writes a second and the most frequent reads would all land on the database, mostly for old entries nobody looks at.",
            },
            {
              text: "On each user's phone only, which has enough room for everything they follow.",
              correct: false,
              explanation:
                "A phone can cache a feed, but the posts still have to be gathered on the server; and users switch devices.",
            },
          ],
        },
      },
      {
        title: "In the interview",
        body: `A strong answer to this question walks the same path: estimate posts and loads per second, show that loads dominate, propose fan-out on write, spot the celebrity problem, and move to the hybrid. Follow-ups often cover ranking (ordering by relevance rather than time), pagination, and what happens to a feed when someone unfollows an account.`,
        design: drawing(`
          service post 0,0 Someone posts
          data feeds 1.33,0 Followers' feeds
          app read 2.49,0 A follower reads
          post > feeds : copied on write
          feeds > read : ready to show
          service star 0,1.4 A celebrity posts
          data one 1.33,1.4 Stored once
          star > one : not copied
          one > read : added on read
        `),
      },
    ],
  },
  {
    id: "lesson-29-chat",
    title: "Case study: a chat system",
    level: 9,
    summary: "Delivering messages instantly, across servers, in order, and to people who are offline.",
    concepts: ["case-study", "websockets", "ordering", "sharding", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      app a 0,0 Alice's app
      service s 1.2,0 Messaging service
      app b 2.4,0 Bob's app
      a > s : "Lunch?"
      note 2,0.8 Bob's app is open. It has asked for nothing, so how does it find out?
      note 0,0.8 23,000 messages a second on average.
    `),
    steps: [
      {
        title: "Instant delivery",
        body: `"Design a chat app" with one-to-one and group chats, message history, and messages that appear instantly. Suppose 50 million daily users send 40 messages each: 2 billion a day, about 23,000 a second on average.

The first question is how a message reaches the recipient's app the moment it is sent.`,
        question: {
          prompt: "How should the recipient's app learn about new messages?",
          options: [
            {
              text: "Keep a connection open to a chat server, which sends messages as they arrive.",
              correct: true,
              explanation:
                "With a [[webSocket|WebSocket]], the server pushes each message the moment it has it. Millions of mostly idle open connections are the cost, which chat servers are built to hold.",
            },
            {
              text: "Ask the server for new messages every second, which is fast enough for people.",
              correct: false,
              explanation:
                'With 50 million users that is tens of millions of requests a second, nearly all answered "nothing new", and messages still arrive up to a second late.',
            },
            {
              text: "Let phones send their messages to each other directly, without any server.",
              correct: false,
              explanation:
                "Phones go offline, change networks and sit behind firewalls; a server in the middle is what makes delivery and history reliable.",
            },
          ],
        },
      },
      {
        title: "Across servers",
        body: `One chat server holds perhaps tens of thousands of connections, so millions of users are spread over many servers. The sender and the recipient are usually connected to different ones.`,
        design: drawing(`
          app a 0,0 Alice's app
          service s1 1.2,0 Connection server 1
          app b 0,1.6 Bob's app
          service s7 1.2,1.6 Connection server 7
          a > s1 : open connection
          b > s7 : open connection
          note 2,0.5 Server 1 has the message, and hundreds of servers could be the one that Bob is on.
        `),
        question: {
          prompt:
            "Alice's app is connected to chat server 1 and Bob's to server 7. How does Alice's message reach Bob?",
          options: [
            {
              text: "A shared registry says which server holds Bob's connection; server 1 passes it on there.",
              correct: true,
              explanation:
                "The registry, often kept in a fast in-memory store, maps users to servers, and servers forward messages to each other, directly or through a publish-subscribe system.",
            },
            {
              text: "Server 1 sends the message to every chat server, and the one that has Bob delivers it.",
              correct: false,
              explanation:
                "It works for a handful of servers, but with hundreds, every message would be sent hundreds of times.",
            },
            {
              text: "Bob's app is told to reconnect to server 1, and receives the message over there.",
              correct: false,
              explanation:
                "Apps would be constantly reconnecting to whichever server each sender happened to use.",
            },
          ],
        },
      },
      {
        title: "In order",
        body: `In a group chat, everyone should see messages in the same order, even when several people send at once.`,
        design: drawing(`
          app a 0,0 Ana: Pizza or sushi?
          app b 0,1 Ben: Pizza!
          app c 0,2 Cleo: Not again
          service s1 1.2,0 Server 1
          service s2 1.2,1 Server 2
          service s3 1.2,2 Server 3
          a > s1 : 12:00:00.120
          b > s2 : 12:00:00.115
          c > s3 : 12:00:00.121
          note 2,0.8 Each server has its own clock, and clocks differ by a few milliseconds.
        `),
        question: {
          prompt: "How should the order of a group's messages be decided?",
          options: [
            {
              text: "Give each message the next number in its conversation, all at one place.",
              correct: true,
              explanation:
                "One place per conversation, such as the shard or server responsible for it, gives a single agreed order. Different conversations can still be handled in parallel.",
            },
            {
              text: "Sort by the time on each sender's phone, which the app sends along.",
              correct: false,
              explanation:
                "Phone clocks differ by seconds or more, so replies could appear before the messages they answer.",
            },
            {
              text: "Sort by the time at which each message reached its chat server.",
              correct: false,
              explanation:
                "Different servers have slightly different clocks, so two servers can disagree about which of two messages came first.",
            },
          ],
        },
      },
      {
        title: "When the recipient is offline",
        body: `Many recipients are not connected when a message is sent.`,
        design: drawing(`
          app a 0,0 Alice's app
          service s 1.2,0 Messaging service
          app b 2.4,0 Bob's phone: off
          a > s : "See you at 8"
          note 1.2,0.8 There is no connection to Bob. What now?
        `),
        question: {
          prompt: "What happens to a message for someone who is offline?",
          options: [
            {
              text: "It is stored first, and the app fetches what it has missed when it reconnects.",
              correct: true,
              explanation:
                "Storing every message before delivering it means nothing is lost if a server or connection fails, and reconnecting apps catch up from where they stopped. A push notification tells the person that something has arrived.",
            },
            {
              text: "It is dropped, since nobody was connected to receive it, and the sender is told.",
              correct: false,
              explanation:
                "Chat apps promise delivery; losing messages to someone briefly offline would break that.",
            },
            {
              text: "The sender's app keeps it, and tries again until the recipient comes online.",
              correct: false,
              explanation:
                "The sender may go offline too; the server is what holds the message until it can be delivered.",
            },
          ],
        },
      },
      {
        title: "Storing billions of messages",
        body: `At 2 billion messages a day, history outgrows one database quickly.`,
        design: drawing(`
          service s 0,1 Messaging service
          data d1 1.4,0 Shard 1
          data d2 1.4,1 Shard 2
          data d3 1.4,2 Shard 3
          s > d1 : 2 billion a day
          s > d2 : split by what?
          s > d3
          note 2.2,0.7 Almost every read is: the latest messages of one conversation.
        `),
        question: {
          prompt: "What is a good shard key for messages?",
          options: [
            {
              text: "The conversation id.",
              correct: true,
              explanation:
                "Opening a chat reads one conversation's recent messages, which then sit on one shard, and there are so many conversations that load spreads evenly, as the shard key lesson showed.",
            },
            {
              text: "The date the message was sent.",
              correct: false,
              explanation:
                "All of today's writes would land on one shard, and reading a conversation would touch a shard per day.",
            },
            {
              text: "The sender's country.",
              correct: false,
              explanation:
                "A few countries would carry most traffic, and a conversation between countries would be split across shards.",
            },
          ],
        },
      },
      {
        title: "Who is online",
        body: `The app shows a green dot next to friends who are online. On a train, a phone loses its connection for a few seconds, again and again.`,
        design: drawing(`
  app p 0,0.7 Phone on a train
  service s 1.2,0.7 Presence service
  user f 2.4,0.7 200 friends
  p > s : every 5 seconds
  s > f : on, off, on, off?
`),
        question: {
          prompt: "How should the service decide that someone is offline?",
          options: [
            {
              text: "When no sign of life has come for 30 seconds or so, though one is due every 5.",
              correct: true,
              explanation:
                "The app sends a small **heartbeat** every few seconds, and one or two may get lost. The dot stays green through a tunnel, and turns gray half a minute late when someone really leaves, which nobody minds. Friends are told only when it changes, and in large groups only when someone opens the list of members.",
            },
            {
              text: "As soon as its connection closes, since a server learns of that immediately.",
              correct: false,
              explanation:
                "Each short gap would then go out to 200 friends twice. And when a phone just disappears, the server may not notice for minutes.",
            },
            {
              text: "When the app says so, by sending a last message just before it is closed.",
              correct: false,
              explanation: "A phone with an empty battery sends nothing, and would stay online forever.",
            },
          ],
        },
      },
      {
        title: "One person, several devices",
        body: `Bob reads on a phone and on a laptop. The laptop was closed for two days. Messages in each conversation have rising numbers.`,
        design: drawing(`
  app p 0,0 Phone: has up to 940
  app l 0,1.2 Laptop: has up to 610
  data m 1.4,0.6 Messages up to 940
  p > m : nothing new
  l > m : after 610?
`),
        question: {
          prompt: "How does the laptop catch up?",
          options: [
            {
              text: "It remembers the last number it has, and asks for everything after that.",
              correct: true,
              explanation:
                "Each device keeps a position of its own, so any number of them can catch up independently, as readers of a log do. What the person has read is kept once for all devices, so that a message read on the phone does not show up as new on the laptop.",
            },
            {
              text: "The server keeps a list for each device of the messages it has not had yet.",
              correct: false,
              explanation:
                "That works, but a tablet in a drawer makes its list grow forever. One number for each device says the same.",
            },
            {
              text: "It fetches the whole conversation, and leaves out what it already shows.",
              correct: false,
              explanation: "That is 940 messages to get 330, and it gets worse with every year.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-32-ride-sharing",
    title: "Case study: ride sharing",
    level: 9,
    summary:
      "Tracking a million moving drivers, finding the nearest ones fast, and never giving one driver two riders.",
    concepts: ["case-study", "geospatial", "sharding", "transactions", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      app d 0,0 1 million drivers
      app r 0,1.4 Riders
      service s 1.5,0.7 Ride service
      d > s : where I am, every 4 seconds
      r > s : 20 million rides a day
    `),
    steps: [
      {
        title: "Where the load really is",
        body: `"Design a ride-sharing service": riders ask for a ride, see nearby drivers, and get matched to one. Suppose 1 million drivers are online at the busiest time, each phone sending its location every 4 seconds, and 20 million rides are booked a day.`,
        question: {
          prompt: "Which part of the traffic is largest?",
          options: [
            {
              text: "Location updates: 1 million drivers, one every 4 seconds each.",
              correct: true,
              explanation:
                '20 million rides a day is only about 230 bookings a second on average. A quick [[backOfTheEnvelope|estimate]] shows the design is mostly about absorbing location updates and answering "who is near here?".',
            },
            {
              text: "Ride bookings: 20 million of them a day, each with a payment.",
              correct: false,
              explanation:
                "Spread over 86,400 seconds that is about 230 a second, tiny next to a quarter of a million location updates.",
            },
            {
              text: "Riders who open the app: far more people look than book.",
              correct: false,
              explanation:
                "That matters too, but each opening is one request, while every online driver sends an update every few seconds all shift long.",
            },
          ],
        },
      },
      {
        title: "Keeping locations",
        body: `For matching, only each driver's latest position matters, and a position older than a few seconds is already wrong.`,
        design: drawing(`
          app d 0,0 Driver 17
          service s 1,0 Location service
          data p 2.2,0 Position of driver 17
          d > s : every 4 seconds
          s > p : ?
          note 2.2,0.8 12:00:00 Main Street. 12:00:04 Bridge. 12:00:08 Station. Only the last one is of use.
        `),
        question: {
          prompt: "Where should the latest driver positions live?",
          options: [
            {
              text: "In memory, one entry per driver that each update overwrites.",
              correct: true,
              explanation:
                "Overwriting an in-memory entry is cheap, and losing a few seconds of positions in a crash costs nothing: the next update arrives within 4 seconds. If trip history is needed, updates can also go to a log or queue and be stored in bulk.",
            },
            {
              text: "In the main database, as a new row for each of the updates.",
              correct: false,
              explanation:
                "That is 250,000 durable writes a second, almost all of which are never read again, kept in the same database that holds bookings and payments.",
            },
            {
              text: "On the drivers' phones, which are asked when a ride is requested.",
              correct: false,
              explanation:
                "Asking every phone nearby at request time is slow and unreliable on mobile networks, and the server would not know which phones are nearby to ask.",
            },
          ],
        },
      },
      {
        title: "Who is near here?",
        body: `Checking the distance to all million drivers for each request is far too slow. Instead, the map is divided into cells and drivers are indexed by the cell they are in. A [[geohash]] names cells so that cells inside a bigger cell share its name as a prefix; six characters give cells of about 1.2 by 0.6 km. A search looks up the rider's cell and returns the drivers in it. Try it on the map: move the rider to a cell edge and compare the two searches.`,
        widget: "nearby",
        question: {
          prompt: "Why does the search also look at the eight cells around the rider's cell?",
          options: [
            {
              text: "A rider near an edge can be closer to a driver just across it than to any inside.",
              correct: true,
              explanation:
                "Cell edges are arbitrary lines. Two people 50 m apart can sit in different cells, and their geohashes may not even share a prefix, so the neighbors must be checked explicitly.",
            },
            {
              text: "A rider should see many cars on the map, and one cell alone often looks too empty.",
              correct: false,
              explanation: "That is a side effect; the reason is correctness at cell edges.",
            },
            {
              text: "A driver is stored in nine cells at once, so all nine have to be read each time.",
              correct: false,
              explanation:
                "Each driver is in exactly one cell, which keeps updates cheap; searching nine cells is the price paid at query time.",
            },
          ],
        },
      },
      {
        title: "Busy and empty places",
        body: `A downtown cell at rush hour may hold hundreds of drivers, while a cell in the countryside has none for kilometers around.`,
        design: drawing(`
          app a 0,0 Rider in the center
          data c1 0.9,0 Cell: 400 drivers
          app b 0,1.4 Rider in a village
          data c2 0.9,1.4 Cell: no driver
          data c3 1.6,1.4 Next cell: none
          data c4 2.3,1.4 Third cell: 2 drivers
          a > c1
          b > c2
          note 1.6,-0.1 All cells have the same size.
        `),
        question: {
          prompt: "How can one design serve both a dense city center and an empty rural area?",
          options: [
            {
              text: "Widen the search until enough drivers are found, or split the cells that are dense.",
              correct: true,
              explanation:
                "Widening the search by shortening the geohash prefix finds the few rural drivers. A quadtree goes further and keeps splitting a cell into four whenever it holds too many drivers, so busy areas get small cells and empty areas big ones.",
            },
            {
              text: "Make all of the cells very small, so that a search in the city finds only a few.",
              correct: false,
              explanation: "Then a rural search has to check thousands of empty cells to find anyone.",
            },
            {
              text: "Make all of the cells very large, so that a search in the country finds someone.",
              correct: false,
              explanation:
                "Then a downtown search returns thousands of drivers that must each be checked for distance, which is the slow scan the cells were meant to avoid.",
            },
          ],
        },
      },
      {
        title: "One driver, one rider",
        body: `Two riders a block apart request at the same moment, and both are matched to the same nearest driver. Matching servers each read "available", then each assign the driver: a [[lostUpdate|lost update]] with real people waiting on the street.`,
        design: drawing(`
          app a 0,0 Rider 1
          app b 0,1.4 Rider 2
          service m1 1,0 Matching server 1
          service m2 1,1.4 Matching server 2
          data d 2.4,0.7 Driver 17: available
          a > m1
          b > m2
          m1 > d : 1 available? yes
          m2 > d : 1 available? yes
          note 2.4,1.4 2 Both are about to write: driver 17 is mine.
        `),
        question: {
          prompt: "How should a matcher claim a driver so that only one rider gets them?",
          options: [
            {
              text: "With one conditional write: set the driver to busy only if they are still available.",
              correct: true,
              explanation:
                "The check and the change happen as one step on the store that owns the driver's state, so exactly one claim succeeds. The losing matcher offers the next nearest driver instead.",
            },
            {
              text: "By reading the driver's status twice, once before and once just after the matching.",
              correct: false,
              explanation:
                'Both matchers can read twice and still both see "available"; reading more does not close the gap.',
            },
            {
              text: "By letting the driver's app reject the second ride, since it knows about the first.",
              correct: false,
              explanation:
                "Then a rider is told they have a car that is not coming, and the phone becomes the place where consistency is decided.",
            },
          ],
        },
      },
      {
        title: "Splitting by place",
        body: `Matching is local: a rider in Paris never needs a driver in Tokyo. So locations and matching are [[sharding|sharded]] by region, each city or part of a city on its own machines.`,
        design: drawing(`
          app r 0,1 Riders
          data p1 1.4,0 Paris: calm
          data p2 1.4,1 Stadium: 40,000 rides
          data p3 1.4,2 Tokyo: calm
          r > p1
          r > p2 : nearly all requests
          r > p3
        `),
        question: {
          prompt:
            "A stadium empties after a concert and 40,000 people request rides in the same few cells. What is this, in sharding terms?",
          options: [
            {
              text: "A hot key: one shard gets far more load than all of the others.",
              correct: true,
              explanation:
                "As with any [[hotKey|hot key]], adding shards elsewhere does not help. The busy region needs its own capacity, finer cells so its load can be split, or limits on how fast requests are taken in.",
            },
            {
              text: "A replication lag: the copies cannot keep up with the requests.",
              correct: false,
              explanation:
                "Nothing here waits for copies to catch up; one shard simply receives too much traffic.",
            },
            {
              text: "An uneven ring, which consistent hashing solves on its own.",
              correct: false,
              explanation:
                "[[consistentHashing|Consistent hashing]] spreads many keys evenly, but all these requests are for the same few keys, so they still land together.",
            },
          ],
        },
      },
      {
        title: "One city's locations",
        body: `Take one city: 20,000 drivers, each phone sending its location every 4 seconds, so 5,000 updates a second. They go to a location store kept in memory, drawn here as a database with 2 cores that takes about 0.45 ms per write.`,
        design: driverLocations(1),
        task: {
          instruction: "Press play.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 3 },
              { kind: "metric", metric: "errorRate", above: 0.1 },
            ],
          },
          feedback: `The store can write about 4,400 locations a second, fewer than arrive. It is always full: about one update in seven is refused, and the rest wait around 25 ms. Reads are not the problem here; writes are, and a read replica would not help with them.`,
        },
      },
      {
        title: "Split the drivers",
        body: `[[sharding|Shards]] each hold part of the drivers, so each takes part of the writes.`,
        task: {
          instruction: 'Select the location store and set "Shards" to 2.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "shards", atLeast: 2 },
              { kind: "runFor", seconds: 5 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Each shard holds about half of the drivers and is about 60% busy, and no update is refused. Here drivers are split by their id, which spreads them evenly. Split by place, as in the step before, each city's searches stay on one shard, but a busy downtown can make its shard the hot one.`,
          example: driverLocations(2),
        },
      },
    ],
  },
  {
    id: "lesson-33-payments",
    title: "Case study: payments without double charges",
    level: 9,
    summary:
      "Charging a card exactly once when networks time out, requests repeat and servers crash halfway.",
    concepts: ["case-study", "idempotency", "transactions", "delivery-guarantees", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user c 0,0 Customer
      service p 1,0 Payment service
      external x 2.4,0 Card processor
      c > p : pays
      p > x : charge $80
      note 1.7,0.8 10 seconds later, no answer has come back.
    `),
    steps: [
      {
        title: "The timeout that matters most",
        body: `"Design the checkout for an online shop." Most of it is ordinary, but one moment is not: the shop's payment service asks an outside card processor to charge the customer, and after 10 seconds there is still no answer.`,
        question: {
          prompt: "The request to charge the card timed out. What do you know?",
          options: [
            {
              text: "Nothing about the outcome: it may have failed, or only the answer was lost.",
              correct: true,
              explanation:
                "A [[timeout]] only says no answer arrived in time. Treating it as a failure and charging again risks charging twice; treating it as success risks shipping unpaid orders. The design has to find out, or make a repeat harmless.",
            },
            {
              text: "The charge failed, since no answer came, so it is safe to try it again.",
              correct: false,
              explanation:
                "The processor may have charged the card and only the reply was lost. A plain retry would then charge the customer a second time.",
            },
            {
              text: "The charge succeeded, since the processor had already received the request.",
              correct: false,
              explanation:
                "The request may have been lost on the way there, or rejected; there is no way to tell from silence.",
            },
          ],
        },
      },
      {
        title: "Making a repeat harmless",
        body: `The usual answer is an **idempotency key**: a unique value sent with the charge request. The processor remembers each key it has seen with its result, and a request repeating a known key gets the stored result back instead of a second charge. That makes the request [[idempotency|idempotent]], so the payment service can safely [[retry]] after a timeout.`,
        design: drawing(`
          service p 0,0 Payment service
          external x 1.36,0 Card processor
          data k 2.41,0 Keys it has seen
          p > x : charge $80, key 7f3a
          x > k : 7f3a: is it new?
          note 0,0.8 No answer. Sends the same charge again, with the same key.
          note 2.41,0.8 Key 7f3a: paid, receipt 5512.
        `),
        question: {
          prompt: "When should the idempotency key for a payment be created?",
          options: [
            {
              text: "Once, when the attempt is created, so that every retry sends the same key.",
              correct: true,
              explanation:
                "The key names the intended payment, not one request. Storing it with the order before the first call means even a payment service that crashes and restarts retries with the same key.",
            },
            {
              text: "Fresh for every request, so that no two requests can ever have the same one.",
              correct: false,
              explanation:
                "Then a retry looks like a brand-new payment to the processor, which charges again: exactly what the key was meant to prevent.",
            },
            {
              text: "After the charge has succeeded, so that it records what was really charged.",
              correct: false,
              explanation:
                "By then it is too late: the key has to travel with the request that might be repeated.",
            },
          ],
        },
      },
      {
        title: "Two copies at the same moment",
        body: `The shop's own API accepts idempotency keys from its apps too, because phones retry when a network drops. A customer taps "Pay" and the app, unsure whether the first tap went through, sends the same request again 50 ms later. Two servers receive the two copies at almost the same time.`,
        design: drawing(`
          app a 0,0.7 The app, one payment
          service s1 1.2,0 Server 1
          service s2 1.2,1.4 Server 2
          data k 2.4,0.7 Keys seen: none yet
          a > s1 : Pay, key 7f3a
          a > s2 : the same, 50 ms later
          s1 > k : seen 7f3a? no
          s2 > k : seen 7f3a? no
        `),
        question: {
          prompt:
            'Both servers check "have we seen this key?", both find no, and both charge. How is this prevented?',
          options: [
            {
              text: "Insert the key first, where keys must be unique. Only one insert succeeds.",
              correct: true,
              explanation:
                "Checking and then acting is the same gap as a [[lostUpdate|lost update]]. A unique constraint makes claiming the key a single step: the second insert fails, and that server waits for the first one's result or reports that the payment is in progress.",
            },
            {
              text: "Check for the key twice before charging, with a short pause in between.",
              correct: false,
              explanation:
                "Both servers can check twice before either one writes; more reads never close the gap.",
            },
            {
              text: "Ask the apps never to retry, so that a key cannot arrive a second time.",
              correct: false,
              explanation:
                "Then a dropped connection leaves the customer not knowing whether they paid. Retries are needed; the server must make them safe.",
            },
          ],
        },
      },
      {
        title: "Recording money",
        body: `Payment systems usually keep a **ledger**: an append-only list of entries, each moving an amount from one account to another. A customer's payment is one entry debiting the customer and crediting the shop. A refund is a new entry going the other way, never an edit of the old one. A balance is the sum of an account's entries.`,
        design: drawing(`
          data e1 0,0 Entry 1: $80
          data e2 1,0 Entry 2: $80
          data e3 2,0 Entry 3: $25
          note 0,1 From the customer to the shop: a purchase.
          note 1,1 From the shop to the customer: a refund.
          note 2,1 From the customer to the shop: another purchase.
          area Ledger: entries are only added : e1 e2 e3
        `),
        question: {
          prompt: "Why add entries instead of updating a balance column in place?",
          options: [
            {
              text: "Every change stays on record, and a mistake is fixed by a new entry.",
              correct: true,
              explanation:
                "With only a balance column, a bug or a lost update silently changes money and leaves no trace. An append-only record lets the system, auditors and support staff see how every balance came about.",
            },
            {
              text: "Only entries can store exact amounts; a balance has rounding errors.",
              correct: false,
              explanation:
                "Exact amounts come from storing whole cents (or decimals), not floating point; that applies to either design.",
            },
            {
              text: "It uses less storage, since an entry is smaller than an account row.",
              correct: false,
              explanation: "It uses more; the history is worth the space.",
            },
          ],
        },
      },
      {
        title: "Telling the rest of the system",
        body: `Once a payment succeeds, the warehouse must hear about it through a [[messageQueue|message queue]]. The payment service records the payment in its database and publishes a "paid" message. A crash can happen between those two steps.`,
        design: drawing(`
          service p 0,0.7 Payment service
          data d 1.4,0 Payments database
          data q 1.4,1.4 Message queue
          service w 2.4,1.4 Warehouse
          p > d : 1 saves the payment
          p > q : 2 publishes "paid"
          q > w : pack the order
          note 0,1.5 A crash between 1 and 2: paid for, and never packed.
        `),
        question: {
          prompt:
            "How can the record and the message never disagree, even if the service crashes between them?",
          options: [
            {
              text: "Write the message into an outbox table, in the same transaction as the payment.",
              correct: true,
              explanation:
                "A separate process publishes the rows of that table and marks them as sent. The [[transaction]] makes the payment and its message appear together or not at all. If the publisher crashes after sending but before marking a row, it sends again, so delivery is [[atLeastOnce|at least once]] and the warehouse ignores messages it has already handled.",
            },
            {
              text: "Publish the message first, and record the payment once the queue has confirmed it.",
              correct: false,
              explanation:
                "A crash after publishing leaves the warehouse shipping an order whose payment was never recorded.",
            },
            {
              text: "Record the payment, then publish the message, and retry that until it succeeds.",
              correct: false,
              explanation:
                "Retrying covers a failed publish, but not a crash right after the record is saved: the retry dies with the process, and the message is never sent.",
            },
          ],
        },
      },
      {
        title: "Checking against the outside world",
        body: `Even with all of this, the shop's records and the processor's can drift apart: a bug, a manual refund made in the processor's dashboard, a charge that was never confirmed. So payment systems run **reconciliation**: regularly comparing their ledger with the processor's settlement reports and flagging every difference for a fix. In an interview, mentioning reconciliation shows you expect failures that no single mechanism prevents.`,
        design: drawing(`
          data l 0,0 The shop's ledger
          data r 0,1.4 Processor's report
          service c 1.2,0.7 Compares every night
          service h 2.4,0.7 Someone looks into it
          l > c : 10,412 payments
          r > c : 10,413 payments
          c > h : one difference
        `),
      },
      {
        title: "Giving up, and trying again",
        body: `Shoppers' apps wait one second for a checkout, then give up and send it again, up to twice. The checkout server calls a payment provider, which usually answers in about 400 ms but sometimes takes seconds.`,
        design: {
          schemaVersion: 2,
          nodes: [
            {
              id: "shoppers",
              type: "clients",
              requestsPerSecond: 100,
              writeShare: 0,
              timeoutMs: 1000,
              retries: 2,
              retryDelayMs: 200,
            },
            {
              id: "checkout",
              type: "server",
              cores: 8,
              queueCapacity: 100,
              serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
            },
            {
              id: "payments",
              type: "external_service",
              responseTime: { kind: "lognormal", medianMs: 400, p99Ms: 3000 },
            },
          ],
          edges: [
            { from: "shoppers", to: "checkout" },
            { from: "checkout", to: "payments" },
          ],
        },
        task: {
          instruction:
            "Press play and select payments. Compare the calls it answers per second with the 100 checkouts shoppers send.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 15 },
              { kind: "nodeMetric", type: "external_service", metric: "completedPerSecond", above: 105 },
            ],
          },
          feedback: `About 14 checkouts a second take longer than the app waits, so it sends them again. But the first try is not stopped: the server still waits for payments and gets its answer. Payments answers about 112 calls a second for 100 checkouts, and each extra one is a customer who may have been charged twice.`,
        },
      },
      {
        title: "Charging once",
        body: `Retries are needed, since the first try may really have failed. They must not charge twice.`,
        question: {
          prompt: "How does an idempotency key stop the second charge?",
          options: [
            {
              text: "Every try sends the same key, and the provider returns the first result again.",
              correct: true,
              explanation:
                "The key is made once per checkout, before the first try, and travels with every retry. Payment providers accept such a key on charge requests for exactly this reason.",
            },
            {
              text: "The server sees that the app has given up, and stops working on the request.",
              correct: false,
              explanation:
                "It does not know the app gave up, and even if it did, the provider may already be charging. The charge itself has to be safe to repeat.",
            },
            {
              text: "It gives the first charge more time, so that no try is made while it is running.",
              correct: false,
              explanation:
                "It makes them rarer, since fewer checkouts time out, but any timeout still leaves some.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-37-key-value-store",
    title: "Case study: a distributed key-value store",
    level: 9,
    summary:
      "Putting partitioning, replication, quorums, conflict handling and repair together into one always-writable store.",
    concepts: ["case-study", "consistent-hashing", "quorums", "conflicts", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service s 0,1.2 put(cart:42, ...)
      data a 1.4,0 Machine A
      data b 1.4,0.8 Machine B
      data c 1.4,1.6 Machine C
      data d 1.4,2.4 Machine D, new today
      s > a : ?
      s > b : ?
      s > c : ?
      s > d : ?
    `),
    steps: [
      {
        title: "Spreading the keys",
        body: `"Design a key-value store": put(key, value) and get(key), for far more data than one machine holds, and writes that should almost never be refused, as for a shopping cart. The first decision is which machine holds which key, in a way that survives adding machines.`,
        question: {
          prompt: "How should keys be assigned to machines?",
          options: [
            {
              text: "Consistent hashing with many virtual positions for each of the machines.",
              correct: true,
              explanation:
                "With [[consistentHashing|consistent hashing]], a new machine takes over only the ranges next to its positions. Virtual positions spread each machine's ranges around the ring, so no machine gets a much larger share.",
            },
            {
              text: "The hash of the key, modulo the number of machines that are running.",
              correct: false,
              explanation:
                "Adding one machine changes the result for most keys, so most of the data would have to move.",
            },
            {
              text: "Ranges of keys in alphabetical order, one range for each machine.",
              correct: false,
              explanation:
                "Ranges keep neighboring keys together, which helps range scans, but popular prefixes make [[hotKey|hot spots]], and a key-value store does not need scans.",
            },
          ],
        },
      },
      {
        title: "Copies",
        body: `Each key is stored on N = 3 machines: the first three distinct machines found walking clockwise from the key's position on the ring.`,
        design: drawing(`
          data a1 0,0 Machine A
          data a2 0.8,0 Machine A again
          data b 1.6,0 Machine B
          data c 2.4,0 Machine C
          a1 > a2
          a2 > b
          b > c
          note 0,-1 The key cart:42 falls just before this position on the ring.
          note 1.2,0.8 The next positions, clockwise. Each machine has many of them.
        `),
        question: {
          prompt:
            "Why walk on to the next **distinct** machine, skipping virtual positions of a machine already chosen?",
          options: [
            {
              text: "Several positions in a row can belong to one machine, and copies on it are lost together.",
              correct: true,
              explanation:
                "Copies only protect data if they fail independently. Real systems go further and place the copies in different racks or zones, so one power or network failure cannot take all three.",
            },
            {
              text: "The ring stays balanced only if each of the machines gets the same number of the copies.",
              correct: false,
              explanation:
                "Balance comes from the virtual positions themselves; skipping is about failing independently.",
            },
            {
              text: "A machine cannot store two copies of one key, since the second overwrites the first.",
              correct: false,
              explanation: "It could, but the second copy would be useless when that machine fails.",
            },
          ],
        },
      },
      {
        title: "Always writable",
        body: `With N = 3, a write waits for W copies to confirm it and a read asks R copies. The [[quorum]] lesson showed that R + W > N makes every read meet the latest write.`,
        design: drawing(`
          app p 0,1 Puts shoes in the cart
          data a 1.4,0 Machine A
          data b 1.4,1 Machine B: no answer
          data c 1.4,2 Machine C: no answer
          p > a : saved
          p > b
          p > c
          note 2.2,0.8 N = 3. How many must confirm before the shop says "added to your cart"?
        `),
        question: {
          prompt:
            "Shopping-cart writes should succeed even when two of the three machines for a key are unreachable. Which setting allows that?",
          options: [
            {
              text: "W = 1: one confirmation is enough, though a read may miss the newest write.",
              correct: true,
              explanation:
                "With W = 1 and R = 1, R + W is not above N, so reads can be stale and two writes can land on different copies. The store chooses availability, so it must handle the conflicts that follow.",
            },
            {
              text: "W = 3: the write is safe everywhere, even if a machine then stops for good.",
              correct: false,
              explanation:
                "Then a single unreachable machine makes the write fail, the opposite of the goal.",
            },
            {
              text: "R = 3: a read asks all of the copies, so it does not matter who has the write.",
              correct: false,
              explanation: "The read setting does not decide whether a write is accepted.",
            },
          ],
        },
      },
      {
        title: "Two versions of one cart",
        body: `During a network problem, a customer adds a book on their phone, which reaches one copy, and a lamp on their laptop, which reaches another. Later both copies are reachable again, with different carts.

Try it on the diagram: add an item on A and another on B, then sync. Each version carries a version vector, a count of the writes each replica had made. Then turn on last write wins, which starts over, and do the same.`,
        widget: "versionVectors",
        question: {
          prompt: "Why not keep the version with the later timestamp?",
          options: [
            {
              text: "It silently drops one of the additions, and the machines' clocks can disagree.",
              correct: true,
              explanation:
                '[[lastWriteWins|Last write wins]] is simple but loses data whenever writes are concurrent. A [[versionVector|version vector]] can tell "one replaced the other" from "they happened independently", and in the second case the store keeps both and lets the application merge them: here, a cart with both items.',
            },
            {
              text: "A timestamp for each version takes up too much space in so small a cart.",
              correct: false,
              explanation: "A timestamp is a few bytes; the problem is which data it throws away.",
            },
            {
              text: "Nothing is wrong with it: the later write is always the one that is right.",
              correct: false,
              explanation:
                "Neither write knew about the other; keeping only one discards something the customer did.",
            },
          ],
        },
      },
      {
        title: "A machine is down",
        body: `One of a key's three machines is down for ten minutes. Writes for its keys keep arriving.`,
        design: drawing(`
          service s 0,1 Writes for cart:42
          data a 1.4,0 Machine A
          data b 1.4,1 Machine B
          data c 1.4,2 Machine C: down
          data d 2.4,2 Machine D
          s > a : saved
          s > b : saved
          s > c : ten minutes, no answer
        `),
        question: {
          prompt: "What does hinted handoff do?",
          options: [
            {
              text: "Another machine takes the write for the absent one, and passes it on later.",
              correct: true,
              explanation:
                "[[hintedHandoff|Hinted handoff]] keeps writes flowing during short outages. A quorum that counts such stand-ins is called a sloppy quorum. Until the handoff, the absent machine is missing those writes, so reads from it are stale.",
            },
            {
              text: "It moves the absent machine's keys to another machine, which then keeps them.",
              correct: false,
              explanation:
                "That is what happens when a machine is removed for good. A short outage only needs temporary cover.",
            },
            {
              text: "It refuses writes for the absent machine's keys, until that one has returned.",
              correct: false,
              explanation: "That is exactly what an always-writable store must avoid.",
            },
          ],
        },
      },
      {
        title: "Finding what differs",
        body: `Copies drift apart: a handoff that never happened, a write that reached only one copy. Comparing two machines' data key by key would mean sending all of it across the network.`,
        design: drawing(`
          data a 0,0 Machine A: 1 billion
          data b 1.6,0 Machine B: 1 billion
          a > b : the same keys, or nearly
          note 0,0.8 cart:42 holds shoes and a hat.
          note 1.6,0.8 cart:42 holds only shoes.
          note 0.8,1.6 Perhaps a few hundred keys differ. Which ones?
        `),
        question: {
          prompt: "How can two machines find the few keys where they differ without sending everything?",
          options: [
            {
              text: "They compare trees of hashes from the top down, only where the hashes differ.",
              correct: true,
              explanation:
                "With a [[merkleTree|Merkle tree]], equal top hashes mean the whole range matches, so only differing branches are explored, down to the few keys that need copying. Stores also repair copies when a read notices that they disagree.",
            },
            {
              text: "They compare the number of keys that each has, range by range, until one differs.",
              correct: false,
              explanation: "Two copies can have the same number of keys and still hold different values.",
            },
            {
              text: "They copy everything from the one that was up longest, since it has missed the least.",
              correct: false,
              explanation:
                "That sends all the data and overwrites writes the other machine has and this one lacks.",
            },
          ],
        },
      },
      {
        title: "Who is still there?",
        body: `Every machine has to know which others are up, since each of them passes requests on. The store has 1,000 machines and no leader that keeps the list. So each machine, once a second, tells three others chosen at random what it knows: who is there, and when each was last heard from. This is a [[gossip|gossip protocol]].`,
        design: drawing(`
  data a 0,0.7 Machine 12: "7 is gone"
  data b 1.2,0 Machine 90
  data c 1.2,0.7 Machine 431
  data d 1.2,1.4 Machine 855
  data e 2.4,0.7 Three more each
  a > b
  a > c
  a > d
  b > e
  c > e
  d > e
`),
        question: {
          prompt: "How long does it take until nearly all 1,000 know that machine 7 is gone?",
          options: [
            {
              text: "Under ten seconds, since the number multiplies with every round.",
              correct: true,
              explanation:
                "At best 1, 4, 16, 64, 256, then all; some are told twice, so it takes a few rounds more. Each machine sends three messages a second, however large the store is. The price is that for some seconds machines disagree, so the store must cope with a request sent to a machine that is gone.",
            },
            {
              text: "About 1,000 seconds, since it goes from one machine to the next.",
              correct: false,
              explanation:
                "That would be a chain. Here everyone who knows it passes it on in the same second.",
            },
            {
              text: "One second, since every machine sends a message every second.",
              correct: false,
              explanation:
                "Each one reaches only three others. Telling all of them at once would take a million messages a second.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-38-typeahead",
    title: "Case study: search suggestions",
    level: 9,
    summary:
      "Suggesting completions on every keystroke within tens of milliseconds, from counts computed offline.",
    concepts: ["case-study", "tries", "precomputation", "caching", "sharding", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      app p 0,0.8 Someone types "pizza"
      service s 1.6,0.8 Suggestions
      p > s : p, pi, piz, pizz, pizza
      note 2.4,0.4 After each key: the five most popular searches that begin this way.
      note 0,1.6 10 million people, 10 searches a day each, about 6 characters a search.
    `),
    steps: [
      {
        title: "A request per keystroke",
        body: `"Design search suggestions": as someone types, show the five most popular searches starting with what they have typed. Suppose 10 million people search 10 times a day, typing about 6 characters each time.`,
        question: {
          prompt: "Roughly how many suggestion requests is that per second, on average?",
          options: [
            {
              text: "About 7,000: a search takes about 6 keystrokes.",
              correct: true,
              explanation:
                "100 million searches × 6 keystrokes is 600 million requests a day, and 600,000,000 ÷ 86,400 ≈ 7,000 a second, with peaks a few times higher. Apps usually wait until typing pauses for 100 ms or so before asking, which removes many of these requests.",
            },
            {
              text: "About 1,200: there is one for each of the searches.",
              correct: false,
              explanation: "That counts searches, but suggestions are fetched as each character is typed.",
            },
            {
              text: "About 70,000: there are 600 million of them a day.",
              correct: false,
              explanation: "That is ten times too many: 600 million a day is about 7,000 a second.",
            },
          ],
        },
      },
      {
        title: "Answering from a prefix tree",
        body: `Suggestions come from a **trie**, a tree where each step down adds one character, so the node for "pi" leads to "piz", "pic" and so on. Finding a prefix's node takes one step per character typed.`,
        design: drawing(`
          data p 0,1 p
          data pi 1,0.5 pi
          data pa 1,1.6 pa
          data piz 2,0 piz
          data pic 2,1 pic
          data par 2,2 par
          p > pi : + i
          p > pa : + a
          pi > piz : + z
          pi > pic : + c
          pa > par : + r
          note 0.95,-0.5 Top five here: pizza, pizza near me, picnic, pizzeria, pilates.
        `),
        question: {
          prompt:
            "Why store the top five completions in every node, instead of searching below the node on each request?",
          options: [
            {
              text: "Below a short prefix lie millions of searches, far too many to rank on every keystroke.",
              correct: true,
              explanation:
                "Precomputing the answer for every node makes a request a short walk plus reading five stored entries. It costs memory and a rebuild whenever popularity changes, which is the trade this design makes.",
            },
            {
              text: "A trie cannot be searched below a node, so whatever is needed has to be stored in it.",
              correct: false,
              explanation: "They can; it is just slow when the part below is huge.",
            },
            {
              text: "It saves memory, since the parts of the trie below the five best can then be left out.",
              correct: false,
              explanation: "Storing five entries per node uses more memory, not less; it buys speed.",
            },
          ],
        },
      },
      {
        title: "Keeping popularity up to date",
        body: `Every search is logged. Popularity is the number of times each search was made recently.`,
        design: drawing(`
          user u 0,0 Searches
          logs l 1.06,0 Log of searches
          data t 2.41,0 The trie being used
          u > l : 1,200 a second
          l > t : how, and how often?
          note 2.41,0.8 7,000 suggestions a second are read from here.
        `),
        question: {
          prompt: "How should the trie learn about new searches?",
          options: [
            {
              text: "Count the searches in batches, such as hourly, and swap in a new trie.",
              correct: true,
              explanation:
                "Serving machines only read, which keeps them fast and simple. Suggestions an hour old are fine for most searches; trending topics can get a separate, faster path that counts only the last few minutes.",
            },
            {
              text: "Update the counts in the trie on every search, so that it is always right.",
              correct: false,
              explanation:
                "That is over a thousand writes a second, each changing the stored top five of every node along the path, on the same machines that must answer in milliseconds.",
            },
            {
              text: "Build it once with great care, since popular searches rarely change.",
              correct: false,
              explanation: "News, seasons and new products change what people search for every day.",
            },
          ],
        },
      },
      {
        title: "Caching the short prefixes",
        body: `Answers change only when a new trie is built, so they can be cached, in the browser and on a [[cdn|CDN]], until the next build.`,
        design: drawing(`
          app b 0,0 Browser
          cdn c 1,0 CDN
          service s 2,0 Suggestions
          b > c : "p"? "pi"? "piz"?
          c > s : only if not kept
          note 0,0.8 There are 26 prefixes of one letter, 676 of two, and 17,576 of three.
        `),
        question: {
          prompt: "Which requests gain most from caching?",
          options: [
            {
              text: "Those for one and two letters: they are few, and nearly every search starts with one.",
              correct: true,
              explanation:
                "With a few dozen letters there are only about a thousand two-character prefixes, and every typed search passes through them, so their [[hitRate|hit rate]] is very high. Long prefixes are many and rarely repeated.",
            },
            {
              text: "Those for long prefixes: they take the longest to look up, so a hit saves the most.",
              correct: false,
              explanation:
                "A lookup takes one step per character, which is quick either way; long prefixes are too varied to be found in a cache often.",
            },
            {
              text: "None of them: suggestions depend on the user, so no two people get the same answer.",
              correct: false,
              explanation:
                "Basic suggestions are the same for everyone who typed the same prefix; that is what makes them cacheable. Personalized ones are added on top.",
            },
          ],
        },
      },
      {
        title: "Splitting the trie",
        body: `The trie outgrows one machine, so it is [[sharding|sharded]] by prefix.`,
        design: drawing(`
          service s 0,1 Suggestions
          data a 1.4,0 Shard for "a"
          data d 1.4,1 Shard for "s"
          data x 1.4,2 Shard for "x"
          s > a
          s > d : shoes, sofa, sushi, ...
          s > x : xylophone
          note 2.2,0.7 One shard for each first letter.
        `),
        question: {
          prompt: "What goes wrong with one shard per first letter?",
          options: [
            {
              text: 'Far more searches start with "s" than with "x", so a few shards do most of the work.',
              correct: true,
              explanation:
                'As with any [[shardKey|shard key]], the split has to follow the data. Shards are given ranges of prefixes sized by measured traffic, such as "sa–sh" on one and "x–z" on another.',
            },
            {
              text: 'A prefix such as "st" could be found on two shards, and the answers would have to be merged.',
              correct: false,
              explanation: "Each prefix starts with exactly one letter, so it belongs to exactly one shard.",
            },
            {
              text: "Nothing: with 26 shards, each of them gets about one twenty-sixth of all the searches.",
              correct: false,
              explanation:
                "It is a common first idea, and the uneven load is the flaw an interviewer will look for.",
            },
          ],
        },
      },
      {
        title: "Seven thousand keystrokes a second",
        body: `Here are the 7,000 requests a second from the start, for 100,000 different prefixes. The users are 80 ms away, and two servers hold the trie. A [[cdn|CDN]] is ready, but nobody is sent to it yet.`,
        design: suggestions(false),
        task: {
          instruction: "Press play and watch the two servers and the latency.",
          done: {
            kind: "all",
            conditions: [
              { kind: "metric", metric: "errorRate", above: 0.3 },
              { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.95 },
            ],
          },
          feedback: `The servers can answer about 3,400 requests a second, so more than half are refused. Those that get through take about 140 ms, of which 80 are the trip: about as long as it takes to type the next character.`,
        },
      },
      {
        title: "Answer near the keyboard",
        body: `The same prefix has the same answer for everyone until the next trie is built, so a copy at the edge is as good as the original.`,
        task: {
          instruction:
            "Remove the connection from users to lb, and connect users to the CDN instead. Watch its hit rate climb.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "clients", to: "cdn" },
              { kind: "nodeMetric", type: "cdn", metric: "hitRate", above: 0.8 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `Within seconds the CDN has the prefixes everybody types, and it soon answers nearly nine requests in ten, in 15 ms. Only the rare, longer prefixes still make the trip, and the same two servers now have time to spare. The CDN holds a fifth of the prefixes; what matters is that it is the right fifth.`,
          example: suggestions(true),
        },
      },
    ],
  },
  {
    id: "lesson-50-tickets",
    title: "Case study: selling concert tickets",
    level: 9,
    summary:
      "Selling 20,000 seats to half a million fans at once: never promising a seat twice, holding seats while fans pay, and letting fans in at a pace the system can serve.",
    concepts: [
      "contention",
      "unique-constraints",
      "conditional-updates",
      "holds",
      "waiting-rooms",
      "caching",
    ],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "The numbers",
        body: `A popular concert has 20,000 seats, and about 500,000 fans arrive when sales open. Most of them want the same best seats, and they want them in the first few minutes.

Spread over ten minutes, half a million fans are about 830 a second, each loading the seat map and trying a few seats. That is busy but not huge. What makes this hard is that so many requests fight over the same few rows: **contention**.`,
        widget: "booking",
        question: {
          prompt: "Which part of the system needs the most care?",
          options: [
            {
              text: "Booking a seat: thousands of fans try to claim the same few rows.",
              correct: true,
              explanation:
                "Showing pages can be scaled with copies and caches, because a slightly old seat map does little harm. Claiming a seat cannot: two fans must never both be told a seat is theirs.",
            },
            {
              text: "Storing the seats: 20,000 rows for each concert are a lot of data.",
              correct: false,
              explanation:
                "20,000 rows fit easily on one database. The difficulty is many writers wanting the same rows at once.",
            },
            {
              text: "Serving images of the venue: every fan loads them again and again.",
              correct: false,
              explanation: "Static files go through a CDN and barely touch the booking system.",
            },
          ],
        },
      },
      {
        title: "The last seat",
        body: `The diagram plays two fans booking seat 7 at the same moment. Step through the first approach, a check followed by an insert, then the other two.`,
        widget: "booking",
        question: {
          prompt: "Why does checking first not stop a double booking?",
          options: [
            {
              text: "Both checks can run before either insert, so both see a free seat.",
              correct: true,
              explanation:
                "A unique constraint makes the database refuse the second booking; a conditional update claims the seat only where it is still free, in a single statement. Either way the database, not the timing, decides.",
            },
            {
              text: "The check was too slow. A faster database would have closed the gap.",
              correct: false,
              explanation:
                "Speed only makes the gap smaller. Under load, two requests will land in it eventually.",
            },
            {
              text: "It does stop it, except when two fans click in the same millisecond.",
              correct: false,
              explanation:
                "With thousands of fans trying the same seats, overlapping requests happen constantly.",
            },
          ],
        },
      },
      {
        title: "Holding a seat while paying",
        body: `Paying takes a fan a few minutes. Selling the seat to someone else meanwhile would be cruel; keeping it forever for a fan who walks away would waste it. So a seat is **held**: claimed with an expiry time, about ten minutes ahead, and sold for good once the payment goes through.`,
        widget: "booking",
        question: {
          prompt: "How do held seats come back on sale when a fan walks away?",
          options: [
            {
              text: "Each hold stores its expiry time, and a seat counts as free once that has passed.",
              correct: true,
              explanation:
                "The conditional update then claims a seat if it is free or its hold has expired, so a seat comes back the moment its time runs out, even if the tidy-up job is behind.",
            },
            {
              text: "The fan's browser releases the seat as soon as the tab is closed or left alone.",
              correct: false,
              explanation:
                "Browsers crash, phones lose signal, and tabs stay open. The server cannot rely on the client to tidy up.",
            },
            {
              text: "An administrator releases them all together, once the first rush of the sale is over.",
              correct: false,
              explanation: "By then the sale is over; the seats would sit unsold during the rush.",
            },
          ],
        },
      },
      {
        title: "A waiting room",
        body: `Even with correct bookings, letting half a million fans in at once overloads the booking database, and every fan gets slow pages and errors. Many ticket sites put fans in a **virtual waiting room**: a queue page that lets them in at the rate the booking system can serve, a form of [[rateLimiting|rate limiting]] at the front door.`,
        widget: "booking",
        question: {
          prompt: "Besides protecting the database, what does a waiting room do for fans?",
          options: [
            {
              text: "It gives them a fair order instead of a race, and a fast site once they are in.",
              correct: true,
              explanation:
                "Without it, scripts and fast refreshers win, and everyone suffers errors that cause yet more retries. With it, fans wait in a known place, often with their position shown.",
            },
            {
              text: "It sells more tickets to them, since no seat is lost to errors during the rush.",
              correct: false,
              explanation:
                "The number of seats is fixed. It changes who gets them and how the experience feels.",
            },
            {
              text: "Nothing: they would rather try at once, and the waiting serves only the site.",
              correct: false,
              explanation:
                "Trying immediately against an overloaded system means errors and retries, which overload it further, as the retries lesson showed.",
            },
          ],
        },
      },
      {
        title: "The seat map",
        body: `Every fan inside loads the seat map, again and again. Reading every seat from the booking database for each of them would compete with the bookings themselves.`,
        widget: "booking",
        question: {
          prompt: "How can the seat map be served without slowing the bookings?",
          options: [
            {
              text: "From a cache refreshed every second or two; the booking makes its own check.",
              correct: true,
              explanation:
                "The map can be slightly out of date because it only guides fans. The decision is made by the unique constraint or conditional update, which always sees the truth, and the fan is offered another seat.",
            },
            {
              text: "From the booking database, each time, or else fans will see the wrong seats.",
              correct: false,
              explanation:
                "A slightly old map is fine as long as the booking step checks for real. Reading the database for every map view spends its capacity on pages instead of bookings.",
            },
            {
              text: "Not at all: the site assigns seats at random, so that nobody needs a map.",
              correct: false,
              explanation:
                "Some sites do assign the best available seats, which reduces contention, but fans usually want to choose, and the map can be served cheaply.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-51-crawler",
    title: "Case study: a web crawler",
    level: 9,
    summary:
      "Fetching a billion pages a month: sizing the fetchers from the numbers, staying polite to each website, and remembering which pages were already seen.",
    concepts: ["crawlers", "queues", "workers", "politeness", "bloom-filters", "estimates"],
    startingDesign: crawler(400, 1),
    steps: [
      {
        title: "The numbers",
        body: `A search engine wants to fetch about a billion web pages a month. A month has about 2.6 million seconds, so that is roughly **400 pages a second**, around the clock.

A crawler works like the background jobs earlier: each newly found link is put in a queue called the **frontier**, and fetcher workers take links from it and download the pages. A download mostly waits on the network, so here each fetcher's 32 cores stand for 32 pages it downloads at once. A download typically takes 200 ms.`,
        task: {
          instruction: "Press play and select the frontier queue.",
          done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 3000 },
          feedback: `One fetcher finishes about 126 pages a second, but 400 links arrive each second, so the frontier's [[backlog]] grows without end and links wait longer and longer.`,
        },
      },
      {
        title: "Enough fetchers",
        body: `Each fetcher downloads 32 pages at a time, each taking about a quarter of a second on average: about 126 pages a second per fetcher.`,
        task: {
          instruction:
            "Select fetcher-1 and press Duplicate in its toolbar to add fetchers until the backlog stops growing.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "worker", min: 4 },
              { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 50 },
            ],
          },
          feedback: `Four fetchers download about 400 pages a second at about 80% busy, and the frontier stays nearly empty. Three were not enough: about 375 a second, just short, so the backlog still grew. A real crawler adds more fetchers on more machines the same way.`,
          example: crawler(400, 4),
        },
      },
      {
        title: "Be polite",
        body: `400 pages a second sent to one website would look like an attack and could take a small site down. Crawlers limit themselves per site, often to one request every few seconds, and follow the site's robots.txt rules.`,
        question: {
          prompt: "How can the frontier stay fast overall while sending each site only a few requests?",
          options: [
            {
              text: "Keep a queue per website, and take from it only when the site's next time has come.",
              correct: true,
              explanation:
                "With millions of sites waiting, there is always some site ready, so the fetchers stay busy while each site sees a slow, steady trickle. It is per-site [[rateLimiting|rate limiting]] built into the queue.",
            },
            {
              text: "Fetch as fast as possible, but in random order, so that no site gets many in a row.",
              correct: false,
              explanation:
                "Random order still sends bursts to popular sites with many links, and some sites block crawlers that do.",
            },
            {
              text: "Use fewer fetchers, so that all of them together stay under what one site can take.",
              correct: false,
              explanation:
                "That slows the whole crawl, but one site can still receive all the requests at once.",
            },
          ],
        },
      },
      {
        title: "Seen before?",
        body: `Pages link to each other constantly, so most links found point to pages already fetched or already in the frontier. Checking a billion-entry list for every link is costly. A [[bloomFilter|Bloom filter]] answers "seen before?" in little memory: it never misses a page that was added, but sometimes says yes for a page that was not.`,
        widget: "bloomFilter",
        question: {
          prompt: "What does a Bloom filter's occasional wrong yes cost a crawler?",
          options: [
            {
              text: "A few new pages are skipped, as if they had already been seen.",
              correct: true,
              explanation:
                "Missing a small share of pages is usually acceptable, and they are often found again through other links. Sizing the filter (bits per entry, hash functions) sets how small that share is.",
            },
            {
              text: "Some pages are fetched twice, since the filter forgets them.",
              correct: false,
              explanation:
                "A Bloom filter never answers no for something that was added, so seen pages are always recognized. Its mistakes go the other way.",
            },
            {
              text: "Every check gets slower, since it has to be repeated.",
              correct: false,
              explanation:
                "A check is a few hash calculations and memory reads, much faster than a lookup in a large table.",
            },
          ],
        },
      },
      {
        title: "Traps and duplicates",
        body: `Some sites generate endless pages, such as a calendar with a "next month" link forever: a crawler trap. And the same content often lives at many addresses, with tracking parameters or mirror sites.`,
        question: {
          prompt: "Which pair of defenses handles both?",
          options: [
            {
              text: "Limit the pages fetched per site, and hash the content of pages to spot copies.",
              correct: true,
              explanation:
                "Per-site limits stop endless sites from eating the crawl; a content hash, compared against hashes already stored, catches the same page under a new address.",
            },
            {
              text: "Crawl only pages that load quickly, and skip a site after the first slow one.",
              correct: false,
              explanation: "Trap pages and duplicates usually load quickly; speed tells nothing about them.",
            },
            {
              text: "Fetch each page twice and compare the two, and drop those that have changed.",
              correct: false,
              explanation: "That doubles the work and still follows the trap's endless links.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-52-notifications",
    title: "Case study: a notification system",
    level: 9,
    summary:
      "Sending emails, pushes and texts for many services: keeping urgent messages out of the way of bulk ones, respecting providers' limits, and never notifying twice.",
    concepts: ["notifications", "queues", "priorities", "rate-limits", "idempotency"],
    startingDesign: notifications(false),
    steps: [
      {
        title: "One queue for everything",
        body: `A notification service sends messages for the rest of the company: password-reset codes, order updates, marketing campaigns. Each message goes into a queue, and sender workers hand it to an email provider, which takes about 100 ms per message.

Right now a campaign is going out at 1,500 emails a second, while password-reset codes trickle in at 50 a second. They share one queue.`,
        task: {
          instruction: "Press play and select the emails queue.",
          done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 5000 },
          feedback: `The sender is full and the campaign's backlog grows. Every password-reset code waits behind it, more than ten seconds already and rising. A user waiting for a code to log in cannot wait for a newsletter.`,
        },
      },
      {
        title: "A lane for urgent messages",
        body: `Messages differ in urgency. Bulk mail can arrive minutes later; a login code is useless after a minute. Giving urgent messages their own queue and senders keeps them out of the bulk backlog.`,
        task: {
          instruction:
            "Give the codes their own lane: add a server, a queue and a worker (8 cores is plenty), connect codes to the new server instead of api (select the old connection and press Delete), the server to the new queue, and the queue to the new worker.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "queue", min: 2 },
              { kind: "connectionBetween", from: "codes", to: "api", exists: false },
              { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 1000 },
            ],
          },
          feedback: `Codes now wait about 40 ms, while the campaign's backlog keeps growing in its own queue, which is fine for a newsletter. Real systems often have a few priority levels, each with its own queue and workers, so one sender cannot be taken over by bulk traffic.`,
          example: notifications(true),
        },
      },
      {
        title: "Providers have limits",
        body: `Email, push and text providers cap how fast each customer may send, and refuse the rest. A campaign that ignores the cap gets most of its messages refused, and may get the sender's account throttled or blocked.`,
        question: {
          prompt: "How should the senders deal with a provider's limit of 1,000 messages a second?",
          options: [
            {
              text: "Stay under it with a rate limit, and let the queue hold the rest.",
              correct: true,
              explanation:
                "The queue absorbs the difference: the campaign takes longer, but nothing is refused or lost. This is [[rateLimiting|rate limiting]] on the sending side, the mirror image of the provider's. A message that is refused anyway is tried again, with backoff.",
            },
            {
              text: "Send as fast as possible, and drop whatever the provider refuses.",
              correct: false,
              explanation:
                "Dropped messages are lost, and providers penalize customers who keep hitting their limit.",
            },
            {
              text: "Add more senders, so that the messages are spread over more of them.",
              correct: false,
              explanation: "The limit is the provider's, not the senders'. More senders only hit it harder.",
            },
          ],
        },
      },
      {
        title: "Never twice",
        body: `Queues deliver at least once: a sender can crash after the provider accepted a message but before marking it done, and the message is sent again. A duplicate newsletter is annoying; a duplicate "your payment failed" is alarming.`,
        question: {
          prompt: "How does the service avoid sending the same notification twice?",
          options: [
            {
              text: "Give each notification an id, and have the sender skip ids that it has sent.",
              correct: true,
              explanation:
                "The id travels with the message from the service that requested it, so a retry anywhere along the way is recognized. This is [[idempotency]] applied to sending.",
            },
            {
              text: "Use a queue that delivers every message exactly once, so no repeats can occur.",
              correct: false,
              explanation:
                "Between a queue and an outside provider, exactly-once delivery cannot be guaranteed; the sender can always crash between sending and recording it. [[deduplication|Deduplication]] makes repeats harmless instead.",
            },
            {
              text: "Never retry a send that has failed, since it may have gone through after all.",
              correct: false,
              explanation: "Then a brief provider outage loses messages, including password-reset codes.",
            },
          ],
        },
      },
      {
        title: "Whether to send at all",
        body: `People turn off marketing emails, or want no pushes at night. Ten services ask the notification service to send something, and each knows only its own reason.`,
        design: drawing(`
  service o 0,0 Orders
  service m 0,0.8 Marketing
  service f 0,1.6 Friends
  service n 1.2,0.8 Notification service
  external p 2.4,0.8 Providers
  o > n
  m > n
  f > n
  n > p : or not?
`),
        question: {
          prompt: "Where should a person's wishes be checked?",
          options: [
            {
              text: "In the notification service, just before a message goes to a provider.",
              correct: true,
              explanation:
                "One place then knows the settings, and also how many messages a person has had today, whoever sent them. Checked late, it respects someone who unsubscribed while a campaign was waiting in the queue. Password codes and other messages that people asked for skip these rules.",
            },
            {
              text: "In each of the ten services, which know best how important a message is.",
              correct: false,
              explanation:
                "Ten copies of a rule drift apart, and none of them sees that the other nine have written today as well.",
            },
            {
              text: "At the email provider, which offers a link to unsubscribe in every email.",
              correct: false,
              explanation:
                "That covers emails only, all or nothing. It is a good last net, not the settings page.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-53-video",
    title: "Case study: video streaming",
    level: 9,
    summary:
      "Turning uploads into streams: transcoding in parallel segments, letting the player pick a quality per segment, and serving terabits a second from CDNs instead of the origin.",
    concepts: ["video-streaming", "transcoding", "workers", "adaptive-bitrate", "cdn", "estimates"],
    startingDesign: transcoding(100, 2),
    steps: [
      {
        title: "Transcoding in segments",
        body: `A video site must turn each upload into several qualities (say 240p up to 4K) before anyone can watch it. That is slow work, so it runs in the background: the upload is cut into short **segments** of a few seconds, each segment goes into a queue, and transcoder workers convert them in parallel.

Here segments arrive at 100 a second, and converting one into every quality takes about a second of one core. Each transcoder has 32 cores.`,
        task: {
          instruction: "Press play and select the segments queue.",
          done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 3000 },
          feedback: `Two transcoders finish about 57 segments a second, but 100 arrive, so the backlog grows and new videos take longer and longer to appear.`,
        },
      },
      {
        title: "Enough transcoders",
        body: `Each transcoder does 32 segments at a time, a little over a second each: about 28 a second.`,
        task: {
          instruction:
            "Select transcoder-1 and press Duplicate in its toolbar until the backlog stops growing.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "worker", min: 4 },
              { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 50 },
            ],
          },
          feedback: `Four transcoders keep up at about 90% busy; a fifth gives room for upload peaks at about 75%. Because segments are converted in parallel, a one-hour video is ready in minutes, not in an hour of transcoding.`,
          example: transcoding(100, 5),
        },
      },
      {
        title: "A quality per segment",
        body: `Viewers' connections vary, from fiber to a train going through a tunnel. Since every segment exists in every quality, the player can choose a quality for each segment as it goes: **adaptive bitrate streaming**. It keeps a buffer of upcoming segments and watches how fast they download.`,
        question: {
          prompt: "The connection slows suddenly. What does an adaptive player do?",
          options: [
            {
              text: "It asks for the next segments in a lower quality, and goes on from its buffer.",
              correct: true,
              explanation:
                "The picture gets softer for a while instead of freezing. When downloads speed up again, the player steps back up. Short segments let it react within seconds.",
            },
            {
              text: "It pauses until the connection is fast again, and then goes on where it was.",
              correct: false,
              explanation:
                "That is the freeze adaptive streaming exists to avoid, by switching to a quality the connection can carry.",
            },
            {
              text: "It asks the server to encode the rest of the video again for this connection.",
              correct: false,
              explanation:
                "Every quality was made once, at upload. Choosing among them costs the server nothing.",
            },
          ],
        },
      },
      {
        title: "Serving the views",
        body: `Watching is far bigger than uploading. One million people watching at 5 megabits a second need 5 terabits a second, more than any single data center's connection to the internet.`,
        question: {
          prompt: "Where does that traffic come from?",
          options: [
            {
              text: "From CDN servers close to the viewers, which keep popular segments.",
              correct: true,
              explanation:
                "A popular video is fetched from the origin once per CDN location, then served to everyone nearby. The few very popular videos make up most of the views, so CDN caches answer the great majority.",
            },
            {
              text: "From the object storage that the transcoders wrote to, scaled up.",
              correct: false,
              explanation:
                "Storage holds every segment, but serving every view from one place would need that place's network to carry terabits, and viewers far away would wait.",
            },
            {
              text: "From the upload servers, which already have a copy of each video.",
              correct: false,
              explanation: "Upload servers only receive videos; viewing never touches them.",
            },
          ],
        },
      },
      {
        title: "Storing the long tail",
        body: `Every video is kept in several qualities forever, and most videos are rarely watched after their first weeks.`,
        question: {
          prompt: "How can the site keep its storage bill down?",
          options: [
            {
              text: "Move rarely watched videos to cheaper storage, and drop their least used qualities.",
              correct: true,
              explanation:
                "Popular videos stay on fast storage and in CDN caches; the long tail can take a moment longer to start. Some sites even re-create a missing quality on demand.",
            },
            {
              text: "Delete the videos that nobody watched this month, after a warning to the uploader.",
              correct: false,
              explanation:
                "Users expect their uploads to stay; old videos are sometimes watched again in bursts.",
            },
            {
              text: "Keep only the 4K version of each video, and shrink it for each viewer who asks.",
              correct: false,
              explanation:
                "That would mean transcoding for every view, which costs far more computing than the storage it saves.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-54-file-sync",
    title: "Case study: file storage and sync",
    level: 9,
    summary:
      "Keeping everyone's files on every device: metadata apart from the bytes, files cut into chunks that upload once, uploads that bypass the app servers, and changes pushed to other devices.",
    concepts: ["file-sync", "object-storage", "chunking", "deduplication", "notifications"],
    unlockedComponents: [],
    startingDesign: drawing(`
      app l 0,0.7 Laptop
      service s 1,0.7 Sync service
      data a 2.4,0 ?
      data b 2.4,1.4 ?
      l > s : holiday.mp4
      s > a : name, folder, version
      s > b : 1 GB of bytes
    `),
    steps: [
      {
        title: "Two kinds of data",
        body: `A file sync service keeps a folder the same on a user's laptop, phone and the web. It holds two very different kinds of data: the **files' bytes**, huge and written once per version, and their **metadata**: names, folders, versions, who may see them, and which pieces make up each file. Metadata is small and changes all the time, and it is what every device asks about.`,
        question: {
          prompt: "Where should each live?",
          options: [
            {
              text: "Metadata in a database, and the bytes in object storage, each piece under its own key.",
              correct: true,
              explanation:
                "Listing a folder or recording a new version is a small transaction, which databases do well. The bytes only need to be stored durably and fetched by key, which [[objectStorage|object storage]] does cheaply at any size.",
            },
            {
              text: "Both in the database, so that a file and its metadata always change together.",
              correct: false,
              explanation:
                "Petabytes of file contents would make the database huge, slow to back up and expensive, for data it never needs to query.",
            },
            {
              text: "Both in object storage, as one object for each file that has its metadata inside.",
              correct: false,
              explanation:
                "Then listing a folder or finding a file's latest version would mean reading many objects; object storage cannot answer queries.",
            },
          ],
        },
      },
      {
        title: "Files in chunks",
        body: `Uploading a whole 2 GB video again because one second of it changed would be wasteful, and a dropped connection would mean starting over. So clients cut files into **chunks** of a few megabytes and name each chunk by a hash of its contents. A file's metadata lists its chunks in order. After an edit, the client uploads only chunks the server does not already have.

The diagram cuts a short note into chunks; highlighted ones are new and get uploaded.`,
        widget: "chunking",
        question: {
          prompt:
            "With fixed-size chunks, the user types one word at the start of the note. What is uploaded?",
          options: [
            {
              text: "Almost every chunk, because every later boundary shifts.",
              correct: true,
              explanation:
                "Fixed boundaries sit at the same byte offsets, so an insert pushes every byte after it into a different chunk. Try content-defined chunking: its boundaries follow the text, so only the chunks around the insert change.",
            },
            {
              text: "Only the first chunk, which is where the new word went.",
              correct: false,
              explanation:
                "That holds for changing a word in place, not for inserting one: the rest of the file moves along by the inserted length.",
            },
            {
              text: "Nothing at all, until the note is closed.",
              correct: false,
              explanation:
                "When it is sent is a separate choice; whatever is sent is decided by which chunks changed.",
            },
          ],
        },
      },
      {
        title: "The same chunk, stored once",
        body: `Since a chunk is named by its contents, two identical chunks have the same name. The service can keep just one copy: [[deduplication|deduplication]]. A thousand people saving the same installer, or one person copying a folder, adds almost nothing to storage.`,
        design: drawing(`
          app a 0,0 Ana: holiday.mp4
          app b 0,1.4 Ben: the same video
          service s 1.2,0.7 Sync service
          files f 2.4,0.7 Chunks 9a, 4c, e1, 07
          a > s : 1 uploads it all
          b > s : 2 what to send?
          s > f : named by contents
        `),
        question: {
          prompt: "Two users upload the same 1 GB video. What does the second upload send?",
          options: [
            {
              text: "Only the list of chunk hashes, since the server already has every chunk.",
              correct: true,
              explanation:
                "The client asks which hashes are missing before sending bytes. Because that answer reveals whether someone else stored a file, many services deduplicate only within one user's or one company's files.",
            },
            {
              text: "The whole video, since the files of different users have to be kept apart.",
              correct: false,
              explanation:
                "Keeping the metadata apart does not require separate copies of identical bytes, though some services choose that for privacy.",
            },
            {
              text: "A compressed copy of the video, which the server then compares with the first.",
              correct: false,
              explanation:
                "Compression helps for new chunks; deduplication avoids sending chunks that already exist at all.",
            },
          ],
        },
      },
      {
        title: "Uploads that bypass the app servers",
        body: `Here devices make 300 metadata requests a second and upload 400 chunks a second, and the app server handles both, about 20 ms each. Its 16 cores are not enough for both.`,
        design: fileSync(false),
        task: {
          instruction:
            "Press play and watch the server's load. Then remove the connection from uploads to the server and connect uploads to the blocks storage instead.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "clients", to: "object_storage" },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With the chunks going straight to object storage, the app server only answers metadata requests and drops to about half busy. In practice the server still decides who may upload: it hands the device a short-lived signed link for each missing chunk, and the device uploads with that. The bytes never pass through the app servers, and object storage takes any number of uploads at once.`,
          example: fileSync(true),
        },
      },
      {
        title: "Telling the other devices",
        body: `When the laptop saves a new version, the phone should learn about it within seconds. Asking "anything new?" every few seconds from every device is simple but wasteful: 50 million devices asking every 30 seconds is about 1.7 million requests a second, nearly all answered "no".`,
        question: {
          prompt: "How can devices hear about changes quickly without that flood of empty answers?",
          options: [
            {
              text: "The server answers a waiting request only when something changes; the device then fetches it.",
              correct: true,
              explanation:
                "With [[longPolling|long polling]] or a [[webSocket|WebSocket]], idle devices cost an open connection, not a stream of requests. The notification only says that something changed; the device asks the metadata service what, and downloads the chunks it lacks.",
            },
            {
              text: "The server sends the changed file itself to every device, as soon as the file has been saved.",
              correct: false,
              explanation:
                "Devices may be offline, on mobile data or not interested in that folder; a small notice lets each device decide what to download and when.",
            },
            {
              text: "Each device goes on asking every 30 seconds, since a question about metadata is very small.",
              correct: false,
              explanation:
                "That is the 1.7 million mostly useless requests a second, and changes still take up to 30 seconds to appear.",
            },
          ],
        },
      },
      {
        title: "Two devices, one file",
        body: `A user edits a document on a plane, offline, and a colleague edits the same document at the office. When the laptop reconnects, both have changed the version they started from.`,
        question: {
          prompt: "What should the service do?",
          options: [
            {
              text: "Keep the version that arrived first, and save the other as a conflicted copy.",
              correct: true,
              explanation:
                "The client sends the version it started from with every change, so the server can tell the second edit was based on an older version. It cannot merge arbitrary files safely, so it keeps both and lets a person decide. Editors built for this, such as shared documents, merge edits as they happen instead.",
            },
            {
              text: "Keep the version that arrived last, since it holds the most recent work.",
              correct: false,
              explanation: "Then the earlier edit disappears without anyone noticing: a lost update.",
            },
            {
              text: "Lock a file while someone has it open, so that a conflict cannot arise.",
              correct: false,
              explanation:
                "A device that is offline cannot take or release a lock, so the file would stay locked for everyone.",
            },
          ],
        },
      },
    ],
  },
  {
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
  },
  {
    id: "lesson-56-top-k",
    title: "Case study: leaderboards and top K",
    level: 9,
    summary:
      "Ranking millions of players and finding the most played songs in a huge stream: sorted sets, top lists merged from shards, and counting approximately to save memory.",
    concepts: ["leaderboards", "top-k", "sorted-sets", "count-min-sketch", "hyperloglog", "sharding"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user p 0,0 Player: 5,210 points
      service s 1.2,0 Game service
      data d 2.4,0 50 million scores
      p > s : what is my rank?
      s > d : count the higher ones
      note 2.4,0.8 9,981 points, 9,980, 9,978, 9,978, 9,975, and 1.2 million more before this player.
    `),
    steps: [
      {
        title: "Your rank among millions",
        body: `A game shows each of its 50 million players their rank: "you are number 1,204,577". With scores in a database table, a rank is "count the players with a higher score than mine".`,
        question: {
          prompt: "Why does that query struggle when millions of players ask often?",
          options: [
            {
              text: "It counts everyone with a higher score, which reads a large part of the index.",
              correct: true,
              explanation:
                "An index finds where a score sits quickly, but counting everything above it still walks that part of the index. A [[sortedSet|sorted set]] keeps counts inside its structure, so a rank takes a few steps however many players are ahead.",
            },
            {
              text: "It sorts the whole table each time, since a database cannot keep scores in order.",
              correct: false,
              explanation: "Sorting is not the problem; counting millions of rows on every request is.",
            },
            {
              text: "It locks the scores while it counts, so that no game can be saved meanwhile.",
              correct: false,
              explanation:
                "Scores change all the time in a game, which is part of why ranks are expensive to keep.",
            },
          ],
        },
      },
      {
        title: "Splitting the leaderboard",
        body: `One sorted set in memory holds tens of millions of players, but a bigger game may split them over 10 shards by player id, each with its own sorted set.`,
        design: drawing(`
          service s 0,1 Overall top 10?
          data a 1.4,0 Shard 1: 5 million
          data b 1.4,1 Shard 2: 5 million
          data c 1.4,2 Shard 10: 5 million
          s > a
          s > b
          s > c
          note 2.2,0.7 Players are split by id, so the best ones can be on any shard.
        `),
        question: {
          prompt: "How do you get the overall top 10?",
          options: [
            {
              text: "Take the top 10 of each shard, and keep the best 10 of those 100.",
              correct: true,
              explanation:
                "Any player in the overall top 10 is in the top 10 of their own shard, so the merge cannot miss anyone. A player's exact overall rank is harder: it needs the count above their score from every shard.",
            },
            {
              text: "Find the shard with the best player, and take the top 10 from it.",
              correct: false,
              explanation:
                "Shards are split by player id, not by score, so every shard holds some of the best players.",
            },
            {
              text: "Take the best player of each shard, which makes 10 players.",
              correct: false,
              explanation:
                "Two of the best ten players may well sit on the same shard; one per shard would miss the second.",
            },
          ],
        },
      },
      {
        title: "The most played songs",
        body: `A music service wants its top songs of the last hour, from billions of plays a day across tens of millions of songs. An exact counter per song for every hour adds up to a lot of memory, and most songs are played rarely. A [[countMinSketch|count-min sketch]] keeps a small table of counters instead, and a short list of the songs with the highest estimates.

The diagram feeds 50,000 plays of 5,000 songs into a sketch.`,
        widget: "countMin",
        question: {
          prompt: "Which shape finds the real top 5 here, with fewer counters than songs?",
          options: [
            {
              text: "500 counters in each of 2 rows, a fifth of one per song.",
              correct: true,
              explanation:
                "Each estimate is a few percent high at most, because few plays share each counter, and taking the smallest of two rows removes most of the rest. The popular songs stand far enough apart that the order comes out right.",
            },
            {
              text: "20 counters in a single row, which is as small as possible.",
              correct: false,
              explanation:
                "Every counter collects plays of about 250 songs, so estimates come out double or triple and the order goes wrong.",
            },
            {
              text: "None of them: only exact counting can find the top songs.",
              correct: false,
              explanation:
                "An estimate that is never too low and rarely much too high is enough to rank songs that are far more popular than the rest.",
            },
          ],
        },
      },
      {
        title: "How many different listeners?",
        body: `The service also shows each song's number of different listeners today. A play count is one counter, but counting different people means remembering who has already been counted: a set of every listener id, which for a hit song is millions of ids. A [[hyperLogLog|HyperLogLog]] estimates the number in a few kilobytes instead. It hashes each id and keeps, in each of its registers, the longest run of leading zeros it has seen; long runs are rare, so they reveal how many different ids went by.

In the diagram every listener plays the song twice; pick the number of listeners and the number of registers.`,
        widget: "hyperLogLog",
        question: {
          prompt: "What counts a million different listeners to within about 2%?",
          options: [
            {
              text: "4,096 registers: about 3 kB, where a list takes 8 MB.",
              correct: true,
              explanation:
                "The typical error is about 1.04 divided by the square root of the register count, 1.6% for 4,096 registers, whether the song has a thousand listeners or a billion. A listener who plays again changes nothing, and two days' sketches merge by taking each register's larger value.",
            },
            {
              text: "16 registers: the fewer there are, the faster it is.",
              correct: false,
              explanation:
                "With 16 registers the typical error is about 26%; a single unlucky hash moves the estimate a lot.",
            },
            {
              text: "A register for each listener, or else some are missed.",
              correct: false,
              explanation:
                "That is as big as the list of ids. The register count sets the accuracy, not the number of listeners.",
            },
          ],
        },
      },
      {
        title: "The last hour, every minute",
        body: `"Top songs of the last hour" changes every minute, as new plays come in and old ones drop out of the hour.`,
        design: drawing(`
          data m0 0,0 12:00: 81,000 plays
          data m1 0.8,0 12:01: 79,500 plays
          data m59 1.6,0 12:59: 84,100 plays
          data m60 2.4,0 13:00: 85,000 plays
          note 0,0.8 At 13:01 this minute is no longer part of the last hour.
          note 1.15,0.8 And 57 more minutes in between.
          note 2.4,0.8 This one has just been added.
        `),
        question: {
          prompt: "How can the service keep it up to date cheaply?",
          options: [
            {
              text: "Keep one sketch for each minute, and add up the last 60 of them.",
              correct: true,
              explanation:
                "Each minute, the newest sketch joins the sum and the oldest leaves it. Sketches of the same shape add up counter by counter, so a window of any length is a sum of small sketches. Where exact numbers matter, such as royalties, a batch job counts precisely afterwards.",
            },
            {
              text: "Build a new sketch every minute, from all plays of the last hour.",
              correct: false,
              explanation:
                "That reads an hour of plays sixty times an hour; per-minute sketches read each play once.",
            },
            {
              text: "Keep a single sketch, and subtract the plays that are over an hour old.",
              correct: false,
              explanation:
                "That would need every play of the hour kept to subtract it later, which is the memory the sketch was meant to save.",
            },
          ],
        },
      },
      {
        title: "Everyone wants the same list",
        body: `The game's front page shows the top 100 players to everyone, 2,000 times a second. Working the list out is a heavy query: about 50 ms of the database's time.`,
        design: topList(false),
        task: {
          instruction: "Press play.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 3 },
              { kind: "metric", metric: "errorRate", above: 0.5 },
            ],
          },
          feedback: `Nearly every request fails. 2,000 queries a second at 50 ms each would keep 100 cores busy, and the database has 4. Yet every one of those queries works out the same list.`,
        },
      },
      {
        title: "Keep the list for a second",
        body: `Nobody minds if the top 100 is a second old. A cache can keep the list, and its time to live says how old it may get before the next request works it out again.`,
        task: {
          instruction:
            'Connect api-1 and api-2 to the cache, then select the cache and set "Time to live" to 1 second.',
          done: {
            kind: "all",
            conditions: [
              { kind: "connectionBetween", from: "api-1", to: "cache", exists: true },
              { kind: "connectionBetween", from: "api-2", to: "cache", exists: true },
              { kind: "setting", type: "cache", field: "ttlSeconds", atLeast: 1, atMost: 2 },
              { kind: "runFor", seconds: 5 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Errors are gone and the typical request takes 2 ms, but the p99 is still in the hundreds of milliseconds. Each second the list expires, and every request in the next 50 ms misses at once and asks the database for the same list: a small [[cacheStampede|stampede]], once a second.`,
          example: topList(true, 1),
        },
      },
      {
        title: "One query per refresh",
        body: `With [[requestCoalescing|request coalescing]], only the first request that misses works the list out, and the others wait for its answer.`,
        task: {
          instruction: 'Select the cache and set "On a miss" to First request fetches.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "cache", field: "onMiss", equals: "first_request_fetches" },
              { kind: "setting", type: "cache", field: "ttlSeconds", atLeast: 1, atMost: 2 },
              { kind: "runFor", seconds: 5 },
              { kind: "metric", metric: "latencyP99Ms", below: 100 },
            ],
          },
          feedback: `The database now works the list out about twice a second, once for each server, and the p99 falls to about 50 ms: only the requests that arrive during a refresh wait for it. Real leaderboards often go one step further and have a background job refresh the list every second, so no request ever waits.`,
          example: topList(true, 1, "first_request_fetches"),
        },
      },
    ],
  },
  {
    id: "lesson-57-collaborative-editing",
    title: "Case study: collaborative editing",
    level: 9,
    summary:
      "Several people typing in one document at once: sending edits instead of documents, merging edits made at the same moment, one server per document, and an edit log with snapshots.",
    concepts: ["collaborative-editing", "operational-transformation", "crdt", "websockets", "event-log"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user a 0,0 Ana, typing
      user b 0,1 Ben, typing
      user c 0,2 Cleo, typing
      data d 1.4,1 One document
      a > d : adds a title
      b > d : fixes a word
      c > d : deletes a line
    `),
    steps: [
      {
        title: "Everyone in one document",
        body: `In a shared document, several people type at once and see each other's changes within a fraction of a second, cursors included.`,
        question: {
          prompt: "Why not lock the document while someone types, or keep whichever copy was saved last?",
          options: [
            {
              text: "A lock lets one person type at a time, and the last copy erases everyone else's work.",
              correct: true,
              explanation:
                "Both lose what makes the document shared. The system has to accept everyone's edits as they happen and merge them.",
            },
            {
              text: "Locks are too slow: taking one for every letter would cost a database far too much.",
              correct: false,
              explanation: "The trouble is what a lock means for the people, not its speed.",
            },
            {
              text: "Both work well for a small document, and only go wrong when it grows to many pages.",
              correct: false,
              explanation:
                "Even two people in a one-line note would block each other or lose each other's words.",
            },
          ],
        },
      },
      {
        title: "Edits, not documents",
        body: `Each keystroke becomes a small edit, such as "insert 's' at position 3" or "delete 6 characters at position 4". The editor applies it right away, so typing never waits for the network, and sends it to the server over a [[webSocket|WebSocket]]. The server puts every document's edits in one order and passes each on to the other editors.`,
        design: drawing(`
          app a 0,0 Ana: "cats"
          service s 1.35,0 Server: "cat"
          app b 2.49,0 Ben: "cat"
          a > s : insert "s" at position 3
          s > b : on its way
          note 0,0.8 Ana sees her letter at once. The server has not heard of it yet.
        `),
        question: {
          prompt:
            "What does applying your own edit at once, before the server confirms it, mean for other people's edits?",
          options: [
            {
              text: "They may arrive for a text without your edit, and point at the wrong position.",
              correct: true,
              explanation:
                "Positions are only right for the text the edit was made on. The next step shows what goes wrong and how to fix it.",
            },
            {
              text: "Nothing: a position means the same place in the text on everybody's screen.",
              correct: false,
              explanation:
                "Once your own edit is in, everything after it has moved; positions differ between copies.",
            },
            {
              text: "They have to wait on the server until your own edit has been confirmed.",
              correct: false,
              explanation:
                "That would make everyone's typing wait for the network, the delay this design avoids.",
            },
          ],
        },
      },
      {
        title: "Edits at the same moment",
        body: `Ana and Ben each make an edit at the same moment on the same text, apply their own, and then receive the other's. [[operationalTransformation|Operational transformation]] adjusts an incoming edit for the edits already applied: text inserted before it moves it along, text deleted before it moves it back.`,
        widget: "collab",
        question: {
          prompt:
            'Ana adds \'s\' at position 3 of "cat" while Ben types "the " at the start. Without transformation, what does Ben\'s copy end up as?',
          options: [
            {
              text: "\"thes cat\": the 's' lands at position 3 of his changed text.",
              correct: true,
              explanation:
                'Ana\'s copy reads "the cats", Ben\'s "thes cat", and they stay different. Transforming moves Ana\'s edit along by the 4 characters Ben inserted, to position 7, and both read "the cats".',
            },
            {
              text: '"the cats": the same as Ana\'s, since both edits are applied.',
              correct: false,
              explanation:
                "That needs Ana's edit moved along by Ben's four characters first; as sent, it lands at position 3.",
            },
            {
              text: "\"cats\": Ben's own edit is lost when Ana's arrives.",
              correct: false,
              explanation: "Nothing is lost; the trouble is where Ana's letter lands in Ben's copy.",
            },
          ],
        },
      },
      {
        title: "Without a central order",
        body: `Transformation relies on the server putting all edits of a document in one order. Some editors work offline or peer to peer, with no server in the middle.`,
        design: drawing(`
          app a 0,0 Ana, on a plane
          app b 1.5,0 Ben, on a train
          a > b : edits, some time later
          note 0,0.8 c1 a1 t1, and Ana adds: "s" after t1.
          note 1.5,0.8 c1 a1 t1, and Ben adds: "h" after c1.
        `),
        question: {
          prompt: "How do they merge edits?",
          options: [
            {
              text: "Every character gets a permanent id, and edits refer to ids instead of positions.",
              correct: true,
              explanation:
                'An edit says "insert after character X", so the edits give the same text in any order. A [[crdt|CRDT]] needs no central order, which suits offline work, at the cost of keeping ids (and markers for deleted characters) for every character. Many editors use transformation with a server; others use CRDTs.',
            },
            {
              text: "The one who comes back online last wins, since their copy has the newest edits.",
              correct: false,
              explanation: "That loses the other person's typing, as the first step showed.",
            },
            {
              text: "They cannot be merged: an editor has to stay read-only while it is offline.",
              correct: false,
              explanation: "It is possible, and CRDTs are one of the main ways to do it.",
            },
          ],
        },
      },
      {
        title: "One server per document",
        body: `Each open document has an ordered stream of edits and a list of who is connected, with their cursors.`,
        design: drawing(`
          app a 0,0 Ana
          app b 0,1 Ben
          app c 0,2 Cleo
          gateway r 1,1 Router
          service s1 2.2,0 Server 1
          service s2 2.2,1 Server 2: document 9
          service s3 2.2,2 Server 3
          a > r : document 9
          b > r : document 9
          c > r : document 9
          r > s2 : all of document 9
          r > s1
          r > s3
        `),
        question: {
          prompt: "Why route everyone editing one document to the same server?",
          options: [
            {
              text: "It can order the document's edits and pass them on from memory, without asking others.",
              correct: true,
              explanation:
                "Routing by document id (a consistent hash, say) spreads documents over many servers while each document lives on one. If that server fails, editors reconnect and another server loads the document from storage.",
            },
            {
              text: "One large server is faster than many small ones, and it is also much simpler to run.",
              correct: false,
              explanation:
                "There are many servers in total; the point is that one document's edits meet in one place.",
            },
            {
              text: "An edit that comes in over a WebSocket cannot be passed on to any other server.",
              correct: false,
              explanation:
                "Any server can hold WebSockets; keeping one document's editors together is the design choice.",
            },
          ],
        },
      },
      {
        title: "Storing a document",
        body: `The server writes every edit to the document's [[eventLog|edit log]] before passing it on, which also gives the history to undo, show versions and see who changed what.`,
        design: drawing(`
          service s 0,0 Server
          logs l 1.15,0 Log of edits
          app o 2.49,0 Someone opens it
          s > l : every edit
          l > o : a million edits?
          note 1.15,0.8 insert "D", insert "e", insert "a", insert "r", delete 1, and so on.
        `),
        question: {
          prompt: "A document has a million edits in its log. How does it open quickly?",
          options: [
            {
              text: "Load the latest saved snapshot, and replay only the edits made after it.",
              correct: true,
              explanation:
                "Snapshots bound the replay to a few hundred edits. Old edits can move to cheaper storage for the version history.",
            },
            {
              text: "Replay all of the million edits each time, on a computer that is fast enough.",
              correct: false,
              explanation:
                "It works, but it gets slower with every edit ever made, and popular documents are opened constantly.",
            },
            {
              text: "Keep only the latest text, and drop each edit once it has been applied.",
              correct: false,
              explanation: "Then there is no history and nothing to recover a lost edit from.",
            },
          ],
        },
      },
    ],
  },
  {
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
              explanation:
                "Speed is similar; the differences are who sets the pace and what a silence means.",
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
  },
  {
    id: "lesson-59-job-scheduler",
    title: "Case study: a job scheduler",
    level: 9,
    summary:
      "Running millions of scheduled jobs on time: finding the due ones, spreading the top of the hour, making sure each run happens once, and what to do after an outage.",
    concepts: ["job-scheduling", "queues", "jitter", "leases", "idempotency"],
    unlockedComponents: [],
    startingDesign: drawing(`
      data j 0,0 Jobs and their times
      service s 1.2,0 Scheduler
      service r 2.4,0 Runs the job
      j > s : what is due?
      s > r : export the orders
      note 1.2,0.8 Looks for due jobs all the time.
      note 2.4,0.8 One export can take an hour.
    `),
    steps: [
      {
        title: "What a scheduler does",
        body: `Customers of a cloud platform schedule jobs: "every day at 2:00, export the orders", "every 5 minutes, check the payment provider". The service stores each job's schedule, notices when one is due, and runs it.`,
        question: {
          prompt:
            "Why do schedulers usually only put due jobs into a [[messageQueue|queue]], and leave running them to separate workers?",
          options: [
            {
              text: "Finding due jobs is light and must be on time; running them is heavy and varies.",
              correct: true,
              explanation:
                "A slow job then never delays noticing the next one. The scheduler only reads schedules and hands out work. The queue absorbs bursts, and the number of workers follows the backlog.",
            },
            {
              text: "A job that has gone through a queue runs faster than one that is started directly.",
              correct: false,
              explanation: "A queue adds a short wait; what it buys is separation and absorbing bursts.",
            },
            {
              text: "Workers have no way to read the schedules, so something has to do it for them.",
              correct: false,
              explanation:
                "They could, but then every worker would compete to scan schedules instead of doing work.",
            },
          ],
        },
      },
      {
        title: "Finding the due jobs",
        body: `There are 50 million scheduled jobs, and every second some of them are due.`,
        design: drawing(`
          service s 0,0 Scheduler
          data d 1.4,0 50 million jobs
          s > d : which are due by 02:00:00?
          note 2.2,-0.2 Every day at 02:00. Every 5 minutes. Mondays at 09:00. The first of each month.
        `),
        question: {
          prompt: "How does the scheduler find them without reading all 50 million each second?",
          options: [
            {
              text: "Keep each job's next run time in an index, and ask for the jobs that are due by now.",
              correct: true,
              explanation:
                'The [[index]] turns "due by now" into reading only the few rows that are due. Large systems split the jobs over several schedulers by job id, each scanning its share. After handing out a job, the scheduler works out its next run time and saves it.',
            },
            {
              text: "Go through the schedules of all jobs once a second, split over many machines.",
              correct: false,
              explanation: 'That is 50 million schedule checks a second, almost all answering "not yet".',
            },
            {
              text: "Start a timer in memory for each of the jobs, and let it go off at the right time.",
              correct: false,
              explanation:
                "Fine for a few thousand jobs on one machine, but the timers vanish when it restarts, and 50 million do not fit.",
            },
          ],
        },
      },
      {
        title: "Everyone picks 2:00",
        body: `People choose round times: on the hour, at midnight, at 2:00. A thousand customers' jobs all become due in the same second, while the rest of the hour is quiet.

The diagram runs 1,200 jobs scheduled for 2:00, each taking 2 seconds of a worker.`,
        widget: "jitter",
        question: {
          prompt: "What does starting each job after a random delay of up to a minute change?",
          options: [
            {
              text: "The busiest moment has far fewer jobs at once, so far fewer workers are enough.",
              correct: true,
              explanation:
                "The peak falls from 1,200 jobs at once to about 50, and the price is that a job may start up to a minute late. This is [[jitter]] again, as with retries: the same total work, spread out. Jobs that must start at an exact second are rare, and can be marked so.",
            },
            {
              text: "Each of the jobs finishes sooner, since it has a worker to itself for longer.",
              correct: false,
              explanation: "Each job takes as long as before; only when they start changes.",
            },
            {
              text: "Nothing, since the same jobs still have to be done, with the same total work.",
              correct: false,
              explanation: "The total is the same, but the workers needed depend on the peak, not the total.",
            },
          ],
        },
      },
      {
        title: "Two schedulers, one run",
        body: `One scheduler is a single point of failure, so two run at once. Now both may see the same job as due.`,
        design: drawing(`
          service a 0,0 Scheduler 1
          service b 0,1.4 Scheduler 2
          data j 1.33,0.7 Job 88: next at 2:00
          data q 2.49,0.7 Queue
          a > j : due? yes
          b > j : due? yes
          j > q : once, or twice?
        `),
        question: {
          prompt: "How do you keep a job from running twice?",
          options: [
            {
              text: "A scheduler claims each job with a conditional update, and only one of them succeeds.",
              correct: true,
              explanation:
                "The database decides the race, and the loser skips the job. Another way is for one scheduler to hold a [[lease|lease]] and do all the scheduling while the other waits to take over.",
            },
            {
              text: "The two schedulers look for due jobs at different times, half a second apart.",
              correct: false,
              explanation:
                "Clocks drift and machines pause; timing alone does not stop both from picking the same job.",
            },
            {
              text: "Only one scheduler runs, and it is restarted quickly whenever it has failed.",
              correct: false,
              explanation: "Every job due while it is down runs late, and the restart itself can fail.",
            },
          ],
        },
      },
      {
        title: "A worker crashes mid-job",
        body: `A worker takes the 2:00 export, works on it for three minutes and crashes.`,
        design: drawing(`
          data q 0,0 Queue: empty
          service w 1.2,0 Worker 1: crashed
          files f 2.4,0 Export: half written
          q > w : took the 2:00 export
          w > f : for three minutes
          service w2 1.2,1.2 Worker 2: idle
        `),
        question: {
          prompt: "How does the job still get done?",
          options: [
            {
              text: "The worker's lease on the job runs out, and another worker runs the job again.",
              correct: true,
              explanation:
                "The worker renews its lease while it works, so a lease that runs out means that the worker is gone. That is [[atLeastOnce|at-least-once]] delivery: a crash after the work but before reporting it means a second run. Writing the export to a fixed name, or recording a run id, makes the repeat harmless ([[idempotency|idempotent]]).",
            },
            {
              text: "It is marked as failed, and the customer is asked to schedule it once more.",
              correct: false,
              explanation:
                "Losing jobs on every crash is exactly what a scheduling service is paid to avoid.",
            },
            {
              text: "The scheduler waits until the worker has restarted and can go on with it.",
              correct: false,
              explanation: "The machine may never come back; another worker should take the job.",
            },
          ],
        },
      },
      {
        title: "After an outage",
        body: `The service was down from 1:00 to 4:00. An hourly job missed three runs, and a daily 2:00 report missed one.`,
        design: drawing(`
          data a 0,0 0:00 ran
          data b 0,1.1 1:00 missed
          data c 0,1.9 2:00 missed
          data d 0,2.7 3:00 missed
          area Out of service : b c d
          data e 0,3.6 4:00 back again
          note 1,1.8 The daily report was due at 2:00 as well.
        `),
        question: {
          prompt: "What should happen when it comes back?",
          options: [
            {
              text: "Let each job choose: run once for the missed runs, run each of them, or skip them.",
              correct: true,
              explanation:
                "An hourly cleanup only needs to run once; billing needs every hour accounted for. Running everything missed at once also creates its own burst, so catch-up runs are spread out like the top of the hour.",
            },
            {
              text: "Run every missed run of every job at once, so that nothing is left out.",
              correct: false,
              explanation:
                "Some jobs make no sense to repeat, and three hours of catch-up starting together is a burst the workers cannot take.",
            },
            {
              text: "Skip everything that was missed, since the next run of each job will catch up.",
              correct: false,
              explanation: "Fine for some jobs, but a daily report would silently be missing a day.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-60-search",
    title: "Case study: searching posts",
    level: 9,
    summary:
      "Finding posts by their words among billions: inverted indexes, splitting an index over machines, making new posts searchable in seconds, and ranking what comes back.",
    concepts: ["search", "inverted-index", "sharding", "indexing-lag", "ranking"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user u 0,0 "coffee"
      service s 1,0 Search
      data d 2.4,0 50 billion posts
      u > s
      s > d : read all of them?
      note 2.4,0.8 "Good morning!" No. "New shoes" No. "Coffee, finally" Yes. "My cat again" No.
    `),
    steps: [
      {
        title: "Why not scan",
        body: `A social network stores 50 billion posts and wants a search box that answers in a fraction of a second. The simplest search reads every post and keeps the ones containing the words, as a database does for "text contains coffee".`,
        question: {
          prompt: "Why does that not work here?",
          options: [
            {
              text: "Every search would read all 50 billion posts, however the work is split.",
              correct: true,
              explanation:
                "A normal index cannot help with a word in the middle of a text, so the database checks every row. Search needs a structure that goes from words to posts directly.",
            },
            {
              text: "Databases cannot look inside a text, only compare it with a whole value.",
              correct: false,
              explanation: "They store it fine; finding words inside it is what they are slow at.",
            },
            {
              text: "It would work, but only once all of the posts are kept in a large cache.",
              correct: false,
              explanation: "Reading 50 billion posts from memory is still far too slow for one search.",
            },
          ],
        },
      },
      {
        title: "From words to posts",
        body: `An [[invertedIndex|inverted index]] keeps, for every word, the list of posts that contain it. A search for two words reads their two lists and keeps the posts on both.`,
        widget: "invertedIndex",
        question: {
          prompt: "Why does this stay fast with billions of posts?",
          options: [
            {
              text: "A search reads only the lists of its words, not the posts, however many exist.",
              correct: true,
              explanation:
                'How long a list is depends on how common its word is. Rare words have short lists, and common ones ("the", "and") are often skipped or handled specially. Sorted lists let two lists be intersected by walking both at once.',
            },
            {
              text: "It stores every post twice, so that two machines can search at the same time.",
              correct: false,
              explanation:
                "The index stores post numbers per word; the speed comes from reading only the relevant lists.",
            },
            {
              text: "It searches only the recent posts, and leaves out those that nobody reads.",
              correct: false,
              explanation: "It covers every indexed post; recency is a ranking choice, covered later.",
            },
          ],
        },
      },
      {
        title: "Too big for one machine",
        body: `The index for 50 billion posts takes many machines. It can be split by post (each shard indexes its own share of the posts) or by word (each word's whole list lives on one shard).`,
        design: drawing(`
          data p1 0,0 Posts 1 to 1,000
          data p2 1,0 Posts 1,001 to 2,000
          data p3 2,0 Posts 2,001 to 3,000
          area Split by post : p1 p2 p3
          data w1 0,1.8 Words a to h
          data w2 1,1.8 Words i to p
          data w3 2,1.8 Words q to z
          area Split by word : w1 w2 w3
          note 0,2.8 Someone searches for "coffee shop".
        `),
        question: {
          prompt: "Why do most search systems split by post?",
          options: [
            {
              text: "Each shard does an equal share of every search; by word, a popular one overloads its shard.",
              correct: true,
              explanation:
                "Asking all shards costs more calls per search, but each answers quickly from its smaller index, and adding posts spreads evenly. Replicas of each shard share the search load. Split by word, a search for two words would also have to combine lists from different machines.",
            },
            {
              text: "Splitting by word is not possible, since a post has many words and would be in many shards.",
              correct: false,
              explanation:
                "It is possible and saves calls per search, but popular words and multi-word queries make it hard to balance.",
            },
            {
              text: "A search then needs only one of the shards, namely the one that has the matching posts.",
              correct: false,
              explanation: "Split by post, any shard may hold a match, so searches go to all of them.",
            },
          ],
        },
      },
      {
        title: "Searchable within seconds",
        body: `People expect a post to be findable moments after it is published, but rewriting huge sorted lists for every new post would be slow.`,
        design: drawing(`
          user u 0,0 Someone posts
          data p 1.12,0 Posts
          search i 2.41,0 Index: huge
          u > p : "New café in town"
          p > i : searchable in seconds?
          note 2.41,0.8 The list for "in" has 9 billion entries, in sorted order.
        `),
        question: {
          prompt: "How do search systems add new posts quickly?",
          options: [
            {
              text: "Into a small index in memory, searched along with the big one and merged into it later.",
              correct: true,
              explanation:
                "It is the same idea as an [[lsmTree|LSM tree]]: write small and fast, merge later. The delay from publishing to being searchable, the indexing lag, is usually a second or two.",
            },
            {
              text: "Into the big index, which is built again from all of the posts during every night.",
              correct: false,
              explanation: "Then a post would not be searchable for up to a day.",
            },
            {
              text: "Into a plain list of new posts, which each search reads from beginning to end.",
              correct: false,
              explanation: "Fine for a handful, but thousands of posts arrive every second.",
            },
          ],
        },
      },
      {
        title: "The best results first",
        body: `A search for "coffee" matches millions of posts, and people look at the first ten.`,
        design: drawing(`
          service s 0,1 Search: coffee
          search a 1.4,0 Shard 1
          search b 1.4,1 Shard 2
          search c 1.4,2 Shard 3
          s > a : 1.1 million matches
          s > b : 1.3 million matches
          s > c : 0.9 million matches
          note 2.2,0.7 The person looks at the first ten.
        `),
        question: {
          prompt: "How does a search split by post find the best ten overall?",
          options: [
            {
              text: "Each shard scores its matches and returns its own top ten, and these are merged.",
              correct: true,
              explanation:
                "The score combines how well the words fit, how recent the post is and how popular. It is the same merge as a leaderboard's top ten across shards: the overall best are always in some shard's own top ten.",
            },
            {
              text: "Each shard returns its ten newest matches, since people want recent posts most.",
              correct: false,
              explanation: "Recency is one signal, but the newest post is rarely the most useful.",
            },
            {
              text: "Each shard returns all its matches, and one server scores and sorts them.",
              correct: false,
              explanation: "That sends millions of results across the network to keep ten.",
            },
          ],
        },
      },
      {
        title: "The index is a copy",
        body: `Posts are stored in a database; the search index is built from them.`,
        design: drawing(`
          service w 0,0 New posts
          data p 0.75,0 Posts database
          search i 1.74,0 Search index: damaged
          user u 2.49,0 People searching
          w > p
          p > i : built from the posts
          i > u
        `),
        question: {
          prompt: "What should happen if the index is lost or a bug corrupts it?",
          options: [
            {
              text: "Rebuild it from the posts, while the old index or its replicas keep serving.",
              correct: true,
              explanation:
                "Because the index can always be rebuilt, it can be tuned for speed rather than durability, and changing how posts are indexed is a rebuild, not a migration of precious data.",
            },
            {
              text: "Restore last night's backup of it, and leave out the posts made since then.",
              correct: false,
              explanation: "The database already has every post; the index only needs to be computed again.",
            },
            {
              text: "Treat it as the main copy of the posts, and back it up every hour.",
              correct: false,
              explanation: "Posts belong in a durable store; the index is derived data.",
            },
          ],
        },
      },
      {
        title: "How late is a new post?",
        body: `New posts reach the index through a queue: the server answers the user at once and puts an index update in the queue, and indexers, the workers, add the post to the index. Here users write 200 posts a second, and two indexers take about 50 ms per post on each of their 4 cores.`,
        design: handedOff(200, 2),
        task: {
          instruction:
            "Press play and select the queue, jobs. Watch for half a minute how long its oldest update has waited.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 30 },
              { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 3000 },
            ],
          },
          feedback: `Both indexers are 100% busy and the wait keeps growing, by about a second and a half every 10 seconds. A post written now will not show up in search for many seconds, and later for minutes. Nothing fails, and users posting see no error: the lag is invisible unless something measures it.`,
        },
      },
      {
        title: "Indexers that keep up",
        body: `Two indexers finish about 170 updates a second, fewer than the 200 that arrive.`,
        task: {
          instruction: "Add a third worker and connect the queue to it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "worker", min: 3 },
              { kind: "runFor", seconds: 30 },
              { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", below: 1000 },
            ],
          },
          feedback: `Three indexers are about 80% busy and the queue stays nearly empty, so a post is searchable within a fraction of a second. Search systems watch exactly this, the indexing lag, and alert when it grows, because users notice a missing post long before anyone notices a busy indexer.`,
          example: handedOff(200, 3),
        },
      },
      {
        title: "One search, every shard",
        body: `Now the index itself, as one component that the database feeds directly. All posts are in a single shard, so one machine does the whole of every search.`,
        design: productSearch({ shards: 1 }),
        task: {
          instruction:
            'Press play and look at the latency p99. Then select the search index and set "Shards" to 4.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "search_index", field: "shards", atLeast: 4 },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", below: 30 },
            ],
          },
          feedback: `The slowest requests are searches, and their p99 falls from about 60 ms to under 20 ms: four machines each search a quarter of the posts at the same time. It is not four times as fast, because each shard has some work whatever its size and the search waits for the slowest one.`,
          example: productSearch({ shards: 4 }),
        },
      },
    ],
  },
  {
    id: "lesson-61-message-log",
    title: "Case study: a distributed message log",
    level: 9,
    summary:
      "A log that keeps messages for days and lets many services read it at their own pace: partitions, consumer groups, offsets, replication and retention.",
    concepts: ["event-log", "partitions", "consumer-groups", "offsets", "replication", "retention"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service o 0,1 Orders
      logs l 1.16,1 Log: orders 1 to 900
      service b 2.49,0 Billing
      service s 2.49,1 Search indexer
      service a 2.49,2 Analytics
      o > l : adds at the end
      l > b : read up to 900
      l > s : read up to 870
      l > a : read up to 200
    `),
    steps: [
      {
        title: "A log, not a queue",
        body: `In a [[messageQueue|queue]], a message is gone once a worker takes it. A [[eventLog|log]] keeps every message for days, in order, and each reader remembers how far it has read (its [[offset|offset]]). The billing service, the search indexer and an analytics job can all read the same orders, each at its own pace.`,
        question: {
          prompt: "What does keeping messages after they are read make possible?",
          options: [
            {
              text: "A new service can read last week's messages, and a fixed one can process them again.",
              correct: true,
              explanation:
                "Rewinding is just moving the offset back. A queue cannot do either: its messages are gone once handled.",
            },
            {
              text: "Messages are processed faster, since nothing has to be deleted after each of them.",
              correct: false,
              explanation: "Speed is similar; what changes is that reading no longer removes anything.",
            },
            {
              text: "Readers no longer have to keep track of anything, since the log does it for them.",
              correct: false,
              explanation:
                "The opposite: each reader keeps its own offset, since the log does not delete what it has read.",
            },
          ],
        },
      },
      {
        title: "Partitions",
        body: `One log on one machine can only take so many writes. So a topic, such as "orders", is split into [[logPartition|partitions]], spread over several machines (brokers). Each message goes to a partition picked from its key, such as the order id, so all messages about one order stay in one partition, in order.`,
        design: drawing(`
          service o 0,1 Orders
          logs p1 1.4,0 Partition 1, broker A
          logs p2 1.4,1 Partition 2, broker B
          logs p3 1.4,2 Partition 3, broker C
          o > p1 : orders 3, 6, 9
          o > p2 : orders 1, 4, 7
          o > p3 : orders 2, 5, 8
          note 2.2,-0.2 Order 6: created, paid, sent. All three are here, in this order.
          area Topic: orders : p1 p2 p3
        `),
        question: {
          prompt: "What do partitions give besides room for more writes?",
          options: [
            {
              text: "Readers can work in parallel, while each order's messages still arrive in order.",
              correct: true,
              explanation:
                "Order is kept within a partition, not across them. That is enough when the key groups everything that must stay in order, like one order's events.",
            },
            {
              text: "All of the topic's messages arrive in the order in which they were written.",
              correct: false,
              explanation: "Only within one partition; two partitions are read independently.",
            },
            {
              text: "Each message is copied to every partition, so that none is lost with a broker.",
              correct: false,
              explanation:
                "Each message is in one partition; copies for safety are replicas of that partition, on other brokers.",
            },
          ],
        },
      },
      {
        title: "Consumers in a group",
        body: `A service reads a topic with several consumers that form a [[consumerGroup|consumer group]]. The log gives each partition to exactly one consumer of the group, so each partition is read in order by one reader.`,
        widget: "consumerGroups",
        question: {
          prompt: "The topic has 3 partitions and the service runs 6 consumers. What happens?",
          options: [
            {
              text: "Three of them read one partition each, and the other three have nothing to do.",
              correct: true,
              explanation:
                "To read faster with more consumers, the topic needs more partitions, which is why topics are often created with more partitions than first needed: adding them later moves keys to different partitions.",
            },
            {
              text: "Two consumers share each partition, and take turns with its messages.",
              correct: false,
              explanation:
                "A partition has one reader per group, or its messages would be processed out of order.",
            },
            {
              text: "Every consumer reads all three partitions, and each does a sixth of the work.",
              correct: false,
              explanation: "Then every message would be processed six times by the same service.",
            },
          ],
        },
      },
      {
        title: "When to record progress",
        body: `A consumer reads a batch of messages, processes them, and records its new offset. It may crash at any point in between.`,
        design: drawing(`
          logs l 0,0 Messages 1 to 500
          service c 1.2,0 Consumer
          data r 2.4,0 Offset: 100
          l > c : 1 reads 101 to 200
          c > r : 3 notes how far
          note 1.2,0.8 2 Processes the messages, and crashes somewhere on the way.
        `),
        question: {
          prompt: "It records the offset only after processing. What happens after a crash?",
          options: [
            {
              text: "It goes on from the last recorded offset, and processes some messages twice.",
              correct: true,
              explanation:
                "That is [[atLeastOnce|at-least-once]] processing, the usual choice, paired with [[idempotency|idempotent]] handling. Recording the offset before processing would lose the messages in flight instead.",
            },
            {
              text: "It goes on exactly where it stopped, so nothing is repeated and nothing lost.",
              correct: false,
              explanation:
                "Messages processed after the last recorded offset are processed again; avoiding that needs the result and the offset saved together.",
            },
            {
              text: "It goes on after the batch it was working on, whose messages are then lost.",
              correct: false,
              explanation: "That is what recording the offset before processing would do.",
            },
          ],
        },
      },
      {
        title: "Losing a broker",
        body: `Each partition has a leader broker that takes its writes, and copies on two other brokers that follow it.`,
        design: drawing(`
          service p 0,1 Producer
          logs l 1.15,1 Broker A: leader
          logs f1 2.49,0.3 Broker B: follows
          logs f2 2.49,1.7 Broker C: follows
          p > l : order 512
          l > f1 : a few ms later
          l > f2 : a few ms later
          note 1.15,1.8 When should the producer hear "saved"?
        `),
        question: {
          prompt: "How can a producer make sure a confirmed message survives the leader's machine dying?",
          options: [
            {
              text: "The leader confirms only once the followers that keep up have the message too.",
              correct: true,
              explanation:
                "If the leader dies, one of those followers takes over with every confirmed message. Waiting only for the leader is faster but can lose its last messages.",
            },
            {
              text: "The producer writes each message to every one of the topic's partitions.",
              correct: false,
              explanation:
                "Safety comes from replicas of the one partition, not from copies in other partitions.",
            },
            {
              text: "The leader gets a faster disk, and confirms once the message is safely on it.",
              correct: false,
              explanation:
                "A dead machine's disk is unreachable however fast it was; the copy has to be elsewhere.",
            },
          ],
        },
      },
      {
        title: "How long to keep messages",
        body: `Keeping everything forever would fill the brokers. Most topics delete messages older than a set time, say 7 days.`,
        design: drawing(`
          logs a 0,0 Ana: Main Street 5
          logs b 0.84,0 Ben: Hill Road 2
          logs c 1.67,0 Ana: River Street 12
          logs d 2.49,0 Cleo: Park Lane 9
          area Topic: customer addresses, oldest first : a b c d
          note 0,1 Written two years ago.
          note 0.84,1 Written two years ago. Ben has not moved since.
        `),
        question: {
          prompt: "A topic holds each customer's latest address, updated now and then. Which retention fits?",
          options: [
            {
              text: "Compaction: keep the newest message for each key, however old it is.",
              correct: true,
              explanation:
                "Deleting by age would lose customers who have not moved in a week. Compaction drops older messages for the same key and keeps the latest forever.",
            },
            {
              text: "By time: delete every message once it is more than 7 days old.",
              correct: false,
              explanation:
                "Then a customer whose address last changed a month ago would vanish from the topic.",
            },
            {
              text: "No limit: keep every message forever, and let readers skip the old ones.",
              correct: false,
              explanation:
                "That works but stores every old address too; compaction keeps what a reader needs.",
            },
          ],
        },
      },
      {
        title: "One partition",
        body: `Here orders are published as events to a stream, and three readers in one consumer group process them, each event taking about 9 ms. The stream has a single partition.`,
        design: messageLog(1),
        task: {
          instruction: "Press play and watch the stream and the readers.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 5 },
              { kind: "nodeMetric", type: "stream", metric: "queueLength", above: 300 },
            ],
          },
          feedback: `Unread events pile up, and only reader-1 has any work. A partition is read one event at a time, in order, so one partition gets through about 110 events a second, however many readers wait. The other two have nothing to read.`,
        },
      },
      {
        title: "More partitions",
        body: `Each partition belongs to one reader of the group, so more partitions let more readers work at once.`,
        task: {
          instruction: 'Select the stream and set "Partitions" to 6.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "stream", field: "partitions", atLeast: 3 },
              { kind: "runFor", seconds: 5 },
              { kind: "nodeMetric", type: "stream", metric: "queueLength", below: 50 },
            ],
          },
          feedback: `Each reader now has two partitions and is about 45% busy, and the stream keeps up. The partition count is the cap on readers: with 6 partitions, a seventh reader would have nothing to do, which is why streams are often given more partitions than they need at first.`,
          example: messageLog(6),
        },
      },
      {
        title: "A big customer",
        body: `Orders are keyed by customer, so each customer's orders stay in order. One customer places far more orders than all the others.`,
        design: messageLog(6, 2),
        task: {
          instruction: "Press play and watch the partitions on the stream.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 5 },
              { kind: "nodeMetric", type: "stream", metric: "queueLength", above: 300 },
            ],
          },
          feedback: `One partition falls further behind every second while the other five are empty. All of the big customer's orders share one key, so they all land in one partition, which is read one event at a time. Its reader uses one core; the rest of the group waits.`,
        },
      },
      {
        title: "A hot key",
        body: `Doubling the partitions to 12 changes nothing here: the big customer's key still picks a single partition. This is a [[hotKey|hot key]].`,
        question: {
          prompt: "What would let the big customer's orders keep up?",
          options: [
            {
              text: "Split its key into several, so that its orders spread over more partitions.",
              correct: true,
              explanation:
                "The new key could be the customer plus a number from 1 to 8. Order only holds within a partition, so spreading one key means accepting that its events may be processed out of order, which is often fine for orders that do not depend on each other.",
            },
            {
              text: "Add more readers to the service, so that several can share its partition.",
              correct: false,
              explanation:
                "A partition is read by one reader at a time, so extra readers have nothing to take.",
            },
            {
              text: "Add more partitions to the topic, and leave the keys just as they are.",
              correct: false,
              explanation: "The key still maps to one partition, however many there are.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-62-maps",
    title: "Case study: maps and tiles",
    level: 9,
    summary:
      "Serving a world map to millions: a pyramid of tiles, drawing them on request or ahead of time, popular places from the edge, and routes and live traffic.",
    concepts: ["maps", "cdn", "object-storage", "precomputation", "estimates"],
    unlockedComponents: ["cdn"],
    startingDesign: design([], []),
    steps: [
      {
        title: "A map in tiles",
        body: `A web map does not send the whole world at once. It cuts it into square images, tiles, at every zoom level, and the app loads only the tiles on screen.`,
        widget: "tiles",
        question: {
          prompt: "Why not draw every tile, down to street level, ahead of time?",
          options: [
            {
              text: "Street level alone has tens of billions of tiles, most of which nobody looks at.",
              correct: true,
              explanation:
                "Every level has four times as many tiles as the one above it. The low levels are small enough to draw completely. The deep levels are drawn ahead only where people actually look, and the rest when first requested.",
            },
            {
              text: "Streets change so often that most tiles would be out of date within a few minutes.",
              correct: false,
              explanation: "Roads and buildings change slowly; the cost is the sheer number of tiles.",
            },
            {
              text: "Phones cannot show images drawn beforehand, since every screen has its own size.",
              correct: false,
              explanation: "They show images all the time; the issue is how many there would be.",
            },
          ],
        },
      },
      {
        title: "Drawing tiles on request",
        body: `Here two tile servers draw each tile when it is asked for, about 40 ms of work, for users 80 ms away asking for 5,000 tiles a second.`,
        design: mapTiles("servers"),
        task: {
          instruction: "Press play and look at the error rate.",
          done: { kind: "metric", metric: "errorRate", above: 0.5 },
          feedback: `The servers can draw only a few hundred tiles a second, so most requests are refused and the rest wait in long queues.`,
        },
      },
      {
        title: "Popular places from the edge",
        body: `Most people look at the same cities, so the same tiles are asked for again and again. A tile is the same for everyone, which makes it a perfect file for a [[cdn|CDN]].`,
        task: {
          instruction:
            "Drag a CDN onto the canvas, and replace the connection from users to the load balancer with users to CDN and CDN to load balancer.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "clients", to: "cdn" },
              { kind: "connection", from: "cdn", to: "load_balancer" },
              { kind: "metric", metric: "errorRate", below: 0.05 },
            ],
          },
          feedback: `The edge answers about 86% of tile requests in 15 ms and the errors are almost gone. But the servers are still fully busy drawing every tile someone asks for first, so the slowest requests still wait in their queues: the p99 is far over half a second.`,
          example: mapTiles("cdnServers"),
        },
      },
      {
        title: "Draw ahead what people look at",
        body: `The tile store holds tiles drawn ahead of time, in [[objectStorage|object storage]], for the places people actually look at. Object storage answers any number of requests at once.`,
        task: {
          instruction:
            "Remove the connection from the CDN to the load balancer, and connect the CDN to the tile store instead.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "cdn", to: "object_storage" },
              { kind: "metric", metric: "latencyP99Ms", below: 300 },
            ],
          },
          feedback: `Misses now fetch a ready tile in about 30 ms instead of waiting for a busy server, and the p99 drops to the trip to the data center and back. Real map services mix both: tiles for popular areas are drawn ahead and kept in storage, and the rare rest are drawn on first request and stored for next time. Many now send map data as vector tiles and let the phone draw them, which also makes zooming smooth.`,
          example: mapTiles("cdnStorage"),
        },
      },
      {
        title: "Finding the route",
        body: `A road network is a graph of hundreds of millions of junctions. A shortest-path search such as Dijkstra's algorithm, run from scratch across a continent, explores millions of junctions for one route.`,
        question: {
          prompt: "How do route planners answer in milliseconds?",
          options: [
            {
              text: "They compute shortcuts between important junctions beforehand, and search among those.",
              correct: true,
              explanation:
                "Precomputing takes hours but is done ahead of time; each query then explores only thousands of junctions. Live traffic adjusts the travel times on top.",
            },
            {
              text: "They keep the routes between all pairs of places in a cache, and only look them up.",
              correct: false,
              explanation:
                "There are far too many pairs of places; shortcuts make every route quick without storing them all.",
            },
            {
              text: "They search all junctions in the usual way, on many fast computers at the same time.",
              correct: false,
              explanation:
                "Exploring millions of junctions per route would still be too slow at millions of routes a minute.",
            },
          ],
        },
      },
      {
        title: "Live traffic",
        body: `Phones with navigation open report their position every few seconds: millions of reports a second worldwide.`,
        question: {
          prompt: 'How do those reports become "traffic is slow on this road"?',
          options: [
            {
              text: "A stream processor matches reports to road segments, and keeps an average speed for each.",
              correct: true,
              explanation:
                "It is the same pattern as counting ad clicks: a stream partitioned by segment, windows of time, and only aggregates kept, which also protects each driver's privacy.",
            },
            {
              text: "Each report is stored in a database, and every route request reads the ones on its way.",
              correct: false,
              explanation:
                "Billions of rows a day queried on every route request would be slow and expensive; routes need per-road averages, not raw points.",
            },
            {
              text: "Drivers report a jam in the app, and a road counts as slow once enough of them have.",
              correct: false,
              explanation: "Some apps do, but most traffic data comes from measured speeds.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-63-stock-exchange",
    title: "Case study: a stock exchange",
    level: 9,
    summary:
      "Matching buy and sell orders fairly in microseconds: one matching engine per stock, an order book with price-time priority, a sequenced log that makes everything replayable, and market data for everyone watching.",
    concepts: ["matching-engine", "order-book", "event-log", "determinism", "fan-out"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user a 0,0 Buy 100 at $20.00
      user b 0,1 Buy 100 at $20.00
      user c 0,2 Sell 100 at $20.00
      service e 1.4,1 Matching, one stock
      a > e : first
      b > e : 2 µs later
      c > e : 5 µs later
      note 2.2,0.7 Only 100 are for sale. Who gets them?
    `),
    steps: [
      {
        title: "One engine per stock",
        body: `An exchange matches buyers with sellers for thousands of stocks. Orders must be handled strictly in the order they arrive, in microseconds, and none may ever be lost.`,
        question: {
          prompt:
            "Why do exchanges usually match each stock on a single thread, rather than spreading one stock's orders over many machines?",
          options: [
            {
              text: "Fairness needs one exact order of arrival, which a single thread keeps without locks.",
              correct: true,
              explanation:
                "One thread handling one stock's orders in memory can do millions a second. Different stocks are independent, so the exchange scales by giving each engine its own set of stocks.",
            },
            {
              text: "The rules for matching are too complicated to be written as a program for many machines.",
              correct: false,
              explanation:
                "The rules are simple; what matters is that everyone agrees on one order of events for each stock.",
            },
            {
              text: "Even a busy stock has only a few orders a second, so more than one would be a waste.",
              correct: false,
              explanation:
                "Busy stocks see huge volumes; a single in-memory thread is simply very fast when it never waits.",
            },
          ],
        },
      },
      {
        title: "Matching orders",
        body: `Each stock has an [[orderBook|order book]]: buy orders (bids) and sell orders (asks) waiting at their prices. A new order trades with the best price on the other side first, and among orders at the same price, with the one that arrived first: price-time priority.`,
        widget: "orderBook",
        question: {
          prompt:
            "A new order buys 40 shares at up to 101. Two sell orders wait at 101: A1 (30 shares, earlier) and A3 (20 shares). What trades?",
          options: [
            {
              text: "30 shares with A1, then 10 with A3, both at 101.",
              correct: true,
              explanation:
                "A1 was first at that price, so it fills completely before A3 gets anything. A3 keeps its other 10 shares in the book.",
            },
            {
              text: "20 shares with each of A1 and A3, both at 101.",
              correct: false,
              explanation:
                "Orders at the same price are not shared equally here; the earlier one goes first.",
            },
            {
              text: "40 shares with A2, at 102, in a single trade.",
              correct: false,
              explanation: "102 is above the buyer's limit of 101, and cheaper shares are available.",
            },
          ],
        },
      },
      {
        title: "A log in front of the engine",
        body: `Before matching, every order passes a sequencer that stamps it with the next number and writes it to a log. The engine reads the log in that order.`,
        design: drawing(`
          user o 0,0.7 Orders
          service s 0.75,0.7 Sequencer
          logs l 1.61,0.7 Log: 1, 2, 3, 4, ...
          service e 2.49,0 Matching engine
          service e2 2.49,1.4 Another reader
          o > s
          s > l : gives numbers
          l > e : in that order
          l > e2 : in that order
        `),
        question: {
          prompt:
            "What does that log, together with matching that always gives the same result for the same orders, make possible?",
          options: [
            {
              text: "A standby can read it and hold the same book, and any day can be replayed exactly.",
              correct: true,
              explanation:
                "Because matching is deterministic, the log of orders is the whole truth: the book and every trade can be rebuilt from it. This is the same idea as replaying an [[eventLog|event log]].",
            },
            {
              text: "Orders that pay a higher fee can be moved ahead of the others before matching.",
              correct: false,
              explanation: "The sequence number is what makes arrival order fair and visible to all.",
            },
            {
              text: "The engine needs no memory of its own, since it can look up everything in the log.",
              correct: false,
              explanation: "The book still lives in memory for speed; the log is how it survives a crash.",
            },
          ],
        },
      },
      {
        title: "Not a database per order",
        body: `A matching step takes a few microseconds in memory. Writing each order to a database and committing it would take a millisecond or more.`,
        design: drawing(`
          user o 0,0.7 Orders
          service e 1.15,0.7 Matching: 5 µs each
          data m 2.49,0 Book in memory
          data d 2.49,1.4 Database
          o > e : 100,000 a second
          e > m : under 1 µs
          e > d : 1 ms for each commit
        `),
        question: {
          prompt: "How do exchanges stay that fast without losing orders?",
          options: [
            {
              text: "Append each order to a fast, replicated log, and keep the book only in memory.",
              correct: true,
              explanation:
                "Appending to a log is far cheaper than updating database rows, and copies on other machines protect it. Trades and balances flow to databases afterwards, outside the time-critical path.",
            },
            {
              text: "Keep the orders only in memory, since an exchange has very reliable machines.",
              correct: false,
              explanation: "Losing an order is unacceptable; the log is what makes recovery exact.",
            },
            {
              text: "Commit each order to a database that is large enough to do it in microseconds.",
              correct: false,
              explanation: "A commit per order still costs far more than the matching itself.",
            },
          ],
        },
      },
      {
        title: "Telling everyone what traded",
        body: `Thousands of trading firms want every trade and every change to the book the moment it happens.`,
        design: drawing(`
          service e 0,1 Exchange
          user a 1.6,0 Firm 1
          user b 1.6,1 Firm 2
          user c 1.6,2 Firm 3,000
          e > a : sent first?
          e > b : sent second?
          e > c : sent last?
          note 0,1.8 Trade: 100 at $20.00. Whoever knows it first can act on it first.
        `),
        question: {
          prompt: "How does an exchange publish market data fairly to all of them?",
          options: [
            {
              text: "Send one numbered stream of updates that reaches all subscribers the same way.",
              correct: true,
              explanation:
                "It is fan-out at its most demanding: the same data to many, at the same moment. Sequence numbers let a subscriber notice a missed update and ask for it again.",
            },
            {
              text: "Let each firm ask for the order book whenever it wants, as often as it likes.",
              correct: false,
              explanation:
                "Thousands of firms polling would slow the engine and give whoever polls fastest an edge.",
            },
            {
              text: "Send each firm a summary at the end of the day, to all of them at the same time.",
              correct: false,
              explanation: "Traders need each update within microseconds, not hours.",
            },
          ],
        },
      },
      {
        title: "One engine for many stocks",
        body: `Here each clients node is the order flow for some stocks, and each server is a matching engine: one core, about 0.17 ms an order. One busy stock sends 3,500 orders a second, all the others together 2,000, and both go to engine-1.`,
        design: stockEngines(false),
        task: {
          instruction: "Press play and look at the p50 and p99 latency.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 5 },
              { kind: "metric", metric: "latencyP99Ms", above: 3 },
            ],
          },
          feedback: `engine-1 is about 90% busy. A typical order still takes under a millisecond, but the slowest 1% wait about 5 ms behind the orders ahead of them. One core cannot be helped by more threads: that would lose the single order of events that makes matching fair.`,
        },
      },
      {
        title: "Give the busy stock room",
        body: `Different stocks are independent, so other stocks can move to another engine. Exchanges do this between trading days, so that each engine has headroom for its busiest moments.`,
        task: {
          instruction:
            "Select engine-1 and press Duplicate in its toolbar. Then select the connection from other-stocks to engine-1, press Delete, and connect other-stocks to the new engine.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "server", min: 2 },
              { kind: "connectionBetween", from: "other-stocks", to: "engine-1", exists: false },
              { kind: "runs" },
              { kind: "runFor", seconds: 5 },
              { kind: "metric", metric: "latencyP99Ms", below: 1.5 },
            ],
          },
          feedback: `The busy stock now has engine-1 to itself, at under 60% busy, and the other stocks use about a third of the new engine. The p99 falls from about 5 ms to under 1 ms. The busy stock's own 3,500 orders a second are still handled one after another, as fairness requires.`,
          example: stockEngines(true),
        },
      },
      {
        title: "Busier than one core",
        body: `Moving the other stocks away only helps until the busy stock alone fills its engine.`,
        question: {
          prompt: "What can an exchange do when one stock alone needs more than its single core can match?",
          options: [
            {
              text: "Make each order take less time, with no disk, network or checks inside the engine.",
              correct: true,
              explanation:
                "The book stays in memory, and the checks are done before an order reaches the engine. That is why matching engines are built so carefully for speed. Splitting one stock over several engines would need them to agree on the order of every event, which costs more time than it saves.",
            },
            {
              text: "Put a load balancer in front of several engines, which share that stock's orders.",
              correct: false,
              explanation:
                "Each engine would see only part of the orders, so a buyer on one and a seller on another would never be matched, and the order of arrival would no longer be one sequence.",
            },
            {
              text: "Accept that this stock's orders wait longer, since only the busiest one is affected.",
              correct: false,
              explanation:
                "Close to full, waits grow very quickly, as the p99 above showed at 90%. Exchanges plan for headroom instead.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-64-code-judge",
    title: "Case study: an online code judge",
    level: 9,
    summary:
      "Running strangers' programs safely and fast during a contest: sandboxes with hard limits, a queue of submissions and enough judges for the last-minute rush, fair ranking, and test data close to the judges.",
    concepts: ["code-judge", "sandboxing", "queues", "workers", "capacity-planning"],
    startingDesign: codeJudge(150, 2),
    steps: [
      {
        title: "Running strangers' code",
        body: `"Design an online judge": people solve programming problems, submit code, and get a verdict such as accepted, wrong answer or time limit exceeded. The judge compiles each submission and runs it against hidden tests. Some submissions loop forever, use all the memory, or try to read other people's solutions.`,
        question: {
          prompt: "How should the judge run a submission?",
          options: [
            {
              text: "In a sandbox without a network, with limits on time and memory, new for every run.",
              correct: true,
              explanation:
                "The limits turn an endless loop into a time limit verdict instead of a stuck machine, and the fresh copy means nothing one program writes is seen by the next. Judges run on separate machines from the website, so even an escape reaches little.",
            },
            {
              text: "Directly on the web servers, so that the contestant gets the answer without delay.",
              correct: false,
              explanation:
                "One endless loop or memory hog would slow the site for everyone, and the program could read anything the web server can.",
            },
            {
              text: "On a normal server, after a check that its source code has no dangerous calls.",
              correct: false,
              explanation:
                "There are too many ways to hide a dangerous call, and a harmless-looking loop can still run forever. Limits enforced from outside the program are the dependable part.",
            },
          ],
        },
      },
      {
        title: "A queue of submissions",
        body: `Judging takes seconds, far too long to do inside the request. The api server puts each submission in a queue and answers at once with "judging"; judge workers take submissions from the queue, and the page shows the verdict when it is ready.

During this contest 150 submissions arrive a second. Each takes about 2 seconds of one core, and each judge has 64 cores.`,
        task: {
          instruction: "Press play and select the submissions queue.",
          done: { kind: "nodeMetric", type: "queue", metric: "oldestJobAgeMs", above: 3000 },
          feedback: `Two judges finish about 57 submissions a second, so the backlog grows by about 90 every second, and contestants wait longer and longer for each verdict.`,
        },
      },
      {
        title: "Enough judges",
        body: `With a median of 2 seconds and a long tail, a submission takes about 2.2 seconds of a core on average, so one judge finishes about 29 a second.`,
        task: {
          instruction:
            "Select judge-1 and press Duplicate in its toolbar until the queue drains (it has the backlog to clear first).",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "worker", min: 6 },
              { kind: "nodeMetric", type: "queue", metric: "queueLength", below: 200 },
            ],
          },
          feedback: `Six judges keep up at about 87% busy, and a seventh clears a backlog faster. Note that nothing was lost while the judges were short: every submission waited in the queue for its turn.`,
          example: codeJudge(150, 7),
        },
      },
      {
        title: "The last ten minutes",
        body: `Submissions are not even through a contest: few arrive in the first minutes, and the rate can be several times higher in the last ten, when everyone sends their final attempts. The contest's start time and number of registered contestants are known days ahead.`,
        question: {
          prompt: "How should the judges be scaled for a contest?",
          options: [
            {
              text: "Start enough before the contest, and add more when the oldest submission waits too long.",
              correct: true,
              explanation:
                "New machines take minutes to start, which is a large part of a short contest, so the known peak is prepared for in advance. Scaling on queue wait covers what the estimate missed; the queue holds the rest in order meanwhile.",
            },
            {
              text: "Start more when the judges' processors are busy, just as one would for a website.",
              correct: false,
              explanation:
                "By the time busy judges trigger new machines, the queue is already long, and the machines arrive minutes later, near the end of the contest.",
            },
            {
              text: "Keep the usual number, and refuse new submissions for as long as the queue is long.",
              correct: false,
              explanation:
                "A contestant's final attempt is exactly what must not be lost. A queue is cheap; waiting a minute is acceptable, refusing is not.",
            },
          ],
        },
      },
      {
        title: "Fair to everyone",
        body: `The contest ranks people by problems solved, then by time taken. With a backlog, a submission sent at 11:58 may be judged at 12:01, after the contest ended.`,
        question: {
          prompt: "Which time counts for the ranking?",
          options: [
            {
              text: "The time the api server accepted it, stored before it goes into the queue.",
              correct: true,
              explanation:
                'Then a slow judge costs nobody a place, and a submission accepted before the end counts even if it is judged after. The scoreboard can freeze or show "pending" until the queue is empty.',
            },
            {
              text: "The time the verdict was ready, since only then is it known to be correct.",
              correct: false,
              explanation:
                "That would rank people partly by how long their submission waited in the queue, which they cannot control.",
            },
            {
              text: "The time on the contestant's computer, since that is when they pressed the button.",
              correct: false,
              explanation: "Clocks on people's computers are wrong or can be set to anything.",
            },
          ],
        },
      },
      {
        title: "Tests close to the judges",
        body: `Each problem has hidden tests, sometimes hundreds of megabytes of input. A judge needs them for every submission to that problem, and during a contest thousands of submissions hit the same few problems.`,
        question: {
          prompt: "Where should a judge get the tests from?",
          options: [
            {
              text: "From object storage once per problem, and then from its own local disk.",
              correct: true,
              explanation:
                "Object storage holds every problem durably and cheaply; the local copy means a contest's few problems are read from disk thousands of times instead of across the network. A version number on the tests tells judges when to fetch them again.",
            },
            {
              text: "From object storage for each submission, so that they are never out of date.",
              correct: false,
              explanation:
                "Hundreds of megabytes per submission, at 150 submissions a second, is tens of gigabytes a second of the same files.",
            },
            {
              text: "From the database, where they are kept right next to the submissions.",
              correct: false,
              explanation:
                "Large files make a database slow and expensive to back up, and every judge would still read them over the network each time.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-65-llm-serving",
    title: "Case study: serving a language model",
    level: 9,
    summary:
      "Answering chat requests with a large language model: streaming, batching many answers on one GPU, working out how many GPUs, reusing earlier work, and limits counted in tokens.",
    concepts: ["llm-serving", "batching", "streaming", "littles-law", "rate-limiting"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user u 0,0 Someone with a question
      service s 1.2,0 Backend
      service g 2.4,0 Model on a GPU
      u > s : a question
      s > g : the conversation
      note 2.4,0.8 Writes 50 tokens a second. An answer of 300 tokens takes 6 seconds.
      note 0,0.8 Looks at an empty screen.
    `),
    steps: [
      {
        title: "An answer that takes seconds",
        body: `"Design the backend of a chat assistant": people send a message, and a large language model writes the answer. The model reads the whole conversation, then writes the answer one [[token]] at a time, perhaps 50 tokens a second. An answer of 300 tokens takes 6 seconds, on a GPU that costs far more than an ordinary server.`,
        question: {
          prompt: "How can the app feel fast when a full answer takes 6 seconds?",
          options: [
            {
              text: "Send each piece of the answer as soon as it has been written.",
              correct: true,
              explanation:
                "This is streaming, over a connection that stays open. People read more slowly than the model writes, so what they notice is the time to the first token, often under a second. It also lets them stop an answer that is going wrong, which saves the rest of the work.",
            },
            {
              text: "Let many GPUs write one part of the answer each, all at once.",
              correct: false,
              explanation:
                "Each token depends on the ones before it, so the parts cannot be written at the same time.",
            },
            {
              text: "Keep the answers to all questions in a cache, and reuse them.",
              correct: false,
              explanation:
                "Most conversations are different from any before, so a whole answer can rarely be reused. Parts of the work can, as a later step shows.",
            },
          ],
        },
      },
      {
        title: "Many answers on one GPU",
        body: `Writing one answer uses only a small part of a GPU, so it writes many at once, adding one token to each in turn. The simplest way is fixed batches: take some requests, write all their answers, take the next ones.

The diagram has 12 requests waiting. Watch the gaps, then turn on [[continuousBatching|continuous batching]].`,
        widget: "batching",
        question: {
          prompt: "With 4 answers at once, why do fixed batches leave about half of the GPU's places unused?",
          options: [
            {
              text: "Short answers leave their places empty until the longest one is done.",
              correct: true,
              explanation:
                "Nobody knows beforehand how long an answer will be. Handing each free place to the next request finishes all twelve in 13 seconds instead of 24, on the same GPU.",
            },
            {
              text: "The GPU is too slow for 4 answers, so it works on only two at a time.",
              correct: false,
              explanation:
                "It writes at the same speed in both cases; with fixed batches it has less to write.",
            },
            {
              text: "There are not enough requests waiting to fill all four of the places.",
              correct: false,
              explanation: "Requests are waiting the whole time; they are just not let in.",
            },
          ],
        },
      },
      {
        title: "How many GPUs?",
        body: `Suppose 40 messages arrive a second at the busiest time, an answer takes 5 seconds on average, and one GPU writes 32 answers at once.`,
        design: drawing(`
          user u 0,0.7 40 messages a second
          gateway b 1.2,0.7 Load balancer
          service g1 2.4,0 GPU 1: 32 answers
          service g2 2.4,0.7 GPU 2: 32 answers
          service g3 2.4,1.4 How many more?
          u > b
          b > g1 : 5 seconds each
          b > g2 : 5 seconds each
          b > g3
        `),
        question: {
          prompt: "How many GPUs does the service need?",
          options: [
            {
              text: "At least 7, and 8 or 9 in practice.",
              correct: true,
              explanation:
                "By [[littlesLaw|Little's law]], 40 a second times 5 seconds is 200 answers open at once, and 200 / 32 is 6.25. Seven would be about 90% full, so short bursts would wait; eight or nine leave room for them and for a machine that fails.",
            },
            {
              text: "2, since one GPU writes 32 answers and 40 arrive a second.",
              correct: false,
              explanation:
                "That counts one second only. Each answer stays for five, so the arrivals of five seconds are open at once.",
            },
            {
              text: "40, one for each message a second.",
              correct: false,
              explanation: "That ignores batching, and would leave almost every place empty.",
            },
          ],
        },
      },
      {
        title: "The same conversation again",
        body: `The model must read everything said so far before it writes. What it works out while reading can be kept in the GPU's memory, so the next message in a conversation only needs its new part read. That memory holds a limited number of conversations.`,
        design: drawing(`
          user u 0,1 Ana's 9th message
          gateway b 0.75,1 Load balancer
          service g1 1.6,0 GPU server 1
          service g2 1.6,1 GPU server 2
          service g3 1.6,2 GPU server 3
          u > b
          b > g1 : ?
          b > g2 : ?
          b > g3 : ?
          note 2.35,0.8 Answered the 8th. It still has the whole conversation in its memory.
        `),
        question: {
          prompt:
            "Several GPU servers sit behind a load balancer. How should it pick one for the next message of a conversation?",
          options: [
            {
              text: "Prefer the server that gave the last answer, unless it is far busier than others.",
              correct: true,
              explanation:
                "That server probably still holds the earlier work, so the answer starts sooner and costs less. It must stay a preference: if the server is full or gone, any other can read the conversation again from the database and carry on.",
            },
            {
              text: "Take the next server in turn, so that all of them get the same number of messages.",
              correct: false,
              explanation:
                "With eight servers, the next message would usually land on one that has to read the whole conversation again.",
            },
            {
              text: "Always take the server that gave the last answer, and fail if it is down.",
              correct: false,
              explanation:
                "What it holds is only a shortcut. The conversation itself is in the database, so there is no reason to fail.",
            },
          ],
        },
      },
      {
        title: "Fair limits",
        body: `GPUs cannot be added in seconds, so demand above the plan has to be turned down fairly. One person asks for the capital of France; another pastes a whole book and asks for a summary.`,
        design: drawing(`
          user a 0,0 "Capital of France?"
          user b 0,1.4 A book: "Summarize"
          service l 1.39,0.7 Limit for each user
          service g 2.49,0.7 GPUs
          a > l : 10 tokens
          b > l : 150,000 tokens
          l > g
        `),
        question: {
          prompt: "What should each user's limit count?",
          options: [
            {
              text: 'Tokens read and written per minute, with a clear "try again later" beyond it.',
              correct: true,
              explanation:
                "The work grows with the tokens, so that is what [[rateLimiting|rate limiting]] has to count. When the service is full, refusing at once is kinder than a minute of silence, and paying or interactive users can go ahead of background jobs.",
            },
            {
              text: "Requests per minute, the same number for every user, whatever they ask for.",
              correct: false,
              explanation:
                "The book and the short question would count the same, though one is thousands of times more work.",
            },
            {
              text: "Nothing: every request is accepted, and waits in a queue until its turn comes.",
              correct: false,
              explanation:
                "In overload the queue only grows, until people give up before their answers start, and the GPUs write for nobody.",
            },
          ],
        },
      },
      {
        title: "Two GPUs are not enough",
        body: `Here 16 messages arrive a second and an answer takes about 5 seconds, so about 80 are being written at any moment. Each GPU has 32 places, shown as a server with 32 cores. Two GPUs have 64; the third is not in use yet.`,
        design: chatAnswers(2),
        task: {
          instruction:
            "Press play and watch the queues of gpu-1 and gpu-2. At 5× speed it takes a few seconds.",
          done: { kind: "nodeMetric", type: "server", metric: "queueLength", above: 10 },
          feedback: `Nothing fails, and that is the trap: the error rate says 0% while the queues grow by a few messages every second, and every new message waits longer than the one before. People looking at an empty screen feel this long before an alert on errors does. The wait for the first token is the number to watch.`,
        },
      },
      {
        title: "One more",
        body: `Three GPUs have 96 places for about 80 answers.`,
        task: {
          instruction: "Connect lb to gpu-3, then let it run for half a minute.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connectionBetween", from: "lb", to: "gpu-3", exists: true },
              { kind: "runFor", seconds: 30 },
              { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.6 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The GPUs are mostly 80 to 95% busy and messages hardly ever wait: the answers take as long as the model needs to write them, and no longer. It is not much room, though. If one of the three fails, you are back at the step before, so a real service would plan for one more than the arithmetic asks for.`,
          example: chatAnswers(3),
        },
      },
    ],
  },
  {
    id: "lesson-66-live-comments",
    title: "Case study: live comments",
    level: 9,
    summary:
      "Showing a stream's comments to a million viewers within a second: open connections, fan-out through connection servers, batching and sampling, catching up after a gap, and what gives way in a rush.",
    concepts: ["live-comments", "fan-out", "server-push", "batching", "graceful-degradation"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user w 0,0 A few people writing
      service s 1.23,0 Live comments
      user v 2.49,0 A million watching
      w > s : 500 a second
      s > v : within 2 seconds
    `),
    steps: [
      {
        title: "A room with a million people",
        body: `"Design live comments": while a stream plays, anyone watching can write a comment, and everyone else sees it within a second or two. A big stream has a million viewers and 500 new comments a second. Comments are few; showing them to everybody is the hard part.`,
        question: {
          prompt: "How should new comments reach the viewers' screens?",
          options: [
            {
              text: "The server pushes them over a connection that each viewer keeps open.",
              correct: true,
              explanation:
                "Viewers almost only receive, so server-sent events, a one-way stream over HTTP, are enough; a WebSocket works too. Writing a comment is an ordinary request to the API.",
            },
            {
              text: "Each viewer's app asks the server for new comments once every second.",
              correct: false,
              explanation:
                "That is a million requests a second, most of which would return the same comments. It is a fine fallback for small streams or when a connection cannot stay open.",
            },
            {
              text: "The page is loaded again whenever there is something new to show.",
              correct: false,
              explanation: "The app has no way of knowing when that is, and it would interrupt the video.",
            },
          ],
        },
      },
      {
        title: "From one comment to a million screens",
        body: `A new comment goes to the API, which saves it and publishes it on the stream's channel. Connection servers, each holding many viewers' open connections, subscribe to the channels of the streams their viewers watch, and push each comment on ([[fanout|fan-out]] in two steps).

The diagram counts what that takes. Try both options, one at a time and together.`,
        widget: "liveComments",
        question: {
          prompt: "A million viewers, 500 comments a second. What does each option save?",
          options: [
            {
              text: "Pushing once a second cuts only the messages; showing fewer comments also cuts the data.",
              correct: true,
              explanation:
                "Batching cuts the pushes from 500 million a second to 1 million, but the same 800 Gbit/s still has to go out, which takes 40 servers. Showing ten comments a second cuts the data to 16 Gbit/s. With both, the servers have little to do but hold the connections.",
            },
            {
              text: "Both save the same thing, so either of them is enough, and the second adds nothing.",
              correct: false,
              explanation:
                "Try them one at a time: batching leaves the data sent unchanged, while showing fewer comments cuts it fifty times.",
            },
            {
              text: "Neither saves much, since the number of servers depends only on the number of viewers.",
              correct: false,
              explanation:
                "With both off, the pushes take 500 servers. With both on, ten are enough for the same viewers.",
            },
          ],
        },
      },
      {
        title: "Which server knows which stream?",
        body: `A hundred thousand streams are live, most of them tiny, and there are dozens of connection servers. If every server received every stream's comments, each would spend its time throwing most of them away.`,
        design: drawing(`
          service c 0,1 A comment, stream 7
          service s1 1.4,0 Connection server 1
          service s2 1.4,1 Connection server 2
          service s3 1.4,2 Connection server 3
          c > s1 : ?
          c > s2 : ?
          c > s3 : ?
          note 2.2,-0.2 Viewers of streams 3 and 12.
          note 2.2,0.8 Viewers of streams 7 and 12.
          note 2.2,1.8 Viewers of stream 5.
        `),
        question: {
          prompt: "How should a comment find the right connection servers?",
          options: [
            {
              text: "Each server subscribes only to the streams that its own viewers are watching.",
              correct: true,
              explanation:
                "The load balancer also tends to send the viewers of one stream to the same servers. A small stream's viewers then share one or two servers, and its comments go nowhere else. A huge stream still spreads over many servers, which is what it needs.",
            },
            {
              text: "Every server gets every comment, and drops those that none of its viewers need.",
              correct: false,
              explanation:
                "That is simple and fine with a few servers, but each server added then receives everything too, so the waste grows with the system.",
            },
            {
              text: "Each stream is put on exactly one server, which then has all of its viewers.",
              correct: false,
              explanation: "That works for small streams, but a million viewers do not fit on one server.",
            },
          ],
        },
      },
      {
        title: "Joining late, and coming back",
        body: `Someone opens the stream halfway through, or loses their connection in a tunnel for ten seconds. Comments pushed in the meantime never reached them.`,
        design: drawing(`
          service s 0,0 Connection server
          app p 1.6,0 Phone, in a tunnel
          data d 1.6,1.4 Saved comments
          s > p : comments 101 to 105
          s > d : every comment
          note 2.4,-0.2 Has seen comments up to 100, and is back after ten seconds.
        `),
        question: {
          prompt: "How do they get what they missed?",
          options: [
            {
              text: "The app opens the push first, then fetches the latest comments and drops repeats.",
              correct: true,
              explanation:
                "Opening the push first leaves no moment in between where a comment is in neither. The messages pushed to a viewer are also numbered, so the app notices when one is missing and fetches it. The numbers count what was sent to that viewer, not every comment written, so comments left out on purpose do not look like gaps.",
            },
            {
              text: "The connection server keeps what each viewer missed, and sends it when they return.",
              correct: false,
              explanation: "Most never return, and the server would have to hold a list for each of them.",
            },
            {
              text: "They do not get it: with live comments, only those that arrive from now on matter.",
              correct: false,
              explanation:
                "An empty list for someone who just joined looks broken, and the recent comments are one cheap read, the same for everyone and easy to cache.",
            },
          ],
        },
      },
      {
        title: "When something happens on stage",
        body: `A goal is scored, and for ten seconds 20,000 people a second press send, while the video itself must keep playing.`,
        design: drawing(`
          user u 0,0.7 Goal!
          service c 1.32,0.7 Comment service
          data d 2.49,0 Saved comments
          user v 2.49,1.4 A million screens
          u > c : 20,000 a second
          c > d
          c > v : 20,000 lines a second?
        `),
        question: {
          prompt: "What should give way first?",
          options: [
            {
              text: "The comments: save them all, but show each viewer only a sample of them.",
              correct: true,
              explanation:
                "Nobody can read 20,000 comments a second, so a sample looks the same to a viewer. This is [[gracefulDegradation|graceful degradation]]: the extra gets simpler so the main thing keeps working. The writer's own app should always show their comment. A limit on how often one person can post helps too.",
            },
            {
              text: "Nothing: every comment has to reach every viewer, whatever that costs.",
              correct: false,
              explanation:
                "At a million viewers that is 20 billion comments a second to deliver, for something no one could read.",
            },
            {
              text: "New viewers: refuse them for a while, so that the others are not disturbed.",
              correct: false,
              explanation:
                "They came for the stream. Turning them away protects the least important part of the page.",
            },
          ],
        },
      },
      {
        title: "Kickoff",
        body: `A match starts and viewers pour in: comments and page loads jump from 600 to 2,400 requests a second. The comment servers run in a server group that adds servers when they are busy, but a new server takes a minute to start.`,
        design: commentServers(600, 2),
        task: {
          instruction:
            "Press play, then drag the traffic slider to 2,400 requests a second, as at kickoff. Watch the group.",
          done: {
            kind: "all",
            conditions: [
              { kind: "nodeMetric", type: "server_group", metric: "serversStarting", above: 0 },
              { kind: "metric", metric: "errorRate", above: 0.3 },
            ],
          },
          feedback: `For over a minute, most requests fail: two servers finish about 680 a second, and the servers the group starts need a minute before they help. It takes more than two minutes to catch up, which is most of the excitement of a kickoff.`,
          example: commentServers(2400, 2),
        },
      },
      {
        title: "Start before kickoff",
        body: `Kickoff is in the schedule. The group can be told to run more servers before it, by raising its fewest servers: scheduled scaling. This is the quiet time before the match again.`,
        design: commentServers(600, 2),
        task: {
          instruction:
            'Select comments and set "Fewest servers" to 10, as a schedule would just before kickoff. Press play, and once the servers have started, drag the traffic slider to 2,400.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server_group", field: "minServers", atLeast: 9 },
              { kind: "metric", metric: "throughput", above: 2000 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Ten servers are running when the rush arrives, so nothing fails, and the group adds a couple more on top. After the match, the schedule lowers the fewest again and the group stops what it no longer needs. Autoscaling handles the surprises; a schedule handles what is known.`,
          example: commentServers(2400, 10),
        },
      },
    ],
  },
  {
    id: "lesson-67-online-auction",
    title: "Case study: an online auction",
    level: 9,
    summary:
      "Taking bids that arrive at the same moment, bidding automatically up to a maximum, one item that everyone wants, showing a price to thousands of watchers, and closing fairly.",
    concepts: ["auctions", "lost-updates", "ordering", "hot-keys", "event-log"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user a 0,0 Ana bids $60
      user b 0,1.4 Ben bids $65
      service s1 1,0 Server 1
      service s2 1,1.4 Server 2
      data d 2.4,0.7 Highest bid: $50
      a > s1
      b > s2
      s1 > d : reads $50, writes $60
      s2 > d : reads $50, writes $65
    `),
    steps: [
      {
        title: "Two bids at the same moment",
        body: `"Design an online auction": sellers list items, people bid until a set time, and the highest bid wins. Two people bid $60 and $65 on an item that stands at $50, a few milliseconds apart, through two different servers. Each server reads the price, sees $50, and writes its own bid as the new highest.`,
        question: {
          prompt: "What can go wrong, and what prevents it?",
          options: [
            {
              text: "The $60 is written last and replaces the $65. Update only if the new bid is higher.",
              correct: true,
              explanation:
                'This is a [[lostUpdate|lost update]]. A conditional update, "set the price to 60 where the price is below 60", makes the database compare and write as one action, so the late $60 changes nothing and its bidder is told they were outbid.',
            },
            {
              text: "Nothing goes wrong: the database has kept both bids, and the higher one will win.",
              correct: false,
              explanation:
                "It keeps both if each bid is a row of its own, but the shown price was overwritten, and the next bidders act on the wrong one.",
            },
            {
              text: "The servers' clocks differ. Compare the times of the two bids, not their amounts.",
              correct: false,
              explanation:
                "The amounts decide here. Clocks on different machines disagree by milliseconds, which is the very difference in question.",
            },
          ],
        },
      },
      {
        title: "Bidding up to a maximum",
        body: `Few people want to sit and watch. With automatic bidding, each person enters the most they would pay, and the site bids for them, one step above the next highest.

Place some bids in the diagram. Try the same maximum from two people, in both orders.`,
        widget: "auction",
        question: {
          prompt: "Why must one item's bids be handled strictly one after another?",
          options: [
            {
              text: "The result depends on the order, as each bid is judged against the leader's maximum.",
              correct: true,
              explanation:
                "When two maximums are equal, the first one leads. Reading the leader and their maximum, comparing, and writing the new price is one decision. A lock on the item's row, or one worker that takes all bids of an item in order, keeps two of them from being made at once.",
            },
            {
              text: "The site can then charge the highest price that any of the bidders would have paid.",
              correct: false,
              explanation:
                "The price follows the second highest maximum, not the highest. A fixed order is about every bid being judged against the price that really stood when it came in.",
            },
            {
              text: "A database can handle only one bid at a time, whichever item the bid is meant for.",
              correct: false,
              explanation:
                "It handles thousands at once for different items. Only bids on the same item have to wait for each other.",
            },
          ],
        },
      },
      {
        title: "One item everyone wants",
        body: `Millions of auctions run at a time, and most get a bid now and then. One, a signed guitar, gets 3,000 bids a second in its last minute, while a row in the database can be locked and changed perhaps a few hundred times a second.`,
        design: drawing(`
          user o 0,0 Other auctions
          user g 0,1.4 A signed guitar
          service s 1.13,0.7 Servers
          data d 2.41,0.7 A row for each item
          o > s : a bid now and then
          g > s : 3,000 bids a second
          s > d : one lock for each row
          note 2.41,1.5 The guitar's row can change perhaps 300 times a second.
        `),
        question: {
          prompt: "How does the site keep up with the guitar?",
          options: [
            {
              text: "Put bids in a log split by item, and let one worker decide each part's in memory.",
              correct: true,
              explanation:
                "All bids of one item land in the same part, in order, and need no locks; in memory one worker decides far more than 3,000 a second. The log keeps every bid, so a replacement worker can read it again after a crash. This is how a stock exchange does it too.",
            },
            {
              text: "Add several read replicas, so that the bids are spread over more than one database.",
              correct: false,
              explanation:
                "Replicas answer reads. Every bid is a write to the same row, which all still meet in one place.",
            },
            {
              text: "Split the guitar's bids over several shards, by the bidder that each came from.",
              correct: false,
              explanation:
                "Then each shard knows only some of the bids, and finding the leader means asking all of them for every bid.",
            },
          ],
        },
      },
      {
        title: "The price everyone sees",
        body: `Fifty thousand people have the guitar's page open. The price changes many times a second.`,
        design: drawing(`
          data p 0,0 The guitar's price
          service s 1.16,0 Servers
          user v 2.49,0 50,000 open pages
          p > s : many times a second
          s > v : what, and how often?
        `),
        question: {
          prompt: "What should their pages show, and how exact must it be?",
          options: [
            {
              text: "A price pushed about once a second; the real check comes with the bid.",
              correct: true,
              explanation:
                "Nobody can read changes faster than that, and pushing only the latest price keeps the messages few. A bid based on an old price is compared with the real one and gets a clear answer: accepted, or outbid.",
            },
            {
              text: "The exact price at every moment, so that nobody ever bids too little.",
              correct: false,
              explanation:
                "By the time any price reaches a screen, it may have changed. Only the place that decides the bids knows the current one.",
            },
            {
              text: "No price at all in the last minute, so that nobody can be misled by it.",
              correct: false,
              explanation:
                "That would be simple, but watching the price is what brings people to an auction.",
            },
          ],
        },
      },
      {
        title: "Closing time",
        body: `The auction ends at 20:00:00. Millions of auctions end each day, at times known in advance, and many bids arrive in the last second.`,
        design: drawing(`
          user a 0,0 Bid at 19:59:59.990
          user b 0,1.4 Bid at 20:00:00.010
          logs l 1.33,0.7 Log of this item
          service w 2.49,0.7 Decides the bids
          a > l : arrives late
          b > l : arrives late
          l > w : one after another
          note 1.33,1.5 The auction ends at 20:00:00.
        `),
        question: {
          prompt: "How should an auction be closed?",
          options: [
            {
              text: "The worker that decides the item's bids also closes it, with an entry in the same log.",
              correct: true,
              explanation:
                "A bid that comes after that entry is late. One place then decides both what counts as in time and who won, so they cannot disagree. Extending the end after a late bid gives others the chance to answer, which takes away the reason to bid in the very last second. Payment follows as a job that can be retried, with an [[idempotency|idempotency key]].",
            },
            {
              text: "Each of the servers stops accepting bids when its own clock says that it is 20:00:00.",
              correct: false,
              explanation:
                "Their clocks differ a little, so one server would accept a bid that another refuses.",
            },
            {
              text: "A job looks at all auctions once a minute, and closes those that are past their time.",
              correct: false,
              explanation:
                "Bids could still be accepted for up to a minute after the end. Such a job is a useful safety net for auctions that were missed, not the rule.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-68-distributed-cache",
    title: "Case study: a distributed cache",
    level: 9,
    summary:
      "A cache too large for one machine: sizing it, finding a key's machine, a key that everybody wants, losing a machine without losing the database, and how long an old value may live.",
    concepts: ["distributed-cache", "consistent-hashing", "hot-keys", "replication", "ttl"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service a 0,0 App servers
      data c 1.4,0 Cache: 2 TB
      a > c : 500,000 a second
      data m 1.4,1.2 One machine
      note 2.2,1 128 GB of memory for data, 100,000 lookups a second.
    `),
    steps: [
      {
        title: "More than one machine can hold",
        body: `"Design a distributed cache": many app servers share a fast store in memory, with commands to get, set and delete a value by its key. It must hold 2 TB and answer 500,000 lookups a second, each in about a millisecond. One machine here has 128 GB of memory for data and answers 100,000 lookups a second.`,
        question: {
          prompt: "How many machines does it take, and what decides it?",
          options: [
            {
              text: "At least 16, decided by the memory they need.",
              correct: true,
              explanation:
                "2 TB / 128 GB is 16, while the lookups alone would need only 5. Plan for some more than that, so the cache still fits when a machine is lost. Asking which limit comes first is the point of the estimate.",
            },
            {
              text: "5, decided by the lookups they have to answer.",
              correct: false,
              explanation:
                "Five machines could answer that many lookups, but they hold 640 GB, a third of the data.",
            },
            {
              text: "1, with a disk for whatever does not fit.",
              correct: false,
              explanation:
                "Reading from disk takes far longer than a lookup in memory, and one machine could answer only a fifth of the lookups.",
            },
          ],
        },
      },
      {
        title: "Finding the right machine",
        body: `Each key lives on one machine. The app servers need to know which, without asking around on every lookup, and machines come and go.`,
        design: drawing(`
          service a 0,1 App server
          data m1 1.4,0 Cache machine 1
          data m2 1.4,1 Cache machine 2
          data m3 1.4,2 Cache machine 16
          a > m1 : product:8812?
          a > m2 : product:8812?
          a > m3 : product:8812?
          note 2.2,0.7 It is on one of the 16, and there is a millisecond for the whole lookup.
        `),
        question: {
          prompt: "How should an app server find the machine for a key?",
          options: [
            {
              text: "Work it out from the key, with consistent hashing over a shared list of machines.",
              correct: true,
              explanation:
                "Finding the machine takes no extra trip. With [[consistentHashing|consistent hashing]], adding or losing one machine of sixteen moves about a sixteenth of the keys; the rest stay where they are.",
            },
            {
              text: "Hash the key, divide by the number of machines, and take the remainder as its number.",
              correct: false,
              explanation:
                "That finds it too, but when the number changes, nearly every key moves at once. The cache is as good as empty, and the database gets all the lookups.",
            },
            {
              text: "Ask a central directory for every lookup, which knows where each key is stored.",
              correct: false,
              explanation:
                "That adds a trip to every lookup, and the directory itself would have to answer 500,000 questions a second.",
            },
          ],
        },
      },
      {
        title: "When everybody wants one key",
        body: `A single product goes viral, and a fifth of all lookups ask for its key. Hashing spreads the keys over the machines, but this is one key.

Try adding cache nodes in the diagram first, then the other two controls.`,
        widget: "hotKey",
        question: {
          prompt: "Why do more cache nodes not help the overloaded one?",
          options: [
            {
              text: "The hot key still lives on one node, and all of its lookups go there.",
              correct: true,
              explanation:
                "More nodes only take away the other keys. A [[hotKey|hot key]] needs more places that can answer it: copies on several nodes, or, simplest, on every app server for a second, which turns 100,000 lookups into 50.",
            },
            {
              text: "The new nodes are empty at first, so they cannot answer anything yet.",
              correct: false,
              explanation: "They are, but they fill up in a while. This overload stays.",
            },
            {
              text: "The app servers do not know about the new nodes, and never ask them.",
              correct: false,
              explanation:
                "They do, from the shared list. Look at the nodes without the hot key: their load does go down.",
            },
          ],
        },
      },
      {
        title: "A machine dies",
        body: `One of the machines stops. Its keys, a sixteenth or so of the cache, are gone. Every lookup for them now misses and goes to the database.`,
        design: drawing(`
          service a 0,1 App servers
          data m1 1.4,0 15 machines: fine
          data m2 1.4,1 Machine 16: stopped
          data d 1.4,2 Database
          a > m1 : most lookups
          a > m2 : 31,000 a second
          a > d : and now?
          note 2.2,1.8 Usually answers only a few thousand lookups a second.
        `),
        question: {
          prompt: "What protects the database in that moment?",
          options: [
            {
              text: "A second copy that takes over, and only one fetch at a time for each missing item.",
              correct: true,
              explanation:
                "The copy keeps most of the hits. Without one, the misses come as a [[cacheStampede|stampede]], and fetching each item once at a time ([[requestCoalescing|request coalescing]]) keeps a popular one from reaching the database a thousand times. Copies cost memory, so some systems accept the misses instead and size the database for them.",
            },
            {
              text: "Nothing has to: what is lost from a cache can always be read from the database again.",
              correct: false,
              explanation:
                "It can, from the database, which is sized for a few misses and now gets a sixteenth of all lookups at once: over 30,000 a second.",
            },
            {
              text: "A copy of the cache on disk, from which the machine starts once it is back again.",
              correct: false,
              explanation:
                "Until it is back, every lookup for its keys still misses. A disk copy helps a machine start full again, not while it is gone.",
            },
          ],
        },
      },
      {
        title: "Old values",
        body: `Someone changes a product's price. The database has the new one; the cache, and perhaps some app servers, still have the old one.`,
        design: drawing(`
          user e 0,0.7 New price: $45
          service a 1,0.7 App server
          data d 2.4,0 Database: $45
          data c 2.4,1.4 Cache: $50
          e > a
          a > d : saves it
          a > c : ?
          note 0,1.5 Some app servers also keep $50 in their own memory.
        `),
        question: {
          prompt: "What should the cache promise about old values?",
          options: [
            {
              text: "They are usually gone at once, and after a short time at the latest.",
              correct: true,
              explanation:
                "A write to the database also deletes the key from the cache. Deleting is safer than updating, since two writers could otherwise leave the older value in place. Deletes can get lost and local copies do not hear of them, so a time to live ([[ttl|TTL]]) puts an upper limit on how long any value stays wrong.",
            },
            {
              text: "There are none: the cache always has the same value as the database.",
              correct: false,
              explanation:
                "That would need the cache and the database to change together on every write, which costs the speed the cache is there for. Where a stale value does real harm, such as a balance being charged, read the database.",
            },
            {
              text: "Nothing: whoever needs the right price has to wait until it appears.",
              correct: false,
              explanation:
                "Without any limit, a wrong price could stay for days. An upper limit is cheap and makes the behavior something others can plan with.",
            },
          ],
        },
      },
      {
        title: "Lose the cache",
        body: `How much does the database depend on the cache? Here the cache answers about nine lookups in ten, and a 2-core database handles the rest with ease. To see the worst case, take away all of the cache rather than a sixteenth.`,
        design: lostCache(true, 2),
        task: {
          instruction:
            "Press play and look at how busy the database is. Then select the cache and delete it, and watch the database again.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connectionBetween", from: "api-1", to: "cache", exists: false },
              { kind: "connectionBetween", from: "api-2", to: "cache", exists: false },
              { kind: "connectionBetween", from: "api-3", to: "cache", exists: false },
              { kind: "metric", metric: "errorRate", above: 0.15 },
            ],
          },
          feedback: `About a quarter of the requests fail, and the rest take more than ten times as long. The cache was there to make reads fast, but without anyone deciding it, the design came to rely on it: the database was sized for the misses. Many teams find this out during their first cache outage.`,
          example: lostCache(false, 2),
        },
      },
      {
        title: "The price of not needing it",
        body: `There are two ways out: make losing the cache unlikely, with a copy of each key on a second machine, or make it harmless, with a database that can take every lookup.`,
        task: {
          instruction:
            "Leave the cache out, and give the database enough cores to serve all requests without errors.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connectionBetween", from: "api-1", to: "cache", exists: false },
              { kind: "connectionBetween", from: "api-2", to: "cache", exists: false },
              { kind: "connectionBetween", from: "api-3", to: "cache", exists: false },
              { kind: "setting", type: "database", field: "cores", atLeast: 3 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `Three cores are just enough; four leave some room. At this size that is cheap insurance: $120 a month for cores that are idle while the cache works. At 500,000 lookups a second it would take a database more than a hundred times larger, which is why large systems keep copies of the cache instead, and test what happens when a part of it is gone.`,
          example: lostCache(false, 4),
        },
      },
    ],
  },
  {
    id: "lesson-69-code-deployment",
    title: "Case study: deploying code",
    level: 9,
    summary:
      "Getting a change onto thousands of servers: one package built once, copying it quickly, trying it on a few servers first, going back automatically, and servers that correct themselves.",
    concepts: ["deployment", "canary-release", "rollback", "desired-state", "idempotency"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user e 0,0.8 A merged change
      service b 1,0.8 Build and test: 10 min
      service t 2.4,0 Test environment
      service p1 2.4,0.8 Data center 1
      service p2 2.4,1.6 Data center 2
      e > b
      b > t : ?
      b > p1 : ?
      b > p2 : ?
    `),
    steps: [
      {
        title: "Build once",
        body: `"Design a system that deploys code": engineers merge changes all day, and each should reach thousands of servers safely. A change is first built and tested, which takes 10 minutes; then the result has to run in a test environment and in several data centers.`,
        question: {
          prompt: "What should be sent to the servers?",
          options: [
            {
              text: "The one package that was built and tested, under a version that never changes.",
              correct: true,
              explanation:
                "Every server then runs exactly what was tested, and going back means running an earlier package that is still there. Builds are jobs in a [[queue]], done by workers, so a busy morning makes them wait rather than fail.",
            },
            {
              text: "The source code, so that every server builds a version that fits it exactly.",
              correct: false,
              explanation:
                "Thousands of servers would each spend 10 minutes on it, and a newer library on one of them could make its build differ from the tested one.",
            },
            {
              text: "A new build for each data center, made from the same version of the code.",
              correct: false,
              explanation:
                "Then what runs in one place is not quite what was tested in another, and a bug may show in only some of them.",
            },
          ],
        },
      },
      {
        title: "One file, thousands of servers",
        body: `The package is 500 MB, and 5,000 servers need it: 2,500 GB in all. The storage it lies in can send 10 GB a second.`,
        design: drawing(`
          files f 0,1 Package: 500 MB
          service a 1.4,0 Server 1
          service b 1.4,1 Server 2
          service c 1.4,2 Server 5,000
          f > a : 500 MB
          f > b : 500 MB
          f > c : 500 MB
          note 0,1.8 Can send 10 GB a second in all. 2,500 GB would take over 4 minutes.
        `),
        question: {
          prompt: "How do all servers get it within a minute or two?",
          options: [
            {
              text: "Servers pass pieces of it on to each other, so every copy helps make the next.",
              correct: true,
              explanation:
                "From the storage alone it takes over four minutes, and a second deployment at the same time doubles that. When servers share pieces, the sending capacity grows with the number of servers. A cache in each data center is a simpler step in the same direction.",
            },
            {
              text: "All of the servers download it from the storage directly, at the same moment.",
              correct: false,
              explanation: "2,500 GB at 10 GB a second is 250 seconds, with nothing left for anyone else.",
            },
            {
              text: "The servers download it one after the other, so that the storage is never busy.",
              correct: false,
              explanation:
                "It would be just as many bytes through the same storage, and most servers would wait longer.",
            },
          ],
        },
      },
      {
        title: "Not everywhere at once",
        body: `Tests do not find every bug. The last test of a new version is real traffic, so the question is how much of it to risk.

The diagram puts a version with a bug on 20 servers. Compare the three ways for a bad bug and for a rare one.`,
        widget: "rollout",
        question: {
          prompt: "What does trying one server first cost, and what does it buy?",
          options: [
            {
              text: "It costs time. In return, about twenty times fewer requests fail with a bad bug.",
              correct: true,
              explanation:
                "The rollout takes ten minutes instead of one. This is a canary release. The new version is compared with the old one under the same traffic. With few requests on it, a bug that fails 1% of them takes a few minutes to tell from chance, so the watch must be long enough.",
            },
            {
              text: "It costs nothing: trying one server first is better in every line of the table.",
              correct: false,
              explanation: "Compare the last line of the table, and how long it takes to notice the 1% bug.",
            },
            {
              text: "It costs money, since an additional server is needed to try the new version on.",
              correct: false,
              explanation: "The first server is one of the twenty; nothing is added.",
            },
          ],
        },
      },
      {
        title: "Going back",
        body: `The new version fails more requests than the old one. The deployment system can see it in the metrics.`,
        design: drawing(`
          service d 0,0.7 Deployment system
          service n 1.32,0 100 servers: new
          service o 1.32,1.4 4,900 servers: old
          data m 2.49,0.7 Metrics
          d > n
          d > o
          n > m : 4% of requests fail
          o > m : 0.1% fail
        `),
        question: {
          prompt: "What should happen next?",
          options: [
            {
              text: "The system puts the previous version back by itself, then tells the team.",
              correct: true,
              explanation:
                "Going back to a version that worked is nearly always safe, and needs nobody awake. It works only if the old version can still run, so database changes are made in steps that both versions can live with.",
            },
            {
              text: "The system tells the team, and waits until someone has found the cause.",
              correct: false,
              explanation:
                "Every minute of waiting fails more requests, and at night it can take many. Looking for the cause can wait until the old version is back.",
            },
            {
              text: "The system carries on, since the next version will repair the problem.",
              correct: false,
              explanation:
                "That puts the bug on every server, and the fix still has to be found, built and rolled out.",
            },
          ],
        },
      },
      {
        title: "What should be running where?",
        body: `A deployment touches thousands of machines. Some are restarting, some lose the network halfway, and the deployment system itself can crash in the middle.`,
        design: drawing(`
          service d 0,1 Deployment system
          service a 1.4,0 Server 1: version 8
          service b 1.4,1 Server 2: restarting
          service c 1.4,2 Server 3: version 7
          d > a : install version 8
          d > b : install version 8
          d > c : install version 8
          note 2.2,1.8 Lost the network halfway through.
          note 0,1.8 Crashed as well, and starts again now.
        `),
        question: {
          prompt: "How does it make sure every server ends up right?",
          options: [
            {
              text: "An agent on each server compares what runs with what should run, and corrects it.",
              correct: true,
              explanation:
                "It no longer matters which messages got lost or who crashed: a server that comes back an hour later sees the difference and catches up. Doing it twice changes nothing ([[idempotency]]). Systems that run containers work this way.",
            },
            {
              text: "It sends every server a command to install the version, and records that as done.",
              correct: false,
              explanation:
                "A server that was restarting never got it, and nothing would notice. It would go on running the old version.",
            },
            {
              text: "It starts the whole deployment over whenever one of the servers has failed.",
              correct: false,
              explanation: "With thousands of machines something always fails, so it might never finish.",
            },
          ],
        },
      },
      {
        title: "Restart one server",
        body: `Deploying a new version restarts each server, and a server is down while it restarts. Here three servers share 2,000 requests a second, and the load balancer checks them every second.`,
        design: rollingDeploy(),
        task: {
          instruction: "Press play. Select web-1 and press Crash it, as its restart would take it down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "web-1" },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `About a second of errors, until the load balancer's checks take web-1 out; then nothing fails, and the other two servers are about 60% busy. Restarting one server at a time, a rolling deploy, works because the others have room for its share.`,
        },
      },
      {
        title: "Two at a time",
        body: `Restarting two servers at once would finish the deploy sooner.`,
        task: {
          instruction: "With web-1 still down, crash web-2 as well.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "web-1" },
              { kind: "outage", node: "web-2" },
              { kind: "metric", metric: "errorRate", above: 0.05 },
            ],
          },
          feedback: `Now web-3 is 100% busy and about one request in six fails. A deploy may only take out what the rest can cover, so large fleets restart a small share at a time, or start extra servers with the new version first and stop old ones after.`,
        },
      },
    ],
  },
  {
    id: "lesson-79-clickstream",
    title: "Case study: a clickstream pipeline",
    level: 9,
    summary:
      "Collecting what millions of readers do in an app: a stream that feeds both live counts and a warehouse, catching up after an outage, small files, changing events and deleting a person's data.",
    concepts: [
      "data-engineering",
      "event-log",
      "estimates",
      "capacity-planning",
      "schema-changes",
      "privacy",
    ],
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
  },
  {
    id: "lesson-86-vector-search",
    title: "Case study: searching by meaning",
    level: 9,
    summary:
      "Finding products and answers that mean the same in other words: items as points, an index that trades a little accuracy for a lot of work, memory, filters, and changing the model behind it all.",
    concepts: ["vector-search", "search", "estimates", "indexes", "sharding", "llm"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user u 0,0.7 A shopper
      search w 1.64,0 Index of words
      data v 1.64,1.4 Embeddings
      u > w : something to put my feet on
      u > v : 0.12, -0.80, 0.33, ...
      note 2.41,-0.2 No product has these words.
      note 2.41,1.2 Footstool: 0.14, -0.77, 0.30. Close to the search.
    `),
    steps: [
      {
        title: "No word in common",
        body: `A furniture shop has 20 million products. Someone searches for "something to put my feet on", and the shop has footstools and ottomans, but no text with those words. The [[invertedIndex|index of words]] finds nothing.

A trained model can turn any text or picture into a list of numbers, an [[embedding]], so that things with similar meanings get similar numbers. Store one for every product, turn the search into one too, and look for the products whose numbers are closest.`,
        question: {
          prompt: "Someone searches for the exact part number KX-2214-B. Which search serves them better?",
          options: [
            {
              text: "The one over words, so the shop should run both and combine the results.",
              correct: true,
              explanation:
                "A part number has no meaning to be near to, and the model may find KX-2241-B just as good. Words are exact, meanings are forgiving. Most search systems ask both and merge the two lists, putting items that rank high in either near the top.",
            },
            {
              text: "The one by meaning, since it also understands what the number stands for.",
              correct: false,
              explanation:
                "It finds things that are alike. For a part number, something alike is something wrong.",
            },
            {
              text: "Neither of them: a shop needs a separate page for finding part numbers.",
              correct: false,
              explanation:
                "People type everything into the one search box they see. The system behind it can do both.",
            },
          ],
        },
      },
      {
        title: "Comparing with everything",
        body: `Say each embedding has 768 numbers of 4 bytes. The simple way to find the closest is to compare the search with all 20 million. On one core, comparing a million of them takes about 100 ms, a rough figure that depends on the machine.`,
        design: drawing(`
          service s 0,0 One search
          data d 1.5,0 20 million embeddings
          s > d : compared with each of them
          note 1.5,0.8 768 numbers of 4 bytes for each product.
          note 0,0.8 A core compares a million of them in about 100 ms.
        `),
        question: {
          prompt: "What does the simple way cost?",
          options: [
            {
              text: "About 61 GB of memory, and 2 seconds of a core for every search.",
              correct: true,
              explanation:
                "20 million × 768 × 4 bytes is 61 GB, and 20 × 100 ms is 2 s. At 100 searches a second that is 200 cores. For 100,000 products the same thing takes 10 ms, so small collections need nothing cleverer.",
            },
            {
              text: "About 61 MB of memory, and 2 ms of a core for every search.",
              correct: false,
              explanation: "Off by a thousand: 20 million items of 3 KB each are 61 GB.",
            },
            {
              text: "It cannot be done, since nothing can compare 768 dimensions.",
              correct: false,
              explanation:
                "Each comparison is a short sum over 768 numbers. It can be done, only many times over.",
            },
          ],
        },
      },
      {
        title: "Looking in the right corner",
        body: `An index can divide the items into groups of similar ones and remember the middle of each group. A search first finds the nearest middles, and then compares only the items in those groups.

The diagram shows 200 items in 12 groups, with two numbers each instead of 768. Start with one group and the query between groups, then look into more.`,
        widget: "vectorSearch",
        question: {
          prompt: "Why does the search miss some of the closest items when it looks into one group?",
          options: [
            {
              text: "They lie just across the border, in a group whose middle is farther away.",
              correct: true,
              explanation:
                "The nearest middle does not promise the nearest items. A few more groups find nearly all of them, for a fraction of the comparisons. This is called approximate search, and the share of the true closest items it finds is its **recall**. Other indexes link each item to its neighbors and walk from one to the next, with the same trade.",
            },
            {
              text: "They were added after the groups were made, and are not in any group yet.",
              correct: false,
              explanation:
                "Each item is in the group with the nearest middle. The misses come from the borders.",
            },
            {
              text: "They are in no group that the search can find, as the query has none itself.",
              correct: false,
              explanation:
                "It does not need to be. The search picks the groups whose middles are nearest to it.",
            },
          ],
        },
      },
      {
        title: "Good enough?",
        body: `With 20 million items in 4,000 groups, looking into 40 of them means about 200,000 comparisons instead of 20 million: 20 ms instead of 2 seconds. Say that this finds 95% of the true top ten.`,
        design: drawing(`
          service s 0,0.7 One search
          data a 1.5,0 40 groups: 200,000
          data b 1.5,1.4 3,960 other groups
          s > a : compared, in 20 ms
          note 2.3,-0.2 19 of 20 of the best matches are in here.
          note 2.3,1.2 1 of 20 is somewhere in here, and is not found.
        `),
        question: {
          prompt: "Is it a problem that one in twenty of the best matches is missing?",
          options: [
            {
              text: "Usually not. Measure it, and choose the number of groups by what people click.",
              correct: true,
              explanation:
                "The eleventh closest footstool is often as good as the tenth. But recall falls silently as data grows or changes, so compare a sample of searches with the exact answer now and then. Where nothing may be missed, such as looking for duplicate payments, use an exact search.",
            },
            {
              text: "Yes. A search always has to return the right results, whatever the time it takes.",
              correct: false,
              explanation:
                "There is no exactly right order of footstools. The hundredfold saving is worth more to the shopper, as an answer in 20 ms.",
            },
            {
              text: "No. Nobody notices what is missing, and so there is no need to measure it.",
              correct: false,
              explanation:
                "Nothing fails when recall drops from 95% to 60%. The results just get worse, and without measuring nobody knows why.",
            },
          ],
        },
      },
      {
        title: "Only what is in stock",
        body: `Shoppers also filter: in stock, under $50, delivered by Friday. The simple way is to find the 100 closest products and then drop those that do not fit.`,
        design: drawing(`
          service s 0,0 One search
          data a 0.83,0 The 100 closest
          service f 1.66,0 Filter
          user u 2.49,0 The shopper sees: ?
          s > a
          a > f
          f > u
          note 1.66,0.8 In stock, under $50, by Friday. 1 product in 200 fits.
        `),
        question: {
          prompt: "Only 1 in 200 products fits a shopper's filters. What do they see?",
          options: [
            {
              text: "Often an empty page, although thousands of products fit.",
              correct: true,
              explanation:
                "Of 100 candidates, half a product fits on average. The filter has to be part of the search: skip items that do not fit while walking the index. With a filter that leaves only a few thousand, forget the index and compare them all.",
            },
            {
              text: "The 100 closest products among all of those that do fit.",
              correct: false,
              explanation:
                "That is what they want. But the 100 were picked before anyone looked at the filter.",
            },
            {
              text: "The 100 closest products, whether they fit or not.",
              correct: false,
              explanation: "Those are dropped at the end. The trouble is how little is left.",
            },
          ],
        },
      },
      {
        title: "Too large for one machine",
        body: `The products grow to 200 million, 610 GB of embeddings. Two things help. Storing each number in 1 byte instead of 4 loses little and makes them four times smaller, about 150 GB. And they can be split over several machines.`,
        design: drawing(`
          service s 0,1 One search
          data a 1.5,0 Machine 1: 25 million
          data b 1.5,1 Machine 2: 25 million
          data c 1.5,2 Machine 8: 25 million
          s > a
          s > b
          s > c
          note 2.3,0.7 Each product was put on a machine at random.
        `),
        question: {
          prompt:
            "The embeddings are split over 8 machines at random. How many must one search ask, and what follows?",
          options: [
            {
              text: "All 8, each for its own best ten, and the slowest of them sets the time.",
              correct: true,
              explanation:
                "The closest items can be on any machine. The answers are merged, as in any search over [[sharding|shards]]. More machines make each one's part smaller but do not reduce how many are asked, so copies of all 8 are what brings more searches a second.",
            },
            {
              text: "One, chosen by a hash of the search, so the machines share the searches.",
              correct: false,
              explanation: "That finds the best ten of an eighth of the products, not of all.",
            },
            {
              text: "One, since each machine has all of the groups and can answer on its own.",
              correct: false,
              explanation:
                "Each has a part of every group. Leaving machines out leaves items out, whatever group they are in.",
            },
          ],
        },
      },
      {
        title: "A better model",
        body: `A year later there is a better model. Its numbers mean something else than the old one's, so an embedding from one cannot be compared with an embedding from the other.`,
        design: drawing(`
          service q 0,0.7 A search, new model
          data o 1.5,0 Embeddings, old model
          data n 1.5,1.4 Embeddings, new model
          q > o : cannot be compared
          q > n : none computed yet
          note 2.3,-0.2 200 million products, and people are searching right now.
        `),
        question: {
          prompt: "How does the shop move to the new model without breaking its search?",
          options: [
            {
              text: "Compute all embeddings again into a second index, compare the two, then switch.",
              correct: true,
              explanation:
                "It is a [[backfill]]: 200 million products at 2,000 a second take about 28 hours. New and changed products go into both indexes meanwhile. The old index stays for a while, so that switching back takes seconds. Store which model made an embedding, and keep the original texts.",
            },
            {
              text: "Use it for searches and new products, and replace the old embeddings over time.",
              correct: false,
              explanation:
                "New searches would be compared with old embeddings. The distances would mean nothing, and the results would look random.",
            },
            {
              text: "Convert the old embeddings into those of the new model, which needs no texts.",
              correct: false,
              explanation:
                "An embedding does not contain the text it came from. The new model needs the original.",
            },
          ],
        },
      },
      {
        title: "Answers instead of results",
        body: `The same search can feed a language model: find the passages of the shop's manuals closest to a question, and ask the model to answer from them. Manuals are long, so they are cut into passages of a few paragraphs, each with an embedding of its own.`,
        design: drawing(`
          user u 0,0 A customer's question
          service s 0.74,0 Search
          data p 1.57,0 Passages of manuals
          service m 2.49,0 Language model
          u > s
          s > p : the closest
          p > m : answer from these
          note 1.57,0.8 Some of these passages are only for employees.
        `),
        question: {
          prompt: "Some manuals are only for employees. Where must that be enforced?",
          options: [
            {
              text: "In the search, so that the model never sees what the person may not read.",
              correct: true,
              explanation:
                "Whatever the model is given can end up in its answer, however it is told not to. So a person's [[authorization|permissions]] are a filter on the search, and when a manual is deleted, its passages must leave the index too.",
            },
            {
              text: "In the instructions to the model, which tell it not to reveal those manuals.",
              correct: false,
              explanation:
                "Instructions are often followed and can be talked around. Text that was never given cannot leak.",
            },
            {
              text: "In the page that shows the answer, which removes the sentences from them.",
              correct: false,
              explanation: "By then the content is woven into sentences, and no filter can find it reliably.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-87-recommendations",
    title: "Case study: recommendations",
    level: 9,
    summary:
      "Choosing twenty products out of millions while a page loads: narrowing down before ranking, what to compute ahead, new people and products, a system that learns from its own choices, and finding out whether it helps.",
    concepts: ["recommendations", "ranking", "estimates", "caching", "graceful-degradation", "experiments"],
    unlockedComponents: [],
    startingDesign: drawing(`
      data p 0,0 5 million products
      service m 1.25,0 Trained model
      user u 2.49,0 20 for this visitor
      p > m : 0.1 ms for each
      m > u : within 100 ms
    `),
    steps: [
      {
        title: "Millions into twenty",
        body: `A shop has 5 million products and wants to show each visitor the 20 they are most likely to buy. A trained model can score one product for one person, from what both have done before, in about 0.1 ms.`,
        question: {
          prompt: "The page has 100 ms. How can the model's scores be used at all?",
          options: [
            {
              text: "Something cheap picks a few hundred candidates, and the model scores only those.",
              correct: true,
              explanation:
                "All 5 million would take 500 seconds per visitor; 500 candidates take 50 ms. The first stage only has to contain good products somewhere, and the second puts them in order. Search engines and news feeds work in the same two stages.",
            },
            {
              text: "The model scores all of the products, spread over enough machines to be in time.",
              correct: false,
              explanation:
                "One page would need 5,000 cores for a tenth of a second. A hundred visitors a second would need 50,000.",
            },
            {
              text: "The model scores 500 products picked at random, which is few enough to be in time.",
              correct: false,
              explanation:
                "It would be fast enough, but the chance that a random 500 of 5 million contain what this visitor wants is tiny. The first stage has to be cheap, not blind.",
            },
          ],
        },
      },
      {
        title: "Where candidates come from",
        body: `Several cheap sources are used side by side: products often bought together with what the visitor looked at, products whose [[embedding|embeddings]] are close to those they liked, and the best sellers of the week in their country. Each gives a hundred or so.`,
        design: drawing(`
          data a 0,0 Bought together
          data b 0,1 Similar embeddings
          data c 0,2 Best sellers
          service m 1.34,1 Model scores them
          user u 2.49,1 20 products
          a > m : about 100
          b > m : about 100
          c > m : about 100
          m > u
        `),
        question: {
          prompt:
            "Someone visits for the first time, and a product was added this morning. Which sources know them?",
          options: [
            {
              text: "For the person, only best sellers; for the product, only its text and picture.",
              correct: true,
              explanation:
                "This is the **cold start**. Whatever learns from behavior knows nothing about newcomers. So keep at least one source that needs no history, and use what the visitor does in the first minute: two product views say more than their country.",
            },
            {
              text: "For both of them, the products bought together, which cover the whole shop.",
              correct: false,
              explanation:
                "Nobody has bought the new product with anything yet, and the new visitor has not looked at anything to start from.",
            },
            {
              text: "For both of them, none, so the page stays empty until there is enough data.",
              correct: false,
              explanation:
                "An empty page earns nothing and gives no data either. Best sellers are a good start.",
            },
          ],
        },
      },
      {
        title: "Learning from its own choices",
        body: `The system learns from clicks, but only products that are shown can be clicked. In the diagram, a shop shows each visitor the product with the most clicks per view so far. Go to day 20 with 0% of visitors seeing other products, then try 10% and 50%.`,
        widget: "exploring",
        question: {
          prompt: "Why does the shop at 0% never find out that people like the tent most?",
          options: [
            {
              text: "The tent had bad luck in its first 40 views, and is never shown again.",
              correct: true,
              explanation:
                "The shop's data confirm what it already believes. Giving a small share of the views to other products costs a little every day and pays off once something better is found: 10% earns far more over 20 days than never trying, and more than trying half the time.",
            },
            {
              text: "Twenty days are too short. After some more weeks, its number would rise.",
              correct: false,
              explanation:
                "It would be the same after a thousand days. The tent's number never changes, because it is never shown.",
            },
            {
              text: "The backpack is really the better product, and people click it more often.",
              correct: false,
              explanation:
                "6% of people click the backpack when they see it, and 9% would click the tent. The shop just cannot see the last column.",
            },
          ],
        },
      },
      {
        title: "Ahead of time, or when asked",
        body: `Everything could be computed at night: 20 products for each of 50 million accounts, stored by account and read in a millisecond. At 50 ms of a core per account, that is about 29 cores busy for 24 hours. About 5 million of the accounts visit on a given day.`,
        design: drawing(`
          service n 0,0 Every night
          data s 1.24,0 50 million lists
          user u 2.49,0 5 million visitors
          n > s : 29 cores, all day
          s > u : read in 1 ms
          service w 1.24,1.4 When the page is asked
          w > u : 50 ms of a core each
        `),
        question: {
          prompt: "What speaks against computing all pages at night?",
          options: [
            {
              text: "Nine in ten are never looked at, and none knows what the visitor did today.",
              correct: true,
              explanation:
                "So the parts are split: what changes slowly, such as products bought together, is computed ahead, and the final ranking happens when someone comes, with what they did a minute ago. A finished list from the night is still useful, for the mail in the morning and for when the ranking fails.",
            },
            {
              text: "50 million lists of products are far too much for any machine to store.",
              correct: false,
              explanation:
                "50 million × 20 product ids of 8 bytes are 8 GB. That fits in one machine's memory.",
            },
            {
              text: "To read a stored list takes longer than to rank the products on the spot.",
              correct: false,
              explanation: "It is much faster. Speed is what speaks for computing ahead.",
            },
          ],
        },
      },
      {
        title: "The same number twice",
        body: `The model is trained on last month's data from the [[dataWarehouse|warehouse]]. One of its inputs is how many products a person viewed in the last hour. The warehouse computes it in SQL. The website computes it in its own code, while the page loads, and leaves out views on the phone app by mistake.`,
        design: drawing(`
          warehouse w 0,0 Warehouse: 14 views
          service t 1.4,0 Training and tests
          w > t : views in the last hour
          service s 0,1.4 Website's code: 5 views
          service l 1.4,1.4 The model, live
          s > l : views in the last hour
          note 2.2,0.4 The same person, at the same moment. The other 9 views were on the phone.
        `),
        question: {
          prompt: "What does this do?",
          options: [
            {
              text: "The model does worse on the website than in any test, and nothing reports an error.",
              correct: true,
              explanation:
                "It learned what 14 views mean and is now told 5. This is called training-serving skew. Compute each input in one place for both uses, or store the inputs as the website saw them and train on those. The stored values also show what was known at that moment, so that the model does not learn from things that happened later.",
            },
            {
              text: "The website reports an error, since the two numbers for a visitor do not match.",
              correct: false,
              explanation:
                "Nobody compares them. Both are plausible numbers, and the model accepts any number.",
            },
            {
              text: "Nothing, since a single input among hundreds hardly changes any of the scores.",
              correct: false,
              explanation:
                "It may matter a lot, as recent behavior often says the most. And where one input differs, others tend to as well.",
            },
          ],
        },
      },
      {
        title: "When the ranking is slow",
        body: `The product page can live without recommendations; the shop cannot live without the product page. On the busiest day of the year, the ranking takes 2 seconds instead of 50 ms.`,
        design: drawing(`
          user u 0,0.7 Shopper
          service p 1,0.7 Product page
          data d 2.2,0 Product: 5 ms
          service r 2.2,1.4 Ranking: 2 seconds
          u > p : the busiest day
          p > d
          p > r
        `),
        question: {
          prompt: "What should visitors see?",
          options: [
            {
              text: "The page on time, with last night's list or best sellers instead.",
              correct: true,
              explanation:
                "Give the ranking 100 ms, then use a [[fallback]] that is already in memory. That is [[gracefulDegradation|graceful degradation]]. Count how often it happens: a fallback that looks fine can hide a broken ranking for weeks.",
            },
            {
              text: "The page after 2 seconds, with the products the model has ranked.",
              correct: false,
              explanation:
                "Every visitor pays for something few came for, and the waiting requests can fill up the servers.",
            },
            {
              text: "An error message, so that the team notices the problem at once.",
              correct: false,
              explanation:
                "The team should notice it through a metric and an alert, not through visitors who cannot buy.",
            },
          ],
        },
      },
      {
        title: "Does it help?",
        body: `A new model scored better on last month's data. The team released it on Monday, and sales went up 4% that week. There was also a holiday.`,
        design: drawing(`
          data a 0,0 Last week: 100
          data b 1.4,0 This week: 104
          a > b : sales, up 4%
          note 0.35,0.8 Monday: the new model is released.
          note 1.4,0.8 Wednesday: a public holiday.
        `),
        question: {
          prompt: "How could they know what the model contributed?",
          options: [
            {
              text: "Give it to half of the visitors, chosen by a hash of their id, and compare the halves.",
              correct: true,
              explanation:
                "In such an A/B test the holiday reaches both halves alike, so what differs is the model. The hash keeps each person in the same half on every visit. Decide beforehand what to compare and for how long, and look at sales and returns, not only clicks: it is easy to win clicks with products people do not keep.",
            },
            {
              text: "Give it to all of the visitors, and compare the sales with the same week last year.",
              correct: false,
              explanation: "A year changes prices, products, visitors and the date of the holiday.",
            },
            {
              text: "Give it last month's data, and compare its score there with that of the old model.",
              correct: false,
              explanation:
                "That data comes from pages the old model filled. It shows how people reacted to what they were shown, and nothing about products the old model never chose.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-90-object-storage",
    title: "Case study: object storage",
    level: 9,
    summary:
      "Building the service that keeps everyone's files: bytes apart from their index, when an upload counts as done, surviving failed disks without three copies, finding damage before a reader does, big uploads, listing by name, and cold storage.",
    concepts: ["object-storage", "estimates", "erasure-coding", "durability", "sharding", "cost"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user u 0,0.7 Apps
      service f 1,0.7 Front servers
      files b 2.2,0 Bytes: 100 PB
      data i 2.2,1.4 Index: name, place
      u > f : put, get, delete
      f > b
      f > i
    `),
    steps: [
      {
        title: "Two very different halves",
        body: `Most designs use [[objectStorage|object storage]] as a finished part. This one builds it. Apps put an object under a name, get it back by name, and delete it. The service should hold 100 PB, in objects of 1 MB on average. For each object it also keeps about 1 KB: its name, owner, size, and where its bytes are.`,
        question: {
          prompt: "How many objects are there, and how large is what is kept about them?",
          options: [
            {
              text: "100 billion objects, and 100 TB about them.",
              correct: true,
              explanation:
                "100 PB ÷ 1 MB is 100 billion, and 1 KB for each is 100 TB. The index is a thousandth of the data, and still too large for one database. The two are built apart: plain machines full of disks for the bytes, and a [[sharding|sharded]] database for the index.",
            },
            {
              text: "100 million objects, and 100 GB about them.",
              correct: false,
              explanation:
                "100 million objects of 1 MB are 100 TB. A petabyte is a thousand terabytes, so 100 PB hold a thousand times as many.",
            },
            {
              text: "100 billion objects, and 100 PB about them.",
              correct: false,
              explanation:
                "That would be 1 MB about each object, as much as the object itself. 1 KB is a thousandth of it.",
            },
          ],
        },
      },
      {
        title: "When an upload is done",
        body: `An upload changes two places: the bytes go to the disks, and a row with the name and the place goes to the index. A server can crash between the two.`,
        design: drawing(`
          user u 0,0.7 App
          service f 1,0.7 Front server
          files b 2.2,0 Disks: the bytes
          data i 2.2,1.4 Index: a row
          u > f : put cat.jpg
          f > b
          f > i
          note 0.8,1.5 It may crash after the first of the two.
        `),
        question: {
          prompt: "Which should be written first?",
          options: [
            {
              text: "The bytes; the object exists once its row is in the index.",
              correct: true,
              explanation:
                "After a crash, the disks hold bytes that no row points to. Nobody sees them, the app tries again, and a job deletes such leftovers later. The single row also makes replacing an object safe: readers get the old one or the new one, never half of each.",
            },
            {
              text: "The row, so that nobody else can take the name meanwhile.",
              correct: false,
              explanation:
                "After a crash, the index would promise an object whose bytes do not exist, and readers would get errors for something that is listed.",
            },
            {
              text: "Either of them, if both are written at the same moment.",
              correct: false,
              explanation:
                "Two machines never write at exactly the same moment, and one of them can fail alone. The order decides what is left behind.",
            },
          ],
        },
      },
      {
        title: "Millions of small objects",
        body: `The average is 1 MB, but many objects are tiny. If each is a file of its own, the disk has to find the folder, then the file's record, then the bytes. Each time, a hard disk moves its arm, which takes about 10 ms.`,
        design: drawing(`
          service r 0,0.7 Read one object
          data a 1.2,0 1. The folder
          data b 1.2,0.7 2. The file's record
          data c 1.2,1.4 3. The bytes
          r > a : 10 ms
          r > b : 10 ms
          r > c : 10 ms
        `),
        question: {
          prompt: "How can a small object be read with one movement?",
          options: [
            {
              text: "Append objects to large files, and keep each one's file and position in the index.",
              correct: true,
              explanation:
                "The server already has the large file open and goes straight to the position: 10 ms instead of 30. Writing is faster too, since everything goes to the end of one file.",
            },
            {
              text: "Give every object a folder of its own, so that no folder has a long list of files.",
              correct: false,
              explanation: "That leaves the same three places to visit, with billions of folders on top.",
            },
            {
              text: "Compress the objects before they are stored, so that there are fewer bytes to read.",
              correct: false,
              explanation:
                "The bytes of a small object are read in no time. The time goes into finding them, whatever their size.",
            },
          ],
        },
      },
      {
        title: "Surviving failed machines",
        body: `Keeping three copies is simple, but 100 PB then fill 300 PB of disks. **Erasure coding** cuts an object into pieces and computes spare ones from them. The idea in small: keep 5, 9 and their sum 14 on three machines, and any two of the numbers give back the third. Real codes do the same with more spares. In the diagram, choose how one object is kept, and stop machines.`,
        widget: "erasureCoding",
        question: {
          prompt: "Which way keeps the object readable whichever three machines stop?",
          options: [
            {
              text: "Only 8 pieces + 4 computed, in half the space of three copies.",
              correct: true,
              explanation:
                "Any 8 of its 12 pieces are enough, so any four machines may stop. 100 PB fill 150 PB instead of 300. The price is work: a read needs 8 machines, and restoring one lost piece means reading 8 others. So objects that are small or read all the time are often kept as copies.",
            },
            {
              text: "Three whole copies, since each of them is complete on its own.",
              correct: false,
              explanation:
                "They survive any two failures. Stop machines 1, 2 and 3, and all copies are gone.",
            },
            {
              text: "4 pieces + 2 computed, since it has twice as many pieces as copies.",
              correct: false,
              explanation:
                "It needs 4 of the 6, so it survives any two failures, as three copies do, in half the space. The third is one too many.",
            },
          ],
        },
      },
      {
        title: "Racing the next failure",
        body: `With thousands of disks, one fails nearly every day. Until its pieces are made again elsewhere, everything that was on it has one spare less. A disk holds 20 TB and writes 100 MB a second.`,
        design: drawing(`
          files d 0,0.7 Failed disk: 20 TB
          service r 1.2,0.7 Makes pieces again
          files n 2.4,0.7 New disk: 100 MB/s
          d > r : what it held
          r > n
        `),
        question: {
          prompt: "Writing everything to one new disk takes over two days. What shortens that most?",
          options: [
            {
              text: "Spreading each disk's pieces over many others, which each restore a little.",
              correct: true,
              explanation:
                "20 TB at 100 MB/s are 200,000 seconds, about 2.3 days. Shared by 1,000 disks, that is 200 seconds of writing each. Reading the other pieces adds more, with 8 + 4 about eight times as much, and it is still done within an hour. The faster the repair, the less likely that more disks fail in the meantime.",
            },
            {
              text: "Keeping an empty spare disk in every machine, ready to be written to.",
              correct: false,
              explanation:
                "It saves the time to bring a new disk, and then writes for the same 2.3 days. The one disk is the bottleneck.",
            },
            {
              text: "Waiting until several disks have failed, and then restoring them together.",
              correct: false,
              explanation:
                "Every hour with fewer spares is an hour in which another failure hurts more. Waiting makes losing data more likely.",
            },
          ],
        },
      },
      {
        title: "Damage that nobody reports",
        body: `Disks do not only fail. Now and then one returns bytes that differ from what was written, without an error. So the service keeps a [[checksum]] with every piece and compares it on every read.`,
        design: drawing(`
          data w 0,0 Written in January
          data r 1.4,0 Read in June
          w > r : one bit has changed
          note 0,0.7 Checksum: 7f3a
          note 1.4,0.7 Checksum: c210
        `),
        question: {
          prompt: "Most objects are not read for years. What is missing?",
          options: [
            {
              text: "A job that reads everything now and then, and replaces what is damaged.",
              correct: true,
              explanation:
                "This is called scrubbing. Without it, damage gathers quietly, until a disk fails and the pieces needed to restore it turn out to be bad as well. Found early, a damaged piece is simply made again from the others.",
            },
            {
              text: "Nothing: the checksum is compared whenever someone reads the object.",
              correct: false,
              explanation:
                "By then, several pieces of the same object may be damaged, and there may be too few good ones left.",
            },
            {
              text: "A second checksum for each piece, in case the first one is damaged.",
              correct: false,
              explanation:
                "A damaged checksum also shows up as a mismatch, and the piece is made again. The problem is that nobody looks.",
            },
          ],
        },
      },
      {
        title: "A 10 GB upload",
        body: `Someone uploads a 10 GB video over a connection of 100 Mbit/s. That takes 800 seconds, more than 13 minutes. The connection breaks at 95%.`,
        design: drawing(`
          user u 0,0 Laptop
          files s 1.6,0 Object storage
          u > s : 10 GB in one request, 800 s
          note 0.75,0.6 Broken after 760 seconds.
        `),
        question: {
          prompt: "How should large uploads work?",
          options: [
            {
              text: "In parts of 100 MB, for example, with a last request that joins them.",
              correct: true,
              explanation:
                "This is a multipart upload. After a break, only the part that was on its way is sent again: 8 seconds instead of 760. The last request writes the row in the index, so nobody sees half a video. Parts of uploads that are never finished have to be deleted after a while, as they take up space.",
            },
            {
              text: "In one piece, with a timeout that is long enough for a slow connection.",
              correct: false,
              explanation:
                "Nothing timed out; the connection broke. The whole upload still starts from zero.",
            },
            {
              text: "Through the app's servers, which have a much better connection.",
              correct: false,
              explanation:
                "The weak link is between the laptop and the internet. The upload would still break there, and it would also occupy an app server.",
            },
          ],
        },
      },
      {
        title: "Folders that do not exist",
        body: `Names such as **photos/2026/cat.jpg** look like folders, but the slash is only a character. "Show the folder photos/2026/" means: list all names that start with it. To answer that quickly, the index is kept sorted by name, and each shard holds a range of names.`,
        design: drawing(`
          user u 0,0.7 Many uploads
          service f 1,0.7 Front servers
          data a 2.2,0 Names from a to h
          data b 2.2,0.7 Names from i to p
          data c 2.2,1.4 Names from q to z
          u > f
          f > a
          f > b
          f > c
        `),
        question: {
          prompt:
            "An app names each upload by date and time, such as **uploads/2026-12-26/10-15-03.jpg**. What happens at its busiest hour?",
          options: [
            {
              text: "All new names are neighbors, so one shard of the index takes every write.",
              correct: true,
              explanation:
                "Sorted names make listing fast and keep neighbors together, the hot ones too. The service can split a busy range in two, but new names still go to its end. Starting the name with something that varies, such as the customer's id, spreads the writes. The bytes are no problem: they go to any disk.",
            },
            {
              text: "The disks that hold the uploads of December fill up before all the others.",
              correct: false,
              explanation:
                "The name decides the place in the index only. The bytes go wherever there is room, and the row says where.",
            },
            {
              text: "Nothing, since every name is different and so they spread over the shards.",
              correct: false,
              explanation:
                "Different names would be spread by a hash. Here the index is sorted, so names that begin alike sit together.",
            },
          ],
        },
      },
      {
        title: "Deleting",
        body: `Someone deletes an object of 1 MB. Its bytes are in the middle of a packed file of 1 GB, between objects that are still needed.`,
        design: drawing(`
          data x 0,0 Other objects
          data y 0.7,0 Deleted: 1 MB
          data z 1.4,0 Other objects
          area One packed file, 1 GB : x y z
        `),
        question: {
          prompt: "How is the space won back?",
          options: [
            {
              text: "Once much of a packed file is unused, the rest is copied to a new file.",
              correct: true,
              explanation:
                "The object's row in the index is removed at once. Without its row the object is gone for everyone, although its bytes stay for a while. Rewriting 1 GB to win back 1 MB would be a waste, so the service waits until it pays off. An LSM tree cleans up its files in the same way. If customers ask for old versions to be kept, a delete only adds a marker, and both the marker and the old version can be removed later.",
            },
            {
              text: "Everything behind it in the packed file is moved forward by 1 MB.",
              correct: false,
              explanation:
                "That rewrites hundreds of megabytes for every delete, and changes the position of thousands of objects in the index.",
            },
            {
              text: "The next object that is 1 MB or smaller is written into the gap.",
              correct: false,
              explanation:
                "Few objects have exactly the right size, so ever smaller gaps would remain, and writing would no longer mean adding to the end.",
            },
          ],
        },
      },
      {
        title: "Storage for what nobody reads",
        body: `A company keeps 100 TB of old logs. At example prices, ordinary storage costs $23 per terabyte a month. Cold storage costs $4, plus $10 for each terabyte read, and an object may take hours to arrive.`,
        design: drawing(`
          files h 0,0 Ordinary: $23 a month
          files c 0,1 Cold: $4 a month
          user r 1.4,0.5 Reads all 100 TB
          h > r : no extra cost
          c > r : $10 per TB, hours
          note 0,1.7 Prices are for one terabyte.
        `),
        question: {
          prompt:
            "Read once a year, cold storage costs $5,800 a year instead of $27,600. What if all of it is read every week?",
          options: [
            {
              text: "Ordinary storage is cheaper: the weekly reads alone cost $52,000 a year.",
              correct: true,
              explanation:
                "100 TB × $10 × 52 weeks is $52,000, on top of $4,800 for keeping the data. How often data is read decides where it belongs. Rules by age do this without anyone thinking of it, such as moving logs to cold storage after 90 days and deleting them after seven years.",
            },
            {
              text: "Cold storage stays cheaper, since it costs only a sixth per terabyte.",
              correct: false,
              explanation:
                "That is the price for keeping the data. At 52 reads a year, reading is most of the bill.",
            },
            {
              text: "Both cost about the same, since the reads make up for the difference.",
              correct: false,
              explanation:
                "Ordinary storage stays at $27,600. Cold storage comes to $4,800 for keeping and $52,000 for reading, about twice as much. They would be equal at about 23 reads a year.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
