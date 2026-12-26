import { type Lesson, LessonSchema } from "@sdi/schema";
import {
  cachedDatabase,
  design,
  functionApi,
  HIT_RATE_BY_CACHE_SIZE,
  limitedDatabase,
  queued,
  single,
} from "./designs";
import { drawing } from "./drawing";

/** Level 4: Limits and trade-offs. */
export const LIMITS: Lesson[] = [
  {
    id: "lesson-07-cache-hit-rate",
    title: "What decides a cache's hit rate",
    level: 4,
    summary: "Why some caches answer most reads and others hardly help: size, popularity and writes.",
    concepts: ["hit-rate", "cache-size", "popularity", "invalidation"],
    unlockedComponents: ["clients", "server", "load_balancer", "database", "cache"],
    startingDesign: cachedDatabase(1000),
    steps: [
      {
        title: "A cache that is too small",
        body: `This is the overloaded database from the caching lesson, with a cache in front of it. But this cache has room for only 1,000 of the 100,000 data items.`,
        task: {
          instruction: "Press play and look at the cache's hit rate and at the database.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The cache answers only about 4 in 10 lookups. With so little room it can keep just the most popular items; everything else is pushed out to make space, so most reads still reach the database. The database is saturated and some requests fail.`,
        },
      },
      {
        title: "More room",
        body: `A bigger cache keeps more items, so more lookups find what they need.`,
        task: {
          instruction: "Select the cache and raise its capacity to 10,000 items.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "cache", field: "capacityItems", atLeast: 10_000 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The [[hitRate|hit rate]] climbs to about two thirds and the database drops below its limit. Watch the hit rate at the very start of a run: it begins low and rises, because a new cache is empty and the first request for each item always misses. A cache that restarts empty sends every read to the database until it has filled again.`,
          example: cachedDatabase(10_000),
        },
      },
      {
        title: "Bigger still?",
        body: `A bigger cache keeps more of the less popular items. But each item it adds is asked for less often than the ones it already holds, so every step up in size buys less than the one before.

Going from 1,000 to 10,000 items adds over 25 points of hit rate; going from 10,000 to 50,000 adds about 16, for five times the memory.`,
        figure: HIT_RATE_BY_CACHE_SIZE,
      },
      {
        title: "How popular is popular?",
        body: `The clients' **popularity skew** sets how concentrated requests are. Around 1, as here, a few items get most requests, which is typical for product pages, posts or profiles. Near 0, every item is about as likely as any other, like lookups of random ids.`,
        task: {
          instruction: "Select the users and lower their popularity skew to 0.6.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "popularitySkew", atMost: 0.7 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The hit rate falls to about a quarter. With requests spread over many more items, the 10,000 the cache holds are asked for far less often. The database overloads and errors return. A cache pays off when some data is much more popular than the rest.`,
          example: cachedDatabase(10_000, { popularitySkew: 0.6 }),
        },
      },
      {
        title: "Writes empty the cache",
        body: `When a request changes an item, the server writes it to the database and removes the old copy from the cache, so nobody reads stale data. The next read of that item misses.`,
        task: {
          instruction:
            "Set the popularity skew back to 1, then raise the write share to 0.3: three requests in ten change data.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "popularitySkew", atLeast: 1 },
              { kind: "setting", type: "clients", field: "writeShare", atLeast: 0.3 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The hit rate drops below half and errors climb steeply. Every write goes to the database, and each one also empties a cached item, which sends the next read there too. Caches suit data that is read far more often than it changes; a write-heavy system needs other tools.`,
          example: cachedDatabase(10_000, { writeShare: 0.3 }),
        },
      },
    ],
  },
  {
    id: "lesson-22-cache-writes",
    title: "Caching writes and expiry",
    level: 4,
    summary:
      "Write-through, write-back and cache-aside, why caches delete instead of update, and what expiry is for.",
    concepts: ["write-through", "write-back", "ttl", "cache-stampede"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service aside 0,0 Cache-aside
      data db1 1,0 Database
      data c1 2,0 Cache
      aside > db1 : 1 write
      db1 > c1 : 2 delete the copy
      service through 0,1.2 Write-through
      data c2 1,1 Cache
      data db2 1,1.7 Database
      through > c2 : at the same time
      through > db2 : at the same time
      service back 0,2.9 Write-back
      data c3 1,2.9 Cache
      data db3 2,2.9 Database
      back > c3 : 1 write, done
      c3 > db3 : 2 some time later
    `),
    steps: [
      {
        title: "Three ways to handle writes",
        body: `The caching lessons used [[cacheAside|cache-aside]]: the application reads from the cache first, and on a write it updates the database and removes the item from the cache. Two other approaches are common. With [[writeThrough|write-through]], each write updates the cache and the database together. With [[writeBack|write-back]], a write goes only to the cache, which passes it to the database later in the background.`,
        question: {
          prompt: "Which approach can lose recent writes if the cache crashes?",
          options: [
            {
              text: "Write-back",
              correct: true,
              explanation:
                "Writes waiting in the cache have not reached the database yet, so a crash loses them. In exchange, writes are as fast as the cache, and repeated writes to one item reach the database once.",
            },
            {
              text: "Write-through",
              correct: false,
              explanation:
                "Each write reaches the database before it counts, so a cache crash only loses copies.",
            },
            {
              text: "Cache-aside",
              correct: false,
              explanation:
                "Writes go to the database; the cache only ever holds copies, which can be read again.",
            },
          ],
        },
      },
      {
        title: "Delete, don't update",
        body: `On a write, cache-aside removes the cached item instead of writing the new value into the cache. That looks wasteful: the next read has to fetch it again.`,
        design: drawing(`
          service one 0,0 Server 1: price 10
          service two 0,1.5 Server 2: price 12
          data db 1.5,0.2 Database
          data cache 1.5,1.3 Cache
          one > db : sets 10
          two > db : sets 12
          two > cache : sets 12
          one > cache : sets 10
          note 2.4,0.6 Both change the same price at nearly the same moment, each in both places.
        `),
        question: {
          prompt: "Why delete the cached item rather than update it?",
          options: [
            {
              text: "Two writes at once can reach the cache in the wrong order and leave the old value there.",
              correct: true,
              explanation:
                "If write A reaches the database before B, but B updates the cache before A, the cache keeps A's older value indefinitely. A deleted item is simply missing, and the next read loads whatever the database holds.",
            },
            {
              text: "Caches cannot change an item once it is stored, so it has to be removed and added again.",
              correct: false,
              explanation:
                "Caches can overwrite items freely; the reason is the ordering of concurrent writes.",
            },
            {
              text: "Deleting is faster than writing, so the request that saves the change finishes sooner.",
              correct: false,
              explanation:
                "The two cost about the same. Deleting is chosen because it stays correct when writes overlap.",
            },
          ],
        },
      },
      {
        title: "Expiry as a safety net",
        body: `Cached items usually also get a [[ttl|TTL]]: after a set time, such as five minutes, they expire on their own.`,
        design: drawing(`
          service api 0,0 Server
          data db 1,-0.6 Database: $12
          data cache 1,0.7 Cache: $10
          api > db : 1 saves the new price
          api > cache : 2 should delete it
          note 2,0.5 Readers get whatever is in here, right or wrong.
        `),
        question: {
          prompt:
            "A team deletes a product's cached price on every update and also gives it a 5-minute TTL. Why both?",
          options: [
            {
              text: "If a delete is ever missed, such as in a crash, the old price lasts five minutes at most.",
              correct: true,
              explanation:
                "Deleting keeps the cache fresh in the normal case; the TTL bounds how long any mistake can last. It also clears out items nobody reads any more.",
            },
            {
              text: "The TTL is what keeps the price up to date; the delete only frees memory a little earlier.",
              correct: false,
              explanation:
                "With only the TTL, every update would be invisible for up to five minutes. The delete makes updates visible at once.",
            },
            {
              text: "Caches require a TTL on every item, so the team had to pick some number of minutes.",
              correct: false,
              explanation: "Most caches allow items without one; the TTL is a deliberate safety net.",
            },
          ],
        },
      },
      {
        title: "When a popular item expires",
        body: `Expiry has its own danger: an item that thousands of requests read every second disappears at one instant.`,
        design: drawing(`
          user users 0,0 Thousands of readers
          service api 1,0 Servers
          data cache 2.1,-0.7 Cache
          data db 2.1,0.7 Database
          users > api : 5,000 a second
          api > cache : not there any more
          api > db : 5,000 a second?
          note 0.9,-1.7 12:00:00 the item expires. Until then the cache answered every one of these reads.
        `),
        question: {
          prompt:
            "A very popular cached item expires, and thousands of requests miss at the same moment. What should be done?",
          options: [
            {
              text: "Let one request reload the item, while the others wait for it or use the old copy.",
              correct: true,
              explanation:
                "Otherwise every one of those requests queries the database for the same item at once, a [[thunderingHerd|thundering herd]] often called a cache stampede, which can overload it.",
            },
            {
              text: "Nothing: the database answers each miss once, and after that the item is cached again.",
              correct: false,
              explanation:
                "Each of the thousands of missing requests asks the database separately, all at the same moment.",
            },
            {
              text: "Remove the TTL from all items, so that nothing popular can ever expire at a bad moment.",
              correct: false,
              explanation:
                "That gives up the safety net for every item to protect a few popular ones; coalescing the reloads protects them without that cost.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-91-cache-eviction",
    title: "What a full cache throws away",
    level: 4,
    summary:
      "Why a cache has to choose what to give up, how the usual rules choose, which traffic fools each of them, and what the numbers of a full cache say.",
    concepts: ["caching", "eviction"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Something has to go",
        body: `A cache is smaller than the data behind it. Once it is full, every new item pushes out an old one, and the rule that picks it is the [[evictionPolicy|eviction policy]]. The most common one drops the item that has gone unused the longest: **least recently used**, or LRU.

The diagram plays twelve reads through a cache with room for three items. Start with "One favorite", and compare "Oldest first" with "Least recently used".`,
        widget: "eviction",
        question: {
          prompt: "Why does dropping the oldest item do worse here?",
          options: [
            {
              text: "It drops A for having come in first, although A is read all the time.",
              correct: true,
              explanation:
                "Age says nothing about use. LRU counts each read as a fresh start, so A stays, and only the items nobody came back for are dropped.",
            },
            {
              text: "It drops two items at a time, so there is always an empty place that nobody uses.",
              correct: false,
              explanation: "Both rules drop exactly one item for each new one. They differ in which.",
            },
            {
              text: "It has to note when each item came in, which leaves less room for the items themselves.",
              correct: false,
              explanation: "Every rule gets the same three places.",
            },
          ],
        },
      },
      {
        title: "A job that reads everything",
        body: `At night, a job goes through all products once, to build a file for a partner. It reads them through the same cache as the shop. In the diagram, choose "A job reads everything once".`,
        widget: "eviction",
        question: {
          prompt: "A and B are read again and again, and LRU still loses them. Why?",
          options: [
            {
              text: "The job's items are all newer, so A and B become the ones unused the longest.",
              correct: true,
              explanation:
                "Each of the job's items is read once and never again, and together they push out everything useful. Counting reads instead, **least frequently used** or LFU, keeps A and B. Simpler still: let such a job read past the cache.",
            },
            {
              text: "The job reads A and B as well, which uses up the turns they had left in the cache.",
              correct: false,
              explanation:
                "It reads each product once at most. The trouble is all the others: while it runs, they look fresher than A and B.",
            },
            {
              text: "LRU cannot hold items that are read more than once, since it counts each read as new.",
              correct: false,
              explanation: "It holds them well as long as they are read again soon.",
            },
          ],
        },
      },
      {
        title: "Yesterday's favorites",
        body: `In the diagram, choose "Interest moves on". A and B were popular in the morning. From then on, everybody wants C and D.`,
        widget: "eviction",
        question: {
          prompt: "Counting reads now does worst. What goes wrong?",
          options: [
            {
              text: "A and B keep the counts they earned earlier, so C and D push each other out.",
              correct: true,
              explanation:
                "A count remembers for too long, and the newest item always has the lowest one. Real caches that count let old counts fade, or keep a small part of the cache for newcomers, where they can prove themselves.",
            },
            {
              text: "C and D are read too rarely to be worth keeping, so the cache is right to drop them.",
              correct: false,
              explanation:
                "They are the only items still being read. Their counts never get to grow, because each is dropped before its next read.",
            },
            {
              text: "Counting takes memory of its own, so there is room for fewer items than before.",
              correct: false,
              explanation:
                "A small counter for each item is cheap. The rule fails here because of what it remembers.",
            },
          ],
        },
      },
      {
        title: "Large and small",
        body: `A cache has 1 GB of memory. A finished report of 100 MB is read ten times an hour. A product takes 1 KB and is read once an hour on average.`,
        design: drawing(`
  data c 0,0.7 Cache: 1 GB
  files r 1.4,0 Report: 100 MB
  files p 1.4,1.4 Product: 1 KB
  c > r : read 10 times an hour
  c > p : read once an hour
`),
        question: {
          prompt: "The cache is full. Is the report worth its place?",
          options: [
            {
              text: "No: 100,000 products fit in the same space and bring far more hits an hour.",
              correct: true,
              explanation:
                "What counts is hits for each megabyte, not for each item. Many caches refuse items above a size for this reason. Large files that are worth keeping belong on a disk or in a CDN.",
            },
            {
              text: "Yes: it is read ten times as often as a product, so it brings ten times the hits.",
              correct: false,
              explanation:
                "Per item, it is. But it takes the room of 100,000 products, and each of those is read too.",
            },
            {
              text: "Yes: it takes long to build again, and saving slow work is what a cache is for.",
              correct: false,
              explanation:
                "That is a good reason to store the finished report somewhere, such as in object storage. Memory is the most expensive place for it.",
            },
          ],
        },
      },
      {
        title: "Expired, or thrown out",
        body: `Items leave a cache in two ways: their [[ttl|time to live]] runs out, or they are pushed out to make room. Here items may live for an hour. The monitoring shows that an item is thrown out after about 40 seconds on average.`,
        design: drawing(`
  service a 0,0.7 App servers
  data c 1.2,0.7 Cache: always full
  data d 2.4,0.7 Database
  a > c : allowed: one hour
  c > d : out after 40 seconds
`),
        question: {
          prompt: "The team wants a better hit rate and suggests a time to live of two hours. What happens?",
          options: [
            {
              text: "Nothing, since hardly any item lives long enough to expire.",
              correct: true,
              explanation:
                "The cache is far too small for what goes through it. More memory helps, or keeping items out that are read only once. Watch both numbers: how many items expire, and how many are pushed out.",
            },
            {
              text: "Items stay twice as long, so more reads find them and the hit rate goes up.",
              correct: false,
              explanation:
                "They would, if they left because they expired. They leave after 40 seconds because something else needs the room.",
            },
            {
              text: "The cache runs out of memory, since it has to hold twice as many items at once.",
              correct: false,
              explanation: "It is full already and stays full. The memory in use does not change.",
            },
          ],
        },
      },
      {
        title: "Things that must not go",
        body: `An app keeps finished pages and the sessions of signed-in users in one cache, which drops what has gone unused the longest. On busy days, users complain that they are signed out while they read a long article.`,
        design: drawing(`
  user u 0,0.7 Reader
  service a 1,0.7 App servers
  data c 2.2,0.7 Pages and sessions
  u > a
  a > c : on busy days: full
`),
        question: {
          prompt: "What is the best fix?",
          options: [
            {
              text: "Keep the sessions in a store of their own, with enough room and nothing thrown out.",
              correct: true,
              explanation:
                "A page can be made again; a session that is gone cannot. The two need different promises, so they need different places. A store that must not lose anything should refuse new items when it is full, and warn long before that.",
            },
            {
              text: "Drop pages at random instead, so that a long read is no longer held against a session.",
              correct: false,
              explanation:
                "Then sessions would be dropped at random as well. The rule does not know which of the two it is looking at.",
            },
            {
              text: "Give the sessions a longer time to live, so that they last through a long article.",
              correct: false,
              explanation:
                "They do not expire, they are pushed out. The time to live does not protect an item from that.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-84-http-caching",
    title: "Caching in browsers and CDNs",
    level: 4,
    summary:
      "The copies a website does not control: how long browsers and CDNs may keep a file, how they ask whether it changed, and how to publish a new version without anyone seeing the old one.",
    concepts: ["http", "caching", "cdn", "ttl", "deployment"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Copies outside your servers",
        body: `The fastest request is the one that is never sent. A browser keeps copies of what it has loaded, and so does a [[cdn|CDN]] on the way. Every answer can say how long, in its [[cacheControl|Cache-Control]] header: **max-age=600** lets both use a copy for ten minutes without asking.

In the diagram, open the page twice. Then publish a version and open it again.`,
        widget: "httpCaching",
        question: {
          prompt:
            "The page was loaded a minute ago and may be kept for ten. A new version comes out. What does the visitor get when they open the page again?",
          options: [
            {
              text: "The old version, from their own browser.",
              correct: true,
              explanation:
                "The browser was told that its copy is good for ten minutes, so it does not ask, and nobody can tell it otherwise. It is the same trade as with any cache: fewer requests, and data that may be old for a while.",
            },
            {
              text: "The new version, since the site has changed.",
              correct: false,
              explanation:
                "The browser would have to ask to find that out, and it was told that it need not.",
            },
            {
              text: "An error, because the versions do not match.",
              correct: false,
              explanation: "Nothing compares them. The browser shows its copy as if nothing had happened.",
            },
          ],
        },
      },
      {
        title: "Has it changed?",
        body: `A copy that is too old is not useless. The origin can send a label with each version, an [[etag|ETag]]. When the browser asks again it sends the label back, and if the version is still the same, the origin answers **304 Not Modified** with no contents.

With **no-cache** a browser does this before every use. Despite the name, it does keep a copy. Try "Keep it, but ask before every use" in the diagram.`,
        widget: "httpCaching",
        question: {
          prompt: "A 300 KB file has not changed, and the server is 100 ms away. What does a 304 save?",
          options: [
            {
              text: "Sending the 300 KB, but not the 100 ms for asking.",
              correct: true,
              explanation:
                "The question still travels there and back. That is worth a lot for large files and slow connections, and little for a small file: there the trip is most of the wait.",
            },
            {
              text: "The whole request.",
              correct: false,
              explanation: "Only a copy that may be used without asking saves the request.",
            },
            {
              text: "Nothing, since the server has to look at the file anyway.",
              correct: false,
              explanation:
                "It has to know the version, which is often cheap, but 300 KB that need not travel is a real saving.",
            },
          ],
        },
      },
      {
        title: "Kept for long, and never old",
        body: `Asking every time is safe but costs a trip. Keeping is fast but can be old. Files that belong to a release, such as scripts, styles and images, can have both: put a fingerprint of the contents in the name, as in **app.3f9a1c.js**, and let everyone keep it for a year.

A new version is then a new name, and no copy of it exists anywhere. Try the last choice in the diagram.`,
        widget: "httpCaching",
        question: {
          prompt: "The HTML page is what names the script. How should the page itself be cached?",
          options: [
            {
              text: "Kept, but checked before every use (no-cache).",
              correct: true,
              explanation:
                "The page is small and must be current, because it leads to everything else. One short question per visit, and all the large files come from the visitor's own disk.",
            },
            {
              text: "For a year too, so that the whole site is fast.",
              correct: false,
              explanation:
                "Then visitors keep a page that names the old script, for up to a year, and a release never reaches them. The page has a fixed address, so its name cannot change.",
            },
            {
              text: "Not at all, on any page.",
              correct: false,
              explanation:
                "That works, but sends the whole page every time, even when a 304 with no contents would do.",
            },
          ],
        },
      },
      {
        title: "The copy you can clear",
        body: `You cannot reach into a visitor's browser, but a CDN lets you remove a copy, called a **purge**. So the two can get different rules: **s-maxage** is for shared caches such as a CDN, and with it **max-age** only counts for browsers. A **max-age** of 0 makes a browser ask before every use, while **no-cache** would make the CDN ask every time too.

In the diagram, choose "Only the CDN keeps it", publish a version, and clear the CDN.`,
        widget: "httpCaching",
        question: {
          prompt: "A news article is read by thousands a minute and corrected now and then. Which rule fits?",
          options: [
            {
              text: "The CDN keeps it for long, browsers ask the CDN each time, and a correction purges it.",
              correct: true,
              explanation:
                "Readers ask an edge nearby, which costs little, and the origin sees almost none of them. When the article is corrected, one purge makes the new text visible to everyone.",
            },
            {
              text: "Browsers keep it for a day, and a correction purges the copy that the CDN has.",
              correct: false,
              explanation:
                "The purge does not reach browsers. Whoever has read the article keeps the uncorrected text for the rest of the day.",
            },
            {
              text: "Nobody keeps it, since it can change at any time and readers must not see an error.",
              correct: false,
              explanation:
                "Then every reader goes all the way to the origin, for a text that is the same for all and changes a few times a day.",
            },
          ],
        },
      },
      {
        title: "Pages that belong to one person",
        body: `A CDN gives everyone who asks for an address the same copy. That is the point of it, and also its danger: a page such as **/account** has one address and different contents for each person.`,
        design: drawing(`
          user ana 0,-0.6 Ana
          user ben 0,0.6 Ben, a minute later
          cdn cdn 1,0 CDN
          service shop 2,0 Shop
          ana > cdn : /account
          ben > cdn : /account
          cdn > shop : asks once
          note 1,0.9 One address, one copy: /account, kept for 600 seconds.
        `),
        question: {
          prompt:
            "By mistake, /account is sent with max-age=600 for everyone, and the CDN keeps it. What happens?",
          options: [
            {
              text: "Someone else opens /account within ten minutes and sees the first person's page.",
              correct: true,
              explanation:
                "The CDN looks at the address, not at who asks. Mark such answers private, so that only the person's own browser may keep them, or no-store, so that nobody does, which suits bank statements and the like. Many CDNs keep nothing with a login cookie, but that is a setting to check, not a law.",
            },
            {
              text: "The page gets slow, since the CDN has to keep a separate copy for each person.",
              correct: false,
              explanation:
                "It is fast, and that is the trouble: the copy is handed out without asking whose it is.",
            },
            {
              text: "Nothing, because the connection is encrypted and the CDN cannot read what it passes on.",
              correct: false,
              explanation:
                "Encryption protects the page on its way. The CDN is one end of that connection and sees everything it passes on.",
            },
          ],
        },
      },
      {
        title: "What counts as the same",
        body: `A cache finds copies by a **key**, normally the full address with everything after the question mark. Sometimes the answer depends on more, such as the reader's language, and a **Vary** header adds that to the key. And sometimes the address holds things that change nothing, such as **?from=newsletter**.`,
        design: drawing(`
          user a 0,-1 Visitor 1
          user b 0,0 Visitor 2
          user c 0,1 Visitor 3
          cdn cdn 1.2,0 CDN
          service shop 2.2,0 Shop
          a > cdn : /sale?ref=8841
          b > cdn : /sale?ref=8842
          c > cdn : /sale?ref=8843
          cdn > shop : ?
          note 1.2,0.9 One campaign, and a link of its own for each person who got the email.
        `),
        question: {
          prompt:
            "A shop's campaign adds a different tracking code to every link: /sale?ref=8841, /sale?ref=8842, and so on. What happens at the CDN?",
          options: [
            {
              text: "Every visitor misses, because each address is a new key, and the origin gets the whole campaign.",
              correct: true,
              explanation:
                "The page is the same, but the cache cannot know that. Tell the CDN to leave such codes out of the key. The opposite mistake is worse: leaving out something that does matter, such as the language, shows people the wrong page.",
            },
            {
              text: "Nothing changes, since the page behind all the links is the same, and the CDN has it.",
              correct: false,
              explanation: "The cache compares addresses, not pages. Two different addresses are two copies.",
            },
            {
              text: "The CDN refuses addresses with a question mark, so visitors of the campaign see an error.",
              correct: false,
              explanation:
                "Some do not keep them unless told to, but they pass them on. Either way the origin does the work.",
            },
          ],
        },
      },
      {
        title: "When the copy runs out",
        body: `Two more directions help at the moment a popular copy gets too old. **stale-while-revalidate=60** lets a cache hand out the old copy for up to 60 seconds more while it fetches a new one behind the scenes. **stale-if-error** lets it do so when the origin is failing.`,
        design: drawing(`
          user readers 0,0 Readers
          cdn cdn 1,0 CDN
          service origin 2,0 Origin
          readers > cdn : 2,000 a second
          cdn > origin : 500 ms to build
          note 1,0.9 The copy of the front page got too old a moment ago.
        `),
        question: {
          prompt:
            "The front page is kept for a minute, and 2,000 people a second ask for it. The origin needs 500 ms to build it. What does stale-while-revalidate change?",
          options: [
            {
              text: "Nobody waits for the new page: all get the old copy for the half second it takes to build.",
              correct: true,
              explanation:
                "Without it, everyone who comes in that half second waits, or all of them go to the origin at once: a [[cacheStampede|cache stampede]]. The price is a page that is a moment older than promised, which a front page can bear and an account balance cannot.",
            },
            {
              text: "The origin builds the page less often, since an old copy counts as fresh for longer.",
              correct: false,
              explanation:
                "It is still fetched about once a minute. What changes is that nobody has to wait for it.",
            },
            {
              text: "Visitors never see an old page, since the CDN checks for a new one before it answers.",
              correct: false,
              explanation:
                "It is the other way round: it allows a slightly old page on purpose, for a limited time.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-08-queues",
    title: "Queues: waiting or failing",
    level: 4,
    summary:
      "What a server's queue is for, why a bigger one cannot fix overload, and why failing fast helps.",
    concepts: ["queues", "overload", "load-shedding", "bursts"],
    unlockedComponents: ["clients", "server"],
    startingDesign: single(2500, 4),
    steps: [
      {
        title: "Overloaded",
        body: `This server gets 2,500 [[rps|requests per second]] but can finish only about 1,670. Requests that find every core busy wait in its [[queue]], which has room for 100.`,
        task: {
          instruction: "Press play and look at the error rate and at the p50 under the latency tile.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `A third of requests fail, and even the ones that succeed take about 60 ms, where 2 ms would be normal. The queue is always full, so every request that gets in waits behind 100 others.`,
        },
      },
      {
        title: "A bigger queue?",
        body: `If requests fail because the queue is full, a bigger queue sounds like the fix.`,
        task: {
          instruction: "Select the server and raise its queue size to 1,000, then watch for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atLeast: 1000 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `Just as many requests fail, and the rest now take about 600 ms. Requests still arrive faster than the server finishes them, so any queue fills up; a bigger one only makes everyone wait longer before the same failures. Real users would give up and [[retry]], adding even more load.`,
          example: queued(2500, 1000),
        },
      },
      {
        title: "Fail fast",
        body: `The opposite choice is a short queue: when the server is overloaded, it turns extra requests away at once. This is [[loadShedding|load shedding]].`,
        task: {
          instruction: "Lower the queue size to 20.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atMost: 20 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The error rate is the same, but the requests that get in now take about 13 ms. A quick error is better than a slow one: the user's app can show a message or try again, and everyone the server does accept gets a fast answer.`,
          example: queued(2500, 20),
        },
      },
      {
        title: "Too short",
        body: `A queue has a real job too. Requests arrive at random moments, so even a server with spare capacity sometimes gets a clump of them at once. The queue holds the clump for a moment instead of refusing it.

Here is the same server at normal traffic, 1,300 requests per second, with room for only 10 requests in its queue.`,
        design: queued(1300, 10),
        task: {
          instruction: "Press play and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 8 },
              { kind: "metric", metric: "errorRate", above: 0.001 },
            ],
          },
          feedback: `Some requests fail, although the server is only about 78% busy on average: now and then a clump finds every core busy and all 10 places taken.`,
        },
      },
      {
        title: "Room for bursts",
        body: `The queue should be long enough to ride out the normal clumps, and no longer.`,
        task: {
          instruction: "Raise the queue size to 50 and watch the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atLeast: 50 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With a little room, nothing fails. That is the balance: a queue smooths out short bursts, but it cannot absorb more traffic than the server can handle. For that, only more capacity helps, and a short queue keeps the overload from slowing down everyone else.`,
          example: single(1300, 4),
        },
      },
    ],
  },
  {
    id: "lesson-09-connection-limits",
    title: "Limits besides busy cores",
    level: 4,
    summary: "How a component that is far from busy can still turn requests away, and why the limit exists.",
    concepts: ["connection-limits", "connection-pools", "bottlenecks"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: limitedDatabase(5),
    steps: [
      {
        title: "Failing while half idle",
        body: `So far, a component failed when its cores were all busy. Here the database has 4 cores and plenty of spare time, yet something is wrong.`,
        task: {
          instruction:
            "Press play, then select the database and look at how busy it is and what it turns away.",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The database is only a little over half busy, yet it refuses close to 200 queries a second, and about 6% of requests fail. Its cores are not the limit: its **max connections** is. It accepts only 5 queries at once, running or waiting, and refuses the rest, so a short clump of queries is enough to hit the limit.`,
        },
      },
      {
        title: "Why the limit exists",
        body: `Every open connection costs a database memory and some work to manage, and too many of them at once make it slower for everyone. So databases cap their connections, and servers share a few reusable ones through a [[connectionPool|connection pool]] rather than opening one per request.

The cap has to fit the traffic, though. Too low, and the database turns work away while it has time to spare.`,
        task: {
          instruction: "Raise the database's max connections to 20.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "maxConnections", atLeast: 20 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The errors are gone, and the database is no busier than before: it simply stopped refusing work it could do. When something fails, check every limit along the way, not only how busy it is. The [[bottleneck]] is whatever runs out first.`,
          example: limitedDatabase(20),
        },
      },
    ],
  },
  {
    id: "lesson-73-serverless",
    title: "Serverless functions",
    level: 4,
    summary:
      "How a serverless function runs one instance per request and bills by use, what a cold start costs at a sudden rise, what instances kept always warm buy, and where its limit and its price stop it.",
    concepts: ["serverless", "cold-starts", "cost"],
    unlockedComponents: [],
    startingDesign: functionApi(20),
    steps: [
      {
        title: "Paid per request",
        body: `A [[serverless|serverless function]] is code the provider runs for you. There are no servers to size: each request gets an instance of its own, and the bill counts requests and the seconds instances run, not machines. Here a quiet internal tool sends 20 requests a second to a function whose work takes about 20 ms.`,
        task: {
          instruction: "Press play and let it run for ten seconds. Look at the cost.",
          done: { kind: "runFor", seconds: 10 },
          feedback: `About $35 a month. Two of the smallest servers, enough to survive one failing, would cost $240 and sit almost idle all day. For light or uneven traffic, paying by use is hard to beat.`,
        },
      },
      {
        title: "Busy all day",
        body: `The same function at 2,000 requests a second costs about $3,500 a month: $0.20 for every million requests, plus every second an instance runs.`,
        question: {
          prompt: "What would servers cost for the same steady 2,000 requests a second?",
          options: [
            {
              text: "Less: about 17 servers of 4 cores do the same work for some $2,000 a month.",
              correct: true,
              explanation:
                "2,000 requests a second at about 24 ms each keep about 48 cores busy. At 70% busy that is 17 servers of 4 cores at $120. At high, steady traffic, paying per request costs more than machines kept busy.",
            },
            {
              text: "More: servers cost more than functions, since they are paid for around the clock.",
              correct: false,
              explanation:
                "Only when they sit idle. A function's price per second of work is higher than a busy server's.",
            },
            {
              text: "The same: the work is the same, and providers price it alike whoever runs it.",
              correct: false,
              explanation:
                "The work is the same, but it is priced differently: per machine-month or per request and second.",
            },
          ],
        },
      },
      {
        title: "A sudden rise",
        body: `An instance that finishes stays warm for a while and takes the next request at once. A request that finds no idle warm instance starts a new one first: a [[coldStart|cold start]], here 500 ms. This function gets 50 requests a second.`,
        design: functionApi(50),
        task: {
          instruction: "Press play. After a few seconds, drag the traffic up to 1,000 requests a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 900 },
              { kind: "nodeMetric", type: "function", metric: "instancesWarm", above: 60 },
            ],
          },
          feedback: `For a moment the p99 jumps past half a second: every request that arrived before enough instances were warm waited for one to start, about 60 of them each second. A second or two later the new instances are warm and the p99 is back under 100 ms, and the card shows far more instances idle and warm than the traffic needs, each started by one waiting request. Servers that scale are slower to react, but a function's users pay the start-up one request at a time.`,
          example: functionApi(1000),
        },
      },
      {
        title: "Kept warm",
        body: `[[provisionedConcurrency|Always-warm instances]] are kept running whether used or not, so a rise starts on them.`,
        design: functionApi(50),
        task: {
          instruction:
            'Select the function and set "Always warm" to 40. Press play, then drag the traffic up to 1,000 requests a second.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "function", field: "alwaysWarm", atLeast: 40 },
              { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 900 },
              { kind: "runFor", seconds: 3 },
              { kind: "metric", metric: "latencyP99Ms", below: 150 },
            ],
          },
          feedback: `No spike: about 24 instances are busy on average at 1,000 requests a second, and 40 warm ones cover the rise. They cost about $11 each a month, $440 in all, at night too. Always-warm instances are a way to pay for being ready, like the spare servers of a group with a low target.`,
          example: functionApi(1000, { alwaysWarm: 40 }),
        },
      },
      {
        title: "The limit",
        body: `Every function has a limit on instances at once, and so does every account. A request that finds them all busy is refused at once: it is [[throttling|throttled]], not queued. Here the limit is 10.`,
        design: functionApi(1000, { maxConcurrency: 10 }),
        task: {
          instruction:
            'Press play. Then select the function and raise "Most at once" until nothing is throttled.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "function", field: "maxConcurrency", atLeast: 40 },
              { kind: "runFor", seconds: 3 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `With 10, six requests in ten were refused. 1,000 requests a second at about 24 ms each keep 24 instances busy on average ([[littlesLaw|Little's law]]), and moments busier than that need more, so 40 is enough. On a real account the limit is shared by every function, so one busy function can throttle another.`,
          example: functionApi(1000, { maxConcurrency: 40 }),
        },
      },
      {
        title: "Many instances, many connections",
        body: `A function that reads from a database usually opens its own connection in each instance.`,
        question: {
          prompt: "Why do functions often overwhelm a database that a few servers used without trouble?",
          options: [
            {
              text: "At a rise, hundreds of new instances each open a connection of their own.",
              correct: true,
              explanation:
                "A database accepts only so many connections, and setting each one up costs it work too. Common fixes are a connection proxy shared by the instances, or a concurrency limit low enough for the database.",
            },
            {
              text: "Functions send larger queries than servers, since they keep nothing in memory.",
              correct: false,
              explanation: "The queries are the same; the number of connections is what changes.",
            },
            {
              text: "Functions run closer to the database, so their queries reach it all at once.",
              correct: false,
              explanation: "They can, and often do. The connections are what need care.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
