import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const KEY_VALUE_STORE = LessonSchema.parse({
  id: "lesson-37-key-value-store",
  title: "Case study: a distributed key-value store",
  level: 9,
  summary:
    "Putting partitioning, replication, quorums, conflict handling and repair together into one always-writable store.",
  concepts: ["case-study", "consistent-hashing", "quorums", "conflicts", "interviews"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service s 0,1.2 put(cart:42, ...)
      data a 1.4,0 Machine A
      data b 1.4,0.8 Machine B
      data c 1.4,1.6 Machine C
      data d 1.4,2.4 Machine D, new today
      s > a : ?
      s > b : ?
      s > c : ?
      s > d : ?
    `),
  steps: [
    {
      title: "Spreading the keys",
      body: `"Design a key-value store": put(key, value) and get(key), for far more data than one machine holds, and writes that should almost never be refused, as for a shopping cart. The first decision is which machine holds which key, in a way that survives adding machines.`,
      question: {
        prompt: "How should keys be assigned to machines?",
        options: [
          {
            text: "Consistent hashing with many virtual positions for each of the machines.",
            correct: true,
            explanation:
              "With [[consistentHashing|consistent hashing]], a new machine takes over only the ranges next to its positions. Virtual positions spread each machine's ranges around the ring, so no machine gets a much larger share.",
          },
          {
            text: "The hash of the key, modulo the number of machines that are running.",
            correct: false,
            explanation:
              "Adding one machine changes the result for most keys, so most of the data would have to move.",
          },
          {
            text: "Ranges of keys in alphabetical order, one range for each machine.",
            correct: false,
            explanation:
              "Ranges keep neighboring keys together, which helps range scans, but popular prefixes make [[hotKey|hot spots]], and a key-value store does not need scans.",
          },
        ],
      },
    },
    {
      title: "Copies",
      body: `Each key is stored on N = 3 machines: the first three distinct machines found walking clockwise from the key's position on the ring.`,
      design: drawing(`
          data a1 0,0 Machine A
          data a2 0.8,0 Machine A again
          data b 1.6,0 Machine B
          data c 2.4,0 Machine C
          a1 > a2
          a2 > b
          b > c
          note 0,-1 The key cart:42 falls just before this position on the ring.
          note 1.2,0.8 The next positions, clockwise. Each machine has many of them.
        `),
      question: {
        prompt:
          "Why walk on to the next **distinct** machine, skipping virtual positions of a machine already chosen?",
        options: [
          {
            text: "Several positions in a row can belong to one machine, and copies on it are lost together.",
            correct: true,
            explanation:
              "Copies only protect data if they fail independently. Real systems go further and place the copies in different racks or zones, so one power or network failure cannot take all three.",
          },
          {
            text: "The ring stays balanced only if each of the machines gets the same number of the copies.",
            correct: false,
            explanation:
              "Balance comes from the virtual positions themselves; skipping is about failing independently.",
          },
          {
            text: "A machine cannot store two copies of one key, since the second overwrites the first.",
            correct: false,
            explanation: "It could, but the second copy would be useless when that machine fails.",
          },
        ],
      },
    },
    {
      title: "Always writable",
      body: `With N = 3, a write waits for W copies to confirm it and a read asks R copies. The [[quorum]] lesson showed that R + W > N makes every read meet the latest write.`,
      design: drawing(`
          app p 0,1 Puts shoes in the cart
          data a 1.4,0 Machine A
          data b 1.4,1 Machine B: no answer
          data c 1.4,2 Machine C: no answer
          p > a : saved
          p > b
          p > c
          note 2.2,0.8 N = 3. How many must confirm before the shop says "added to your cart"?
        `),
      question: {
        prompt:
          "Shopping-cart writes should succeed even when two of the three machines for a key are unreachable. Which setting allows that?",
        options: [
          {
            text: "W = 1: one confirmation is enough, though a read may miss the newest write.",
            correct: true,
            explanation:
              "With W = 1 and R = 1, R + W is not above N, so reads can be stale and two writes can land on different copies. The store chooses availability, so it must handle the conflicts that follow.",
          },
          {
            text: "W = 3: the write is safe everywhere, even if a machine then stops for good.",
            correct: false,
            explanation: "Then a single unreachable machine makes the write fail, the opposite of the goal.",
          },
          {
            text: "R = 3: a read asks all of the copies, so it does not matter who has the write.",
            correct: false,
            explanation: "The read setting does not decide whether a write is accepted.",
          },
        ],
      },
    },
    {
      title: "Two versions of one cart",
      body: `During a network problem, a customer adds a book on their phone, which reaches one copy, and a lamp on their laptop, which reaches another. Later both copies are reachable again, with different carts.

Try it on the diagram: add an item on A and another on B, then sync. Each version carries a version vector, a count of the writes each replica had made. Then turn on last write wins, which starts over, and do the same.`,
      widget: "versionVectors",
      question: {
        prompt: "Why not keep the version with the later timestamp?",
        options: [
          {
            text: "It silently drops one of the additions, and the machines' clocks can disagree.",
            correct: true,
            explanation:
              '[[lastWriteWins|Last write wins]] is simple but loses data whenever writes are concurrent. A [[versionVector|version vector]] can tell "one replaced the other" from "they happened independently", and in the second case the store keeps both and lets the application merge them: here, a cart with both items.',
          },
          {
            text: "A timestamp for each version takes up too much space in so small a cart.",
            correct: false,
            explanation: "A timestamp is a few bytes; the problem is which data it throws away.",
          },
          {
            text: "Nothing is wrong with it: the later write is always the one that is right.",
            correct: false,
            explanation:
              "Neither write knew about the other; keeping only one discards something the customer did.",
          },
        ],
      },
    },
    {
      title: "A machine is down",
      body: `One of a key's three machines is down for ten minutes. Writes for its keys keep arriving.`,
      design: drawing(`
          service s 0,1 Writes for cart:42
          data a 1.4,0 Machine A
          data b 1.4,1 Machine B
          data c 1.4,2 Machine C: down
          data d 2.4,2 Machine D
          s > a : saved
          s > b : saved
          s > c : ten minutes, no answer
        `),
      question: {
        prompt: "What does hinted handoff do?",
        options: [
          {
            text: "Another machine takes the write for the absent one, and passes it on later.",
            correct: true,
            explanation:
              "[[hintedHandoff|Hinted handoff]] keeps writes flowing during short outages. A quorum that counts such stand-ins is called a sloppy quorum. Until the handoff, the absent machine is missing those writes, so reads from it are stale.",
          },
          {
            text: "It moves the absent machine's keys to another machine, which then keeps them.",
            correct: false,
            explanation:
              "That is what happens when a machine is removed for good. A short outage only needs temporary cover.",
          },
          {
            text: "It refuses writes for the absent machine's keys, until that one has returned.",
            correct: false,
            explanation: "That is exactly what an always-writable store must avoid.",
          },
        ],
      },
    },
    {
      title: "Finding what differs",
      body: `Copies drift apart: a handoff that never happened, a write that reached only one copy. Comparing two machines' data key by key would mean sending all of it across the network.`,
      design: drawing(`
          data a 0,0 Machine A: 1 billion
          data b 1.6,0 Machine B: 1 billion
          a > b : the same keys, or nearly
          note 0,0.8 cart:42 holds shoes and a hat.
          note 1.6,0.8 cart:42 holds only shoes.
          note 0.8,1.6 Perhaps a few hundred keys differ. Which ones?
        `),
      question: {
        prompt: "How can two machines find the few keys where they differ without sending everything?",
        options: [
          {
            text: "They compare trees of hashes from the top down, only where the hashes differ.",
            correct: true,
            explanation:
              "With a [[merkleTree|Merkle tree]], equal top hashes mean the whole range matches, so only differing branches are explored, down to the few keys that need copying. Stores also repair copies when a read notices that they disagree.",
          },
          {
            text: "They compare the number of keys that each has, range by range, until one differs.",
            correct: false,
            explanation: "Two copies can have the same number of keys and still hold different values.",
          },
          {
            text: "They copy everything from the one that was up longest, since it has missed the least.",
            correct: false,
            explanation:
              "That sends all the data and overwrites writes the other machine has and this one lacks.",
          },
        ],
      },
    },
    {
      title: "Who is still there?",
      body: `Every machine has to know which others are up, since each of them passes requests on. The store has 1,000 machines and no leader that keeps the list. So each machine, once a second, tells three others chosen at random what it knows: who is there, and when each was last heard from. This is a [[gossip|gossip protocol]].`,
      design: drawing(`
  data a 0,0.7 Machine 12: "7 is gone"
  data b 1.2,0 Machine 90
  data c 1.2,0.7 Machine 431
  data d 1.2,1.4 Machine 855
  data e 2.4,0.7 Three more each
  a > b
  a > c
  a > d
  b > e
  c > e
  d > e
`),
      question: {
        prompt: "How long does it take until nearly all 1,000 know that machine 7 is gone?",
        options: [
          {
            text: "Under ten seconds, since the number multiplies with every round.",
            correct: true,
            explanation:
              "At best 1, 4, 16, 64, 256, then all; some are told twice, so it takes a few rounds more. Each machine sends three messages a second, however large the store is. The price is that for some seconds machines disagree, so the store must cope with a request sent to a machine that is gone.",
          },
          {
            text: "About 1,000 seconds, since it goes from one machine to the next.",
            correct: false,
            explanation: "That would be a chain. Here everyone who knows it passes it on in the same second.",
          },
          {
            text: "One second, since every machine sends a message every second.",
            correct: false,
            explanation:
              "Each one reaches only three others. Telling all of them at once would take a million messages a second.",
          },
        ],
      },
    },
  ],
});
