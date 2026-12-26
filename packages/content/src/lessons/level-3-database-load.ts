import { type Lesson, LessonSchema } from "@sdi/schema";
import { cache, farImages, sharedDatabase, withCache } from "./designs";
import { drawing } from "./drawing";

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
    startingDesign: drawing(`
      app phone 0,0 Phone
      service api 1,0 App server
      data db 2,0 Database
      phone > api : asks for a photo
      api > db : who owns it?
      note 2,0.8 A row here is about 200 bytes: owner, caption, and the file's name.
      note 1,0.8 The photo itself is 3 MB, 15,000 times as much. Where should it be?
    `),
    steps: [
      {
        title: "Big files do not belong in the database",
        body: `A photo-sharing app stores millions of photos, a few megabytes each. They are written once, read many times, and never searched by their contents. [[objectStorage|Object storage]] is built for exactly this: it stores files by name, keeps several copies, and costs a fraction of database storage. The database keeps a small row per photo with its owner, caption and the file's name.`,
        question: {
          prompt: "Why keep the photo itself in object storage rather than in a database row?",
          options: [
            {
              text: "Large files would use up the database's memory, disk and connections, which small queries need.",
              correct: true,
              explanation:
                "A database is tuned for many small reads and writes with [[index|indexes]] and [[transaction|transactions]]. Megabyte-sized values crowd its cache and make backups and replicas slower, while object storage serves big files cheaply and in parallel.",
            },
            {
              text: "Databases can store only text and numbers, so a photo would have to be converted first.",
              correct: false,
              explanation:
                "Most can; it just makes them slower and more expensive at what they are actually for.",
            },
            {
              text: "Object storage is faster for every kind of read, since it does nothing except fetch files.",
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
        design: drawing(`
          app phone 0,0 Phone
          service api 1,-0.7 App server
          files store 2,0.7 Object storage
          phone > api : 1 may I upload?
          api > store : 2 signs a link
          phone > store : 3 sends the 200 MB file with that link
          note 0,1.2 The answer to 1 is the signed link. It works for this one file, for a few minutes.
        `),
        question: {
          prompt: "What does uploading directly to object storage with a signed link save?",
          options: [
            {
              text: "The app servers never carry the file: they only issue the link and record the result.",
              correct: true,
              explanation:
                "Object storage is built to accept huge numbers of parallel uploads. The signed link expires after a few minutes and allows only that one upload, so access stays controlled. A slow upload then ties up no server.",
            },
            {
              text: "It skips checking who is allowed to upload, since anyone who has the link may use it.",
              correct: false,
              explanation:
                "The check happens when the app server signs the link; the link itself is the proof that the upload was allowed.",
            },
            {
              text: "It makes the file smaller, since the browser packs it before sending it to storage.",
              correct: false,
              explanation:
                "The same bytes are sent either way; the difference is which machines handle them.",
            },
          ],
        },
      },
      {
        title: "Distance costs time",
        body: `Light in fiber covers about 200 km per millisecond. A user in Sydney fetching from a data center in Virginia, roughly 16,000 km away, waits about 160 ms or more for every round trip, and opening a secure connection takes a few round trips before the first byte arrives. A [[cdn|CDN]] keeps copies of files on servers in many cities, so most requests travel a few hundred kilometers instead.`,
        design: drawing(`
          user sydney 0,0 User in Sydney
          cdn edge 1,-0.8 Edge in Sydney
          files origin 2.4,0 Origin in Virginia
          sydney > edge : a few ms away
          edge > origin : only if it has no copy
          sydney > origin : 16,000 km, 160 ms for each round trip
          note 0,1.1 A new secure connection takes a few round trips before the first byte arrives.
        `),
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
              text: "CDN servers are faster machines than the origin, built only for sending files to users.",
              correct: false,
              explanation: "They are ordinary servers; being close is what makes them fast.",
            },
            {
              text: "It compresses the files, so that far fewer bytes have to cross the long distance.",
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
              text: "Store it under a new name, such as one with a version in it, and point the profile at that.",
              correct: true,
              explanation:
                "Nobody has the new name cached, so every edge fetches the new file on first request. The old file can stay cached for a year without harm, which is why files are often given very long TTLs.",
            },
            {
              text: "Ask the CDN to delete the old file from every edge server as soon as the new one is stored.",
              correct: false,
              explanation:
                "CDNs support this, but it takes time to reach every edge and browsers may still hold their own copy; a new name sidesteps all caches at once.",
            },
            {
              text: "Give all files a time to live of one second, so that no old copy can last longer than that.",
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
              text: "The site's logo, which is tiny, so that sending it from far away costs little time.",
              correct: false,
              explanation:
                "The logo is the same for everyone and rarely changes: an ideal file to cache at the edge.",
            },
            {
              text: "A popular video, which is so large that it fills the space of many smaller files.",
              correct: false,
              explanation:
                "Large, identical for every viewer and requested by many: this is where a CDN saves the most.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
