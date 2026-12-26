import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const CONSENSUS = LessonSchema.parse({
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
              "Real crashes are, but so are ones that never happened. Every false alarm costs an election.",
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
});
