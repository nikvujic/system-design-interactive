import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const QUORUMS = LessonSchema.parse({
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
});
