import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const REPLICATION_MODES = LessonSchema.parse({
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
              "Reloading a page does not send a comment again. It was saved the first time, and simply not replicated yet.",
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
});
