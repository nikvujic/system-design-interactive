import { type Lesson, LessonSchema } from "@sdi/schema";
import { cache, design, farImages, sharedDatabase, withCache } from "./designs";

/** Level 3: Taking load off the database. */
export const DATABASE_LOAD: Lesson[] = [
  {
    id: "lesson-05-caching",
    title: "Caching",
    level: 3,
    summary: "Taking reads off a database by keeping popular data close at hand.",
    concepts: ["cache", "cache-aside", "hit-rate"],
    unlockedComponents: ["clients", "server", "load_balancer", "database", "cache"],
    startingDesign: sharedDatabase({}),
    steps: [
      {
        title: "Most data is read again and again",
        body: `The database here is overloaded again. Most of its work is reads, and on most sites a small part of the data is asked for over and over: the front page, popular products, a well-known profile.

A [[cache]] is a fast store that keeps copies of data that was read recently, so it does not have to come from the database every time.`,
        task: {
          instruction: "Drag a cache onto the canvas.",
          done: { kind: "node", type: "cache" },
          feedback: `The cache is ready, but no server uses it yet.`,
          example: sharedDatabase({ extraNodes: [cache(10_000)] }),
        },
      },
      {
        title: "Check the cache first",
        body: `Servers use the cache in a pattern called [[cacheAside|cache-aside]]: for a read, a server looks in the cache first. If the data is there, a [[cacheHit|cache hit]], it answers right away. If not, it reads the database and stores the answer in the cache for next time.

Writes still go to the database, and they remove the changed data from the cache so nobody reads an old copy.`,
        task: {
          instruction: "Connect every server to the cache.",
          done: { kind: "connection", from: "server", to: "cache", every: true },
          feedback: `Every server now checks the cache before the database. A server that is not connected would keep sending all its reads to the database.`,
          example: withCache,
        },
      },
      {
        title: "Hit rate",
        body: `The [[hitRate|hit rate]] is the share of lookups that find their data in the cache. Every hit is a query the database does not have to answer.`,
        task: {
          instruction: "Press play and wait until the cache's hit rate is above 50% and the errors are gone.",
          done: {
            kind: "all",
            conditions: [
              { kind: "nodeMetric", type: "cache", metric: "hitRate", above: 0.5 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `The cache holds only a tenth of the data, yet it answers about two thirds of the lookups, because a few items are much more popular than the rest. The database still gets every write and every miss, so it stays busy, but within its limit. For under $30 a month, the cache did what a database twice the size would have.`,
        },
      },
    ],
  },
  {
    id: "lesson-06-read-replicas",
    title: "Read replicas",
    level: 3,
    summary: "Copies of a database that share the reads, and the delay that comes with them.",
    concepts: ["read-replicas", "replication-lag", "stale-reads"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: sharedDatabase({}),
    steps: [
      {
        title: "Copies that answer reads",
        body: `Another way to take reads off a database is to copy it. A [[readReplica|read replica]] is a copy of the database that answers reads. All writes still go to the main database, called the **primary**, which passes each change on to every replica.

Nine in ten requests here only read, so replicas could take most of the load.`,
        task: {
          instruction:
            "Select the database, set its read replicas to 1, and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 1 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `Surprisingly, it got worse. The single replica takes every read and also has to apply every write the primary passes on. That is more work than the primary did on its own, so it turns away even more.`,
          example: sharedDatabase({ replicas: 1 }),
        },
      },
      {
        title: "Enough replicas",
        body: `Replicas share the reads between them, but each one still applies every write. More replicas means less reading work for each.`,
        task: {
          instruction: "Add replicas until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "readReplicas", atLeast: 2 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With three replicas each answers a third of the reads and the errors are gone. Look at the cost: each replica costs as much as the primary, which is why a cache is often the cheaper fix when the same data is read again and again.`,
          example: sharedDatabase({ replicas: 3 }),
        },
      },
      {
        title: "Slightly out of date",
        body: `A change reaches the replicas a moment after the primary takes it. That delay is [[replicationLag|replication lag]]. A read that arrives at a replica during it gets the old value: a [[staleRead|stale read]].`,
        task: {
          instruction: "Keep the simulation running and look at the stale reads on the database.",
          done: { kind: "nodeMetric", type: "database", metric: "staleReadShare", above: 0 },
          feedback: `A small share of reads, about 1 to 2%, returns data that a write has just changed. For a product page that is fine; for a bank balance after a transfer it may not be, so real systems send reads that must be current to the primary.`,
        },
      },
    ],
  },
  {
    id: "lesson-31-cdn-and-object-storage",
    title: "Files, object storage and CDNs",
    level: 3,
    summary:
      "Where photos and videos live, how they get there, and why copies near the user make pages fast.",
    concepts: ["object-storage", "cdn", "caching", "latency"],
    unlockedComponents: ["cdn"],
    startingDesign: design([], []),
    steps: [
      {
        title: "Big files do not belong in the database",
        body: `A photo-sharing app stores millions of photos, a few megabytes each. They are written once, read many times, and never searched by their contents. [[objectStorage|Object storage]] is built for exactly this: it stores files by name, keeps several copies, and costs a fraction of database storage. The database keeps a small row per photo with its owner, caption and the file's name.`,
        question: {
          prompt: "Why keep the photo itself in object storage rather than in a database row?",
          options: [
            {
              text: "Serving large files would use up the database's memory, disk and connections, which the small, frequent queries need.",
              correct: true,
              explanation:
                "A database is tuned for many small reads and writes with indexes and transactions. Megabyte-sized values crowd its cache and make backups and replicas slower, while object storage serves big files cheaply and in parallel.",
            },
            {
              text: "Databases cannot store binary data.",
              correct: false,
              explanation:
                "Most can; it just makes them slower and more expensive at what they are actually for.",
            },
            {
              text: "Object storage is faster for every kind of read.",
              correct: false,
              explanation:
                "Fetching an object usually takes tens of milliseconds, slower than a cached database row. It wins on cost and on serving large files, not on speed for small ones.",
            },
          ],
        },
      },
      {
        title: "Uploading without the app servers",
        body: `If every upload streams through the app servers, a few people uploading videos can keep them busy for minutes. Instead, the app server checks that the user may upload and returns a short-lived signed link. The phone uploads the file straight to object storage with that link, then tells the app server it is done.`,
        question: {
          prompt: "What does uploading directly to object storage with a signed link save?",
          options: [
            {
              text: "The app servers never carry the file, so a slow upload does not tie up a server; they only issue the link and record the result.",
              correct: true,
              explanation:
                "Object storage is built to accept huge numbers of parallel uploads. The signed link expires after a few minutes and allows only that one upload, so access stays controlled.",
            },
            {
              text: "It skips checking who is allowed to upload.",
              correct: false,
              explanation:
                "The check happens when the app server signs the link; the link itself is the proof that the upload was allowed.",
            },
            {
              text: "It makes the file smaller.",
              correct: false,
              explanation:
                "The same bytes are sent either way; the difference is which machines handle them.",
            },
          ],
        },
      },
      {
        title: "Distance costs time",
        body: `Light in fibre covers about 200 km per millisecond. A user in Sydney fetching from a data center in Virginia, roughly 16,000 km away, waits about 160 ms or more for every round trip, and opening a secure connection takes a few round trips before the first byte arrives. A [[cdn|CDN]] keeps copies of files on servers in many cities, so most requests travel a few hundred kilometres instead.`,
        question: {
          prompt:
            "The origin answers in 5 ms. Why does a CDN still make a big difference for users far away?",
          options: [
            {
              text: "Most of the wait is the round trips across the distance, which no amount of server speed can shorten.",
              correct: true,
              explanation:
                "Several round trips of 160 ms dwarf 5 ms of work. An edge server 20 ms away turns those into a few tens of milliseconds, and it also takes load off the origin.",
            },
            {
              text: "CDN servers are faster machines.",
              correct: false,
              explanation: "They are ordinary servers; being close is what makes them fast.",
            },
            {
              text: "It compresses the files.",
              correct: false,
              explanation: "Compression helps a little, but it cannot remove round trips.",
            },
          ],
        },
      },
      {
        title: "Users far away",
        body: `Here users load images straight from object storage. They are 150 ms away from the data center (the users' **network round trip**, a setting on the users), and the storage takes about 30 ms to start answering.`,
        design: farImages(),
        task: {
          instruction: "Press play and look at the latency tiles below the canvas.",
          done: { kind: "metric", metric: "latencyP99Ms", above: 150 },
          feedback: `Half the requests take about 180 ms, and almost all of it is the trip: the storage's own 30 ms is the small part. Making the storage faster could never bring this under 150 ms.`,
        },
      },
      {
        title: "A CDN in front",
        body: `A [[cdn|CDN]] answers from an edge location near the users, here 15 ms away. A file the edge holds is answered there; any other request travels on to the storage (the origin) and back, and the edge keeps the answer for next time.`,
        task: {
          instruction:
            "Drag a CDN onto the canvas. Remove the connection from users to images, then connect users to the CDN and the CDN to images.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "clients", to: "cdn" },
              { kind: "connection", from: "cdn", to: "object_storage" },
              { kind: "nodeMetric", type: "cdn", metric: "hitRate", above: 0.5 },
            ],
          },
          feedback: `The typical request now takes 15 ms instead of 180: the CDN's card shows its [[hitRate|hit rate]], the share answered at the edge. The p99 barely moves, though, because the requests the edge cannot answer still make the long trip.`,
          example: farImages({ capacityItems: 10_000, cacheableShare: 0.8 }),
        },
      },
      {
        title: "Room for every image",
        body: `Two settings hold the hit rate back. The CDN starts by assuming 80% of files are the same for every user (its **cacheable share**), but every one of these images is. And its edge holds 10,000 files, half of the 20,000 images.`,
        task: {
          instruction: "Select the CDN and set its cacheable share to 1 and its size to 20,000.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "cdn", field: "cacheableShare", atLeast: 1 },
              { kind: "setting", type: "cdn", field: "capacityItems", atLeast: 20_000 },
              { kind: "nodeMetric", type: "cdn", metric: "hitRate", above: 0.8 },
            ],
          },
          feedback: `The hit rate climbs past 80% as the edge fills, and keeps climbing: each image misses only the first time it is asked for, then stays for its hour-long time to live. Fewer misses also means fewer requests reach the storage, which is what makes CDNs cheap at scale as well as fast.`,
          example: farImages({ capacityItems: 20_000, cacheableShare: 1 }),
        },
      },
      {
        title: "Changing a file that is cached everywhere",
        body: `A CDN is a [[cache]] spread over the world, with the same question every cache has: what happens when the data changes? A user replaces their profile photo, but copies of the old one sit in hundreds of edge servers until their [[ttl|TTL]] runs out.`,
        question: {
          prompt: "What is the most reliable way to make everyone see the new profile photo right away?",
          options: [
            {
              text: "Store the new photo under a new name, such as one that includes a version or a hash of the contents, and point the profile at it.",
              correct: true,
              explanation:
                "Nobody has the new name cached, so every edge fetches the new file on first request. The old file can stay cached for a year without harm, which is why files are often given very long TTLs.",
            },
            {
              text: "Ask the CDN to delete the old file from every edge server.",
              correct: false,
              explanation:
                "CDNs support this, but it takes time to reach every edge and browsers may still hold their own copy; a new name sidesteps all caches at once.",
            },
            {
              text: "Give all files a TTL of one second.",
              correct: false,
              explanation:
                "Then edges keep going back to the origin, and the CDN no longer saves time or load.",
            },
          ],
        },
      },
      {
        title: "What a CDN does not help",
        body: `CDNs shine for files that are the same for everyone: images, video, scripts, style sheets.`,
        question: {
          prompt: "Which response gains least from a CDN cache?",
          options: [
            {
              text: "A user's own inbox, which is different for every user and changes every minute.",
              correct: true,
              explanation:
                "An edge cannot reuse one user's inbox for anyone else, and it would go stale quickly. Such requests still go to the app servers; a CDN can at most keep the connection to the user short.",
            },
            {
              text: "The site's logo.",
              correct: false,
              explanation:
                "The logo is the same for everyone and rarely changes: an ideal file to cache at the edge.",
            },
            {
              text: "A popular video.",
              correct: false,
              explanation:
                "Large, identical for every viewer and requested by many: this is where a CDN saves the most.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-84-http-caching",
    title: "Caching in browsers and CDNs",
    level: 3,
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
              text: "Browsers keep it for a day, and a correction purges the CDN.",
              correct: false,
              explanation:
                "The purge does not reach browsers. Whoever has read the article keeps the uncorrected text for the rest of the day.",
            },
            {
              text: "Nobody keeps it, since it can change at any time.",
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
              text: "The page is slow, since it is different for each person.",
              correct: false,
              explanation:
                "It is fast, and that is the trouble: the copy is handed out without asking whose it is.",
            },
            {
              text: "Nothing, because the connection is encrypted.",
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
              text: "Nothing changes, since the page is the same.",
              correct: false,
              explanation: "The cache compares addresses, not pages. Two different addresses are two copies.",
            },
            {
              text: "The CDN refuses addresses with a question mark.",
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
              text: "The origin builds the page less often.",
              correct: false,
              explanation:
                "It is still fetched about once a minute. What changes is that nobody has to wait for it.",
            },
            {
              text: "Visitors never see an old page.",
              correct: false,
              explanation:
                "It is the other way round: it allows a slightly old page on purpose, for a limited time.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
