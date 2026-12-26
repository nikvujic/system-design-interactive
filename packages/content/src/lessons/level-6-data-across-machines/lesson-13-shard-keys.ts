import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const SHARD_KEYS = LessonSchema.parse({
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
});
