import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const CONSISTENT_HASHING = LessonSchema.parse({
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
});
