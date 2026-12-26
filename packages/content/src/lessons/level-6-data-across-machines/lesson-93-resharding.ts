import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const RESHARDING = LessonSchema.parse({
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
});
