import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const PARTITIONS_AND_CAP = LessonSchema.parse({
  id: "lesson-24-partitions-and-cap",
  title: "Network partitions and CAP",
  level: 6,
  summary: "What a replicated system must give up when its machines cannot reach each other.",
  concepts: ["network-partitions", "cap", "consistency", "availability"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user u1 0,0 Ana in Paris
      data d1 1,0 Copy in Paris
      data d2 2.2,0 Copy in New York
      user u2 1.2,1.4 Ana's bank card, NY
      u1 > d1 : take out 80
      u2 > d2 : take out 80
      note 1.62,-1.1 The line between them is cut. Both copies are running, and both show a balance of 100.
    `),
  steps: [
    {
      title: "When the network splits",
      body: `Replicas talk over a network, and networks fail in a nasty way: a [[networkPartition|network partition]] splits machines into groups that cannot reach each other, while every machine keeps running. Each side cannot tell whether the other side is down or merely unreachable.`,
      question: {
        prompt:
          "Two data centers hold copies of the same accounts and lose the link between them. A user on each side tries to update the same account. A system that puts consistency first will…",
        options: [
          {
            text: "Refuse the update on at least one side until the link is back, so the copies cannot diverge.",
            correct: true,
            explanation:
              "Only a side that can be sure it holds the authoritative copy, such as the one with a majority of replicas, may accept the write. The other side returns errors: it chooses consistency over availability.",
          },
          {
            text: "Accept both updates, and merge the two copies as soon as the link between them is back.",
            correct: false,
            explanation:
              "That keeps both sides available, but for a while the copies disagree; that is the availability choice.",
          },
          {
            text: "Carry on as usual, since a partition does not affect a system that is well built.",
            correct: false,
            explanation:
              "No design avoids the choice. While the sides cannot talk, each must either refuse some requests or risk disagreeing.",
          },
        ],
      },
    },
    {
      title: "The choice",
      body: `The [[cap|CAP theorem]] says that during a partition a replicated system must choose: refuse some requests to stay consistent, or answer all of them and accept that copies may disagree. Which is right depends on what a wrong answer costs.

Try both choices on the diagram, with a customer on each side of the partition booking the last seat, and move replicas from one side to the other.`,
      widget: "partition",
      question: {
        prompt:
          "Which of these is best kept available during a partition, accepting that copies may briefly disagree?",
        options: [
          {
            text: "What a customer has put in a shopping cart",
            correct: true,
            explanation:
              "Letting people keep adding items is worth more than a perfectly consistent cart; if two sides disagree, merging the carts is easy and the user checks the cart before paying.",
          },
          {
            text: "The balance of a bank account in a transfer",
            correct: false,
            explanation:
              "Two sides each allowing a withdrawal could spend the same money twice; refusing some requests is safer.",
          },
          {
            text: "Who gets the last free seat on a flight",
            correct: false,
            explanation: "Both sides could sell it, and only one passenger can sit there.",
          },
        ],
      },
    },
    {
      title: "Not two out of three",
      body: `CAP is often summed up as "choose two of consistency, availability and partition tolerance". That framing misleads.`,
      design: drawing(`
          data d1 0,0 Copy 1
          data d2 1.4,0 Copy 2
          d1 > d2 : fine on 364 days of the year
          data d3 0,1.4 Copy 1
          data d4 1.4,1.4 Copy 2
          note 0.66,1.2 Cut for ten minutes.
          note 2.2,-0.2 Nothing has to be given up here.
        `),
      question: {
        prompt: "What does the choice in CAP actually apply to?",
        options: [
          {
            text: "Only to what happens during a partition; the rest of the time a system can have both.",
            correct: true,
            explanation:
              "Partitions are not optional for a system spread over a network, so the real question is how it behaves when one happens. Without a partition, the trade-off is subtler: keeping replicas in step makes requests wait longer.",
          },
          {
            text: "To every request, all the time: a system is built as one or the other and stays that way.",
            correct: false,
            explanation:
              "When the network is healthy, nothing forces a system to give up consistency or availability.",
          },
          {
            text: "To systems that chose partition tolerance; one that drops it can have both of the others.",
            correct: false,
            explanation:
              "That only works on one machine; once data is on several, the network between them can fail, and the system must decide what to do then.",
          },
        ],
      },
    },
  ],
});
