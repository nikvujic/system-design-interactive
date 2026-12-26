import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const CONSISTENCY_MODELS = LessonSchema.parse({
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
});
