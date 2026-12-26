import { type Lesson, LessonSchema } from "@sdi/schema";
import {
  cartStore,
  dashboards,
  design,
  historyLoad,
  productSearch,
  shardedShop,
  shopWithReports,
} from "./designs";
import { drawing } from "./drawing";

/** Level 6: Data across machines. */
export const DATA_ACROSS_MACHINES: Lesson[] = [
  {
    id: "lesson-42-sharding",
    title: "Splitting a database into shards",
    level: 6,
    summary:
      "Sharing writes across several databases by splitting the data, and why one very popular item still overloads its shard.",
    concepts: ["sharding", "write-scaling", "hot-keys"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: shardedShop(1),
    steps: [
      {
        title: "Too many writes for one database",
        body: `This shop's database gets 3,000 requests a second, and half of them change data: orders, carts, stock. Its 2 cores cannot keep up.`,
        task: {
          instruction: "Press play and select the database.",
          done: { kind: "metric", metric: "errorRate", above: 0.1 },
          feedback: `About half the requests fail, and the database is fully busy. [[readReplica|Read replicas]] would not save it: half the work is writes, which go to the primary, and every replica has to apply them as well.`,
        },
      },
      {
        title: "Split the data",
        body: `[[sharding|Sharding]] splits the data across several databases, called shards, each with its own cores. Each item lives on exactly one shard, chosen from its key, so a request only goes to the shard holding its item. Writes are shared out as well as reads.`,
        task: {
          instruction: "Select the database and set shards to 4.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "shards", atLeast: 3 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `Every request succeeds, and each shard does part of the work. The small columns on the database show each shard's load, and they are not equal: one is about 77% busy, the others between 40% and 55%. The most popular items take a large share of the requests, and each one lives on a single shard. Two of the busiest happen to share the first shard.`,
          example: shardedShop(4),
        },
      },
      {
        title: "One very popular item",
        body: `Now imagine one product goes viral. The clients' **popularity skew** sets how much the most popular items stand out: at 1.5, the single most popular item gets about 39% of all requests.`,
        task: {
          instruction: "Select the users and set popularity skew to 1.5, keeping 4 shards.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "popularitySkew", atLeast: 1.4 },
              { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
            ],
          },
          feedback: `The shard holding that item is full and refuses requests, while the other three sit at a quarter to a half busy. The database as a whole has plenty of spare capacity; it is in the wrong place. One busy item like this is called a [[hotKey|hot key]].`,
          example: shardedShop(4, 1.5),
        },
      },
      {
        title: "More shards?",
        body: `Adding shards spreads the other items more thinly. Try it.`,
        task: {
          instruction: "Set shards to 8.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "shards", atLeast: 8 },
              { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.9 },
            ],
          },
          feedback: `Twice the cost, and the hot shard is still about 96% busy while most others are under a quarter busy. All requests for one item go to one shard, so no number of shards can split that item's traffic.`,
          example: shardedShop(8, 1.5),
        },
      },
      {
        title: "What does help",
        body: `A hot key needs its own treatment. A [[cache]] in front can answer most reads of the item without reaching the shard. A key whose writes are the problem, such as a like counter, can be split into several keys (likes-1 to likes-10, spread across shards) that are added up when read. And the choice of [[shardKey|shard key]] decides how likely hot keys are in the first place, which the next lesson explores.`,
        question: {
          prompt: "A celebrity's profile is read so often that its shard is overloaded. What helps most?",
          options: [
            {
              text: "Cache the profile, so most reads never reach the shard.",
              correct: true,
              explanation:
                "Reads of one item are exactly what a cache is good at: the item stays in memory and the shard sees only the few reads that miss.",
            },
            {
              text: "Double the number of shards, so each one gets half of the reads.",
              correct: false,
              explanation: "The profile still lives on one shard, which still gets every read of it.",
            },
            {
              text: "Give every shard more cores, so the busy one can keep up.",
              correct: false,
              explanation:
                "That would work, but it pays for extra cores on every shard to help the one that is hot. Caching the item costs far less.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-13-shard-keys",
    title: "Choosing a shard key",
    level: 6,
    summary:
      "Why the shard key matters more than the number of shards, and what the busiest single key does to the worst shard.",
    concepts: ["shard-keys", "hot-keys", "skew"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "A key with many values",
        body: `A [[shardKey|shard key]] decides where data lives, and with it where the traffic goes: every request for a key value lands on the shard holding it. The diagram hashes each value of the chosen key to a shard and adds up the traffic each shard gets.

Start with **user id**: 100,000 users, some much more active than others, as on most sites.`,
        widget: "shardKeys",
        question: {
          prompt: "Sharded by user id over 8 shards, how busy is the busiest shard?",
          options: [
            {
              text: "About a fair share: close to an eighth of the traffic.",
              correct: true,
              explanation:
                "With 100,000 users, even the most active one is a tiny part of the traffic, and hashing mixes busy and quiet users on every shard, so the shares even out.",
            },
            {
              text: "About twice a fair share, because some users are much more active.",
              correct: false,
              explanation:
                "Each shard holds about 12,500 users, so the busy ones average out. One user would have to be a big part of all traffic to tip a shard.",
            },
            {
              text: "It depends on which users signed up first.",
              correct: false,
              explanation:
                "Hashing ignores the order of sign-ups; it scatters user ids across shards as if at random.",
            },
          ],
        },
      },
      {
        title: "A key with few values",
        body: `Now choose **country**. There are only about 60 values, and a few countries have most of the users. Try different numbers of shards.`,
        widget: "shardKeys",
        question: {
          prompt:
            "Sharded by country, even 32 shards leave one shard with about a quarter of all traffic. Why do more shards not help?",
          options: [
            {
              text: "The busiest country's traffic all goes to one shard, and one key value cannot be split.",
              correct: true,
              explanation:
                "The busiest country alone is about 25% of the traffic, so its shard carries at least that much, however many shards there are. The biggest single key value decides the worst shard.",
            },
            {
              text: "Hashing works badly with short text such as country names, which end up close together.",
              correct: false,
              explanation:
                "The hash spreads values fine. The problem is that there are few values and one of them is huge.",
            },
            {
              text: "32 shards are still too few; with 100 shards the busiest one would get about 1%.",
              correct: false,
              explanation:
                "The busiest country's quarter of the traffic still lands on one shard, whatever their number.",
            },
          ],
        },
      },
      {
        title: "Hot keys",
        body: `Even a good key can have a [[hotKey|hot key]]: choose **product, during a flash sale**. One product gets a third of all traffic for a while.`,
        widget: "shardKeys",
        question: {
          prompt: "During the sale, one product's shard is overwhelmed. What helps that shard?",
          options: [
            {
              text: "Split that product's traffic: a cache for its reads, or several keys on different shards.",
              correct: true,
              explanation:
                "A hot key needs its own treatment. A cache takes the reads off the shard, and spreading one item over several keys spreads its writes, at the cost of combining them when reading.",
            },
            {
              text: "Add more shards, so that the busy one has fewer products and gets less of the traffic.",
              correct: false,
              explanation:
                "The hot product is still one key value on one shard; more shards only make every other shard quieter.",
            },
            {
              text: "Shard by product name instead of product id, so that the sale is hashed to another place.",
              correct: false,
              explanation:
                "It is still one product with a third of the traffic, so whatever key identifies it, its shard gets that third.",
            },
          ],
        },
      },
      {
        title: "Choosing well",
        body: `A good shard key has many values with no single value carrying a large part of the traffic, and it matches how the data is read. Queries that include the key go to one shard; queries that do not have to ask every shard and combine the answers, which gets slower as shards are added.

So a chat app might shard messages by conversation id: there are many conversations, and showing one needs only its own shard. Sharding the same messages by date would put all of today's writes on one shard.`,
        design: drawing(`
          service app 0,0.6 Messaging app
          data s1 1.3,-0.6 Shard 1
          data s2 1.3,0.6 Shard 2
          data s3 1.3,1.8 Shard 3
          app > s2 : show conversation 42: one shard
          note 2.1,-0.7 By conversation id: showing one conversation needs only its own shard.
          note 2.1,0.5 A search over all conversations has no key, so it has to ask every shard.
          note 2.1,1.7 By date: every message of today would go to a single shard.
        `),
      },
    ],
  },
  {
    id: "lesson-12-consistent-hashing",
    title: "Sharding and consistent hashing",
    level: 6,
    summary: "Splitting data across machines by key, and adding a machine without moving most of the data.",
    concepts: ["sharding", "consistent-hashing", "virtual-nodes", "rebalancing"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service app 0,0.9 Server
      data s0 1.5,-0.6 Shard 0
      data s1 1.5,0.4 Shard 1
      data s2 1.5,1.4 Shard 2
      data s3 1.5,2.4 Shard 3
      app > s3 : user 42: 4,000,007 mod 4 = 3
      note 0,-0.6 hash(user 42) = 4,000,007. It looks random, and it is the same every time.
    `),
    steps: [
      {
        title: "Too much for one database",
        body: `Replicas help with reads, but every replica holds all of the data and takes every write. When the data or the writes outgrow one machine, the data has to be split: [[sharding]]. Each shard is a database holding part of the data, and a [[shardKey|shard key]], such as a user id, decides which shard a record lives on.

The simplest rule hashes the key, turning it into a number that looks random, and takes it modulo the number of shards: with 4 shards, a key whose hash is 4,000,007 goes to shard 3.`,
      },
      {
        title: "The trouble with hash mod N",
        body: `Hash mod N spreads keys evenly. The trouble comes when N changes. The diagram places 10,000 keys; its last line shows how many would change shard if one more were added.`,
        widget: "consistentHashing",
        question: {
          prompt:
            "Four shards hold 1 TB each, placed by hash mod N. You add a fifth shard. About how much data has to move?",
          options: [
            {
              text: "About 0.8 TB, a fifth of the data.",
              correct: false,
              explanation:
                "That is what the new shard should end up with, but hash mod 5 sends most keys somewhere different from hash mod 4, not only to the new shard.",
            },
            {
              text: "About 3.2 TB, four fifths of the data.",
              correct: true,
              explanation:
                "A key stays put only when its hash gives the same remainder for 4 and 5, about 1 key in 5. The rest, 3.2 of 4 TB, moves, while the system is serving traffic.",
            },
            {
              text: "None: only new keys go to the fifth shard.",
              correct: false,
              explanation:
                "Then reads would look for existing keys on the shard hash mod 5 points to, and not find them there.",
            },
          ],
        },
      },
      {
        title: "A ring instead",
        body: `[[consistentHashing|Consistent hashing]] puts the hash values on a ring. Each server sits at a position on it, and each key belongs to the first server at or after the key's own position, going round. A new server takes over only the keys just before its position; every other key stays where it is.

In the diagram, the marks on the ring are the servers and the longer marks are where the next one would go.`,
        widget: "consistentHashing",
        question: {
          prompt: "On a hash ring, which keys move when a server is added?",
          options: [
            {
              text: "Only the keys between the new server and the position before it, all to the new server.",
              correct: true,
              explanation:
                "Those keys now meet the new server first going round the ring. For every other key, the next server along has not changed.",
            },
            {
              text: "An equal share of keys from every server, so that all of the servers stay balanced.",
              correct: false,
              explanation:
                "With one position per server, the new server takes keys only from its one neighbor. Spreading the take across all servers needs virtual nodes, the next step.",
            },
            {
              text: "Every key, because the ring now has more servers on it and each hash has to be redone.",
              correct: false,
              explanation:
                "That is the hash mod N problem. On the ring, a key's server changes only if the new server lands right before it.",
            },
          ],
        },
      },
      {
        title: "Virtual nodes",
        body: `With one position each, servers land at random spots, so some cover a much longer stretch of the ring than others; the bars show it. Turn on virtual nodes: each server gets 100 positions spread around the ring.`,
        widget: "consistentHashing",
        question: {
          prompt: "What do many positions per server (virtual nodes) improve?",
          options: [
            {
              text: "Each server's share evens out, and a new server takes keys from all of the others.",
              correct: true,
              explanation:
                "Many short stretches average out, so shares come close to equal. And since a server's positions are spread out, the keys it takes over come from every other server.",
            },
            {
              text: "Fewer keys move when a server is added, since each position covers a smaller range.",
              correct: false,
              explanation:
                "On average about 1 key in N + 1 moves either way. With one position, the number depends on where the new server happens to land, which can be far from average; with many positions it stays close to that average. Mostly, virtual nodes change where the moved keys come from.",
            },
            {
              text: "Keys no longer need to be hashed, since every server is found all over the ring.",
              correct: false,
              explanation:
                "Keys are still hashed to find their place on the ring; virtual nodes only change where servers sit.",
            },
          ],
        },
      },
      {
        title: "Where this is used",
        body: `Many distributed databases and caches place data with a hash ring and virtual nodes, so machines can be added or replaced while most data stays put. Even so, adding a machine still copies its fair share of data over the network, and the busiest single key still lives on one shard however the ring is drawn. Choosing the shard key well matters as much as the placement scheme.`,
        design: drawing(`
          data m1 0,0 Machine 1
          data m2 0,1 Machine 2
          data m3 0,2 Machine 3
          data m4 1.4,1 New machine 4
          m1 > m4 : about a quarter of its keys
          m2 > m4 : about a quarter of its keys
          m3 > m4 : about a quarter of its keys
          note 2.2,0.7 With virtual nodes, the new machine takes a little from each. Everything else stays where it is.
          note 1.4,2 One very popular key still lives on one machine.
        `),
      },
    ],
  },
  {
    id: "lesson-93-resharding",
    title: "Adding shards while everyone is working",
    level: 6,
    summary:
      "When to begin, why many small pieces make it easy, copying data that keeps changing, switching over without losing a write, and what to try before any of it.",
    concepts: ["sharding", "resharding", "migrations"],
    unlockedComponents: [],
    startingDesign: drawing(`
  data a 0,0 Shard 1: 2 TB
  data b 0,0.7 Shard 2: 2 TB
  data c 1,0 Shard 3: 2 TB
  data d 1,0.7 Shard 4: 2 TB
  note 2,0.2 Room for 2.5 TB each. 100 GB more on each every month.
`),
    steps: [
      {
        title: "When to begin",
        body: `A database has four [[sharding|shards]]. Each holds 2 TB and can hold 2.5. Each grows by 100 GB a month. Copying half of the data to four new shards takes about a day.`,
        question: {
          prompt: "When should the team begin?",
          options: [
            {
              text: "Now: the shards are full in five months, and the copying is the smallest part of the work.",
              correct: true,
              explanation:
                "500 GB at 100 GB a month are five months. Before the copy come tools, tests and rehearsals, and a full shard is the worst place to learn from. Performance also suffers well before a disk is full.",
            },
            {
              text: "In about five months, since the copying takes a day and work done early is wasted.",
              correct: false,
              explanation:
                "Then the first try happens on shards with no room left, and any delay stops all writes.",
            },
            {
              text: "When queries get slow, since that is the first sign that the shards are really full.",
              correct: false,
              explanation: "By then the shards are overloaded, and copying adds even more work to them.",
            },
          ],
        },
      },
      {
        title: "Many small pieces",
        body: `The simplest rule, hash of the key modulo the number of shards, moves most keys when that number changes. So many systems put a step in between: each key belongs to one of 1,024 **buckets** for good, and a small table says which shard has which bucket.`,
        design: drawing(`
  service k 0,0.7 Customer 8113
  service b 1,0.7 Bucket 417
  data m 2.2,0.7 Table: 417 is on 2
  k > b : hash, never changes
  b > m : look it up
`),
        question: {
          prompt: "Four shards become eight. What changes for customer 8113?",
          options: [
            {
              text: "At most one entry in the table: bucket 417 may now be on another shard.",
              correct: true,
              explanation:
                "The customer stays in the bucket, and the bucket moves as a whole or not at all. 512 of the 1,024 buckets move, one after another, and each move is small. It takes far more buckets than there will ever be shards.",
            },
            {
              text: "The bucket, since the number of shards is part of the hash and has just doubled.",
              correct: false,
              explanation:
                "That is the simple rule. Here the hash only knows the number of buckets, which never changes.",
            },
            {
              text: "Nothing, since the new shards are for new customers and the old ones stay in place.",
              correct: false,
              explanation: "Then the old shards would stay as full as they are.",
            },
          ],
        },
      },
      {
        title: "Copying what keeps changing",
        body: `A bucket of 8 GB takes ten minutes to copy. Its customers go on ordering meanwhile, so the copy is out of date before it is finished.`,
        design: drawing(`
  user u 0,0 Customers
  data o 1.1,0 Old shard
  data n 2.4,0 New shard
  u > o : keep writing
  o > n : copy, ten minutes
  note 1.1,0.8 Some rows change after they were copied.
`),
        question: {
          prompt: "How does the new shard catch up, without stopping the customers?",
          options: [
            {
              text: "After the copy, it applies all changes made since the copy began, taken from the old shard's log.",
              correct: true,
              explanation:
                "The changes of ten minutes are applied in seconds, and those of the seconds in less. This is how a new read replica starts too. When the new shard is only a moment behind, the switch can happen.",
            },
            {
              text: "The copy is repeated until nothing has changed since the time before.",
              correct: false,
              explanation: "With customers at work, something always has.",
            },
            {
              text: "The app writes to both shards from the moment that the copy starts, so none is missed.",
              correct: false,
              explanation:
                "It can work, but a write can fail on one side, and an old row that is copied later can overwrite a newer one. The log has the changes in the right order.",
            },
          ],
        },
      },
      {
        title: "The switch",
        body: `The new shard is a fraction of a second behind. Now the table has to say that bucket 417 is on shard 6. But fifty app servers keep a copy of that table, and not all of them hear of the change at once.`,
        design: drawing(`
  service a 0,0 Server, new table
  service b 0,1.4 Server, old table
  data n 1.5,0 Shard 6: has 417
  data o 1.5,1.4 Shard 2: had 417
  a > n : write for 8113
  b > o : write for 8113
`),
        question: {
          prompt: "A server with the old table sends a write to shard 2. What must happen?",
          options: [
            {
              text: "Shard 2 refuses it and says that the bucket has moved, and the server fetches the new table.",
              correct: true,
              explanation:
                "The shard has to know which buckets it owns. It stops taking writes for the bucket, the last changes go over, and then the table changes. For that moment, writes to this one bucket wait or are repeated: less than a second, for a thousandth of the customers.",
            },
            {
              text: "Shard 2 accepts it, since it still has the data, and passes it on when it has time.",
              correct: false,
              explanation:
                "Then the order is on a shard that nobody reads any more: it is lost, though the customer was told that it was saved.",
            },
            {
              text: "Nothing, if all of the servers are updated with the new table at the same moment.",
              correct: false,
              explanation:
                "Fifty machines never change at exactly the same moment, and one of them may be cut off for a minute.",
            },
          ],
        },
      },
      {
        title: "Proof, then deletion",
        body: `Bucket 417 now lives on shard 6. Its old copy still takes up space on shard 2, which was the reason for the whole effort.`,
        design: drawing(`
  data o 0,0 Shard 2: old copy
  data n 1.5,0 Shard 6: in use
  o > n : the same rows?
  note 0,0.8 Takes up 8 GB.
`),
        question: {
          prompt: "When can the old copy go?",
          options: [
            {
              text: "After comparing rows and checksums of both, and some days without trouble.",
              correct: true,
              explanation:
                "Compare them at the moment of the switch, since afterwards the new one changes. A mistake in the copying shows up in the comparison and not with a customer. Deleting is the one step that cannot be taken back, so it comes last.",
            },
            {
              text: "At once, since space is the reason for the whole move and the copy is finished.",
              correct: false,
              explanation: "If rows are missing, the old copy is the only place that has them.",
            },
            {
              text: "Never, since a second copy on another shard is a backup that costs nothing.",
              correct: false,
              explanation: "It is out of date after a minute, and the shard is as full as before.",
            },
          ],
        },
      },
      {
        title: "Not too fast",
        body: `The four old shards are busy with customers, and now they also have to read out 4 TB. At full speed, 200 MB a second in all, that takes under six hours.`,
        design: drawing(`
  data o 0,0.7 4 old shards, busy
  data n 1.4,0.7 4 new shards
  o > n : 4 TB at 200 MB a second
  note 0,1.5 Customers wait longer while it runs.
`),
        question: {
          prompt: "Customers notice the copying. What is the best pace?",
          options: [
            {
              text: "As fast as the customers' response times allow, slowing down by itself when they rise.",
              correct: true,
              explanation:
                "At 20 MB a second it takes 55 hours, which is fine: nobody is waiting for the end. A limit that follows the response times goes faster at night and steps back at noon. A move that can stop and go on at any bucket has no reason to hurry.",
            },
            {
              text: "Full speed, since a short slow time is better for them than a long one.",
              correct: false,
              explanation:
                "Six hours in which every customer has a slow shop, to save two days that nobody would notice.",
            },
            {
              text: "Only at night, but then at full speed, when hardly any customer is awake.",
              correct: false,
              explanation:
                "It is better than at noon, but customers in other countries are awake, and so are the nightly jobs.",
            },
          ],
        },
      },
      {
        title: "Before any of it",
        body: `More shards mean more machines, and every question that is not about one customer has to ask all of them. So look for something simpler first.`,
        design: drawing(`
  data a 0,0 Orders: 5.6 TB
  data b 0,0.7 All else: 2.4 TB
  note 1,0.1 Three quarters of the orders are older than five months. They are opened a few times a day.
`),
        question: {
          prompt: "What should this team try before it adds shards?",
          options: [
            {
              text: "Move the old orders to cheaper storage, where they can still be looked up.",
              correct: true,
              explanation:
                "4.2 of 8 TB leave the shards. At 400 GB a month in all, that buys more than ten months, and it can be repeated. Other simple steps are larger machines, dropping indexes nobody uses, and moving one large table to a database of its own. Shards stay the answer when the writes, not the old data, are too much.",
            },
            {
              text: "Delete the old orders, since hardly anyone ever opens them.",
              correct: false,
              explanation:
                "Customers and the tax office may still ask for them. They only need a cheaper place.",
            },
            {
              text: "Add read replicas, so that the data is spread over more machines.",
              correct: false,
              explanation: "Each replica holds all of the data. They help with reads, not with space.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-17-replication-modes",
    title: "Replication: leaders and lag",
    level: 6,
    summary:
      "Single-leader, multi-leader and leaderless replication, what each gives up, and why users miss their own changes.",
    concepts: ["replication", "replication-lag", "read-your-writes", "multi-leader", "failover"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service c1 0,0 Single leader: app
      data p 1,0 Primary
      data r1 2,-0.5 Replica 1
      data r2 2,0.5 Replica 2
      c1 > p : all writes
      p > r1 : copies
      p > r2 : copies
      service c2 0,1.6 Multi-leader: app
      data l1 1,1.6 Leader in Europe
      data l2 2,1.6 Leader in America
      c2 > l1 : writes nearby
      l1 > l2 : both ways
      service c3 0,3.2 Leaderless: app
      data n1 1.4,2.6 Replica 1
      data n2 1.4,3.2 Replica 2
      data n3 1.4,3.8 Replica 3
      c3 > n1 : writes
      c3 > n2 : writes
      c3 > n3 : writes
    `),
    steps: [
      {
        title: "Three ways to keep copies",
        body: `Replication keeps copies of the same data on several machines. The designs differ in who may accept writes:

**Single leader:** one primary takes all writes and passes them to [[readReplica|read replicas]], as in the earlier lessons. **Multi-leader:** several replicas accept writes, for example one per [[region]], and pass changes to each other ([[multiLeaderReplication|multi-leader replication]]). **Leaderless:** clients write to several replicas directly and use [[quorum|quorums]], which the next lesson is about.`,
      },
      {
        title: "Where's my comment?",
        body: `With a single leader, writes reach the replicas a moment later ([[replicationLag|replication lag]]). Usually that is a fraction of a second, but under load it can grow to seconds.`,
        design: drawing(`
          user ana 0,0 Ana
          service api 0.75,0 Server
          data primary 1.6,-0.9 Primary
          data replica 2.4,0.7 Replica
          ana > api
          api > primary : 1 saves
          primary > replica : copies
          api > replica : 2 reads the comments
          note 0,0.9 She posts a comment (1) and reloads the page right away (2).
        `),
        question: {
          prompt:
            "A user posts a comment, the page reloads, and their comment is not there. A second reload shows it. What happened?",
          options: [
            {
              text: "The write went to the primary, but the reload read from a replica that had not received it yet.",
              correct: true,
              explanation:
                "The comment was saved. The read just came from a lagging replica, which caught up by the second reload. To the user it looks like the comment vanished.",
            },
            {
              text: "The comment failed to save the first time, and the second reload sent it again.",
              correct: false,
              explanation:
                "Then the second reload would not show it either; it was saved and simply not replicated yet.",
            },
            {
              text: "The browser showed a page that it had cached before the comment was written.",
              correct: false,
              explanation:
                "Possible in general, but here the app read from a replica, and replicas trail the primary.",
            },
          ],
        },
      },
      {
        title: "Reading your own writes",
        body: `Other users seeing the comment a moment late is usually fine. The author not seeing it is not. The guarantee to give them is [[readYourWrites|read-your-writes]].`,
        design: drawing(`
          user ana 0,-0.7 Ana, who wrote
          user others 0,0.7 Everyone else
          service api 1,0 Server
          data primary 2,-0.7 Primary: newest
          data replica 2,0.7 Replica: 1 s behind
          ana > api
          others > api
          api > primary : ?
          api > replica : ?
          note 2,-0.05 The primary could not answer everybody's reads.
        `),
        question: {
          prompt: "Which fix gives the author read-your-writes without slowing the whole system down?",
          options: [
            {
              text: "For a short time after a user writes, send that user's reads to the primary.",
              correct: true,
              explanation:
                "Only the few reads that need the newest data go to the primary. Apps do this by remembering when each user last wrote, or the position of their write in the replication log.",
            },
            {
              text: "Make every write wait until all of the replicas have confirmed that they have it.",
              correct: false,
              explanation:
                "That works, but every write then waits for the slowest replica, and a single unreachable replica stops all writes.",
            },
            {
              text: "Add more replicas, so that each of them has less to do and catches up sooner.",
              correct: false,
              explanation:
                "More replicas share the reads, but each still trails the primary; a read can still land on one that has not caught up.",
            },
          ],
        },
      },
      {
        title: "Waiting for the copies",
        body: `A leader can also wait for followers before confirming a write. **Asynchronous** replication confirms as soon as the leader has the write; **synchronous** replication waits until every follower has it too; **semi-synchronous** waits for one. Try each with the author reloading at once, then put follower 2 under load.`,
        widget: "replication",
        question: {
          prompt:
            "With synchronous replication, what happens to writes when one follower falls 2 seconds behind?",
          options: [
            {
              text: "Every write waits about 2 seconds for it, and if it stops answering, writes stop.",
              correct: true,
              explanation:
                "Synchronous replication makes every copy current at the cost of tying write latency, and [[availability]], to the slowest follower. Semi-synchronous replication is the usual compromise: one follower is always current, so a confirmed write survives the leader failing, while a slow follower only lags.",
            },
            {
              text: "Nothing: a synchronous follower cannot fall behind, since it gets each write at once.",
              correct: false,
              explanation: "The confirmation cannot come before the slowest follower has the write.",
            },
            {
              text: "Writes go on as before, but readers of that follower see data that is 2 seconds old.",
              correct: false,
              explanation:
                "That is the asynchronous trade-off. Synchronous replication avoids stale reads by making the writer wait instead.",
            },
          ],
        },
      },
      {
        title: "More than one leader",
        body: `A company with users in Europe and America can run a leader in each region, so every user writes to one nearby. Each leader passes its changes to the other.`,
        design: drawing(`
          user eu 0,0 User in Europe
          user us 0,1.4 User in America
          data leu 1.3,0 Leader in Europe
          data lus 1.3,1.4 Leader in America
          eu > leu : name it "Budget 2027"
          us > lus : name it "Plans"
          note 2.1,0.3 Both changes arrive at 12:00:00. Each takes about 100 ms to reach the other side.
        `),
        question: {
          prompt:
            "A user in Europe and one in America rename the same shared document at the same moment. What happens?",
          options: [
            {
              text: "Both leaders accept their rename, and the system has to resolve the conflict afterwards.",
              correct: true,
              explanation:
                "Neither leader knew about the other's write when it accepted its own. Systems resolve such conflicts by [[lastWriteWins|last-write-wins]] (losing one rename), by merging, or by keeping both and asking a user.",
            },
            {
              text: "The second rename is refused, just as it would be with only one leader.",
              correct: false,
              explanation:
                "Refusing it would need the leaders to check with each other before accepting a write, which is the delay multi-leader is meant to avoid.",
            },
            {
              text: "Both renames are applied one after the other, and everyone sees the same final name immediately.",
              correct: false,
              explanation:
                "Each leader applies its own rename first and learns of the other's later, so for a while the regions disagree.",
            },
          ],
        },
      },
      {
        title: "What each gives up",
        body: `A single leader gives the simplest reasoning, since one place decides the order of writes, but every write goes to that one machine, possibly far away, and when it fails a replica must be promoted ([[failover]]), during which writes stop. Multi-leader keeps writes fast and available in every region, and gives up a single order: conflicts must be resolved. Leaderless keeps working with some replicas down, and needs quorums and conflict handling of its own.`,
        design: drawing(`
          service api 0,0 Server
          data primary 1.2,-0.7 Primary: down
          data r1 1.2,0.4 Replica 1
          data r2 1.2,1.4 Replica 2
          api > primary : writes
          api > r1 : reads
          api > r2 : reads
          note 2,-0.8 It stopped answering a second ago.
        `),
        question: {
          prompt: "A team's single primary database fails. What happens until failover finishes?",
          options: [
            {
              text: "Reads can continue from replicas, but writes fail until a replica is promoted to primary.",
              correct: true,
              explanation:
                "Replicas still hold the data, so reads go on. Only the primary takes writes, so they stop until a new one is chosen, usually seconds to a minute when automated.",
            },
            {
              text: "Nothing changes: a replica takes over the writes in the instant the primary fails.",
              correct: false,
              explanation:
                "The failure first has to be detected and a replica chosen and promoted; during that window there is no primary.",
            },
            {
              text: "Reads and writes both stop, and what was written since the last backup is lost.",
              correct: false,
              explanation:
                "Replicas have nearly everything. With [[asyncReplication|asynchronous replication]], the last writes the failed primary had not yet passed on can be lost, which is the price of not waiting for replicas on every write.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-11-quorums",
    title: "Quorums: when replicas agree",
    level: 6,
    summary:
      "How databases without a primary decide how many copies a write and a read need, and why R + W > N.",
    concepts: ["leaderless-replication", "quorums", "consistency", "availability"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service client 0,1 Client
      data a 1.3,0 Replica A
      data b 1.3,1 Replica B
      data c 1.3,2 Replica C
      client > a : write
      client > b : write
      client > c : write
      note 2.1,0.6 N = 3 copies. None of them is in charge, and any of them can be slow or down.
    `),
    steps: [
      {
        title: "Copies without a primary",
        body: `The [[readReplica|read replicas]] earlier had a **primary** that took every write. Some databases work without one: [[leaderlessReplication|leaderless replication]]. Every piece of data is kept on several replicas, usually 3, and a client writes to all of them at once and reads from several at once.

Replicas can be slow or down, so a client does not wait for all of them. A write counts once **W** replicas confirm it; a read asks **R** replicas and keeps the newest value it gets back. W and R are the [[quorum|quorums]], and **N** is the number of replicas.`,
      },
      {
        title: "A write and a read",
        body: `In the diagram, the latest write (v2) reached the first W replicas; the rest still hold v1. The read asks the last R replicas, the worst case: the ones least likely to have the write. Change N, W and R and watch what the read can get back.`,
        widget: "quorum",
        question: {
          prompt:
            "N is 3, a write waits for W = 1 confirmation, and a read asks R = 1 replica. A user changes their profile picture and immediately reloads the page. What can happen?",
          options: [
            {
              text: "They always see the new picture at once.",
              correct: false,
              explanation:
                "The write was confirmed by just one replica, and the read may ask a different one that has not received it yet.",
            },
            {
              text: "They may still see the old picture.",
              correct: true,
              explanation:
                "With R + W = 2, not above 3, the replica the read asks can be one the write has not reached yet, so it returns the old value.",
            },
            {
              text: "The write fails, with only one confirmation.",
              correct: false,
              explanation: "W = 1 means one confirmation is enough for the write to succeed.",
            },
          ],
        },
      },
      {
        title: "Make them overlap",
        body: `A read is sure to see the latest write when the replicas it asks must include at least one the write reached. W replicas have the write and R are asked, out of N; if W + R is more than N, the two groups cannot avoid each other. That is the rule **R + W > N**.

Quorums also decide what happens when replicas fail: a write needs W replicas up, a read needs R.`,
        widget: "quorum",
        question: {
          prompt:
            "With N = 3, which setting makes every read see the latest write and keeps both reads and writes working with one replica down?",
          options: [
            {
              text: "W = 3, R = 1",
              correct: false,
              explanation:
                "Reads see every write, but a write needs all three replicas, so one replica down stops all writes.",
            },
            {
              text: "W = 2, R = 2",
              correct: true,
              explanation:
                "2 + 2 = 4 is above 3, so a read always meets the write, and both need only two of the three replicas, so either survives one being down.",
            },
            {
              text: "W = 2, R = 1",
              correct: false,
              explanation: "2 + 1 = 3 is not above 3: the read could ask the one replica the write missed.",
            },
            {
              text: "W = 1, R = 2",
              correct: false,
              explanation: "1 + 2 = 3 is not above 3, so a read can miss the replica that has the write.",
            },
          ],
        },
      },
      {
        title: "Trading reads against writes",
        body: `W and R move work between writes and reads. A higher W makes writes slower and more fragile but lets reads ask fewer replicas; a higher R does the opposite. Many systems pick W = 2, R = 2 with N = 3 as a balance, and adjust for their workload.`,
        widget: "quorum",
        question: {
          prompt:
            "A configuration store is written a few times a day and read thousands of times a second. Reads must never return old values and should ask as few replicas as possible. Which N = 3 setting fits?",
          options: [
            {
              text: "W = 3, R = 1",
              correct: true,
              explanation:
                "Every write reaches all three replicas, so a single replica answers any read with the latest value. Writes fail while a replica is down, which matters little when they are rare.",
            },
            {
              text: "W = 1, R = 3",
              correct: false,
              explanation:
                "Safe, but every read asks all three replicas: the expensive side is the one done thousands of times a second.",
            },
            {
              text: "W = 1, R = 1",
              correct: false,
              explanation: "Cheap for both, but 1 + 1 is not above 3, so reads can return old values.",
            },
          ],
        },
      },
      {
        title: "What the rule does not promise",
        body: `R + W > N promises that a read reaches a replica holding the latest confirmed write. It does not settle everything. Two clients writing the same item at the same moment can leave replicas disagreeing about which value is newest, and many systems then keep the one with the later timestamp, silently dropping the other. A write that failed on some replicas may still be on others. And some systems, under failures, write to stand-in replicas outside the usual N, which weakens the overlap.

So quorums make old reads unlikely and give a clear dial between consistency and [[availability]], but systems that cannot lose an update still need more, such as transactions.`,
        design: drawing(`
          service one 0,0 Client 1: blue
          service two 0,1.5 Client 2: red
          data a 1.4,-0.4 Replica A
          data b 1.4,0.7 Replica B
          data c 1.4,1.8 Replica C
          one > a : 12:00:00.001
          one > b : 12:00:00.001
          two > b : 12:00:00.002
          two > c : 12:00:00.002
          note 2.2,0.5 Both writes reached two of three, so both were confirmed. A holds blue, C holds red.
        `),
      },
    ],
  },
  {
    id: "lesson-36-consistency-models",
    title: "Consistency models",
    level: 6,
    summary:
      "What a read is allowed to return when data has copies: strong, eventual, and the guarantees in between.",
    concepts: ["consistency", "linearizability", "eventual-consistency", "replication", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user alice 0,0 Alice, 12:00:00
      data r1 1.2,0 Replica in Europe
      data r2 1.2,1.4 Replica in Asia
      user bob 0,1.4 Bob, 12:00:01
      alice > r1 : new name: Ali
      bob > r2 : who is this?
      note 2,0.5 The write has finished. There are two copies, but the system should look as if there were one.
    `),
    steps: [
      {
        title: "As if there were one copy",
        body: `Once data has copies, "what does a read return?" needs an answer. The strongest common answer is [[linearizability]]: the system behaves as if there were a single copy, and every read sees the latest write that finished before the read started, whichever replica serves it.`,
        question: {
          prompt:
            "Alice changes her display name; the write finishes. A second later Bob, in another country, loads her profile from a different replica. In a linearizable system, what does Bob see?",
          options: [
            {
              text: "The new name: the write finished before his read began, so his read must reflect it.",
              correct: true,
              explanation:
                "Linearizability is about real time: once a write has finished, no later read anywhere may return the older value. That is what makes it feel like one copy.",
            },
            {
              text: "Either name: it depends on which replica he happens to reach and how far it has come.",
              correct: false,
              explanation:
                "That is allowed under weaker models. Linearizability forbids it once the write has finished.",
            },
            {
              text: "The old name until Alice's replica has sent the change, usually within a second.",
              correct: false,
              explanation: '"Usually" is not a guarantee; linearizability rules out the old name entirely.',
            },
          ],
        },
      },
      {
        title: "Eventually",
        body: `At the other end is [[eventualConsistency|eventual consistency]]: if writes stop, all replicas end up with the same data. Many systems with asynchronous [[readReplica|replicas]] or [[leaderlessReplication|leaderless replication]] offer this by default, because replicas can accept and serve requests without waiting for each other.`,
        design: drawing(`
          user alice 0,0 Alice
          data r1 1,0 Replica 1: new
          data r2 2,-0.6 Replica 2: old
          data r3 2,0.6 Replica 3: old
          alice > r1 : saves
          r1 > r2 : on its way
          r1 > r3 : on its way
          note 1,0.9 When nobody writes for a while, all three end up the same.
        `),
        question: {
          prompt: "What does eventual consistency promise about a read made right after a write?",
          options: [
            {
              text: "Nothing: it may return the new value or an old one, until the replicas have converged.",
              correct: true,
              explanation:
                'There is no bound on "eventually" in the guarantee itself. In practice lag is often milliseconds, but under load or after a failure it can be seconds or more, and the application has to cope.',
            },
            {
              text: "That it returns the new value within one second, or whatever limit the system has set.",
              correct: false,
              explanation:
                "That would be a bounded-staleness guarantee; plain eventual consistency gives no time bound.",
            },
            {
              text: "That it returns an error until the replicas agree, rather than a value that may be old.",
              correct: false,
              explanation:
                "Eventually consistent systems answer from whatever the replica has; refusing would make them less available.",
            },
          ],
        },
      },
      {
        title: "Going back in time",
        body: `Between the two are guarantees that fix the most confusing effects of lag without the cost of a single copy. [[readYourWrites|Read-your-writes]] is one. Here is another situation it does not cover: Bob refreshes a thread and sees a new comment, refreshes again, and the comment is gone.`,
        design: drawing(`
          user bob 0,0.7 Bob
          data r1 1.4,0 Replica 1
          data r2 1.4,1.4 Replica 2
          bob > r1 : 1 sees the new comment
          bob > r2 : 2 the comment is gone
          note 2.2,-0.1 One copy of the comments.
          note 2.2,1.3 Another copy of the comments.
        `),
        question: {
          prompt: "What happened, and what guarantee prevents it?",
          options: [
            {
              text: "The second refresh reached a replica further behind. Monotonic reads prevent it.",
              correct: true,
              explanation:
                "With monotonic reads, once a user has seen a value they never see an older one. Pinning a user to one replica gives this, as long as that replica stays up.",
            },
            {
              text: "The comment was deleted between the two refreshes, and no guarantee prevents that.",
              correct: false,
              explanation:
                "That is possible, but the same pattern appears with no deletion at all, whenever successive reads hit replicas with different lag.",
            },
            {
              text: "The comment had not been saved everywhere yet. Read-your-writes prevents it.",
              correct: false,
              explanation:
                "Read-your-writes covers a user's own writes. Bob never wrote the comment; he only read it.",
            },
          ],
        },
      },
      {
        title: "Answers before questions",
        body: `Carol posts a question and Dave replies. Through replicas with different lag, Erin sees Dave's reply but not yet Carol's question.`,
        design: drawing(`
          user carol 0,0 Carol: Dinner?
          user dave 0,1.4 Dave: Yes, at 8!
          data r 1.4,0.7 Erin's replica
          user erin 2.4,0.7 Erin
          carol > r : still on its way
          dave > r : has arrived
          r > erin : Yes, at 8!
        `),
        question: {
          prompt: "Which guarantee makes sure everyone sees the question before the reply?",
          options: [
            {
              text: "Causal consistency: a write that depends on another is seen after it.",
              correct: true,
              explanation:
                "[[causalConsistency|Causal consistency]] tracks which writes a write could have depended on, and holds a write back on a replica until its causes are there. Unrelated writes may still appear in different orders, which keeps it cheaper than a single copy.",
            },
            {
              text: "Read-your-writes: everyone sees the posts in the order they were written.",
              correct: false,
              explanation:
                "Erin wrote neither post; the problem is the order between two other people's writes.",
            },
            {
              text: "Only linearizability, since nothing weaker says anything about order.",
              correct: false,
              explanation:
                "Linearizability would, but it is more than needed: causal consistency orders exactly the writes that depend on each other.",
            },
          ],
        },
      },
      {
        title: "Paying for strength",
        body: `Stronger guarantees need replicas to coordinate: reading from a leader, or waiting for a [[quorum]]. That adds latency to every request, and during a [[networkPartition|network partition]] a linearizable system must refuse some requests rather than risk answering from a stale side. So real systems choose per feature, not once for everything.`,
        design: drawing(`
          service api 0,0.7 Server
          data leader 1.3,0 Leader
          data near 1.3,1.4 Replica nearby
          api > leader : always right: 90 ms
          api > near : maybe old: 1 ms
          note 2.1,-0.1 A profile picture, a like counter, a username, a news feed: which of them need this?
        `),
        question: {
          prompt: "Which feature most needs a linearizable answer?",
          options: [
            {
              text: "Claiming a username, so that two people can never both get it.",
              correct: true,
              explanation:
                'Two replicas that each say "free" would hand the same name to two people. Uniqueness needs one authority that every claim goes through, such as a single leader or a store backed by [[consensus]].',
            },
            {
              text: "Showing how many likes a post has, since the number changes every second.",
              correct: false,
              explanation:
                "A like count that is a few seconds behind harms no one; eventual consistency is fine and much cheaper.",
            },
            {
              text: "Showing a user's new profile photo to all their friends as soon as it is there.",
              correct: false,
              explanation:
                "Friends seeing the old photo for a moment is harmless; the owner seeing their own change is read-your-writes, not linearizability.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-24-partitions-and-cap",
    title: "Network partitions and CAP",
    level: 6,
    summary: "What a replicated system must give up when its machines cannot reach each other.",
    concepts: ["network-partitions", "cap", "consistency", "availability"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user u1 0,0 Ana in Paris
      data d1 1,0 Copy in Paris
      data d2 2.2,0 Copy in New York
      user u2 1.2,1.4 Ana's bank card, NY
      u1 > d1 : take out 80
      u2 > d2 : take out 80
      note 1.62,-1.1 The line between them is cut. Both copies are running, and both show a balance of 100.
    `),
    steps: [
      {
        title: "When the network splits",
        body: `Replicas talk over a network, and networks fail in a nasty way: a [[networkPartition|network partition]] splits machines into groups that cannot reach each other, while every machine keeps running. Each side cannot tell whether the other side is down or merely unreachable.`,
        question: {
          prompt:
            "Two data centers hold copies of the same accounts and lose the link between them. A user on each side tries to update the same account. A system that puts consistency first will…",
          options: [
            {
              text: "Refuse the update on at least one side until the link is back, so the copies cannot diverge.",
              correct: true,
              explanation:
                "Only a side that can be sure it holds the authoritative copy, such as the one with a majority of replicas, may accept the write. The other side returns errors: it chooses consistency over availability.",
            },
            {
              text: "Accept both updates, and merge the two copies as soon as the link between them is back.",
              correct: false,
              explanation:
                "That keeps both sides available, but for a while the copies disagree; that is the availability choice.",
            },
            {
              text: "Carry on as usual, since a partition does not affect a system that is well built.",
              correct: false,
              explanation:
                "No design avoids the choice. While the sides cannot talk, each must either refuse some requests or risk disagreeing.",
            },
          ],
        },
      },
      {
        title: "The choice",
        body: `The [[cap|CAP theorem]] says that during a partition a replicated system must choose: refuse some requests to stay consistent, or answer all of them and accept that copies may disagree. Which is right depends on what a wrong answer costs.

Try both choices on the diagram, with a customer on each side of the partition booking the last seat, and move replicas from one side to the other.`,
        widget: "partition",
        question: {
          prompt:
            "Which of these is best kept available during a partition, accepting that copies may briefly disagree?",
          options: [
            {
              text: "What a customer has put in a shopping cart",
              correct: true,
              explanation:
                "Letting people keep adding items is worth more than a perfectly consistent cart; if two sides disagree, merging the carts is easy and the user checks the cart before paying.",
            },
            {
              text: "The balance of a bank account in a transfer",
              correct: false,
              explanation:
                "Two sides each allowing a withdrawal could spend the same money twice; refusing some requests is safer.",
            },
            {
              text: "Who gets the last free seat on a flight",
              correct: false,
              explanation: "Both sides could sell it, and only one passenger can sit there.",
            },
          ],
        },
      },
      {
        title: "Not two out of three",
        body: `CAP is often summed up as "choose two of consistency, availability and partition tolerance". That framing misleads.`,
        design: drawing(`
          data d1 0,0 Copy 1
          data d2 1.4,0 Copy 2
          d1 > d2 : fine on 364 days of the year
          data d3 0,1.4 Copy 1
          data d4 1.4,1.4 Copy 2
          note 0.66,1.2 Cut for ten minutes.
          note 2.2,-0.2 Nothing has to be given up here.
        `),
        question: {
          prompt: "What does the choice in CAP actually apply to?",
          options: [
            {
              text: "Only to what happens during a partition; the rest of the time a system can have both.",
              correct: true,
              explanation:
                "Partitions are not optional for a system spread over a network, so the real question is how it behaves when one happens. Without a partition, the trade-off is subtler: keeping replicas in step makes requests wait longer.",
            },
            {
              text: "To every request, all the time: a system is built as one or the other and stays that way.",
              correct: false,
              explanation:
                "When the network is healthy, nothing forces a system to give up consistency or availability.",
            },
            {
              text: "To systems that chose partition tolerance; one that drops it can have both of the others.",
              correct: false,
              explanation:
                "That only works on one machine; once data is on several, the network between them can fail, and the system must decide what to do then.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-27-leader-election",
    title: "Leader election and split brain",
    level: 6,
    summary:
      "How a cluster agrees on one leader, why majorities and odd sizes matter, and how to stop an old leader.",
    concepts: ["leader-election", "majorities", "split-brain", "fencing"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service c1 0,0 Clients
      data old 1,0 Leader
      service c2 0,1.6 Other clients
      data f1 1,1.4 Follower 1
      data f2 1,2.4 Follower 2
      c1 > old : writes
      c2 > f1 : who leads now?
      note 2,-0.1 Cut off from the others, but running. It does not know that anything is wrong.
      note 2,1.6 They hear nothing from the leader. Is it down?
    `),
    steps: [
      {
        title: "Exactly one leader",
        body: `Single-leader replication needs exactly one leader at a time. When it fails, the others must notice and pick a new one, and that is harder than it sounds, because a leader that has stopped answering may not have stopped running.`,
        question: {
          prompt:
            "A leader is cut off from its followers by a network partition but keeps running and serving some clients. The followers elect a new leader. What is the danger?",
          options: [
            {
              text: "Two leaders accept writes at the same time, and their data diverges.",
              correct: true,
              explanation:
                "This is [[splitBrain|split brain]]: each leader believes it is in charge, takes writes the other never sees, and reconciling them later can mean losing some.",
            },
            {
              text: "No leader is left that everyone accepts, so all writes stop until the link is repaired.",
              correct: false,
              explanation:
                "The opposite: there are now two, the old one still running on its side of the partition.",
            },
            {
              text: "The new leader never gets the old one's data, which is lost once the old one stops.",
              correct: false,
              explanation:
                "Missing the last few writes is possible, but the bigger danger is two leaders accepting writes at once.",
            },
          ],
        },
      },
      {
        title: "Majorities",
        body: `Clusters avoid split brain by requiring a [[majority]] for every election: a candidate becomes leader only with votes from more than half of the nodes. Any two majorities share at least one node, and a node votes for one candidate per term, so two leaders cannot both win.`,
        design: drawing(`
          data a 0,0 Node 1
          data b 0,1 Node 2
          data c 1.5,0 Node 3
          data d 1.5,1 Node 4
          data e 2.4,0.5 Node 5
          area Group of 2 : a b
          area Group of 3 : c d e
          note 0,2 The network between the groups is cut. More than half of 5 is 3.
        `),
        question: {
          prompt:
            "A 5-node cluster splits into a group of 2 and a group of 3. Which side can elect a leader and keep accepting writes?",
          options: [
            {
              text: "Only the group of 3, which has a majority.",
              correct: true,
              explanation:
                "3 of 5 is a majority; 2 of 5 is not. The smaller side stops accepting writes until the partition heals, so the data cannot diverge.",
            },
            {
              text: "Both of them, each with a leader of its own.",
              correct: false,
              explanation:
                "That is the split brain majorities prevent: the group of 2 cannot gather 3 votes.",
            },
            {
              text: "Neither, until all 5 can talk again.",
              correct: false,
              explanation:
                "Needing all nodes would make one failure stop the cluster; a majority is enough, and only one side can have it.",
            },
          ],
        },
      },
      {
        title: "Odd sizes",
        body: `Clusters that elect leaders usually have 3, 5 or 7 nodes, rarely 4 or 6.`,
        design: drawing(`
          data a 0,0 Node 1
          data b 0,0.8 Node 2
          data c 0,1.6 Node 3
          area Cluster of 3 : a b c
          data d 1.4,0 Node 1
          data e 1.4,0.8 Node 2
          data f 2.2,0 Node 3
          data g 2.2,0.8 Node 4
          area Cluster of 4 : d e f g
          note 1.4,1.9 A decision needs more than half of the nodes: 2 of 3, or 3 of 4.
        `),
        question: {
          prompt: "Why is a 4-node cluster no better than a 3-node one at surviving failures?",
          options: [
            {
              text: "A majority of 4 is 3, so it still survives only one failed node and costs one more.",
              correct: true,
              explanation:
                "3 nodes need 2 for a majority and survive 1 failure; 4 need 3 and also survive 1. Five survive 2. Even sizes add a machine without adding tolerance, and a 2–2 split leaves neither side with a majority.",
            },
            {
              text: "An even number of nodes makes each vote slower, since ties have to be broken by hand.",
              correct: false,
              explanation:
                "Counting is trivial; what matters is how many nodes can fail while a majority remains.",
            },
            {
              text: "It is better: with every node that is added, a cluster survives one more failure.",
              correct: false,
              explanation:
                "Going from 3 to 4 raises the majority from 2 to 3, so the number of failures survived stays at one.",
            },
          ],
        },
      },
      {
        title: "Stopping the old leader",
        body: `An old leader can be paused instead of dead, for example by a long garbage-collection pause, then wake up still believing it leads and send writes. Each election therefore gets a number that only grows, and the leader includes it with every write: a [[fencingToken|fencing token]].`,
        design: drawing(`
          service old 0,0 Old leader, term 5
          service new 0,1.3 New leader, term 6
          data store 1.4,0.6 Storage
          new > store : write, token 6
          old > store : write, token 5
          note 0,-1.1 Paused for 30 seconds. It wakes up, believes that it still leads, and goes on.
        `),
        question: {
          prompt: "How does a fencing token protect the data from an old leader that wakes up?",
          options: [
            {
              text: "Storage remembers the highest token it has seen and rejects writes with a lower one.",
              correct: true,
              explanation:
                "The new leader's writes carry a higher number, so once storage has seen them, anything from the old leader is refused even if the old leader never learns it was replaced.",
            },
            {
              text: "The old leader compares its token with the new one when it wakes up, and steps down.",
              correct: false,
              explanation:
                "A paused node cannot be relied on to notice in time; the protection has to sit with the storage that accepts the writes.",
            },
            {
              text: "The token encrypts each write, so that only the current leader can make valid ones.",
              correct: false,
              explanation:
                "It is a counter, not a key; its job is ordering leaders, not authenticating them.",
            },
          ],
        },
      },
      {
        title: "In practice",
        body: `Getting this right is subtle, so few teams build it themselves. Consensus algorithms such as Raft and Paxos implement elections and agreement correctly, and coordination services built on them offer leader election and locks that applications can use.`,
        design: drawing(`
          service app1 0,0 Scheduler 1
          service app2 0,1.2 Scheduler 2
          data n1 1.4,-0.3 Node 1
          data n2 1.4,0.6 Node 2
          data n3 1.4,1.5 Node 3
          area Coordination service : n1 n2 n3
          app1 > n2 : may I lead?
          app2 > n2 : may I lead?
          note 2.3,0.4 Three machines agree on one answer, with an algorithm such as Raft.
        `),
      },
    ],
  },
  {
    id: "lesson-81-consensus",
    title: "Consensus: agreeing on one log",
    level: 6,
    summary:
      "How a cluster keeps the same writes in the same order through crashes, which writes can be lost, and what the agreement costs.",
    concepts: ["consensus", "replicated-log", "majorities", "heartbeats"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service leader 0,1 Leader
      data a 1.2,0 Machine A
      data b 1.2,1 Machine B
      data c 1.2,2 Machine C
      leader > a : price = 10, = 12
      leader > b : price = 10, = 12
      leader > c : price = 12, = 10
      note 2,1.8 The same two writes, applied in the opposite order.
    `),
    steps: [
      {
        title: "One log, several machines",
        body: `Electing one leader is half of the job. The machines must also agree on what was written, and in which order, even when the leader stops halfway through. This is [[consensus]].

The usual way is a shared log. The leader adds each write to the end of its own log and copies the log to the others. Machines that apply the same writes in the same order end up with the same data.`,
        question: {
          prompt:
            "Two writes set the same price: first to 10, then to 12. One machine applies them in the opposite order. What happens?",
          options: [
            {
              text: "It ends up with 10 while the others have 12, although it received every write.",
              correct: true,
              explanation:
                "Having all the writes is not enough: the last one applied wins. This is why the machines agree on a log, which fixes the order as well as the contents.",
            },
            {
              text: "Nothing: it has received the same writes, so it ends up with the same data.",
              correct: false,
              explanation:
                "That holds only for writes whose order does not matter, such as adding to a counter. Setting a value depends on which write comes last.",
            },
            {
              text: "It notices that the two came in the wrong order, and swaps them.",
              correct: false,
              explanation:
                "Without an agreed order there is nothing to compare with. The position in the log is what tells a machine which write comes first.",
            },
          ],
        },
      },
      {
        title: "When a write is safe",
        body: `The leader confirms a write to the user once a [[majority]] of the machines has it, itself included.

Try it: write A and copy the log. Then write B and stop machine 1 **before** copying. Elect a new leader and see which of the two writes is still there.`,
        widget: "consensus",
        question: {
          prompt: "Why can the new leader be trusted to have every confirmed write?",
          options: [
            {
              text: "A majority has each write and a majority elects, and nobody votes for an older log.",
              correct: true,
              explanation:
                "Any two majorities share at least one machine. That machine has the write and refuses to vote for a candidate without it, so a candidate that is missing the write cannot win.",
            },
            {
              text: "Every machine has every confirmed write, so it does not matter which one is elected.",
              correct: false,
              explanation:
                "Only a majority does. A machine that was stopped during the copy can be missing it, and must not become the leader until it has caught up.",
            },
            {
              text: "The old leader sends its log to the new one before it stops, as part of the election.",
              correct: false,
              explanation:
                "A crash gives no time for that. The guarantee has to hold even if the old leader never comes back.",
            },
          ],
        },
      },
      {
        title: "The old leader returns",
        body: `Now see what happens to B when machine 1 comes back. As before, write A, copy the log, write B, stop machine 1 and elect. Then write C, start machine 1 and copy the log.

Machine 1 still had B, which nobody else ever received. The leader's log replaces it.`,
        widget: "consensus",
        question: {
          prompt: "B is gone. Did the cluster break its promise to the user who wrote it?",
          options: [
            {
              text: "No: B was never confirmed, so the user's app has to check or try again.",
              correct: true,
              explanation:
                "The promise covers confirmed writes only. An unconfirmed write may survive or disappear, so the app cannot assume either. Retrying is safe when the write carries an [[idempotency|idempotency key]].",
            },
            {
              text: "Yes: a leader had accepted B and written it down, so it had to be kept.",
              correct: false,
              explanation:
                "Being on the leader alone is not enough, because that machine may never return. This is why the leader waits for a majority before it confirms.",
            },
            {
              text: "No: B is not gone, it is added again at the end of the log a little later.",
              correct: false,
              explanation: "The cluster does not bring it back. Whoever sent the write has to send it again.",
            },
          ],
        },
      },
      {
        title: "Too few machines",
        body: `Stop machines 5, 4 and 3, one at a time. After each, write something and copy the log, and see when the cluster can no longer confirm.`,
        widget: "consensus",
        question: {
          prompt: "Three of the five machines are down. What do the other two do?",
          options: [
            {
              text: "They confirm no writes and elect no leader until a third machine returns.",
              correct: true,
              explanation:
                "Two of five is not a majority, and the two cannot tell whether the other three crashed or are carrying on without them. Consensus chooses to stop rather than to risk two different logs.",
            },
            {
              text: "They go on as a cluster of two, in which both have to confirm each write.",
              correct: false,
              explanation:
                "If the other three were only cut off, both groups would confirm writes and the logs would split.",
            },
            {
              text: "They accept writes as before, and confirm them once the others have returned.",
              correct: false,
              explanation:
                "A leader may hold such writes for a while, but the user waits without a confirmation, and in practice the request times out.",
            },
          ],
        },
      },
      {
        title: "Noticing that the leader stopped",
        body: `The leader sends a short message, a [[heartbeat]], to every machine many times a second. A machine that hears nothing for a while assumes that the leader has stopped and asks for votes. Each machine waits a slightly different, random time, so that they rarely ask at the same moment and split the votes.`,
        design: drawing(`
          service leader 0,0.6 Leader
          data a 1.2,0 Machine A
          data b 1.2,1.2 Machine B
          leader > a : I am here
          leader > b : I am here
          note 2,-0.1 Waits for a random time without a message, then asks for votes.
          note 2,1.1 Waits for another random time.
        `),
        question: {
          prompt:
            "The wait is lowered from 1 second to 20 ms, so that a crash is noticed sooner. Messages between the machines sometimes take 50 ms. What happens?",
          options: [
            {
              text: "Healthy leaders are replaced again and again, and writes stop during every election.",
              correct: true,
              explanation:
                "A slow message looks the same as a stopped leader. The wait has to be well above the usual delay between the machines. A longer wait means fewer false alarms and a longer pause after a real crash.",
            },
            {
              text: "Two leaders are elected at the same time and confirm different writes.",
              correct: false,
              explanation:
                "The data stays safe: each election still needs a majority, and so does each confirmed write. What suffers is availability.",
            },
            {
              text: "Only good things: a crash is noticed fifty times sooner than it was before.",
              correct: false,
              explanation:
                "They are, but so are crashes that never happened. Every false alarm costs an election.",
            },
          ],
        },
      },
      {
        title: "What a write costs",
        body: `Every write waits for a majority. The leader sends it to all the followers at once and needs only the quickest of them.`,
        design: drawing(`
          service client 0,1.2 Client
          service leader 1,1.2 Leader
          data a 2.2,-0.3 Follower 1
          data b 2.2,0.7 Follower 2
          data c 2.2,1.7 Follower 3
          data d 2.2,2.7 Follower 4
          client > leader : x = 5
          leader > a : answers after 1 ms
          leader > b : after 2 ms
          leader > c : after 30 ms
          leader > d : after 80 ms
        `),
        question: {
          prompt:
            "A leader has four followers, which answer after 1, 2, 30 and 80 ms. How long does it wait before it can confirm a write?",
          options: [
            {
              text: "2 ms",
              correct: true,
              explanation:
                "Three of the five machines must have the write. The leader is one, so it needs two followers, and the second answer arrives after 2 ms. The slow machines do not hold writes back.",
            },
            {
              text: "80 ms",
              correct: false,
              explanation:
                "That is waiting for all of them, where a single stopped machine would block every write.",
            },
            {
              text: "30 ms",
              correct: false,
              explanation:
                "That is the third follower. With the leader itself, two followers already make three of five.",
            },
          ],
        },
      },
      {
        title: "Where to use it",
        body: `Machines in one place agree within a few milliseconds. When a majority spans continents, every write waits for at least one trip between them. More machines do not make writes faster either, since one leader handles them all and has more copies to send.

So consensus usually guards small, important data: who the leader is, which machine holds which shard, configuration, locks. Databases that use it for all their data split the data into shards and run a separate group of three or five machines for each.

Raft and Paxos are the best-known algorithms. In an interview it is enough to say what needs agreement, that a majority confirms each write, and what happens when the majority is lost.`,
        design: drawing(`
          service app 0,0.8 Servers
          data c1 1.2,-0.4 Machine 1
          data c2 1.2,0.4 Machine 2
          data c3 1.2,1.2 Machine 3
          area Consensus group : c1 c2 c3
          app > c2 : a few a second
          data big 1.2,2.5 All the other data
          app > big : thousands a second
          note 2,0 Every write here waits for two of three machines.
        `),
        question: {
          prompt: "Which of these is the best fit for a consensus cluster?",
          options: [
            {
              text: "The record of which machine is the primary for each database shard.",
              correct: true,
              explanation:
                "It is small, changes rarely, and two different answers would mean two primaries. That is worth a slower write.",
            },
            {
              text: "The page view counters of a large site, with 200,000 updates a second.",
              correct: false,
              explanation:
                "One leader would have to order every update, and a counter that is briefly wrong does little harm. Counting in several places and adding up later fits better.",
            },
            {
              text: "The videos that users upload, so that no copy of them can ever be lost.",
              correct: false,
              explanation:
                "Large files belong in object storage. Sending each one through a log would fill it, and only the record that points to the file needs agreement.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-28-indexes-and-models",
    title: "Indexes and data models",
    level: 6,
    summary:
      "What indexes cost, when a key-value or document store fits better than a relational database, and why large systems copy data.",
    concepts: ["indexes", "relational-databases", "key-value-stores", "denormalization"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service api 0,0 Server
      data orders 1.6,0 orders: 50M rows
      api > orders : orders of customer 42?
      note 1.6,0.8 Row 1: customer 9. Row 2: customer 871. Row 3: customer 42. Row 4: customer 5. And so on.
    `),
    steps: [
      {
        title: "A slow query",
        body: `Without help, a database answers "find all orders of customer 42" by reading every row. An [[index]] is a sorted structure, often a [[bTree|B-tree]], that leads straight to the matching rows.`,
        question: {
          prompt:
            "A query finds orders by customer id in a table of 50 million rows and takes seconds. What is the usual fix?",
          options: [
            {
              text: "Add an index on the customer id, so that it need not read every row.",
              correct: true,
              explanation:
                "The database then reads a few pages of the index and the matching rows, instead of all 50 million rows.",
            },
            {
              text: "Add read replicas, so that the reading is shared by several machines.",
              correct: false,
              explanation:
                "Each replica would still read all 50 million rows for this query; replicas share load, they do not make a query cheaper.",
            },
            {
              text: "Cache the whole table, so that its rows are read from memory instead.",
              correct: false,
              explanation:
                "Scanning 50 million rows in memory is faster than on disk, but still far slower than an index lookup.",
            },
          ],
        },
      },
      {
        title: "Not every column",
        body: `If indexes make reads fast, why not index everything?`,
        design: drawing(`
          service api 0,1 Server
          data t 1,1 orders
          data i1 2.2,-0.4 Index: customer
          data i2 2.2,0.5 Index: date
          data i3 2.2,1.4 Index: status
          data i4 2.2,2.3 Index: country
          api > t : one new order
          t > i1 : one more entry
          t > i2 : one more entry
          t > i3 : one more entry
          t > i4 : one more entry
        `),
        question: {
          prompt: "Why not add an index on every column?",
          options: [
            {
              text: "Every write must update every index, so writes slow down and storage grows.",
              correct: true,
              explanation:
                "Indexes trade write speed and space for read speed. Unused indexes are pure cost. Add them for the queries that run often.",
            },
            {
              text: "Databases allow only one index per table, so it has to be chosen with care.",
              correct: false,
              explanation: "Tables commonly have several; the limit is the cost each one adds to writes.",
            },
            {
              text: "With many indexes, some lag behind the table and can return wrong results.",
              correct: false,
              explanation:
                "The database keeps indexes exactly in step with the table; the cost is work, not correctness.",
            },
          ],
        },
      },
      {
        title: "Choosing a model",
        body: `Relational databases store data in tables with relationships, support joins, flexible queries and transactions across tables. Key-value and document stores keep each item, such as a user's profile, together under one key, and spread easily across many machines, but offer fewer ways to query and combine data.`,
        design: drawing(`
          data u 0,0 users
          data o 1,0 orders
          data p 2,0 products
          u > o : one has many
          o > p : contain
          area Relational: tables that point to each other : u o p
          data k1 0,1.8 user:41
          data k2 1,1.8 user:42
          data k3 2,1.8 user:43
          area Key-value: everything about one user together : k1 k2 k3
        `),
        question: {
          prompt:
            "An app keeps user profiles that are always read and written whole, by user id, at very large scale, with no queries across users. Which fits best?",
          options: [
            {
              text: "A key-value or document store, sharded by user id.",
              correct: true,
              explanation:
                "Every access is one item by its key, which these stores do very well and spread over many machines easily. The relational features would go unused.",
            },
            {
              text: "A relational database with a table for every profile field.",
              correct: false,
              explanation:
                "It works, but every read would join tables to rebuild a profile that is always used whole.",
            },
            {
              text: "A search engine.",
              correct: false,
              explanation:
                "Search engines are for finding items by their contents, not for fetching one item by its id.",
            },
          ],
        },
      },
      {
        title: "Copying on purpose",
        body: `Showing a post with its author's name means combining two records. On one database that is a join; once posts and users live on different shards, it means a second request for every post.`,
        design: drawing(`
          service api 0,0.7 Server
          data posts 1.4,0 Shard 1: posts
          data users 1.4,1.4 Shard 7: users
          api > posts : 1 the 20 newest posts
          api > users : 2 to 21, one per author
          note 2.2,-0.1 Post 88: "Sunny today", by user 42.
          note 2.2,1.3 User 42: Ana. She changes her name about once in five years.
        `),
        question: {
          prompt: "How do large systems usually show each post's author name cheaply?",
          options: [
            {
              text: "Store a copy of the name with each post, and update the copies on the rare rename.",
              correct: true,
              explanation:
                "This [[denormalization]] makes the common read one lookup, at the cost of updating many copies on a rare write and accepting that they may briefly disagree.",
            },
            {
              text: "Join the posts with the users across the shards, each time that a page is read.",
              correct: false,
              explanation:
                "A join across shards means extra network requests on the hottest path, the reading of posts.",
            },
            {
              text: "Show the author's id with the post, and load the name when someone clicks on it.",
              correct: false,
              explanation: "It avoids the problem by making the product worse; users expect names.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-16-storage-engines",
    title: "Storage engines: B-trees and LSM trees",
    level: 6,
    summary: "How databases lay data out on disk, and why one design favors reads and another favors writes.",
    concepts: ["storage-engines", "b-trees", "lsm-trees", "write-amplification"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service query 0,0 Find order 7,212,004
      data index 1,0.9 Index
      data table 2.2,0 Table: 50M rows
      query > table : without an index: reads every row
      query > index : a few steps
      index > table : straight to the row
    `),
    steps: [
      {
        title: "Finding a row without reading everything",
        body: `A database with millions of rows cannot read them all to find one. It keeps an **index**: a structure that leads straight to the row. How that structure is kept on disk decides how fast reads and writes are, and two families dominate: [[bTree|B-trees]] and [[lsmTree|LSM trees]].`,
      },
      {
        title: "B-trees",
        body: `A B-tree keeps keys sorted in fixed-size pages, often 4 to 16 KB, arranged as a tree. Each page points to hundreds of pages below it, so even a billion keys are only about four levels deep. A lookup reads one page per level. An update finds the key's page and rewrites that page in place, after first noting the change in a log so a crash cannot leave the page half-written.`,
        design: drawing(`
          data root 0,1 Root page
          data a 1,0 A to F
          data b 1,1 G to P
          data c 1,2 Q to Z
          data l1 2,0.5 Ga to Gz
          data l2 2,1.5 Ha to Hz
          root > b : Hana?
          b > l1
          b > l2 : Hana?
          root > a
          root > c
          note 0,2 Each page points to hundreds of others. Here are only three.
        `),
        question: {
          prompt: "Why does a B-tree lookup stay fast even with a billion keys?",
          options: [
            {
              text: "Each page points to hundreds of others, so only a few pages have to be read.",
              correct: true,
              explanation:
                "With hundreds of children per page, each level narrows the search a hundredfold or more: four levels of 500 already cover over 60 billion keys.",
            },
            {
              text: "It keeps every key in memory, so that a lookup never has to wait for the disk.",
              correct: false,
              explanation:
                "The upper levels are small enough to stay cached, but the tree as a whole lives on disk; it is the shallow shape that makes lookups cheap.",
            },
            {
              text: "It searches all of its pages at the same time, so their number does not matter.",
              correct: false,
              explanation: "It follows one path from the top page down, reading one page per level.",
            },
          ],
        },
      },
      {
        title: "LSM trees",
        body: `An LSM tree never changes data in place. Writes go to a sorted table in memory and to an append-only log for safety. When the memory table fills up, it is written to disk in one go as a sorted file that is never modified again. Over time there are many such files, and background [[compaction]] merges them, keeping only the newest value of each key.`,
        design: drawing(`
          service w 0,0.5 Writes
          data mem 1,0 Sorted, in memory
          data log 1,1 Log on disk
          data f1 2.2,-0.6 File 3, newest
          data f2 2.2,0.1 File 2
          data f3 2.2,0.8 File 1, oldest
          w > mem : 1 into memory
          w > log : 1 and at the end
          mem > f1 : 2 when full, all at once
          note 2.2,1.5 In the background, files are merged and old values dropped.
        `),
        question: {
          prompt: "Why are writes cheap on an LSM tree?",
          options: [
            {
              text: "A write touches memory and appends to a log; larger files are written later.",
              correct: true,
              explanation:
                "Appending and writing big sorted files is the cheapest thing a disk does. There is no page to find, read and rewrite for each individual write.",
            },
            {
              text: "It keeps new data in memory only, and saves nothing until compaction runs.",
              correct: false,
              explanation:
                "Each write is in the append-only log right away, so it survives a crash; compaction only reorganizes files that are already on disk.",
            },
            {
              text: "It compresses each write very heavily, so that hardly any bytes reach the disk.",
              correct: false,
              explanation:
                "Compression helps both designs. The difference is appending and batching instead of updating pages in place.",
            },
          ],
        },
      },
      {
        title: "The price of cheap writes",
        body: `The same key can be in the memory table and in several files on disk, from different times. A read has to find the newest value.

Try it: press **Write 4** a few times, then read a key that was written early, and "z", which was never written. Turn the Bloom filters on and read "z" again.`,
        widget: "lsmTree",
        question: {
          prompt: "Why can reading a key cost more on an LSM tree than on a B-tree?",
          options: [
            {
              text: "The key may be in memory or in any of several files, checked from newest to oldest.",
              correct: true,
              explanation:
                "A B-tree has one place for each key. An LSM tree keeps a small [[bloomFilter|Bloom filter]] per file to rule files out without opening them, and compaction keeps the number of files down, but reads still do more work, especially for keys that do not exist.",
            },
            {
              text: "The files of an LSM tree are not sorted, so each one has to be read from its start.",
              correct: false,
              explanation:
                "Each file is sorted; the extra work comes from having several files that might hold the key.",
            },
            {
              text: "Compaction locks the files while it runs, and a read has to wait until it is done.",
              correct: false,
              explanation:
                "Files are never modified, so reads continue during compaction; it costs disk bandwidth rather than blocking reads.",
            },
          ],
        },
      },
      {
        title: "What compaction costs",
        body: `Press **Write 4** until there are three files, note how many entries have been written to disk, then press **Compact** and read a key again.`,
        widget: "lsmTree",
        question: {
          prompt: "What did compaction change?",
          options: [
            {
              text: "Reads now check a single file, but every entry kept was written to disk again.",
              correct: true,
              explanation:
                "This rewriting is called write amplification. Real LSM trees compact in levels so that each entry is rewritten a bounded number of times, and they schedule compaction so it does not starve normal reads and writes of disk bandwidth.",
            },
            {
              text: "It made writes cheaper, since there are fewer files that a new entry must go into.",
              correct: false,
              explanation: "Writes still go to memory first; compaction adds disk work on top of them.",
            },
            {
              text: "It threw away older values, so some data was deleted that should have been kept.",
              correct: false,
              explanation:
                "Only values that a newer write had replaced were dropped; a read could never have returned them anyway.",
            },
          ],
        },
      },
      {
        title: "Choosing",
        body: `Neither is better in general. B-trees give predictable reads and are what most relational databases use. LSM trees take very high write rates, which is why many stores built for heavy writes use them, but compaction rewrites data several times in the background and can compete with requests for disk.`,
        design: drawing(`
          service sensors 0,0 100,000 sensors
          data store 1.2,0 Measurements
          user team 2.2,0 On-call engineer
          sensors > store : 3 million a second
          store > team : the last hour
          note 1.2,0.9 Nearly everything that happens here is a write, and nothing is ever changed.
        `),
        question: {
          prompt:
            "A monitoring system stores millions of measurements per second and reads them back occasionally, mostly the recent ones. Which storage engine fits?",
          options: [
            {
              text: "An LSM tree.",
              correct: true,
              explanation:
                "Writes dominate by far. Appending them is what an LSM tree does best, and recent data is likely still in memory or in the newest files.",
            },
            {
              text: "A B-tree.",
              correct: false,
              explanation:
                "Each of millions of writes a second would find and rewrite a page somewhere on disk; the reads it would speed up are rare.",
            },
            {
              text: "Either of them.",
              correct: false,
              explanation:
                "At millions of writes a second, how a write reaches disk is exactly where the two differ most.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-35-bloom-filters",
    title: "Bloom filters",
    level: 6,
    summary:
      'A few bits per item that answer "definitely not here" or "maybe here", and save a disk read or a network call when the answer is no.',
    concepts: ["bloom-filters", "probabilistic-data-structures", "storage-engines", "caching"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: 'A fast "no"',
        body: `Many systems spend effort looking for things that are not there: an [[lsmTree|LSM tree]] checking file after file for a key that was never written, or a sign-up form checking whether a name is taken. A [[bloomFilter|Bloom filter]] answers such questions from memory, using a few bits per item.

It is an array of bits, all 0 at first, and a few hash functions. Adding an item sets the bit at each of its hash positions to 1. Looking an item up checks those same bits. Try it below: look up a name from the list, then one that is not.`,
        widget: "bloomFilter",
        question: {
          prompt: "The filter says a name is definitely not in the set. Can that be wrong?",
          options: [
            {
              text: "No. Had the name been added, all of its bits would have been set.",
              correct: true,
              explanation:
                'A single 0 among an item\'s bits proves it was never added. That is what makes the filter useful: a "no" can be trusted and the expensive lookup skipped.',
            },
            {
              text: "Yes, if another name has the same hash and has taken its bits.",
              correct: false,
              explanation:
                "Shared bits can only make a missing name look present, never a present one look missing.",
            },
            {
              text: "Yes, about as often as the filter gives a false positive.",
              correct: false,
              explanation: "Bloom filters have false positives but no false negatives.",
            },
          ],
        },
      },
      {
        title: "Maybe",
        body: `With 4 bits per name and 2 hash functions, press "Find a false positive": it tries names that were never added until the filter calls one "may be in the set". The widget also measures how often that happens over 2,000 names that were never added.`,
        widget: "bloomFilter",
        question: {
          prompt: 'Why does the filter sometimes say "maybe" for a name that was never added?',
          options: [
            {
              text: "Other names happened to set every one of its bits.",
              correct: true,
              explanation:
                "The more bits are set, the likelier a new name lands only on 1s. That is a false positive, and it costs only the lookup the filter was meant to save.",
            },
            {
              text: "The filter also remembers names that were only looked up.",
              correct: false,
              explanation: "Looking up never changes any bit; only adding does.",
            },
            {
              text: "The hash function is broken, since a good one is never wrong.",
              correct: false,
              explanation:
                "Even perfect hash functions give false positives: the filter has far fewer bits than it would need to tell every possible name apart.",
            },
          ],
        },
      },
      {
        title: "Tuning",
        body: `Two settings decide the false-positive rate: bits per item and the number of hash functions. Raise the bits per name and watch the rate drop. Then, at 4 bits per name, try 1 to 8 hash functions.`,
        widget: "bloomFilter",
        question: {
          prompt: "At 4 bits per name, why do 6 hash functions give more false positives than 3?",
          options: [
            {
              text: "Each name sets more bits, so the array fills up with 1s sooner.",
              correct: true,
              explanation:
                "More hash functions mean more bits must all be 1 for a false positive, but also many more 1s. The best number is about 0.7 times the bits per item. At 10 bits per item and 7 hash functions, false positives are under 1%: a million keys need about 1.2 MB.",
            },
            {
              text: "Computing twice as many hashes for each name leads to more mistakes.",
              correct: false,
              explanation: "That costs time, not accuracy; the rate itself goes up because the bits fill.",
            },
            {
              text: "With so many of them, the hash functions collide with each other.",
              correct: false,
              explanation:
                "They can share a position for one item, but that is rare and minor; the main effect is the array filling with 1s.",
            },
          ],
        },
      },
      {
        title: "What it cannot do",
        body: `A Bloom filter only answers "maybe" or "no". It cannot list what it holds, and it cannot forget.`,
        design: drawing(`
          data ana 0,0 Ana
          data ben 0,1.4 Ben
          data bits 1.4,0.7 0 1 0 1 1 0 0 1
          ana > bits : bits 2, 4 and 8
          ben > bits : bits 4, 5 and 8
          note 2.2,0.5 To remove Ana, somebody sets her three bits back to 0. Is Ben still there?
        `),
        question: {
          prompt: "Why can't a name be removed by setting its bits back to 0?",
          options: [
            {
              text: "Other names may share those bits and would then look as if they were absent.",
              correct: true,
              explanation:
                "The filter would then lie in the one direction it promises never to. Variants that keep a small counter per position instead of a bit support removal, at several times the memory.",
            },
            {
              text: "Bits in memory cannot be changed one by one after they have been written.",
              correct: false,
              explanation: "They can; the problem is that bits are shared between items.",
            },
            {
              text: "It would take too long to find out which of the bits belong to the name.",
              correct: false,
              explanation: "Finding them is as quick as a lookup; it is clearing them that is unsafe.",
            },
          ],
        },
      },
      {
        title: "Where they pay off",
        body: `A service looks up products by ID through a [[cache]] in front of its database. A scraper starts requesting millions of random IDs that do not exist. Every request misses the cache and reaches the database.`,
        design: drawing(`
          user bot 0,0 Scraper
          service api 1,0 Product pages
          data cache 2,-0.7 Cache
          data db 2,0.7 Database
          bot > api : /product/x9f3...
          api > cache : not here
          api > db : not here either
          note 0,0.9 Millions of ids that were never given to a product. Each costs a query.
        `),
        question: {
          prompt: "How can a Bloom filter help here?",
          options: [
            {
              text: 'A filter of all existing IDs answers "not found" without asking the database.',
              correct: true,
              explanation:
                "Nearly all random IDs get a definite no from memory. The few false positives still reach the database, which answers them correctly. The filter has to learn new IDs as products are added.",
            },
            {
              text: "Store the products themselves in the filter, so that it answers every lookup.",
              correct: false,
              explanation: "A filter holds no data, only bits saying whether something might be present.",
            },
            {
              text: 'It does not: caching the "not found" answers does the same with less effort.',
              correct: false,
              explanation:
                "Caching misses helps when the same missing IDs repeat. Random IDs rarely repeat, so each one would still miss once and fill the cache with junk.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-15-lost-updates",
    title: "Transactions and lost updates",
    level: 6,
    summary:
      "How two correct transactions running at once can lose an update, and the ways databases prevent it.",
    concepts: ["transactions", "isolation-levels", "lost-updates", "locking"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Two at once",
        body: `A [[transaction]] groups reads and writes so they succeed or fail together. Each one can be perfectly correct alone and still go wrong when another runs at the same moment.

In the diagram, transaction A adds 50 to a balance of 100 and B adds 20, at the same time. Each reads the balance, adds its amount, and writes the result. Step through it with **Next step**.`,
        widget: "lostUpdate",
        question: {
          prompt: "The balance ends at 120 instead of 170. What went wrong?",
          options: [
            {
              text: "Both read 100 before either wrote, so B's total left out what A had added.",
              correct: true,
              explanation:
                "B's 120 is based on the 100 it read earlier, and overwrites A's 150. A's +50 disappears without any error: a [[lostUpdate|lost update]].",
            },
            {
              text: "A's write failed without an error, so only the change made by B was stored.",
              correct: false,
              explanation: "A's write succeeded and the balance was 150 for a moment, until B overwrote it.",
            },
            {
              text: "The database added the two numbers wrongly, since both arrived at once.",
              correct: false,
              explanation:
                "The database stored exactly what each transaction wrote; the transactions computed from a stale value.",
            },
          ],
        },
      },
      {
        title: "Isolation levels",
        body: `Databases offer [[isolationLevel|isolation levels]] that decide how much transactions running at once can see of each other. Many use **read committed** by default: a transaction only sees committed data, but that does not stop a read-then-write like the one above from losing an update. Some databases detect lost updates at stricter levels and abort one of the transactions; others do not, so it is worth checking what yours does.

The strictest level, **serializable**, makes transactions behave as if they ran one after another. It prevents this and subtler problems, at the cost of transactions waiting for each other or being aborted and retried.`,
        design: drawing(`
          service t1 0,0 Transaction 1
          service t2 0,1.3 Transaction 2
          data row 1.4,0.6 Stock: 5
          t1 > row : reads 5, writes 4
          t2 > row : reads 5, writes 4
          note 2.2,-0.1 Read committed: each saw only saved data. Two were sold, and the stock is 4.
          note 2.2,1.2 Serializable: as if one had finished before the other began.
        `),
      },
      {
        title: "Ways to keep both updates",
        body: `Try the other choices in the diagram. An **atomic update** lets the database do the read and write in one step. A **lock** makes the second transaction wait until the first is done. A **version check** lets both proceed, but refuses a write if the row changed since it was read, and the loser starts again.`,
        widget: "lostUpdate",
        question: {
          prompt: 'A "likes" counter is increased thousands of times a second. Which fix fits best?',
          options: [
            {
              text: "An atomic update: SET likes = likes + 1.",
              correct: true,
              explanation:
                "The database adds 1 to whatever the current value is in one step, with no read beforehand to go stale, no waiting for locks, and nothing to retry.",
            },
            {
              text: "Lock the row, read it, write it.",
              correct: false,
              explanation:
                "It is correct, but every increment waits for the one before, so thousands a second queue up behind a single [[rowLock|row lock]].",
            },
            {
              text: "A version check, retrying when the row changed.",
              correct: false,
              explanation:
                "Also correct, but with thousands of increments a second nearly every write finds the version changed, so most attempts are refused and retried.",
            },
          ],
        },
      },
      {
        title: "Holding a seat",
        body: `Locks and version checks suit different situations. A lock is held while a transaction works; a version check holds nothing and catches conflicts at the end.`,
        design: drawing(`
          user ana 0,0 Ana
          user ben 0,1.4 Ben
          service site 1.2,0.7 Ticket site
          data seat 2.2,0.7 Seat 14C: free
          ana > site : filling in the form
          ben > site : filling in the form
          site > seat
          note 2.2,1.5 Both see the seat as free, and both will press Confirm in about two minutes.
        `),
        question: {
          prompt:
            "A ticket site shows a seat as free; the user spends two minutes filling in a form, then confirms. How should the site make sure two users cannot both get the seat?",
          options: [
            {
              text: "On confirming, write the booking only if the seat is still free, and otherwise say so.",
              correct: true,
              explanation:
                "A conditional write, such as UPDATE … WHERE seat is free, holds nothing during the two minutes and lets exactly one confirmation succeed. Many sites also hold a seat for a few minutes on purpose, with an expiry, which is the same idea with a timeout.",
            },
            {
              text: "Lock the seat's row in the database when the form opens, until the user confirms.",
              correct: false,
              explanation:
                "A database lock held for minutes blocks everyone else who touches that row, and users who abandon the form leave it locked until a timeout.",
            },
            {
              text: "Nothing: two users confirming the same seat in one instant is too unlikely to matter.",
              correct: false,
              explanation:
                "Popular events make exactly that likely: thousands of people try the best seats in the first seconds.",
            },
          ],
        },
      },
      {
        title: "Across machines",
        body: `All of this assumed one database. Once data is spread over [[sharding|shards]] or replicas, keeping concurrent updates safe gets harder: a transaction touching two shards needs both to agree, and replicas that accept writes independently can each take a conflicting update. Many large systems therefore keep the data that must change together on one shard, and use atomic or conditional writes wherever they can.`,
        design: drawing(`
          service t 0,0.7 One transaction
          data s1 1.4,0 Shard 1: account A
          data s2 1.4,1.4 Shard 2: account B
          t > s1 : takes 50
          t > s2 : adds 50
          note 2.2,0.4 Each shard can save or refuse its own half. Who makes sure that both do the same?
        `),
      },
      {
        title: "One row that everyone changes",
        body: `Whichever way a database keeps updates safe, it changes one row for one transaction at a time. An atomic update takes a [[rowLock|row lock]] too, only a short one, and it keeps the lock until its transaction is saved.

For most rows nobody notices. But when a shop sells a single popular product, every order lowers the same stock. If each keeps the row for 5 ms, that row takes at most 200 orders a second, on a database of any size.`,
        design: drawing(`
          user b1 0,0 Order 1
          user b2 0,0.9 Order 2
          user b3 0,1.8 Order 3
          data row 1.2,0.9 Stock of one shoe
          external pay 2.3,0.9 Payment provider
          b1 > row : wants the row
          b2 > row : wants the row
          b3 > row : wants the row
          row > pay : 300 ms
        `),
        question: {
          prompt:
            "An order's transaction lowers the stock, calls the payment provider for 300 ms, and then commits. What happens in a rush?",
          options: [
            {
              text: "The stock row is locked for the whole call, so only about 3 orders a second get through.",
              correct: true,
              explanation:
                "The lock ends with the transaction, not with the update. Reserve the pair in a short transaction, call the provider outside it, and confirm or release the reservation in a second one.",
            },
            {
              text: "Nothing special: the database has no work to do during the call to the provider.",
              correct: false,
              explanation:
                "It does no work, but the row stays locked and the connection stays taken. Other orders for the product wait, each holding a connection too, until none is left for anybody.",
            },
            {
              text: "Two orders may take the same pair, since the stock is not saved before the end.",
              correct: false,
              explanation:
                "The lock prevents that. The stock stays right; the trouble is how few orders get through.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-92-isolation-and-deadlocks",
    title: "Transactions that meet each other",
    level: 6,
    summary:
      "What a transaction promises, what it can see of the others, two that are each right and wrong together, and two that wait for each other forever.",
    concepts: ["transactions", "isolation", "deadlocks"],
    unlockedComponents: [],
    startingDesign: drawing(`
  service s 0,0.7 Transfer of $100
  data a 1.4,0 Ana: 300, then 200
  data b 1.4,1.4 Ben: 50, then 150
  s > a : first change
  s > b : second change
  note 0,1.5 The power fails after the first change.
`),
    steps: [
      {
        title: "All or nothing",
        body: `Moving $100 from one account to another takes two changes: 100 less here, 100 more there. A [[transaction]] promises that both happen or neither, even if the machine stops in between. And once the database has answered "saved", the change is there after a restart too.`,
        question: {
          prompt: "How can the database know after the restart that Ana's change must not stay?",
          options: [
            {
              text: "Changes are first noted in a log, which has no note that this one was finished.",
              correct: true,
              explanation:
                'This is the write-ahead log. After a restart, the database repeats what belongs to finished transactions and takes back the rest. The answer "saved" is only given once the final note is on the disk.',
            },
            {
              text: "It compares the sum of all accounts with the sum that it had before the restart.",
              correct: false,
              explanation:
                "It does not know that sums should stay the same. That rule exists only in the heads of the people who wrote the app.",
            },
            {
              text: "Ben's row is still locked, which shows that something was in the middle of it.",
              correct: false,
              explanation:
                "Locks live in memory and are gone after a restart. Only what was written to the disk can tell.",
            },
          ],
        },
      },
      {
        title: "A report in the middle",
        body: `Ana and Ben have $100 each. A report adds up all accounts, one after another, while $50 move from Ben to Ana. It reads Ben before the transfer and Ana after it.`,
        design: drawing(`
  service r 0,0.7 Report: the sum
  data b 1.4,0 Ben: 100, later 50
  data a 1.4,1.4 Ana: 100, later 150
  r > b : 1. before the transfer
  r > a : 2. after the transfer
`),
        question: {
          prompt:
            "The report says $250, though there were never more than $200. It only ever read finished changes. What does it need?",
          options: [
            {
              text: "To see everything as it was at one moment, the moment it started.",
              correct: true,
              explanation:
                'This is a snapshot, and the level that gives it is called [[snapshotIsolation|snapshot isolation]] (some databases say "repeatable read"). At "read committed", a common default, each query sees whatever is finished when that query starts, so two queries can see two different moments.',
            },
            {
              text: "To read only changes that are finished, and never one in the middle.",
              correct: false,
              explanation: "It did. Both numbers were correct, only not at the same time.",
            },
            {
              text: "To run faster, so that no transfer can happen in between.",
              correct: false,
              explanation:
                "That makes the mix-up rarer. With millions of accounts and constant transfers, it would still happen every time.",
            },
          ],
        },
      },
      {
        title: "Old versions",
        body: `To give each reader its moment, many databases never overwrite a row. A change writes a new version, and the old one stays for as long as somebody may still need it. So readers do not wait for writers, and writers do not wait for readers.`,
        design: drawing(`
  service r 0,0 Report, since 9:00
  service n 0,1.4 A new query, 15:00
  data v1 1.5,0 Version of 8:55
  data v2 1.5,0.7 Version of 11:20
  data v3 1.5,1.4 Version of 14:59
  r > v1 : sees
  n > v3 : sees
`),
        question: {
          prompt:
            "Someone opens a transaction at 9:00 for a report and forgets to close it. What does the database do all day?",
          options: [
            {
              text: "It keeps every old version since 9:00, so tables grow and queries get slower.",
              correct: true,
              explanation:
                "Nobody else needs those versions, but the open transaction might ask for them. Close transactions soon, set a limit on how long one may stay open, and run long reports on a copy.",
            },
            {
              text: "It stops all writes to the tables it has read until the transaction is closed.",
              correct: false,
              explanation:
                "Writers do not wait for readers here. Everything seems fine, which is why it takes hours to notice.",
            },
            {
              text: "Nothing, since the transaction only waits and has no more work to do.",
              correct: false,
              explanation: "It does none, but its moment has to be kept alive.",
            },
          ],
        },
      },
      {
        title: "Each right, together wrong",
        body: `A company has two payment cards with a shared limit of $1,000 a day. For each payment, a transaction adds up today's payments, checks the limit, and adds a row. Two payments of $600 arrive at the same moment. Both work on a snapshot.`,
        design: drawing(`
  service a 0,0 Card 1 pays $600
  service b 0,1.4 Card 2 pays $600
  data t 1.6,0.7 Payments today: none
  a > t : adds up: 0
  b > t : adds up: 0
`),
        question: {
          prompt: "Do both go through?",
          options: [
            {
              text: "Yes: each sees no payments, each adds its own row, and no row is changed twice.",
              correct: true,
              explanation:
                'This is **write skew**: the rule covers rows that the two do not share, so there is no conflict to notice. At the level "serializable", the database would stop one of them. Or let both change one row, such as the company\'s total for the day: then one has to wait for the other.',
            },
            {
              text: "No: a snapshot prevents that one change overwrites the other.",
              correct: false,
              explanation: "Nothing is lost here. Both rows are stored, and together they break the rule.",
            },
            {
              text: "No: the second one sees the first one's row and stops at the limit.",
              correct: false,
              explanation: "Its snapshot is from before that row was finished.",
            },
          ],
        },
      },
      {
        title: "Waiting for each other",
        body: `To be safe, a transfer locks both accounts before it changes them. In the diagram, transfer X moves money from account 1 to account 2, and transfer Y from 2 to 1. Each first locks the account it takes money from. Step through it.`,
        widget: "deadlock",
        question: {
          prompt: "Neither transfer does anything wrong. Why do they get stuck?",
          options: [
            {
              text: "Each holds the lock that the other needs next, and gives it up only at its end.",
              correct: true,
              explanation:
                "This is a [[deadlock]]. Waiting longer does not help, since each waits for the other. The database notices the circle and ends one of the two, which frees its lock.",
            },
            {
              text: "The accounts have too little money, so each waits for the other's to come in.",
              correct: false,
              explanation: "The amounts play no part. The same happens with full accounts.",
            },
            {
              text: "Two transactions may not lock rows of the same table at the same time.",
              correct: false,
              explanation: "They do so all the time. Here they want the same two rows in opposite order.",
            },
          ],
        },
      },
      {
        title: "One order for all",
        body: `In the diagram, choose "Lower account number first". Both transfers now lock account 1 before account 2, whichever way the money goes.`,
        widget: "deadlock",
        question: {
          prompt:
            "The app has many kinds of transactions, and a deadlock still happens now and then. What should the app do with the one that was ended?",
          options: [
            {
              text: "Run the whole transaction again, from its first read.",
              correct: true,
              explanation:
                "Nothing of it was stored, so it is safe to repeat, and the other one is done by then. Reading again matters: the balances may have changed. A fixed order and short transactions keep such cases rare.",
            },
            {
              text: "Repeat only the last statement, the one that failed.",
              correct: false,
              explanation:
                "The transaction is gone, with everything it had done and all its locks. There is nothing left for the statement to belong to.",
            },
            {
              text: "Tell the user that the transfer is not possible.",
              correct: false,
              explanation: "It is possible, a moment later. The user should not have to know about it.",
            },
          ],
        },
      },
      {
        title: "How strict?",
        body: `The strictest level makes transactions behave as if they ran one after another. The database pays for it by making some wait and ending others.`,
        design: drawing(`
  data a 0,0 Read committed
  data b 1.2,0 Snapshot
  data c 2.4,0 Serializable
  a > b : stricter
  b > c : stricter
  note 0,0.7 Each query sees what is finished by then.
  note 1.2,0.7 The transaction sees one moment.
  note 2.4,0.7 As if one ran after another.
`),
        question: {
          prompt: "What is a sensible choice for a shop?",
          options: [
            {
              text: "The usual level, and the strictest one only where a rule covers several rows.",
              correct: true,
              explanation:
                "Most transactions touch one order or one cart and are safe that way. The few that check a rule across rows get the strict level, and code that runs them again when they are ended. Look up what the levels of your database really promise: the same name can mean different things.",
            },
            {
              text: "The strictest level everywhere, so that nobody ever has to think about it.",
              correct: false,
              explanation:
                "It is a fair start for a small app, and some databases make it cheap. In a busy one, popular rows cause many ended transactions, and every one of them has to be repeated.",
            },
            {
              text: "The weakest level everywhere, since it is the fastest and problems are rare.",
              correct: false,
              explanation:
                "Then the shared limit above breaks without an error, and nobody knows why the numbers are off.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-30-unique-ids",
    title: "Unique IDs across machines",
    level: 6,
    summary:
      "Giving every new row an ID that no other machine will ever hand out, without asking a central counter each time.",
    concepts: ["unique-ids", "sharding", "clocks", "interviews"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service a 0,0 Server 1
      service b 0,1.4 Server 2
      data s1 1.2,0 Shard 1
      data s2 1.2,1.4 Shard 2
      a > s1 : a new order
      b > s2 : a new order
      note 2,-0.1 Orders here: 1, 2, 3
      note 2,1.3 Orders here: 1, 2, 3
    `),
    steps: [
      {
        title: "One counter, many machines",
        body: `On a single database, every new order can simply take the next number: 1, 2, 3. Once orders are spread over several [[sharding|shards]], or created by many servers at once, that counter no longer exists in one place.`,
        question: {
          prompt: "Two shards each number their new orders 1, 2, 3 on their own. What goes wrong?",
          options: [
            {
              text: "The same ID, such as order 1, now means two different orders in the system.",
              correct: true,
              explanation:
                "IDs leak out of the database into links, emails and other systems. If two orders share an ID, anything that looks an order up by ID can find the wrong one.",
            },
            {
              text: "Nothing, as long as each shard keeps its own orders in a table of its own.",
              correct: false,
              explanation:
                "Each shard is fine on its own, but the IDs are used across the whole system: when shards are merged or split, or an ID shows up in a URL, the duplicates collide.",
            },
            {
              text: "The numbers grow twice as fast as before and will run out much sooner.",
              correct: false,
              explanation:
                "A 64-bit number lasts practically forever at any realistic rate; the problem is duplicates, not size.",
            },
          ],
        },
      },
      {
        title: "Ask a central counter",
        body: `The simplest fix keeps one counter that every machine asks. Asking it for every single ID puts a network round trip and a [[singlePointOfFailure|single point of failure]] in front of every insert. A common refinement hands out **ranges** instead: a server asks for the next 1,000 numbers once, then uses them locally.`,
        design: drawing(`
          service a 0,0 Server 1
          service b 0,1.4 Server 2
          data counter 1.4,0.7 Counter: 3,000
          a > counter : gets 1,000 to 1,999
          b > counter : gets 2,000 to 2,999
          note 2.2,0.5 Each uses up its numbers at its own speed before it asks again.
        `),
        question: {
          prompt: "What does handing out ranges of 1,000 IDs give up, compared with asking for every ID?",
          options: [
            {
              text: "IDs no longer follow the order of creation: 1,000 may be used after 2,000.",
              correct: true,
              explanation:
                "Each server works through its own range, so the IDs stay unique but only roughly follow time. A server that restarts also skips the rest of its range, leaving gaps. Both are usually acceptable.",
            },
            {
              text: "IDs are no longer unique: two servers can be given ranges that overlap.",
              correct: false,
              explanation:
                "Ranges never overlap, because the counter hands each range to exactly one server.",
            },
            {
              text: "Less load: the central counter now has to be asked more often than before.",
              correct: false,
              explanation: "It is asked once per 1,000 IDs instead of once per ID, which is the whole point.",
            },
          ],
        },
      },
      {
        title: "Random IDs",
        body: `A [[uuid|UUID]] needs no coordination at all: 122 random bits make a collision so unlikely that every machine can pick IDs on its own. The usual complaint is not collisions but where random IDs land in an [[index]].`,
        design: drawing(`
          data new2 0,0 Random id: 7c1e...
          data new1 0,1.7 Next number: 5,001
          data p1 1.4,-0.4 Page 1
          data p2 1.4,0.4 Page 2
          data p3 1.4,1.2 Page 3
          data p4 1.4,2 Page 4, last
          new2 > p2 : ?
          new1 > p4 : always at the end
          note 2.2,0.6 An index keeps its keys sorted, in pages. Only the pages used lately are in memory.
        `),
        question: {
          prompt: "Why can random UUIDs as the primary key make inserts slower in a B-tree index?",
          options: [
            {
              text: "Each new key lands on a random page, so inserts touch pages all over the tree.",
              correct: true,
              explanation:
                "With increasing IDs, inserts all go to the rightmost page, which stays in memory. With random IDs, the pages being written are spread over the whole [[bTree|B-tree]], so far more of it must be kept in memory or read from disk, and pages split half-empty.",
            },
            {
              text: "Comparing long random keys takes the index much longer than comparing numbers.",
              correct: false,
              explanation: "Comparing 16 bytes is cheap either way; the cost is in which pages are touched.",
            },
            {
              text: "The database has to check every row that exists for a collision with the new key.",
              correct: false,
              explanation:
                "The index already finds a duplicate key in a few page reads, the same as for any key; collisions are too rare to matter.",
            },
          ],
        },
      },
      {
        title: "IDs that start with the time",
        body: `A popular middle way packs three parts into one 64-bit number: about 41 bits of milliseconds since a chosen start date (enough for roughly 69 years), 10 bits for the machine's number (up to 1,024 machines), and 12 bits for a counter within the millisecond (4,096 IDs per millisecond per machine). IDs sort by creation time, need no coordination per ID, and fit in an ordinary 64-bit column. They are often called Snowflake IDs, after the generator that Twitter published. Newer UUID versions use the same idea, putting the time in the first bits.`,
        design: drawing(`
          data clock 0,0 41 bits: the time
          data machine 1,0 10 bits: the machine
          data count 2,0 12 bits: a counter
          area One id of 64 bits, with one bit left over : clock machine count
          service m 0,1.6 Machine 7
          note 1,1.4 Last id: 12:00:00.105, machine 7, number 3.
          note 2,1.4 Its clock now says 12:00:00.100.
          m > machine : its own number
        `),
        question: {
          prompt:
            "Time synchronization moves a machine's clock back by 5 milliseconds. What must its ID generator do?",
          options: [
            {
              text: "Wait until the clock passes the last time it used, and issue no IDs until then.",
              correct: true,
              explanation:
                "With the clock behind, the generator would reuse milliseconds it has already issued IDs in, and its counter would start over, producing duplicates. Remembering the last timestamp and waiting is the standard guard.",
            },
            {
              text: "Nothing: the machine number in each ID keeps it different from all of the others.",
              correct: false,
              explanation:
                "The machine number separates this machine from others, but this machine's own earlier IDs used the same machine number and the same milliseconds.",
            },
            {
              text: "Switch to a random machine number, so that none of the old IDs can come up again.",
              correct: false,
              explanation:
                "A random machine number could equal another machine's, which trades one way of making duplicates for another.",
            },
          ],
        },
      },
      {
        title: "Choosing",
        body: `In an interview, say which properties the IDs need before picking a scheme. Must they be sortable by time? Fit in 64 bits? Hide how many orders exist? Be created while offline, as on a phone?`,
        design: drawing(`
          app phone 0,0.6 Phone, offline
          data n1 1.2,0 Note 1: id ?
          data n2 1.2,1.2 Note 2: id ?
          service api 2.4,0.6 Server
          phone > n1 : writes a note
          phone > n2 : writes a note
          n1 > api : tomorrow, when online
          n2 > api : tomorrow, when online
        `),
        question: {
          prompt:
            "A mobile app lets users write notes while offline and syncs them later. Which IDs fit best?",
          options: [
            {
              text: "UUIDs made on the phone, best of a kind that is ordered by time.",
              correct: true,
              explanation:
                "The phone cannot reach a counter while offline, and it has no assigned machine number. Random or time-ordered UUIDs can be made anywhere and never need renumbering when the note syncs.",
            },
            {
              text: "Ranges from a central counter, which the phone fetches ahead of time.",
              correct: false,
              explanation:
                "A phone could prefetch a range, but it runs out while offline and leaves gaps when the app is deleted; UUIDs avoid both.",
            },
            {
              text: "IDs that the server assigns at the moment when the note syncs.",
              correct: false,
              explanation:
                "Then the note has no ID while offline, so other offline data cannot refer to it, and a retried sync can create the note twice.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-34-sagas",
    title: "Transactions across services",
    level: 6,
    summary:
      "Keeping several services consistent when no single database transaction covers them all: two-phase commit and sagas.",
    concepts: ["transactions", "two-phase-commit", "sagas", "microservices"],
    unlockedComponents: [],
    startingDesign: drawing(`
      service site 0,1 Travel site
      service f 1.2,0 Flights
      service h 1.2,1 Hotels
      service p 1.2,2 Payments
      data df 2.2,0 Seat reserved
      data dh 2.2,1 No room left
      data dp 2.2,2 Not charged yet
      site > f : 1 a seat
      site > h : 2 a room
      site > p : 3 charge the card
      f > df
      h > dh
      p > dp
    `),
    steps: [
      {
        title: "One booking, three databases",
        body: `A travel site books a trip in three steps: reserve a seat with the flights service, reserve a room with the hotels service, and charge the card through the payments service. Each service has its own database, so no single [[transaction]] can cover all three.`,
        question: {
          prompt: "The seat is reserved, then the hotel turns out to be full. What has to happen?",
          options: [
            {
              text: "The seat must be released, or the customer holds a flight without a trip.",
              correct: true,
              explanation:
                "Within one database, a failed step rolls back the whole transaction. Across services nothing does that for free: the design has to either make all three agree before anything is final, or undo the steps that already happened.",
            },
            {
              text: "Nothing: the flights database rolls its change back when the hotel fails.",
              correct: false,
              explanation:
                "The flights service already committed its reservation in its own database. It has no idea the hotel step failed unless someone tells it.",
            },
            {
              text: "The hotel has to be tried again and again until somebody gives up a room.",
              correct: false,
              explanation:
                "A full hotel is a real answer, not a passing glitch; retrying only delays the moment the seat has to be released.",
            },
          ],
        },
      },
      {
        title: "Two-phase commit",
        body: `[[twoPhaseCommit|Two-phase commit]] makes several databases commit together. A coordinator first asks every participant to **prepare**: do the work, lock what it touched, and promise it can commit. Only if every participant says yes does the coordinator tell them all to **commit**; if any says no, all of them roll back.`,
        design: drawing(`
          service c 0,1 Coordinator
          data f 1.4,0 Flights
          data h 1.4,1 Hotels
          data p 1.4,2 Payments
          c > f : 1 prepare? yes
          c > h : 1 prepare? yes
          c > p : 1 prepare? yes
          note 2.1,0.6 All three did the work, locked what it touched, and promised that they can commit.
          note 0,1.9 2 Now it should tell them the decision.
        `),
        question: {
          prompt:
            "Every participant has prepared, and then the coordinator crashes before sending its decision. What happens?",
          options: [
            {
              text: "They are stuck with their locks: they cannot decide until the coordinator returns.",
              correct: true,
              explanation:
                "A prepared participant may neither commit (another may have voted no) nor roll back (the coordinator may have decided to commit). Rows stay locked meanwhile, which is why two-phase commit is used sparingly across services.",
            },
            {
              text: "They all roll back after a short timeout, since no decision has reached any of them.",
              correct: false,
              explanation:
                "If the coordinator had decided to commit and told one participant before crashing, the others rolling back would leave the databases disagreeing.",
            },
            {
              text: "They all commit, since a prepared participant knows that everyone has said yes.",
              correct: false,
              explanation:
                "A participant only knows its own vote. Another may have voted no, in which case committing would be wrong.",
            },
          ],
        },
      },
      {
        title: "Sagas",
        body: `A [[saga]] gives up on committing everything at once. It runs each step as an ordinary local transaction, and gives each step a **compensating action** that undoes it in business terms: cancel the seat, release the room, refund the charge. If a step fails, the saga runs the compensations for the steps already done, newest first.`,
        design: drawing(`
          service s1 0,0 1 Reserve the seat
          service s2 1,0 2 Reserve the room
          service s3 2,0 3 Charge: declined
          s1 > s2 : done
          s2 > s3 : done
          service c1 0,1.4 Cancel the seat
          service c2 1,1.4 Release the room
          note 2,1.2 The room is released first, then the seat: the newest step is undone first.
          area Compensating actions : c1 c2
        `),
        question: {
          prompt: "What does a saga give up compared with a single transaction?",
          options: [
            {
              text: "Isolation: between the steps, others can see a booking that is only partly done.",
              correct: true,
              explanation:
                "Each step is visible as soon as it commits. Another customer may see the seat taken and pick a different flight, even though the reservation is canceled a second later. Designs live with this or mark such records as pending.",
            },
            {
              text: "Durability: a step that was completed can still be lost before the last one is.",
              correct: false,
              explanation:
                "Each step is a normal committed transaction in its service's database, as durable as any other.",
            },
            {
              text: "Nothing: with a compensation for each step, the result is that of a transaction.",
              correct: false,
              explanation:
                "The end state matches, but the steps in between are visible, and a compensation is a new action, not a rollback that erases what happened.",
            },
          ],
        },
      },
      {
        title: "Some steps cannot be undone",
        body: `A refund is not the same as never charging: the customer sees both on their statement. A confirmation email cannot be unsent at all. So the order of a saga's steps matters.`,
        design: drawing(`
          service mail 0,0 Send the email
          service seat 1,0 Reserve the seat
          service card 0,1.4 Charge the card
          service room 1,1.4 Reserve the room
          note 0,0.6 Cannot be undone.
          note 1,0.6 Undone by canceling it. Nobody notices.
          note 0,2 Undone by a refund, which the customer sees.
          note 1,2 Undone by releasing it. Nobody notices.
        `),
        question: {
          prompt: "In which order should the trip's steps run?",
          options: [
            {
              text: "Reserve the seat and the room, then charge the card, and send the email last.",
              correct: true,
              explanation:
                "Reservations are cheap to cancel, so they go first. The charge comes once the trip is certain, so a refund is rarely needed, and the step that cannot be undone at all comes when nothing can fail after it.",
            },
            {
              text: "Charge the card first, so that the money is secured before anything is reserved.",
              correct: false,
              explanation:
                "Then every failed reservation needs a refund, which the customer sees and which costs fees.",
            },
            {
              text: "In any order, since every step has a compensation that can undo it later on.",
              correct: false,
              explanation:
                "Compensations are not free or invisible, and some steps have none. Running the easily undone steps first keeps the damage of a failure small.",
            },
          ],
        },
      },
      {
        title: "Who runs the saga?",
        body: `With **orchestration**, one service holds the saga's state and tells each service what to do next. With **choreography**, there is no central service: each service listens for events (seat reserved, room reserved) and reacts with its own step. Either way, the messages between them are delivered [[atLeastOnce|at least once]], so every step and compensation must be [[idempotency|idempotent]].`,
        design: drawing(`
          service o 0,1 Orchestrator
          service of 1.2,0 Flights
          service oh 1.2,1 Hotels
          service op 1.2,2 Payments
          o > of : 1 reserve
          o > oh : 2 reserve
          o > op : 3 charge
          area Orchestration : o of oh op
          service cf 0,3.6 Flights
          service ch 1.1,3.6 Hotels
          service cp 2.2,3.6 Payments
          cf > ch : event: seat reserved
          ch > cp : event: room reserved
          area Choreography : cf ch cp
        `),
        question: {
          prompt: "Which is a fair reason to prefer orchestration?",
          options: [
            {
              text: "The flow and the state of each booking are in one place, easier to follow and debug.",
              correct: true,
              explanation:
                "With choreography, the flow exists only as the sum of which service reacts to which event, which is hard to see once there are more than a few steps. The orchestrator is one more service to run, but it can be scaled and replicated like any other.",
            },
            {
              text: "It removes the need for compensating actions, since the orchestrator checks first.",
              correct: false,
              explanation:
                "The orchestrator still has to run compensations when a step fails; it only decides when.",
            },
            {
              text: "It makes the saga atomic, since one service decides whether all the steps commit.",
              correct: false,
              explanation:
                "Neither style makes the steps commit together; that is what a saga gave up in the first place.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-39-outbox",
    title: "Saving a change and announcing it",
    level: 6,
    summary:
      "Why saving to a database and publishing to a queue as two separate steps loses or invents events, and how the outbox pattern keeps them together.",
    concepts: ["dual-writes", "outbox", "message-queues", "idempotency"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Two places, one change",
        body: `A shop saves each new order in its database, and other services need to hear about it: one emails a confirmation, another starts shipping. A common way is to publish an "order placed" event to a [[messageQueue|message queue]] they read from.

That makes placing an order two writes to two different systems, the database and the queue, and no [[transaction]] covers both. Writing to two systems this way is called a **dual write**.`,
        widget: "outbox",
        question: {
          prompt: "The service saves the order, then crashes before publishing the event. What is left?",
          options: [
            {
              text: "An order in the database that no other service ever hears about.",
              correct: true,
              explanation:
                "The database committed and the queue never got the event. Nothing in the system notices, because each part is consistent on its own. Pick the crash in the diagram to watch it happen.",
            },
            {
              text: "Nothing: the database rolls the order back because the event failed.",
              correct: false,
              explanation:
                "The database committed before the publish was attempted; it has no idea a queue exists, so it has nothing to roll back for.",
            },
            {
              text: "Both: the queue publishes the event once the service has restarted.",
              correct: false,
              explanation:
                "The queue never received the event. After a restart the service has forgotten it was in the middle of anything.",
            },
          ],
        },
      },
      {
        title: "Changing the order does not help",
        body: `Publishing first just swaps the problem. If the service publishes, then crashes before saving, email and shipping act on an order that does not exist. Retrying the publish until it works does not fix it either: the service can still crash between the two steps.`,
        widget: "outbox",
        question: {
          prompt: "Why can't the service simply undo the first step when the second one fails?",
          options: [
            {
              text: "A crash between the two steps stops it before it can undo anything.",
              correct: true,
              explanation:
                "Undoing only works if the service is still running to do it. A crash, a deploy or a lost network connection at the wrong moment leaves the first step done and nobody remembering to undo it.",
            },
            {
              text: "Databases do not allow a row to be deleted once it has been committed.",
              correct: false,
              explanation:
                "They do. The problem is not that the undo is impossible, but that nothing is left to run it after a crash.",
            },
            {
              text: "Undoing takes too long, and other services may have read the row by then.",
              correct: false,
              explanation:
                "Speed is not the issue. Any undo step can itself be interrupted, exactly like the step it is undoing.",
            },
          ],
        },
      },
      {
        title: "The outbox",
        body: `The [[outbox|outbox pattern]] makes the event part of the database write. In the same transaction as the order, the service inserts a row into an **outbox** table describing the event. Both rows commit together or not at all, because they are in one database.

A separate process, the **relay**, reads outbox rows that are not yet sent, publishes each one to the queue, and then marks it sent. If the service crashes after committing, the row is still there. If the queue is down, the relay keeps trying until it accepts. Try both failures with the outbox chosen.`,
        widget: "outbox",
        question: {
          prompt: "What does the outbox give up compared with publishing straight away?",
          options: [
            {
              text: "A little time: the event goes out only when the relay picks up the row.",
              correct: true,
              explanation:
                "A relay that checks every few hundred milliseconds adds that much delay. For emails and shipping that is fine; the event is never lost, only slightly later.",
            },
            {
              text: "Durability: an outbox row can be lost if the database crashes before it is sent.",
              correct: false,
              explanation:
                "The outbox row is committed in the same transaction as the order, so it is exactly as durable as the order itself.",
            },
            {
              text: "Nothing at all: the same event goes to the same queue, only from another place.",
              correct: false,
              explanation:
                "There is a cost: a table to maintain, a relay to run, a small delay, and, as the next step shows, the occasional repeated event.",
            },
          ],
        },
      },
      {
        title: "Sent twice",
        body: `The relay publishes and then marks the row sent: two steps again, in two systems. If it crashes between them, it finds the row still unsent after restarting and publishes it again. So an outbox delivers each event [[atLeastOnce|at least once]], sometimes twice.

The fix is on the receiving side. Each event carries a unique id, and each consumer records the ids it has handled and skips any it has seen. Handling a repeat then changes nothing, which is what [[idempotency]] means. Pick the relay crash in the diagram to see the repeat.`,
        widget: "outbox",
        question: {
          prompt: "The shipping service gets the same “order placed” event twice. What should it do?",
          options: [
            {
              text: "Find the event's id among those it has handled, and do nothing this time.",
              correct: true,
              explanation:
                "Recording handled ids, ideally in the same transaction as the work they caused, makes a repeat harmless. The order ships once however often the event arrives.",
            },
            {
              text: "Ship it twice, since the queue would not send an event twice by mistake.",
              correct: false,
              explanation:
                "Queues and relays that never lose a message do sometimes repeat one. Consumers that assume otherwise ship duplicate parcels.",
            },
            {
              text: "Reject the event, and ask the relay to stop sending duplicates of it.",
              correct: false,
              explanation:
                "The relay cannot know whether its first publish got through before it crashed. Repeats are the price of never losing an event.",
            },
          ],
        },
      },
      {
        title: "Reading the database's own log",
        body: `Instead of polling an outbox table, some systems read the database's write-ahead log, the record every database keeps of each committed change, and turn each change into an event. This is called [[changeDataCapture|change data capture]]. It needs no extra table and catches every change, including ones made outside the service, but it ties the events to the database's internal format and needs a tool that understands that log.

In an interview, whenever a design writes to a database and also publishes, sends an email or calls another service, ask what happens if it crashes in between. An outbox, or change data capture, is the usual answer.`,
        design: drawing(`
          data db 0,0 Database
          logs log 0.8,0 Write-ahead log
          service reader 1.6,0 Change data capture
          data events 2.4,0 Event stream
          db > log : commits
          log > reader : new ones
          reader > events : events
          note 0,0.8 The service only writes to its own tables, as usual.
        `),
      },
    ],
  },
  {
    id: "lesson-88-event-sourcing",
    title: "Event sourcing and separate read models",
    level: 6,
    summary:
      "Storing what happened instead of how things stand: views made from events, deciding when two things happen at once, replaying, mistakes and deletions, and when a plain table is the better choice.",
    concepts: ["event-sourcing", "cqrs", "event-log", "consistency", "schema-changes", "privacy"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "What a row forgets",
        body: `A table usually holds how things stand: this account has $70. Every change overwrites the value before it. With [[eventSourcing|event sourcing]] the application stores what happened instead, one event after another: $100 deposited, $30 withdrawn. How things stand is worked out by adding the events up.

In the diagram, add a few events, then press "balance here" on an earlier one.`,
        widget: "eventSourcing",
        question: {
          prompt:
            "A customer says their balance was wrong last Tuesday. What can the events tell that the row cannot?",
          options: [
            {
              text: "What the balance was on Tuesday, and which changes led to it.",
              correct: true,
              explanation:
                "The row only knows today. The events hold the whole story, so any moment can be worked out again. This is why banks and accountants have written entries, not totals, for centuries.",
            },
            {
              text: "What the balance is now, in case the row has it wrong.",
              correct: false,
              explanation: "Both know the balance now. The events add how it came about.",
            },
            {
              text: "Nothing more, since the row is in the backup of every night.",
              correct: false,
              explanation:
                "A backup shows the balance at midnight. It says nothing about what happened on Tuesday at noon, or why.",
            },
          ],
        },
      },
      {
        title: "Views for reading",
        body: `Events answer "what happened to this account" well, and "which accounts are below zero" badly: that would mean adding up every account. So a separate program reads the events and keeps tables made for the questions people ask, called views or read models. Writing and reading then use different data, a split known as [[cqrs|CQRS]].

In the diagram, withdraw some money and look at the page's view before you update it.`,
        widget: "eventSourcing",
        question: {
          prompt:
            "A customer withdraws $80, and the next page still shows the old balance. Why, and what helps?",
          options: [
            {
              text: "The view is behind. Show the result from the write itself, or wait for the view.",
              correct: true,
              explanation:
                "The view follows the events, usually by milliseconds, sometimes by much more. It is the same trouble as with a [[readReplica|read replica]] that is behind, with the same cures. For other people's pages the short delay rarely matters.",
            },
            {
              text: "The withdrawal failed without an error. Ask the customer to try it once more.",
              correct: false,
              explanation: "It went through. Trying again would withdraw another $80.",
            },
            {
              text: "The view is broken. Delete it, and make it again from all of the events.",
              correct: false,
              explanation: "It is only behind. The next update brings it up to date.",
            },
          ],
        },
      },
      {
        title: "Deciding what may happen",
        body: `Before a withdrawal is stored, something must check that there is enough money. In the diagram, bring the view up to date, then withdraw $80 twice without updating it: the second one is refused although the view still shows enough.`,
        widget: "eventSourcing",
        question: {
          prompt:
            "Two withdrawals of $80 reach two servers at the same moment. Both add up the events, 1 to 5, and find $100. What keeps both from being stored?",
          options: [
            {
              text: "Each says that its event is to be number 6, and the store takes only one number 6 per account.",
              correct: true,
              explanation:
                "The second is refused, adds up the events again, now with the first withdrawal, and finds too little. It is a version check, as against any [[lostUpdate|lost update]], and it needs no lock. Accounts do not get in each other's way, because each has its own numbers.",
            },
            {
              text: "Nothing has to: events are only ever added, so two of them cannot conflict.",
              correct: false,
              explanation:
                "The two events do not overwrite each other, but together they take $160 from an account with $100. Adding is safe for the data, not for the rule.",
            },
            {
              text: "The view, in which each of the servers checks the balance before a withdrawal.",
              correct: false,
              explanation:
                "The view may be behind, and shows $100 to both. Decisions have to be made from the events.",
            },
          ],
        },
      },
      {
        title: "Long histories",
        body: `Most accounts have a few hundred events, which add up in a millisecond. A large company's account gets 20,000 a day. Say reading and adding up a million events takes a second.`,
        design: drawing(`
          data events 0,0 20,000 events a day
          service sum 1.2,0 Adds them all up
          data balance 2.2,0 Balance
          events > sum : from the very first
          sum > balance
          note 0,0.9 Day 1: 20,000. Day 2: 40,000. Day 3: 60,000. And so on for a year.
          note 1.2,0.9 Reads and adds up a million events in a second.
        `),
        question: {
          prompt: "After a year, how long does it take to add up that account, and what helps?",
          options: [
            {
              text: "About 7 seconds. Store the balance now and then, and add only what came after.",
              correct: true,
              explanation:
                "20,000 × 365 is 7.3 million events. Such a stored balance is called a **snapshot**. It is only a shortcut: it can be thrown away and made again, and the events stay the truth. Starting a new account period each year, with the old balance as its first event, works too.",
            },
            {
              text: "About 7 seconds. Delete events older than a month, which nobody needs any more.",
              correct: false,
              explanation:
                "Then the balance can no longer be worked out, and the history is gone, which was the reason to keep events.",
            },
            {
              text: "About 20 milliseconds, as for a day of events, so there is nothing to improve.",
              correct: false,
              explanation: "That is one day's events. The balance depends on all of them.",
            },
          ],
        },
      },
      {
        title: "Playing it again",
        body: `Someone asks for a page nobody had thought of: how much each customer has withdrawn in all. The events have held the answer from the start. Write a new view and let it read them from the first one on. In the diagram, empty the view and update it.`,
        widget: "eventSourcing",
        question: {
          prompt:
            "One of the programs that read the events sends an email for every withdrawal. What happens when it reads them all again?",
          options: [
            {
              text: "Every customer gets all those emails again, unless a replay leaves them out.",
              correct: true,
              explanation:
                "Making a table again is harmless, because it ends up the same. An email, a payment or a call to another company is not. Keep them in readers of their own that are never replayed, and that remember which events they have handled.",
            },
            {
              text: "Nothing, since the emails were already sent and the events carry a note of it.",
              correct: false,
              explanation:
                "The events do not know that. For the program, a replayed event looks like a new one.",
            },
            {
              text: "The withdrawals are made a second time, and the emails tell customers about it.",
              correct: false,
              explanation:
                "The events say what has happened. Reading them does not make it happen again; what the reader does with them may.",
            },
          ],
        },
      },
      {
        title: "Events cannot be changed",
        body: `A bug stored a deposit of $500 as $50. In a table one would correct the row. But other programs have already read this event, and changing history quietly would leave them with something that nobody can explain.`,
        design: drawing(`
          data e1 0,0 Event 811: +$20
          data e2 1,0 Event 812: +$50
          data e3 2,0 Event 813: -$30
          e1 > e2
          e2 > e3
          service report 1,1.6 Monthly report
          service mail 2,1.6 Email to the customer
          note 1,-1 This deposit was $500. A bug stored $50.
          note 0,1.3 These two have already read event 812 and acted on it.
          area Other programs : report mail
        `),
        question: {
          prompt: "How is it put right?",
          options: [
            {
              text: "With another event, a correction of $450 that refers to the wrong one.",
              correct: true,
              explanation:
                "Every reader gets the correction the same way as any event, and the history shows both the mistake and its repair. In the same way, old events keep their old form when the format changes: the code that reads them has to understand every version there ever was.",
            },
            {
              text: "By editing the wrong event, and making all of the views again.",
              correct: false,
              explanation:
                "It can be done for your own views. Emails that were sent, reports that were printed and other systems that read the event still have the old number, and nothing shows why they differ.",
            },
            {
              text: "By changing the balance in the view, which is what everyone reads.",
              correct: false,
              explanation: "The next time the view is made again, the mistake is back.",
            },
          ],
        },
      },
      {
        title: "The right to be forgotten",
        body: `A customer closes their account and asks for their personal data to be deleted, which the law in many countries lets them do. Their name and address are in events that are never to be changed, and in backups.`,
        design: drawing(`
          data e1 0,0 Account opened
          data e2 1.2,0 Address changed
          data e3 2.4,0 Deposit of $40
          e1 > e2
          e2 > e3
          note 0,0.7 Name: Ana Petrović. Address: Main Street 5.
          note 1.2,0.7 New address: River Street 12.
          files backup 2.4,1.4 Backups of all events
        `),
        question: {
          prompt: "Which way lets the events stay and the personal data go?",
          options: [
            {
              text: "Keep it out of the events, or encrypt it with a key per customer and delete the key.",
              correct: true,
              explanation:
                "An event can hold a customer number that leads to a row which can be deleted. Or without the key, the name in the event becomes unreadable everywhere at once, backups included. Either way it has to be planned before the first event is stored. What the law asks for exactly is a question for a lawyer.",
            },
            {
              text: "Leave the data out of all of the views, so that nobody can see it any more.",
              correct: false,
              explanation: "It is still stored, and anyone who reads the events finds it.",
            },
            {
              text: "None: events are never changed, and the law makes an exception for such logs.",
              correct: false,
              explanation:
                "That rule is one of the design, and the law comes first. It is why the design must have an answer.",
            },
          ],
        },
      },
      {
        title: "When not to",
        body: `Event sourcing brings a full history, new views at any time and clear rules for conflicts. It also brings views that are behind, readers that must understand years of old events, and a way of working that everybody on the team has to learn.`,
        design: drawing(`
          user staff 0,0.6 Staff
          service site 1,0.6 Room booking site
          data t 2,0 Rooms and bookings
          staff > site : 200 bookings a day
          site > t
          note 2,1.1 Moved from 10:00 to 11:00. Who did that?
        `),
        question: {
          prompt:
            "A team builds a site for booking meeting rooms and wants to know who changed a booking. What suits it?",
          options: [
            {
              text: "Ordinary tables, and a second table where each change is noted in the same transaction.",
              correct: true,
              explanation:
                "That answers the question for a small part of the effort. Separate read models are not tied to event sourcing either: a [[searchIndex|search index]] or a [[summaryTable|summary table]] fed from ordinary tables is one. Keep event sourcing for the parts where the history is the business, such as money, stock or insurance claims.",
            },
            {
              text: "Event sourcing for the whole site, since the question is about history.",
              correct: false,
              explanation:
                "Every form and list would pay for it. It is rarely right for a whole system, and moving away from it later is hard.",
            },
            {
              text: "Ordinary tables, and the nightly backups to look up what has changed.",
              correct: false,
              explanation:
                "Backups miss whatever changed twice in a day, and do not say who did it. Nobody wants to restore one to answer a question.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-49-oltp-olap",
    title: "Transactions and analytics",
    level: 6,
    summary:
      "Why the database that runs an app is a poor place for big reports, how column stores answer them by reading less, and how data gets from one to the other.",
    concepts: ["oltp", "olap", "column-stores", "data-warehouses", "etl"],
    unlockedComponents: ["database"],
    startingDesign: design([], []),
    steps: [
      {
        title: "Two kinds of query",
        body: `The database behind an app answers many small queries: show order 42, save a new order. That is [[oltp|OLTP]]. Analysts ask different questions: total sales per country this year. That is [[olap|OLAP]]: one query that scans millions of rows but needs only a couple of columns.

The diagram runs both against a normal, row-by-row database, and against a [[columnStore|column store]]. Start with the sales total.`,
        widget: "storageLayout",
        question: {
          prompt: "Why does the row store read ten times as much for the sales total?",
          options: [
            {
              text: "It keeps each order's 20 values together, so it has to read all of them.",
              correct: true,
              explanation:
                "The column store keeps each column together and reads just the two it needs: 160 MB instead of 1.6 GB. Values in one column are also alike, so they compress well, which shrinks the read further.",
            },
            {
              text: "It cannot add up numbers itself, so it sends every row to the app first.",
              correct: false,
              explanation: "They can; they just read far more data to do it.",
            },
            {
              text: "It has more rows, since each value of an order is stored in one of its own.",
              correct: false,
              explanation: "Both hold the same 10 million orders, laid out differently on disk.",
            },
          ],
        },
      },
      {
        title: "And the other way round",
        body: `Now pick "Show order 42".`,
        widget: "storageLayout",
        question: {
          prompt: "Why don't apps simply use a column store for everything?",
          options: [
            {
              text: "Saving or fetching one whole order means visiting 20 places instead of one.",
              correct: true,
              explanation:
                "The small, frequent queries of an app touch whole rows, which a row store keeps in one place. Writes are worse still: a column store prefers large batches over many single-row inserts.",
            },
            {
              text: "Column stores hold only numbers and dates, and orders also have text in them.",
              correct: false,
              explanation: "They hold any type. The issue is how one row's values are spread out.",
            },
            {
              text: "Column stores are slower for every kind of query, but need far less space.",
              correct: false,
              explanation:
                "For the sales total it read a tenth as much. Each layout wins for its own kind of query.",
            },
          ],
        },
      },
      {
        title: "Keep reports off production",
        body: `A big report on the production database competes with customers for its disks and cores; one heavy query can slow every checkout. So analytics usually runs on a separate [[dataWarehouse|data warehouse]], a column store fed with copies of the production data.`,
        widget: "storageLayout",
        question: {
          prompt: "How does production data usually reach the warehouse?",
          options: [
            {
              text: "Jobs or a stream of changes copy it over, minutes to hours behind.",
              correct: true,
              explanation:
                "[[etl|ETL]] copies and reshapes data in batches; [[changeDataCapture|change data capture]] streams each change as it happens. Either way, reports see slightly old data, which is fine for analysis.",
            },
            {
              text: "The app writes every order to both databases, in the same request.",
              correct: false,
              explanation:
                "That is a dual write: if one write fails, the two disagree, as the outbox lesson showed. Copying from the production database's log avoids it.",
            },
            {
              text: "Analysts query a read replica of production, which is the warehouse.",
              correct: false,
              explanation:
                "That keeps reports off the primary, and small teams often start there, but a replica is still a row store, so large scans stay slow.",
            },
          ],
        },
      },
      {
        title: "Four reports a second",
        body: `The effect is easy to see. This shop has 1,200 customers' requests a second on a 4-core database, which keeps it about a third busy. Its analysts run just 4 reports a second on the same database, each taking a core for about 400 ms.`,
        design: shopWithReports(),
        task: {
          instruction: "Press play and watch the latency and the database for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", above: 50 },
            ],
          },
          feedback: `The slowest 1% of requests take hundreds of milliseconds and some fail, although each customer's query needs about one. The reports hold the cores, and everything else waits behind them.`,
        },
      },
      {
        title: "A copy for the reports",
        body: `The first step many teams take is a copy of the database that only the reports use. Connecting a database to another makes the second a copy of the first, which receives every change shortly after it is saved. A second database, **db-reports**, is ready but not connected.`,
        design: shopWithReports({ copy: 4, connected: false }),
        task: {
          instruction:
            "Connect **db** to **db-reports**. Remove the connection from **reports** to **db** and connect **reports** to **db-reports** instead. Then press play and watch for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connectionBetween", from: "db", to: "db-reports", exists: true },
              { kind: "connectionBetween", from: "shop", to: "db", exists: true },
              { kind: "connectionBetween", from: "reports", to: "db-reports", exists: true },
              { kind: "connectionBetween", from: "reports", to: "db", exists: false },
              { kind: "runs" },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", below: 20 },
            ],
          },
          feedback: `The customers are fast again with the same reports running. Too many reports now only slow down other reports. A warehouse goes one step further: its column store also makes each report read less.`,
          example: shopWithReports({ copy: 4 }),
        },
      },
    ],
  },
  {
    id: "lesson-77-data-pipelines",
    title: "Data pipelines: batches, streams and backfills",
    level: 6,
    summary:
      "Moving data from apps to reports: when a nightly batch is enough, why raw data is kept, what one row means, jobs that are safe to run again, and loading the past without hurting customers.",
    concepts: [
      "data-engineering",
      "batch-processing",
      "stream-processing",
      "idempotency",
      "backfills",
      "data-quality",
    ],
    unlockedComponents: ["worker"],
    startingDesign: drawing(`
      service shop 0,0.7 Shop
      data day 1.2,0 A day of orders
      warehouse report 2.4,0 Report
      shop > day : all day long
      day > report : one batch job at night
      data stream 1.2,1.4 Stream of events
      service act 2.4,1.4 Processing
      shop > stream : each event
      stream > act : seconds later
    `),
    steps: [
      {
        title: "Daily or right away?",
        body: `A [[dataPipeline|data pipeline]] moves data from where it is made to where it is used. It can run as a [[batchJob|batch job]], say every night over the whole day's orders, or as [[streamProcessing|stream processing]], handling each event as it arrives.

A batch is simpler to build, to test and to run again. A stream gives newer results, at the price of machines that run all day, late events and state to recover after a crash. What decides is [[freshness]]: how old may the data be before someone acts wrongly on it?`,
        question: {
          prompt:
            "Finance wants yesterday's revenue at 8 in the morning, and the payments team wants to stop stolen cards while they are being used. Which fits?",
          options: [
            {
              text: "A nightly batch for finance and a stream for the stolen cards.",
              correct: true,
              explanation:
                "Nothing changes for finance if the numbers are ready at 3 or at 7 in the morning, so the simple solution wins. A stolen card found the next day is found too late, and that is worth the extra work of a stream.",
            },
            {
              text: "A stream for both, so that there is only one system to build and look after.",
              correct: false,
              explanation:
                "It would work, but finance would pay for freshness nobody uses, and a day's total is easier to check and to run again as a batch.",
            },
            {
              text: "A batch every night for both, since the amounts are the same in the end.",
              correct: false,
              explanation: "The card would be used all day before the job noticed.",
            },
          ],
        },
      },
      {
        title: "Load first, reshape later",
        body: `The classic order is [[etl|ETL]]: take data out, reshape it, load only the result. Data warehouses now have plenty of cheap storage and computing power, so many teams use [[elt|ELT]]: load the raw data as it is, then reshape it inside the warehouse and keep both.`,
        design: drawing(`
          data s1 0,0 Source
          service t1 1,0 Reshape
          warehouse w1 2,0 Warehouse: the result
          s1 > t1
          t1 > w1
          area ETL : s1 t1 w1
          data s2 0,2 Source
          warehouse r2 1,2 Warehouse: raw data
          warehouse w2 2,2 Warehouse: the result
          s2 > r2 : as it is
          r2 > w2 : reshape
          area ELT : s2 r2 w2
        `),
        question: {
          prompt:
            "A bug in the reshaping step has dropped refunds for a month. What does keeping the raw data change?",
          options: [
            {
              text: "The fixed step can run again over that month, without asking the source for it.",
              correct: true,
              explanation:
                "The source may no longer have it: apps overwrite and delete rows. Raw data that is never changed is what makes mistakes later in the pipeline repairable. It also holds personal data, so it needs an expiry date and limited access.",
            },
            {
              text: "The bug could not have happened, since the refunds would still be in the raw data.",
              correct: false,
              explanation:
                "The same mistake can be made inside the warehouse. What changes is how it is repaired.",
            },
            {
              text: "Reports become faster, since they can read the raw data and skip the reshaping step.",
              correct: false,
              explanation: "Reports read the reshaped tables either way.",
            },
          ],
        },
      },
      {
        title: "What is one row?",
        body: `Before building a table for reports, decide its [[grain]]: what one row stands for. A common layout has one large table of facts at one grain, such as one row per item sold, surrounded by small tables that describe customers, products and days.

Say an orders table holds a shipping fee per order. An analyst joins it with the items, one row per item, and adds up the fee.`,
        design: drawing(`
          data order 0,0.8 Order 42: fee $5
          data i1 1.2,0 Item: shirt
          data i2 1.2,0.8 Item: shoes
          data i3 1.2,1.6 Item: hat
          order > i1
          order > i2
          order > i3
          note 2,0.4 The join gives one row per item, and each row also carries the columns of its order.
        `),
        question: {
          prompt: "An order of 3 items had a $5 shipping fee. What does the sum say?",
          options: [
            {
              text: "$15: the join repeats the order's fee on each of its 3 rows.",
              correct: true,
              explanation:
                "The total looks plausible, so nobody notices. Keep values at the grain they belong to: add up fees in a table with one row per order, or split the fee over the items when building the table.",
            },
            {
              text: "$5, because it is one order and the database counts its fee once.",
              correct: false,
              explanation: "The database adds up rows, and after the join the order is on three of them.",
            },
            {
              text: "Nothing: tables of different grain cannot be joined at all.",
              correct: false,
              explanation:
                "They can, and the result is often useful. The danger is in adding up values that got repeated.",
            },
          ],
        },
      },
      {
        title: "Read only what is asked for",
        body: `Two years of events are too much to read for each question. Two things keep the work small. A [[columnStore|column store]] reads only the columns in the query, and a [[datePartition|partition by date]] keeps each day in its own piece, so a query with a date range opens only those days.`,
        design: drawing(`
          service q 0,1 Query
          data d1 1.4,0 Two years ago
          data d2 1.4,0.8 723 days in all
          data d3 1.4,1.6 The last 7 days
          area Table: 730 days : d1 d2 d3
          q > d3 : 5 columns of 7 days
        `),
        question: {
          prompt:
            "A table holds 730 days in 50 columns of similar size. A query needs 5 columns of the last 7 days. About how much of the table does it read?",
          options: [
            {
              text: "About 0.1%: 7 of the 730 days, and 5 of the 50 columns.",
              correct: true,
              explanation:
                "7/730 is about 1%, and a tenth of that is 0.1%. Many warehouses charge by the data read, so this is also the difference in cost. A query that forgets the date reads a hundred times more.",
            },
            {
              text: "About 1%: the 7 days it needs, with all of their columns.",
              correct: false,
              explanation:
                "That is what the partitions save. Reading only 5 of the 50 columns saves another nine tenths.",
            },
            {
              text: "All of it, since any of the rows could match the query.",
              correct: false,
              explanation: "Rows of other days are in other pieces, which the query never opens.",
            },
          ],
        },
      },
      {
        title: "Safe to run again",
        body: `Jobs fail halfway: a machine restarts, a network call times out. The scheduler then runs the job again. If yesterday's job adds its rows to a table, and it had already added half of them, the second run adds those twice.`,
        design: drawing(`
          service job 0,0.6 Yesterday's job
          warehouse sales 1.5,0.6 Sales table
          job > sales : adds yesterday's 10,000 rows
          note 0,1.4 The first run stopped halfway. The scheduler is about to start it again.
          note 1.5,1.4 Already here from yesterday: 5,000 rows.
        `),
        question: {
          prompt: "How should the job write yesterday's rows, so that running it again does no harm?",
          options: [
            {
              text: "Replace yesterday's partition as a whole, in one step.",
              correct: true,
              explanation:
                "However often it runs, the day ends up holding exactly one copy: the job is [[idempotency|idempotent]]. Replacing in one step also means that nobody reads a half-written day. Updating rows by a unique key works too, where rows cannot be replaced by the day.",
            },
            {
              text: "Check whether the table already has rows for yesterday, and skip the job if it does.",
              correct: false,
              explanation: "After a failure halfway it has some of them, so the rest would never be loaded.",
            },
            {
              text: "Turn off retries, and call someone when a job fails.",
              correct: false,
              explanation: "The person would then face the same question: run it again, or not?",
            },
          ],
        },
      },
      {
        title: "Filling in the past",
        body: `Sooner or later the past must be loaded again: a new column, a bug, a system being replaced. That is a [[backfill]], and it is often hundreds of times larger than a normal day.

Here a job loads old orders into the database that also runs the shop. The exporter puts rows in a queue, and four loaders of 16 cores write them as fast as they can.`,
        design: historyLoad(4, 16),
        task: {
          instruction: "Press play and watch the database and the latency for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", above: 60 },
            ],
          },
          feedback: `The loaders fill the database with writes, and the customers' queries wait behind them or are refused. The shop is no busier than on any other day.`,
        },
      },
      {
        title: "Slowly enough",
        body: `The history has waited for years; customers will not wait a second. The queue can hold the rows, so the loaders can work at a pace that leaves room for the shop.`,
        task: {
          instruction:
            "Remove loaders until one is left, and set its **Cores** to 4. Watch the latency again.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "worker", max: 1 },
              { kind: "setting", type: "worker", field: "cores", atMost: 6 },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", below: 35 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `The backlog now grows in the queue, where it hurts nobody, and shrinks once the exporter is done. A backfill is usually given a limit like this one, run at quiet hours, or sent to a copy of the database that no customer uses.`,
          example: historyLoad(1, 4),
        },
      },
      {
        title: "In the right order",
        body: `Real pipelines have dozens of jobs that need each other's results: load orders, load refunds, build the sales table, refresh the dashboard. Starting each at a fixed hour works until one of them runs late.`,
        design: drawing(`
          service o 0,0 Load orders
          service r 0,1.4 Load refunds
          service s 1.2,0.7 Build the sales table
          service d 2.4,0.7 Refresh the dashboard
          o > s : ready at 02:20
          r > s : still running
          s > d
          note 1.2,1.5 Set to start at 03:00, whatever happened before.
        `),
        question: {
          prompt:
            "Loading the refunds usually takes 20 minutes, so the sales table is built an hour later. Tonight the load takes 90 minutes. What should happen?",
          options: [
            {
              text: "The sales table waits for the load, since the scheduler knows that it depends on it.",
              correct: true,
              explanation:
                "This is [[orchestration]]: jobs start when what they need is ready, failed ones are retried, and what depends on them waits. Yesterday's correct dashboard is better than today's wrong one, as long as it says how old it is.",
            },
            {
              text: "The sales table is built on time, and the missing refunds are added the next night.",
              correct: false,
              explanation:
                "For a day, everyone would trust numbers without refunds, and nothing would tell them.",
            },
            {
              text: "The gap between the two is made two hours, which is enough for a night like this one.",
              correct: false,
              explanation:
                "That only moves the problem to a slower night, and makes every other night later.",
            },
          ],
        },
      },
      {
        title: "Finished is not the same as right",
        body: `A pipeline can succeed at every step and still be wrong. An app update stops sending the country, or half of the phones stop sending events: every job is green, and the report is off.`,
        design: drawing(`
          app a 0,0 Android phones
          app i 0,1.4 iPhones
          service job 1.1,0.7 Pipeline: succeeded
          warehouse report 2.2,0.7 Report
          a > job : 2 million events
          i > job : 0 events since Monday
          job > report : all jobs green
        `),
        question: {
          prompt: "Which check would catch that half of the phones stopped sending events?",
          options: [
            {
              text: "Comparing the day's number of rows with the same weekday in recent weeks.",
              correct: true,
              explanation:
                "The usual checks are few: is the data fresh, is the number of rows normal, are keys unique, are required columns filled. Run them before publishing a table, not after someone has used it.",
            },
            {
              text: "Checking that every job of the night has succeeded, with none started twice.",
              correct: false,
              explanation: "They did: half the usual rows load without any error.",
            },
            {
              text: "Checking that no required column is empty in any of the rows that arrived.",
              correct: false,
              explanation:
                "The rows that did arrive are complete. It would catch the missing country, though.",
            },
          ],
        },
      },
    ],
  },
  {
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
              explanation:
                "The slow machine may not answer at all, so nobody can be sure that it has stopped.",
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
  },
  {
    id: "lesson-80-data-modeling",
    title: "Data modeling",
    level: 6,
    summary:
      "Deciding which tables there are and what goes in them: one place for each fact in the app, facts and dimensions for reports, keeping history, results worked out in advance, and keys chosen for the questions asked.",
    concepts: [
      "data-modeling",
      "data-engineering",
      "normalization",
      "star-schema",
      "slowly-changing-dimensions",
      "nosql",
    ],
    unlockedComponents: [],
    startingDesign: drawing(`
      data o1 0,0 Order 1: customer 7
      data o2 0,1 Order 2: customer 7
      data o3 0,2 Order 3: customer 7
      data c 1.4,1 Customer 7: her email
      o1 > c
      o2 > c
      o3 > c
      note 2.1,0.8 Stored in one place. Every order only points to it.
    `),
    steps: [
      {
        title: "One place for each fact",
        body: `Data modeling is deciding which tables there are, what a row of each stands for, and how they point to each other. An app changes its data all day, so its tables are usually [[normalization|normalized]]: each fact is stored once. An order holds the customer's id, and the customer's email is only in the customer's row.`,
        question: {
          prompt: "A shop stored the customer's email in every order instead. What goes wrong first?",
          options: [
            {
              text: "A customer changes it, some orders keep the old one, and nobody knows which is right.",
              correct: true,
              explanation:
                "One change now has to reach many rows, and any that are missed disagree with the rest. Stored once, the email changes in one row, and every order leads to the new one.",
            },
            {
              text: "The orders table takes up too much space, since the same text is stored many times.",
              correct: false,
              explanation: "It grows a little, but storage is cheap. Copies that disagree are the real cost.",
            },
            {
              text: "Orders can no longer be found by customer, since an email is not a proper key.",
              correct: false,
              explanation: "They can, with an index on the email, until the email changes.",
            },
          ],
        },
      },
      {
        title: "Not every copy is a mistake",
        body: `The price of a product is in the product's row. When a customer buys it, the shop also writes the price into the order's item.`,
        design: drawing(`
          data item 0,0 Order item
          data product 1.4,0 Product: shoes
          item > product : points to
          note 0,0.8 Bought in March, price $80.
          note 1.4,0.8 Price today: $95.
        `),
        question: {
          prompt: "Is that a copy to remove?",
          options: [
            {
              text: "No: what the customer paid is a fact of its own, which the product's price is not.",
              correct: true,
              explanation:
                "The two values start out equal but mean different things: the price now, and the price agreed that day. Before removing a copy, ask whether it should change along with the original.",
            },
            {
              text: "Yes: the order can always look the price up in the product's row when it is needed.",
              correct: false,
              explanation: "After a price change, every old invoice would show an amount nobody paid.",
            },
            {
              text: "Yes, unless the copy makes the page so much faster that it is worth the space.",
              correct: false,
              explanation:
                "Speed can be a reason to copy, but here the order would be wrong without its own price, however fast the lookup.",
            },
          ],
        },
      },
      {
        title: "Tables for reports",
        body: `Reports ask other questions: sales per country, per product group, per week. Answering them from an app's many small tables takes long chains of joins, so a [[dataWarehouse|data warehouse]] often arranges the same data as a [[starSchema|star schema]].

In the middle is a **fact table** with one row per thing that happened. Around it are **dimension tables**, which describe who, what, where and when. The first decision is the [[grain]] of the facts.`,
        design: drawing(`
          data product 0,0 Product
          data customer 0,2 Customer
          data facts 1.2,1 Facts: sales
          data day 2.4,0 Day
          data place 2.4,2 Shop
          product > facts : what
          customer > facts : who
          facts > day : when
          facts > place : where
          note 1.15,1.7 What does one row of this table stand for?
        `),
        question: {
          prompt: "A shop wants sales by product group, country and week. Which fact table fits?",
          options: [
            {
              text: "One row per item of an order, with its amount and the keys of product, customer and day.",
              correct: true,
              explanation:
                "Every question is then the same shape: join a dimension or two, group, and add up. The finest grain can also answer questions nobody has asked yet, which totals cannot.",
            },
            {
              text: "One row per order, with its total and the keys of the customer, the country and the day.",
              correct: false,
              explanation:
                "An order can hold products of several groups, and its total cannot be split between them afterwards.",
            },
            {
              text: "One row per customer, with their country and the total of what they have bought so far.",
              correct: false,
              explanation: "The products and the days are gone, and the row changes with every order.",
            },
          ],
        },
      },
      {
        title: "When a customer moves",
        body: `Dimensions change slowly: a customer moves, a product changes groups. Ana lives in Serbia and moves to Germany on 1 March. The customer table can overwrite her country, or end the old row and add a new one. With a new row, each order keeps pointing to the row that was valid when it was placed. This is the problem of the [[slowlyChangingDimension|slowly changing dimension]].

Try both in the diagram, with both ways of counting sales per country.`,
        widget: "customerHistory",
        question: {
          prompt:
            "Last year's sales per country were already published. Which way of storing changes keeps them the same?",
          options: [
            {
              text: "Adding a row for each change, since old orders still point to the old country.",
              correct: true,
              explanation:
                "It also still answers the other question, by looking up each customer's current row. The price is more rows, and more care: counting the table's rows no longer counts customers.",
            },
            {
              text: "Overwriting, since there is then one clear row per customer and nothing is double.",
              correct: false,
              explanation:
                "Every move then changes the past: in the diagram, $100 of old sales go from Serbia to Germany. Overwriting is right for corrections, such as a misspelled name.",
            },
            {
              text: "Both keep them the same, as long as the orders themselves are never changed.",
              correct: false,
              explanation: "The orders stay the same. What changes is the country they are joined to.",
            },
          ],
        },
      },
      {
        title: "Numbers that do not add up",
        body: `Sales can be added up over any products, countries and days. Not every number works like that. Say a table holds the number of different visitors for each day.`,
        design: drawing(`
          data mon 0,0 Monday: 1,000
          data tue 0,0.8 Tuesday: 1,000
          data wed 0,1.6 Wednesday: 1,000
          service sum 1.4,0.8 The week: ?
          mon > sum
          tue > sum
          wed > sum
          note 2.2,0.3 Ana came on Monday, Tuesday and Wednesday. She is counted in each of these rows.
          note 0,2.4 The other four days also had 1,000 each.
        `),
        question: {
          prompt: "The week had 1,000 visitors each day. How many different visitors did the week have?",
          options: [
            {
              text: "It cannot be told: anywhere from 1,000 to 7,000.",
              correct: true,
              explanation:
                "Someone who came every day is in all seven numbers. Count the week from the visits themselves, or keep something for each day that can be merged, such as a [[hyperLogLog|HyperLogLog]].",
            },
            {
              text: "7,000, since each day adds 1,000 visitors.",
              correct: false,
              explanation: "Only if nobody came on two days of the week.",
            },
            {
              text: "1,000, since that is the average of the days.",
              correct: false,
              explanation: "Only if the same 1,000 people came every day.",
            },
          ],
        },
      },
      {
        title: "Averages of averages",
        body: `Serbia had 10 orders with an average of $100, and Germany 90 orders with an average of $20. A dashboard should show the average order of both together, from a table with one row per country.`,
        design: drawing(`
          data rs 0,0 Serbia: average $100
          data de 0,1.4 Germany: average $20
          service dash 1.4,0.7 Dashboard: both?
          rs > dash : 10 orders
          de > dash : 90 orders
          note 2.2,0.5 The middle between $100 and $20 is $60. Would that be right?
        `),
        question: {
          prompt: "What should each country's row hold?",
          options: [
            {
              text: "The sum of the orders and their number, so the dashboard divides after adding up.",
              correct: true,
              explanation:
                "($1,000 + $1,800) / 100 orders is $28. Store the parts that can be added, and work out averages, shares and rates last.",
            },
            {
              text: "The average, so that the dashboard can take the average of the two.",
              correct: false,
              explanation:
                "That gives $60, more than twice the real average, because 10 orders count as much as 90.",
            },
            {
              text: "The average, rounded to whole dollars so that no digits get lost.",
              correct: false,
              explanation:
                "Rounding is not the trouble. The number of orders behind each average is missing.",
            },
          ],
        },
      },
      {
        title: "Asked thirty times a second",
        body: `Everyone in the company opens the same sales dashboard, 30 times a second at the busiest hour. Each time, the warehouse adds up the raw rows again, which takes a core about 400 ms.`,
        design: dashboards(),
        task: {
          instruction: "Press play and watch the warehouse and the latency for fifteen seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 15 },
              { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
              { kind: "metric", metric: "errorRate", above: 0.5 },
            ],
          },
          feedback: `The warehouse can answer about 8 of these a second, and 30 come, so most people give up after 10 seconds. With 16 cores it would just about cope, at $1,020 a month instead of $300, and each dashboard would still take half a second.`,
        },
      },
      {
        title: "Work it out once",
        body: `All those dashboards show the same few numbers. A [[summaryTable|summary table]] holds them ready, with one row per day, country and product group, refreshed by a job every hour. A dashboard then reads some hundred rows instead of millions, in about 5 ms.`,
        task: {
          instruction:
            "The model decides how much work a question is. Select **warehouse** and give its **Search time** a median of 5 ms and a p99 of 20 ms, as with a summary table. Then watch for ten seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 30 },
              { kind: "setting", type: "database", field: "cores", atMost: 4 },
              { kind: "connection", from: "server", to: "database" },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
              { kind: "metric", metric: "latencyP99Ms", below: 100 },
              { kind: "nodeMetric", type: "database", metric: "utilization", below: 0.3 },
            ],
          },
          feedback: `The same 4 cores are now about 5% busy. The price is that the numbers can be an hour old, that a job has to keep them right, and that a question the table does not cover still needs the raw rows. So keep both. Some databases keep such a table up to date themselves, called a **materialized view**.`,
          example: dashboards({ kind: "lognormal", medianMs: 5, p99Ms: 20 }),
        },
      },
      {
        title: "Keys for the questions",
        body: `A key-value [[nosqlDatabase|NoSQL database]] turns the order around. It finds items quickly only by their key, so the questions come first and the tables follow. A key often has two parts: a [[partitionKey|partition key]] that decides which machine has the item, and a [[sortKey|sort key]] that orders the items sharing it.`,
        design: drawing(`
          data k1 0,0 Machine 1
          data k2 0,1 Machine 2
          data k3 0,2 Machine 3
          app chat 1.4,1 Messaging app
          note 2.2,0.6 Opens one conversation and shows its latest 50 messages.
          area Items are found by their key : k1 k2 k3
        `),
        question: {
          prompt: "A messaging app opens a conversation by showing its latest 50 messages. Which key fits?",
          options: [
            {
              text: "The conversation as the partition key, and the time of the message as the sort key.",
              correct: true,
              explanation:
                "The messages of a conversation then lie together in order, and the question reads 50 neighbors on one machine.",
            },
            {
              text: "The id of the message as the partition key, and the time as the sort key.",
              correct: false,
              explanation:
                "One message is found quickly by its id, but a conversation's messages are spread over every machine.",
            },
            {
              text: "The day as the partition key, and the conversation as the sort key.",
              correct: false,
              explanation:
                "All of today's messages, from every conversation, would land on one machine, and a quiet conversation's latest 50 may be spread over months.",
            },
          ],
        },
      },
      {
        title: "A second question",
        body: `Later the app needs a new page: all messages in which a user was mentioned, newest first. The table's key does not help, because those messages are in many conversations.`,
        design: drawing(`
          app app 0,1 Page of mentions
          data c1 1.4,0 Conversation 12
          data c2 1.4,1 Conversation 80
          data c3 1.4,2 Conversation 4,711
          app > c1 : @ana?
          app > c2 : @ana?
          app > c3 : @ana?
          note 2.2,0.6 One key for each conversation, and there are millions of them.
        `),
        question: {
          prompt: "What is the usual answer in such a database?",
          options: [
            {
              text: "A second table with the user as the partition key, written along with each such message.",
              correct: true,
              explanation:
                "This is [[denormalization]]: one copy for each question. Reads stay quick, writes do more work, and something has to keep the copies in step. Some databases maintain such a table themselves and call it a secondary index.",
            },
            {
              text: "Reading every conversation of the user, and keeping the messages that mention them.",
              correct: false,
              explanation: "That reads the whole table for each page view.",
            },
            {
              text: "Changing the first table's key to the user, so that one table is enough for both.",
              correct: false,
              explanation: "Then the mentions are quick to find and the conversations are not.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-75-nosql",
    title: "SQL or NoSQL",
    level: 6,
    summary:
      "What a key-value NoSQL database gives up to spread data over many machines, and how the number of copies a read asks and a write waits for decides what a failed or slow machine does to users.",
    concepts: ["nosql", "quorums", "consistency", "availability"],
    unlockedComponents: [],
    startingDesign: cartStore({ machines: 3 }),
    steps: [
      {
        title: "What it gives up",
        body: `A relational (SQL) database answers any question about its data: join orders to customers, sum last month's sales, change two tables in one [[transaction]]. That is easiest with all the data on one machine, and all its writes go to one primary.

A [[nosqlDatabase|NoSQL database]] of the key-value kind promises less. It reads and writes one item by its key, and in return it can put every item on any of many machines.`,
        question: {
          prompt: "Which of these fits a key-value NoSQL database best?",
          options: [
            {
              text: "Shopping carts: huge numbers of them, each read and written on its own by the shopper's id.",
              correct: true,
              explanation:
                "Every request knows its key and touches one item, so requests spread over machines and nothing is missed by having no joins.",
            },
            {
              text: "Bookkeeping: every payment moves money between two accounts, and reports sum them in new ways each month.",
              correct: false,
              explanation:
                "Changing two accounts together calls for a transaction, and new kinds of reports need queries across items. A relational database gives both.",
            },
            {
              text: "A shop's back office with a few hundred orders a day, searched by date, customer or product.",
              correct: false,
              explanation:
                "One relational database carries this load easily, and its queries are what the work needs. Many machines would solve a problem the shop does not have.",
            },
          ],
        },
      },
      {
        title: "More machines, more writes",
        body: `Here 3,000 cart requests a second, 40% of them writes, go to a NoSQL database with three copies of each cart. With only three machines, every machine holds every cart and does every write, and about 40% of requests fail.`,
        task: {
          instruction: 'Press play, then select the database and set "Machines" to 6.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "nosql_database", field: "machines", atLeast: 5 },
              { kind: "runFor", seconds: 8 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Nothing fails, and each machine is about 77% busy. A cart is still on three machines, but each machine now holds half of the carts, so it does half of the writes. [[readReplica|Read replicas]] cannot do this: each of them repeats every write.`,
          example: cartStore(),
        },
      },
      {
        title: "Lose a machine",
        body: `With many machines, one of them failing is ordinary. Reads here ask two copies and writes wait for two: a [[quorum]] of three. The card shows it as "R 2 · W 2 of 3".`,
        task: {
          instruction: 'With the database selected, press "Take machine 1 down".',
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "carts" },
              { kind: "runFor", seconds: 12 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Users notice nothing. Every cart has at least two copies left, which is enough, and nothing had to take over: there is no primary to replace. The machines that share carts with machine 1 now answer its reads too and are up to about 90% busy, so leave room for that.`,
        },
      },
      {
        title: "Waiting for all of them",
        body: `The same database, with one change: reads ask a single copy, and to keep them up to date, writes now wait for all three. Each read is less work, so the machines are less busy.`,
        design: cartStore({ readConsistency: "one", writeConsistency: "all" }),
        task: {
          instruction: 'Press play, then "Take machine 1 down" again.',
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "carts" },
              { kind: "runFor", seconds: 12 },
              { kind: "metric", metric: "errorRate", above: 0.1 },
            ],
          },
          feedback: `About 20% of requests fail. Half of the carts have a copy on machine 1, and no write to those can be saved by all three copies, so half of the writes fail until it is back. Reads carry on, from the copies that are left.`,
        },
      },
      {
        title: "Wait for fewer",
        body: `Leave machine 1 down. These writes do not need every copy to be safe; two saved copies already survive losing one more machine.`,
        task: {
          instruction: 'Set "Writes wait for" to "A quorum".',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "nosql_database", field: "writeConsistency", equals: "quorum" },
              { kind: "outage", node: "carts" },
              { kind: "runFor", seconds: 12 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `The writes work again. The database keeps the ones machine 1 misses and hands them over when it returns. But reads still ask one copy, and 1 + 2 is not more than 3.`,
          example: cartStore({ readConsistency: "one", writeConsistency: "quorum" }),
        },
      },
      {
        title: "The copy that is behind",
        body: `A machine that is slow is harder than one that is gone: it still answers, but it saves writes late. A read that asks only that copy gets the old cart, a [[staleRead|stale read]].`,
        design: cartStore({ readConsistency: "one", writeConsistency: "quorum" }),
        task: {
          instruction: 'Press play, then select the database and press "Slow machine 1 down".',
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "carts", slow: true },
              { kind: "nodeMetric", type: "nosql_database", metric: "staleReadShare", above: 0.005 },
            ],
          },
          feedback: `Over 1% of reads return an old cart: an item the shopper just added is missing. Nothing fails, so an error chart would not show it.`,
        },
      },
      {
        title: "Ask enough copies",
        body: `Leave machine 1 slow. A write is confirmed once two of the three copies have it, so at any moment one copy may still be behind.`,
        task: {
          instruction: 'Set "Reads ask" so that no read can miss a confirmed write.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "nosql_database", field: "writeConsistency", equals: "quorum" },
              { kind: "outage", node: "carts", slow: true },
              { kind: "runFor", seconds: 12 },
              { kind: "nodeMetric", type: "nosql_database", metric: "staleReadShare", below: 0.0001 },
            ],
          },
          feedback: `No read is out of date: 2 + 2 is more than 3, so every read asks at least one copy with the latest write. It is not free. Each read is now work for two machines, and one that asks the slow machine still waits for it, which is why the slowest requests take over a second.`,
          example: cartStore(),
        },
      },
      {
        title: "Which one?",
        body: `Many systems use both kinds: a relational database for what needs transactions and queries, and a NoSQL one for the few kinds of data with very high traffic by key.`,
        question: {
          prompt:
            "A new product expects a few hundred requests a second and its features change weekly. What is a sound start?",
          options: [
            {
              text: "One relational database, moving a kind of data out when its traffic by key outgrows it.",
              correct: true,
              explanation:
                "One machine carries far more than this, and free-form queries help most while features change. Data with a clear key and heavy traffic can move later.",
            },
            {
              text: "A NoSQL database from the first day, since it scales further than one machine.",
              correct: false,
              explanation:
                "It pays now for growth that may never come: each new question about the data needs its own key or its own copy, worked out in advance.",
            },
            {
              text: "Either of them: both do the same, and only the syntax of the queries differs.",
              correct: false,
              explanation:
                "They promise different things. Joins and transactions across items on one side, and spreading writes over machines and losing one unnoticed on the other.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-76-search-index",
    title: "Search beside the database",
    level: 6,
    summary:
      "Why searching by words overloads a database, what a search index takes off it, and why its results can be behind: shards, copies and the lag during a large import.",
    concepts: ["search", "inverted-index", "indexing-lag", "sharding"],
    unlockedComponents: ["search_index"],
    startingDesign: productSearch(),
    steps: [
      {
        title: "A different kind of read",
        body: `Reading one product by its id takes a database well under a millisecond, because an [[index]] leads straight to the row. A search such as "waterproof jacket" has no id to look up.`,
        question: {
          prompt:
            "Why does an ordinary index on the product name not help a search for a word in the middle of it?",
          options: [
            {
              text: "It is sorted by the start of the name, so names with the word are all over it.",
              correct: true,
              explanation:
                "Like a phone book when you only know the first name. A search needs a structure that goes from each word to the items containing it: an [[invertedIndex|inverted index]].",
            },
            {
              text: "Databases shorten long text in an index, so words at the end of a name are lost.",
              correct: false,
              explanation: "They store it without trouble. Finding rows by a word inside it is what is slow.",
            },
            {
              text: "It does help, since the database can just jump to the word wherever it stands.",
              correct: false,
              explanation:
                "That works only for words the name starts with, since the index is sorted by the start of the name.",
            },
          ],
        },
      },
      {
        title: "Searches on the database",
        body: `This shop gets 400 requests a second. About a quarter of them are searches, and the database reads through its rows for each, about 45 ms of work instead of less than one.`,
        task: {
          instruction: "Press play and watch the database and the error rate.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
              { kind: "metric", metric: "errorRate", above: 0.1 },
            ],
          },
          feedback: `The database is full, and requests of every kind fail, not only searches: a quarter of the traffic is nearly all of the work. Users who only open a product page wait behind the searches.`,
        },
      },
      {
        title: "An index of its own",
        body: `A [[searchIndex|search index]] keeps an inverted index on separate machines. The server sends searches to it and everything else to the database. It holds a copy of the products, so the database must pass every change on to it.`,
        task: {
          instruction:
            "Add a search index. Connect the server to it, for the searches, and the database to it, for the changes. Then press play.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "search_index" },
              { kind: "connection", from: "database", to: "search_index" },
              { kind: "runs" },
              { kind: "runFor", seconds: 8 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
              { kind: "metric", metric: "latencyP99Ms", below: 60 },
            ],
          },
          feedback: `Nothing fails, and the database is down to about 6% busy. The card shows how far the index is behind the database: next to nothing, since it works in the few changes as they come.`,
          example: productSearch({}),
        },
      },
      {
        title: "The import",
        body: `Sellers now upload their catalogs: 1,200 requests a second, 60% of them writes. The database takes this easily, but the index must work every one of those changes in between searches.`,
        design: productSearch({}, { rate: 1200, writeShare: 0.6 }),
        task: {
          instruction: "Press play and watch how far the search index is behind.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "search_index", metric: "searchLagMs", above: 1000 },
            ],
          },
          feedback: `Both shards are full, and a product saved now is not found for more than a second: the [[searchLag|search lag]]. Changes are never refused, so they wait in line together with the searches, which get slow too and start to fail.`,
        },
      },
      {
        title: "Shards or copies?",
        body: `Two ways to give the index more machines: split it into more **shards**, or keep more **copies** of each shard. A search asks one copy of every shard. A change goes to every copy of the one shard that holds the item.`,
        task: {
          instruction:
            "Double the machines so that the index keeps up with the import. Try both ways if you like.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "search_index", field: "shards", atLeast: 3 },
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "search_index", metric: "searchLagMs", below: 500 },
              { kind: "nodeMetric", type: "search_index", metric: "utilization", below: 0.85 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Four shards each get a quarter of the changes, and each search is split four ways, so the lag is gone. Two copies of two shards cost the same and still fall behind: every copy repeats every change of its shard. Copies are for many searches, and for losing a machine; shards are for much data and many changes.`,
          example: productSearch({ shards: 4 }, { rate: 1200, writeShare: 0.6 }),
        },
      },
      {
        title: "Not found, though it is saved",
        body: `Even a healthy index is a moment behind, often about a second in real systems, which gather changes and make them searchable together.`,
        question: {
          prompt:
            'A seller saves a new product, goes back to "My products", which uses the search index, and does not see it. What is the best fix?',
          options: [
            {
              text: "Read a seller's own list from the database, and keep the index for shoppers.",
              correct: true,
              explanation:
                "A list by seller has a key, so the database answers it quickly and always has the latest. Shoppers do not know about the new product yet, so a second's delay does not confuse them.",
            },
            {
              text: "Make every save wait until the search index has worked the change in.",
              correct: false,
              explanation:
                "Saving would then be as slow as the index, and would fail whenever the index is down, although the product was stored safely.",
            },
            {
              text: "Add more copies of each shard, so that the index takes in changes sooner.",
              correct: false,
              explanation: "Copies answer more searches. None of them makes a change visible sooner.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-94-choosing-a-database",
    title: "Choosing a database",
    level: 6,
    summary:
      "Which kind of database fits which kind of question: tables, documents, wide columns, time series and graphs, and what each further one costs.",
    concepts: ["nosql", "data-modeling", "databases"],
    unlockedComponents: [],
    startingDesign: drawing(`
  user t 0,0.7 A team
  data a 1.4,0 Relational
  data b 1.4,0.7 Key-value, document
  data c 1.4,1.4 Wide-column, series
  data d 1.4,2.1 Graph
  t > a : ?
  t > b : ?
  t > c : ?
  t > d : ?
`),
    steps: [
      {
        title: "Begin with the questions",
        body: `There are hundreds of databases and only a few kinds. What tells them apart is less how data looks than what is asked of it: how it is found, how much is read at once, how often it changes, and what must change together.`,
        question: {
          prompt:
            'A team says: "We have 300 GB of data. Which database should we use?" What is the most useful thing to ask back?',
          options: [
            {
              text: "Which questions the app asks most often, and how many reads and writes a second that makes.",
              correct: true,
              explanation:
                "300 GB fit into any of them. Whether an item is always fetched by its key, or searched and combined in new ways each week, points to one kind or another.",
            },
            {
              text: "Whether the data is structured or not, since that decides between SQL and NoSQL.",
              correct: false,
              explanation:
                "Nearly all data has a structure. If the database does not know it, the app has to.",
            },
            {
              text: "Which database large companies with that much data use, since it is proven there.",
              correct: false,
              explanation: "They use many, each for a problem of its own, and few teams have those problems.",
            },
          ],
        },
      },
      {
        title: "Things that all look different",
        body: `A shop sells shoes with a size and a color, laptops with memory and a screen, and wine with a year and a region. A page always shows one product with everything about it.`,
        design: drawing(`
  data s 0,0 Shoes: size, color
  data l 0,0.7 Laptop: memory
  data w 0,1.4 Wine: year, region
  user p 1.4,0.7 Product page
  s > p
  l > p
  w > p
`),
        question: {
          prompt: "How can these be stored so that a page needs one read?",
          options: [
            {
              text: "One document for each product, in a document store or in a JSON column of a relational table.",
              correct: true,
              explanation:
                "A document holds the fields that this product has. Many relational databases store and index such columns, so prices, stock and orders can stay in ordinary tables beside them. A document store of its own pays off when most of the data looks like this and is large.",
            },
            {
              text: "In one table with a column for every field that any of the products has.",
              correct: false,
              explanation:
                "It works for a few kinds. With hundreds, nearly every column of every row is empty.",
            },
            {
              text: "In a table with one row for each field: the product, its name and its value.",
              correct: false,
              explanation:
                'Every page then gathers thirty rows, and a filter such as "over 16 GB of memory and under $900" joins the table with itself for each condition.',
            },
          ],
        },
      },
      {
        title: "Written all the time, read in ranges",
        body: `A delivery company stores the position of 50,000 vans every 5 seconds, for two years. The usual question: where was van 12 on Tuesday afternoon?`,
        design: drawing(`
  service v 0,0 50,000 vans
  data d 1.4,0 Positions
  user u 2.49,0 Where was van 12?
  v > d : 10,000 a second
  d > u : a few hours of one
`),
        question: {
          prompt: "That is 630 billion rows, written at 10,000 a second. Which kind fits?",
          options: [
            {
              text: "A wide-column store, with van and day as the partition key and time as the sort key.",
              correct: true,
              explanation:
                "All positions of one van and day lie together in order, so the question reads one short stretch on one machine. Such stores take writes on every machine, and most are built on [[lsmTree|LSM trees]], which are good at taking in new rows. The day in the key keeps a partition from growing without end.",
            },
            {
              text: "One relational database on a strong machine, with an index on the van and the time.",
              correct: false,
              explanation:
                "10,000 writes a second are possible on a strong machine. Two years of them do not fit on one, and every shard would have to be managed by hand.",
            },
            {
              text: "A graph database, since vans drive on roads and roads connect places to each other.",
              correct: false,
              explanation:
                "The question is about one van and a range of time, not about how things are connected.",
            },
          ],
        },
      },
      {
        title: "Numbers over time",
        body: `Now the vans also send fuel level, speed and engine temperature. People look at charts: the average fuel use of all vans per week, for a year.`,
        design: drawing(`
  service v 0,0.7 Vans, every 5 s
  data t 1.2,0.7 Time series
  user c 2.4,0 Chart: last hour
  user y 2.4,1.4 Chart: last year
  v > t : fuel, speed
  t > c : every value
  t > y : weekly averages
`),
        question: {
          prompt: "What does a time-series database add for this?",
          options: [
            {
              text: "It packs values tightly, keeps averages for old periods, and deletes old raw data.",
              correct: true,
              explanation:
                "Values next to each other are nearly the same, so they shrink to a fraction. A chart of a year reads the averages and not billions of rows. Several of these are extensions of a relational database, which saves running another system.",
            },
            {
              text: "Transactions over several vans, so that a chart never shows only half of a change.",
              correct: false,
              explanation: "Measurements are only added, one by one. Nothing has to change together.",
            },
            {
              text: "Exact values for all time, since it has the space for every single measurement.",
              correct: false,
              explanation: "Usually it is the other way round: exact for some weeks, averages after that.",
            },
          ],
        },
      },
      {
        title: "Friends of friends",
        body: `A network has 10 million people with 100 friends each. A page shows the friends of one person. A new feature should show how two people are connected, over up to five steps.`,
        design: drawing(`
  user a 0,0.7 Ana
  user b 0.8,0 Friend
  user c 0.8,1.4 Friend
  user d 1.6,0.7 Friend of a friend
  user e 2.4,0.7 Ben
  a > b
  a > c
  b > d
  c > d
  d > e
`),
        question: {
          prompt: "Is that a reason to use a graph database?",
          options: [
            {
              text: "For the new feature, yes: each step multiplies the people to look at by about 100.",
              correct: true,
              explanation:
                "After three steps there are up to a million people, and a relational database joins the table with itself for each step. A graph database follows links directly. It still has to visit them, so set a limit on the steps, and search from both ends.",
            },
            {
              text: "Yes, for everything: data about people belongs in one, since people are connected.",
              correct: false,
              explanation:
                "Names, settings and messages are found by a key. Links between people are only a small part of the data.",
            },
            {
              text: "No: a table with an index on both people answers either question just as quickly.",
              correct: false,
              explanation:
                "For one or two steps, yes. The fifth step would go through more pairs than the table has rows.",
            },
          ],
        },
      },
      {
        title: "Several at once",
        body: `A grown shop has its orders in a relational database, a search index for its products, a cache, and a warehouse for reports.`,
        design: drawing(`
  data o 0,0.7 Orders, products
  search s 1.4,0 Search index
  data c 1.4,0.7 Cache
  warehouse w 1.4,1.4 Warehouse
  o > s : a copy
  o > c : a copy
  o > w : a copy
`),
        question: {
          prompt: "What does each further database cost, besides its machines?",
          options: [
            {
              text: "One more copy that can be late or wrong, and one more system to know and look after.",
              correct: true,
              explanation:
                "So decide for each kind of data which place is the truth, and let the others be made from it, never written on their own. Add one when a question cannot be answered well enough without it.",
            },
            {
              text: "Nothing, since each of them is the best for its purpose and saves work elsewhere.",
              correct: false,
              explanation:
                "Each is, and the work is in between them: keeping copies in step, and knowing four systems at three in the morning.",
            },
            {
              text: "Twice the typing: whatever goes into the first has to be entered in the next as well.",
              correct: false,
              explanation:
                "Nobody should enter it twice. A stream of changes from the first one feeds the others.",
            },
          ],
        },
      },
      {
        title: "The ordinary choice",
        body: `A team of six starts a booking service for sports halls. They expect 2,000 requests a second in two years, and 500 GB of data. All six know relational databases.`,
        design: drawing(`
  user u 0,0.7 Sports clubs
  service a 1.1,0.7 Booking service
  data d 2.3,0.7 Which database?
  u > a : 2,000 a second
  a > d : 500 GB
`),
        question: {
          prompt: "What should they take, and how would they say it in an interview?",
          options: [
            {
              text: "A relational one: a hall must not be booked twice, and one machine carries the load.",
              correct: true,
              explanation:
                "That is a reason for each part: transactions, flexible queries, size. Then say what would change your mind, such as writes growing past what one machine can take, and which data would move first.",
            },
            {
              text: "A wide-column store: it spreads writes over many machines, so it is ready for growth.",
              correct: false,
              explanation:
                "It gives up checking bookings across rows, which they need today, for writes that they may never have.",
            },
            {
              text: "One of each kind at first: after a year, the numbers show which one works the best.",
              correct: false,
              explanation: "Six people would run five systems before the first hall is booked.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
