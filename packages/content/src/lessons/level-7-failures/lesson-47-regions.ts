import { LessonSchema } from "@sdi/schema";
import { clients, database, edge, loadBalancer, server } from "../../problems/parts";
import { at, cache, design } from "../designs";

/**
 * Users -> DNS -> two regions, east first, each a load balancer with health checks in front of two
 * servers. The DNS checks every 5 seconds and switches after two failed checks.
 */
const twoRegions = (ttlSeconds: number) => {
  const region = (name: string) => [
    { ...loadBalancer(), id: `lb-${name}`, healthCheckIntervalMs: 1000 },
    server(`${name}-1`, 4),
    server(`${name}-2`, 4),
  ];
  return design(
    [
      { ...clients(1000), writeShare: 0 },
      { id: "dns", type: "dns", healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds },
      ...region("east"),
      ...region("west"),
    ],
    [
      edge("users", "dns"),
      edge("dns", "lb-east"),
      edge("dns", "lb-west"),
      edge("lb-east", "east-1"),
      edge("lb-east", "east-2"),
      edge("lb-west", "west-1"),
      edge("lb-west", "west-2"),
    ],
  );
};

/**
 * 3,200 requests a second behind a DNS in front of two regions of different sizes: east has two servers of 4
 * cores, west one. `eastWeight` is east's DNS weight; west's is 1.
 */
const unevenRegions = (routing: "failover" | "weighted", eastWeight = 1) =>
  design(
    [
      { ...clients(3200), writeShare: 0 },
      { id: "dns", type: "dns", routing, healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 30 },
      { ...loadBalancer(), id: "lb-east", healthCheckIntervalMs: 1000, dnsWeight: eastWeight },
      server("east-1", 4),
      server("east-2", 4),
      { ...loadBalancer(), id: "lb-west", healthCheckIntervalMs: 1000 },
      server("west-1", 4),
    ],
    [
      edge("users", "dns"),
      edge("dns", "lb-east"),
      edge("dns", "lb-west"),
      edge("lb-east", "east-1"),
      edge("lb-east", "east-2"),
      edge("lb-west", "west-1"),
    ],
  );

/**
 * Users in North America and in Europe, 500 requests a second each, behind a DNS in front of a region in
 * each place: a load balancer that checks its two servers every second. The DNS checks every 5 seconds,
 * switches after two failed checks, and its answers live 30 seconds.
 */
const twoContinents = (routing: "failover" | "nearest") => {
  const region = (name: string, location: string) => [
    { ...loadBalancer(), id: `lb-${name}`, healthCheckIntervalMs: 1000, location },
    server(`${name}-1`, 4),
    server(`${name}-2`, 4),
  ];
  return design(
    [
      { ...clients(500), id: "users-na", writeShare: 0, location: "north_america" },
      { ...clients(500), id: "users-eu", writeShare: 0, location: "europe" },
      { id: "dns", type: "dns", routing, healthCheckIntervalMs: 5000, unhealthyAfter: 2, ttlSeconds: 30 },
      ...region("na", "north_america"),
      ...region("eu", "europe"),
    ],
    [
      edge("users-na", "dns"),
      edge("users-eu", "dns"),
      edge("dns", "lb-na"),
      edge("dns", "lb-eu"),
      edge("lb-na", "na-1"),
      edge("lb-na", "na-2"),
      edge("lb-eu", "eu-1"),
      edge("lb-eu", "eu-2"),
    ],
  );
};

/**
 * The two continents with nearest routing, each user writing one request in ten, and one database in North
 * America that every server queries. With a cache, it is next to the European servers: unconnected, or
 * connected from both, so they look reads up there first. It is in Europe since only they use it.
 */
const farData = (europeCache: "none" | "unconnected" | "connected") => {
  // Saved places, so a cache nothing connects to yet sits by the European servers.
  const places: Record<string, [number, number]> = {
    "users-na": [0, 0.5],
    "users-eu": [0, 2.5],
    dns: [1, 1.5],
    "lb-na": [2, 0.5],
    "lb-eu": [2, 2.5],
    "na-1": [3, 0],
    "na-2": [3, 1],
    "eu-1": [3, 2],
    "eu-2": [3, 3],
    db: [4, 1],
    "cache-eu": [4, 3],
  };
  const base = twoContinents("nearest");
  const nodes = [
    ...base.nodes.map((node) => ("writeShare" in node ? { ...node, writeShare: 0.1 } : node)),
    { ...database(8), maxConnections: 400, location: "north_america" },
    ...(europeCache === "none" ? [] : [{ ...cache(10_000), id: "cache-eu" }]),
  ].map((node) => ({ ...node, ...at(...places[(node as { id: string }).id]!) }));
  const servers = ["na-1", "na-2", "eu-1", "eu-2"];
  return design(nodes, [
    ...base.edges,
    ...servers.map((id) => edge(id, "db")),
    ...(europeCache === "connected" ? [edge("eu-1", "cache-eu"), edge("eu-2", "cache-eu")] : []),
  ]);
};

/**
 * The two continents with nearest routing, each user writing one request in ten. Each region's servers
 * query a database next to them: the one in North America, and a copy of it in Europe, copied
 * `replication`ly, which takes over after `takeOverAfterSeconds` of North America's being down (0 never).
 * Writes made in Europe are passed on to North America.
 */
const regionalCopy = (replication: "asynchronous" | "synchronous", takeOverAfterSeconds = 0) => {
  const base = twoContinents("nearest");
  const db = (id: string, location: string) => ({ ...database(8), id, maxConnections: 400, location });
  return design(
    [
      ...base.nodes.map((node) => ("writeShare" in node ? { ...node, writeShare: 0.1 } : node)),
      db("db-na", "north_america"),
      { ...db("db-eu", "europe"), replication, takeOverAfterSeconds },
    ],
    [
      ...base.edges,
      edge("na-1", "db-na"),
      edge("na-2", "db-na"),
      edge("eu-1", "db-eu"),
      edge("eu-2", "db-eu"),
      edge("db-na", "db-eu"),
    ],
  );
};

export const REGIONS = LessonSchema.parse({
  id: "lesson-47-regions",
  title: "When a whole region fails",
  level: 7,
  summary:
    "What a second region protects against, and the trade-off between how much data a regional failover loses, how long it takes, and what it costs every write.",
  concepts: ["regions", "failover", "rpo", "rto", "active-active", "dns"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Two numbers for a disaster",
      body: `Spare servers and replicas protect against one machine failing. A whole [[region]] can fail too, from a power or network fault, or a bad change rolled out everywhere at once. Plans for that are judged by two numbers: the [[rpo|RPO]], how much recent data may be lost, and the [[rto|RTO]], how long users may be cut off.

Start with nightly backups copied to another region.`,
      widget: "regions",
      question: {
        prompt: "With nightly backups only, what does losing the region cost?",
        options: [
          {
            text: "Up to a day of writes, and hours to restore the backup.",
            correct: true,
            explanation:
              "On average the last backup is half a day old: at 200 writes a second, millions of writes. And restoring a large database takes hours. Backups protect against losing everything, not against a long outage.",
          },
          {
            text: "A few seconds of writes, and about a minute of downtime.",
            correct: false,
            explanation: "That needs a standby that is kept up to date continuously, not a nightly copy.",
          },
          {
            text: "Nothing, since the backup is safe in the other region.",
            correct: false,
            explanation:
              "Everything written since the backup is gone, and the service is down while it is restored.",
          },
        ],
      },
    },
    {
      title: "A standby region",
      body: `A standby region runs a copy of the database, kept up to date by replication. With asynchronous replication, the main region confirms a write before the standby has it, so the standby trails by its [[replicationLag|replication lag]]. When the main region fails, the standby is promoted and traffic is sent to it.

Pick the asynchronous standby, then try both lags.`,
      widget: "regions",
      question: {
        prompt: "With a 2-second lag, how many confirmed writes are lost when the main region fails?",
        options: [
          {
            text: "About 400: the writes of 2 seconds, at 200 a second.",
            correct: true,
            explanation:
              "Users were told those writes were saved, and they are gone. Synchronous replication avoids this by waiting for the standby before confirming, which adds a cross-region round trip to every write.",
          },
          {
            text: "None: replication copies every one of the writes.",
            correct: false,
            explanation:
              "It copies every write eventually. The ones still on their way when the region fails never arrive.",
          },
          {
            text: "All of the writes since the standby was set up.",
            correct: false,
            explanation: "The standby has everything except the last few seconds.",
          },
        ],
      },
    },
    {
      title: "Why failover takes minutes",
      body: `Even with an up-to-date standby, users wait: health checks must notice the failure, the standby must be promoted, and DNS must point users at the new region. Resolvers may keep the old answer for as long as its [[dnsTtl|DNS TTL]]. Try the two TTLs.`,
      widget: "regions",
      question: {
        prompt: "Why not set the DNS TTL to one second, so users move at once?",
        options: [
          {
            text: "Resolvers would ask again all the time, and some ignore very short TTLs anyway.",
            correct: true,
            explanation:
              "Short TTLs of 30 to 60 seconds are a common compromise. Some setups avoid DNS changes entirely with a global load balancer or anycast addresses that move traffic within seconds.",
          },
          {
            text: "DNS does not allow a TTL under five minutes, to protect its own servers from load.",
            correct: false,
            explanation: "It allows them; the cost is more lookups, and not every resolver honors them.",
          },
          {
            text: "It would not change the downtime, which depends only on how soon it is noticed.",
            correct: false,
            explanation:
              "The TTL is part of the downtime: users keep reaching the dead region until their cached answer expires.",
          },
        ],
      },
    },
    {
      title: "Both regions active",
      body: `In an [[activeActive|active-active]] setup, both regions serve users all the time, each taking writes and replicating them to the other. When one fails, nothing needs promoting: its users are moved to the region already running. Pick it in the diagram.`,
      widget: "regions",
      question: {
        prompt: "Active-active fails over fastest. What new problem does it bring?",
        options: [
          {
            text: "Two users can change the same record in different regions at the same moment.",
            correct: true,
            explanation:
              "With writes in both places and asynchronous replication, conflicting changes are possible. Systems avoid them by giving each record a home region, or resolve them with rules such as last write wins or [[versionVector|version vectors]].",
          },
          {
            text: "It cannot use replication, since each region already takes writes of its own.",
            correct: false,
            explanation: "It replicates in both directions; that is where conflicts come from.",
          },
          {
            text: "It loses more data than a standby does, since both regions have new writes.",
            correct: false,
            explanation:
              "It loses about as much: the writes made in the failed region that had not been copied yet.",
          },
        ],
      },
    },
    {
      title: "Lose a region",
      body: `This design has two regions behind a DNS that sends everyone to east while east passes its checks, every 5 seconds. Users' devices keep the DNS answer for its [[dnsTtl|time to live]], here 300 seconds.`,
      design: twoRegions(300),
      task: {
        instruction:
          "Press play. Then crash east-1 and east-2: select each and press Crash it in the Inspect tab. Watch the DNS and the error rate.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "east-1" },
            { kind: "outage", node: "east-2" },
            { kind: "metric", metric: "errorRate", above: 0.5 },
          ],
        },
        feedback: `Within ten seconds the DNS sends new answers to west. Errors fall only slowly: two minutes later, about three in five requests still fail, because most devices still have the answer that says east. They ask again only when it runs out, spread over five minutes.`,
      },
    },
    {
      title: "A shorter time to live",
      body: `The TTL decides how long a switch takes to reach everyone. Records that may need to fail over are often given 30 to 60 seconds.`,
      task: {
        instruction:
          'Select the DNS and set "Time to live" to 30 s. Crash east-1 and east-2 again if they are not down, and wait about 40 seconds.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "dns", field: "ttlSeconds", atMost: 60 },
            { kind: "outage", node: "east-1" },
            { kind: "outage", node: "east-2" },
            { kind: "runFor", seconds: 45 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `The switch still takes up to ten seconds, and then 30 for the cached answers to run out: about 40 seconds from the crash to no errors, instead of over five minutes. Bring east back, and users return to it the same way after it passes a check.`,
        example: twoRegions(30),
      },
    },
    {
      title: "Why not a TTL of zero?",
      body: `Zero would move every user at the next request.`,
      question: {
        prompt: "Why do services not set the TTL to zero?",
        options: [
          {
            text: "Every request would need a lookup first, and many resolvers keep answers anyway.",
            correct: true,
            explanation:
              "A lookup can take tens of milliseconds. Some providers and devices also ignore very short TTLs. A short TTL is a trade between failing over quickly and looking up often.",
          },
          {
            text: "A TTL of zero is not allowed, since the answer would be too old when it arrives.",
            correct: false,
            explanation: "It is allowed; the cost is in lookups, and in resolvers that do not respect it.",
          },
          {
            text: "It would make the health checks slower, since they would have to ask DNS as well.",
            correct: false,
            explanation:
              "The checks run on their own schedule. The TTL only decides how long users keep an answer.",
          },
        ],
      },
    },
    {
      title: "Users on two continents",
      body: `Half of these users are in North America and half in Europe, and there is a region in each place. But the DNS fails over: it sends everyone to the first region, North America, while it passes its checks. A request from Europe crosses the Atlantic and back, about 90 ms, where the region next door would be about 20 ms away.`,
      design: twoContinents("failover"),
      task: {
        instruction:
          'Press play and look at the p99 latency. Then select the DNS and set "Routing" to Nearest region.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "dns", field: "routing", equals: "nearest" },
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "latencyP99Ms", below: 40 },
          ],
        },
        feedback: `The p99 falls from over 90 ms to under 30: each group of users now reaches the region in its own part of the world. This is [[latencyRouting|latency-based routing]]: the DNS knows where users and regions are, and answers each user with the closest region that passes its checks.`,
        example: twoContinents("nearest"),
      },
    },
    {
      title: "Nearest, and still a failover",
      body: `Routing to the nearest region does not give up failover. Among the regions that pass their checks, the DNS picks the closest.`,
      task: {
        instruction:
          "Crash eu-1 and eu-2: select each and press Crash it in the Inspect tab. Wait about 45 seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "eu-1" },
            { kind: "outage", node: "eu-2" },
            { kind: "runFor", seconds: 45 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
            { kind: "metric", metric: "latencyP99Ms", above: 80 },
          ],
        },
        feedback: `After the switch and the 30-second TTL, the European users are served from North America again: slower, about 90 ms of travel, but working. North America now carries everyone, so each region needs room for the other's users too.`,
      },
    },
    {
      title: "Data in both places",
      body: `With nearest routing, both regions serve users all the time: an [[activeActive|active-active]] setup.`,
      question: {
        prompt: "What does serving every user from their nearest region ask of the data?",
        options: [
          {
            text: "Each region needs the data of its users: copied between regions, or kept in a home region.",
            correct: true,
            explanation:
              "Servers in Europe are no faster for Europeans if every query crosses the ocean to a database in North America. So the data is replicated both ways, with conflicts to resolve, or split so that each user's records live in the region they use.",
          },
          {
            text: "Nothing: only the servers have to be near the users, and the database can stay where it is.",
            correct: false,
            explanation:
              "The servers would then query a database on another continent, and every request would pay that trip, often several times.",
          },
          {
            text: "Every write has to wait for both of the regions, or else the routing does not work at all.",
            correct: false,
            explanation:
              "That is one choice, synchronous replication, and it adds the ocean trip to every write. Many systems replicate asynchronously and accept a short lag.",
          },
        ],
      },
    },
    {
      title: "Servers near, data far",
      body: `Here the regions share one database, in North America. The European servers are in Europe, like their load balancer, so each of their queries crosses the ocean and back, about 90 ms, while the server keeps the request open.`,
      design: farData("none"),
      task: {
        instruction: "Press play and look at the p99 latency.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "latencyP99Ms", above: 110 },
          ],
        },
        feedback: `The p99 is back above 110 ms, worse than sending Europeans to North America in the first place: they now save the trip to the servers but pay it on every query. Servers near the users help only if their data is near too.`,
      },
    },
    {
      title: "A cache in Europe",
      body: `A cache next to the European servers can answer reads it has seen before without crossing the ocean. Here is one, cache-eu, not connected yet.`,
      design: farData("unconnected"),
      task: {
        instruction:
          "Connect eu-1 and eu-2 to cache-eu: it is then in Europe, since only European servers use it. Press play and run for about 20 seconds.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "server", to: "cache", nodes: ["eu-1", "eu-2"] },
            { kind: "runFor", seconds: 15 },
            { kind: "nodeMetric", type: "cache", metric: "hitRate", above: 0.4 },
          ],
        },
        feedback: `About half of the European reads are now answered in Europe, and the average latency drops. The p99 does not: the misses and every write still cross the ocean to the database, and they are more than 1% of requests. A cache hides distance only for reads that repeat.`,
        example: farData("connected"),
      },
    },
    {
      title: "Writes from far away",
      body: `Writes cannot be answered by a cache: they have to reach the database that owns the data.`,
      question: {
        prompt: "How do services keep European users' writes from crossing the ocean?",
        options: [
          {
            text: "They keep each user's records in a home region, here a database in Europe.",
            correct: true,
            explanation:
              "Splitting data by user's region keeps most reads and writes local. What crosses is the rare request that touches another region's users, or a copy kept elsewhere for failover.",
          },
          {
            text: "They make the database faster, so that the time of the trip is won back.",
            correct: false,
            explanation:
              "The query already takes a millisecond or two. The 90 ms is the distance, which no database speed removes.",
          },
          {
            text: "They add more European servers, so that fewer writes wait for a free one.",
            correct: false,
            explanation:
              "More servers each make the same trip. They help when servers are busy, not when requests are slow from traveling.",
          },
        ],
      },
    },
    {
      title: "A copy in Europe",
      body: `Another answer: give Europe a copy of the whole database. db-na copies every change it saves to db-eu, and the European servers read from db-eu. Their writes still have to reach db-na, which owns the data, so db-eu passes them on across the ocean.`,
      design: regionalCopy("asynchronous"),
      task: {
        instruction: "Press play and run for about 10 seconds. Look at db-eu: how far behind is it?",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "database", metric: "staleReadShare", above: 0.01 },
          ],
        },
        feedback: `European reads are answered in Europe now, but the p99 stays around 115 ms: the writes, one in ten European requests, still cross to North America. And each change reaches db-eu only after its trip over, so db-eu runs up to about 45 ms behind, and about 4% of its reads return data that has already changed. That [[replicationLag|replication lag]] is the distance between the regions, not a slow database.`,
      },
    },
    {
      title: "Copy synchronously",
      body: `If North America is lost, the changes still on their way to Europe are lost with it, although their users were told they were saved. Copying synchronously closes that gap: db-na answers a write only once db-eu has it too.`,
      task: {
        instruction: 'Select db-eu and set "Copying" to Synchronous. Run for about 10 seconds.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "replication", equals: "synchronous" },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", above: 180 },
          ],
        },
        feedback: `The p99 jumps to about 205 ms. Every write now waits for its change to cross the ocean and be confirmed, Americans' writes too, which never needed Europe before. In return no confirmed write exists only in North America: losing it loses nothing users were told was saved, an [[rpo|RPO]] of zero.`,
        example: regionalCopy("synchronous"),
      },
    },
    {
      title: "Which to copy how",
      body: `Synchronous copying across regions costs a round trip on every write; asynchronous copying can lose the last moments of writes in a disaster.`,
      question: {
        prompt:
          "A service stores payments and the likes on its posts. How should each be copied to the other region?",
        options: [
          {
            text: "Payments synchronously, since a lost one is costly; likes asynchronously.",
            correct: true,
            explanation:
              "The extra round trip is worth paying where a lost write is expensive and writes are few. Many systems split their data this way, or copy synchronously to a nearby second site and asynchronously to a far region.",
          },
          {
            text: "Both synchronously, since data that a user has saved should never be lost.",
            correct: false,
            explanation:
              "Every like would then wait for the ocean too. For data whose loss hardly matters, that slows every user to protect little.",
          },
          {
            text: "Both asynchronously, since the lag is only some tens of milliseconds.",
            correct: false,
            explanation:
              "The lag is small, but in a disaster those tens of milliseconds of payments are gone after their customers were told they succeeded.",
          },
        ],
      },
    },
    {
      title: "The American database fails",
      body: `So far North America lost its servers. Now its database goes: db-na is the one that saves every write, for both continents.`,
      design: regionalCopy("asynchronous"),
      task: {
        instruction: "Press play. Select db-na and, in the Inspect tab, press Take it down.",
        done: {
          kind: "all",
          conditions: [
            { kind: "outage", node: "db-na" },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `More than half the requests fail. Every American request needs db-na, so all of them fail, and so do the European writes it would have saved. European reads still work: db-eu answers them from its copy. The DNS cannot help, because the American servers are healthy; it is their data that is gone.`,
      },
    },
    {
      title: "Let the copy take over",
      body: `db-eu has almost all the data. It can become the database: save writes itself, and answer the queries that were meant for db-na. Making a copy the new main database is called [[failover|failing over]] to it.`,
      task: {
        instruction:
          'Bring db-na back. Select db-eu and set "Takes over after" to 10 s. Run for a few seconds, then take db-na down again and wait.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "takeOverAfterSeconds", atLeast: 1 },
            { kind: "outage", node: "db-na" },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `For 10 seconds requests failed as before; then db-eu took over and nearly all of them succeed. Those seconds are the [[rto|RTO]]. The American servers still query db-na's address, but the queries now cross the ocean to Europe, so the p99 is about 118 ms instead of about 30. And db-eu's card counts a few writes lost, about five: changes that were on their way when db-na went down. Users were told those were saved. That is the [[rpo|RPO]] of asynchronous copying, the lag at the moment of the failure.`,
        example: regionalCopy("asynchronous", 10),
      },
    },
    {
      title: "Why wait before taking over",
      body: `db-eu waited 10 seconds before taking over. Real systems often wait longer, or ask a person to decide.`,
      question: {
        prompt: "Why not take over the moment db-na stops answering?",
        options: [
          {
            text: "db-na may only look down, and while it still takes writes, the two would disagree.",
            correct: true,
            explanation:
              "Two databases that both believe they are the main one is called [[splitBrain|split brain]], and their writes conflict. Waiting, and checking from more than one place, makes a false alarm less likely. The cost is a longer RTO, and with asynchronous copying every takeover also loses the writes still on their way.",
          },
          {
            text: "The copy needs that time to fetch the last changes, or they would be lost for good.",
            correct: false,
            explanation:
              "It already has everything except the last changes on their way, which never arrive. Waiting does not bring them back.",
          },
          {
            text: "Taking over makes reads in Europe slower, so it should be avoided for short outages.",
            correct: false,
            explanation:
              "European reads were answered by db-eu all along. It is the American queries that get slower, and only because db-na is gone.",
          },
        ],
      },
    },
    {
      title: "Two regions of different sizes",
      body: `Regions are not always the same size. Here east has two servers and west one, and the users have no location, so nearest routing has nothing to go on. With failover, everyone goes to east, which runs almost full while west waits. A third routing shares users out by weight ([[weightedRouting|weighted routing]]): each region's DNS weight says how much of the traffic it gets, compared with the others.`,
      design: unevenRegions("failover"),
      task: {
        instruction:
          "Select the DNS and set Routing to Weighted. Press play and run for about 10 seconds. Both regions have the default weight, 1.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "dns", field: "routing", equals: "weighted" },
            { kind: "runFor", seconds: 10 },
            { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.9 },
          ],
        },
        feedback: `Equal weights send half the users to each region, about 1,600 requests a second each. East's two servers are half busy, but west-1 alone gets as much as both of them and runs about 96% busy, so its queue grows and the p99 rises to roughly 35 to 45 ms.`,
        example: unevenRegions("weighted"),
      },
    },
    {
      title: "Weights that match the sizes",
      body: `A region's weight should match what it can serve. East has twice west's servers.`,
      task: {
        instruction: 'Select lb-east and set its "DNS weight" to 2. Run for about 10 seconds.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "dns", field: "routing", equals: "weighted" },
            { kind: "setting", type: "load_balancer", field: "dnsWeight", atLeast: 2 },
            { kind: "runFor", seconds: 10 },
            { kind: "metric", metric: "latencyP99Ms", below: 15 },
          ],
        },
        feedback: `East now gets two thirds of the users and west one third, and every server is about 64% busy. The p99 falls to about 9 ms. The change did not reach everyone at once: each user kept their cached answer until it ran out, so the shares moved over the 30 seconds of the TTL. If a region fails its checks, its share goes to the others, as with failover.`,
        example: unevenRegions("weighted", 2),
      },
    },
    {
      title: "Moving users carefully",
      body: `Weights also move users on purpose. A team has built a new region and wants it to take half the users eventually.`,
      question: {
        prompt: "How should they start sending users to it?",
        options: [
          {
            text: "Give it a small weight first, such as 1 against 99, and raise it in steps.",
            correct: true,
            explanation:
              "Watch its errors and latency at every step. A problem in the new region then reaches about 1% of users, and setting its weight back to 0 undoes it within one TTL. Sending a small share to something new before everyone is a [[canaryRelease|canary release]].",
          },
          {
            text: "Give it half the weight at once, and let the health checks catch any problem.",
            correct: false,
            explanation:
              "Health checks only see whether servers answer. A region that answers slowly or with wrong results passes them, and half the users would see it.",
          },
          {
            text: "Give it a weight of 0 until it is ready, and then switch the old region to 0.",
            correct: false,
            explanation:
              "A weight of 0 keeps it as a standby, which is useful, but switching everyone at once moves every user onto a region no real traffic has tested.",
          },
        ],
      },
    },
  ],
});
