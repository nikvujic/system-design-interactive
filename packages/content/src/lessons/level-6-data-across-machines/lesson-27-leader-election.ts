import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const LEADER_ELECTION = LessonSchema.parse({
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
            explanation: "That is the split brain majorities prevent: the group of 2 cannot gather 3 votes.",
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
            explanation: "It is a counter, not a key; its job is ordering leaders, not authenticating them.",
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
});
