import { LessonSchema } from "@sdi/schema";
import { handedOff, productSearch } from "../designs";
import { drawing } from "../drawing";

export const SEARCH = LessonSchema.parse({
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
            explanation:
              "They can, by reading every text from beginning to end, which takes far too long with 50 billion posts.",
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
});
