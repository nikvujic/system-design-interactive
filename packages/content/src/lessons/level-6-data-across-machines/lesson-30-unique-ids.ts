import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const UNIQUE_IDS = LessonSchema.parse({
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
            explanation: "Ranges never overlap, because the counter hands each range to exactly one server.",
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
        prompt: "A mobile app lets users write notes while offline and syncs them later. Which IDs fit best?",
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
});
