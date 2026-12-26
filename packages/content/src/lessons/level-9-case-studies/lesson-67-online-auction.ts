import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const ONLINE_AUCTION = LessonSchema.parse({
  id: "lesson-67-online-auction",
  title: "Case study: an online auction",
  level: 9,
  summary:
    "Taking bids that arrive at the same moment, bidding automatically up to a maximum, one item that everyone wants, showing a price to thousands of watchers, and closing fairly.",
  concepts: ["auctions", "lost-updates", "ordering", "hot-keys", "event-log"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user a 0,0 Ana bids $60
      user b 0,1.4 Ben bids $65
      service s1 1,0 Server 1
      service s2 1,1.4 Server 2
      data d 2.4,0.7 Highest bid: $50
      a > s1
      b > s2
      s1 > d : reads $50, writes $60
      s2 > d : reads $50, writes $65
    `),
  steps: [
    {
      title: "Two bids at the same moment",
      body: `"Design an online auction": sellers list items, people bid until a set time, and the highest bid wins. Two people bid $60 and $65 on an item that stands at $50, a few milliseconds apart, through two different servers. Each server reads the price, sees $50, and writes its own bid as the new highest.`,
      question: {
        prompt: "What can go wrong, and what prevents it?",
        options: [
          {
            text: "The $60 is written last and replaces the $65. Update only if the new bid is higher.",
            correct: true,
            explanation:
              'This is a [[lostUpdate|lost update]]. A conditional update, "set the price to 60 where the price is below 60", makes the database compare and write as one action, so the late $60 changes nothing and its bidder is told they were outbid.',
          },
          {
            text: "Nothing goes wrong: the database has kept both bids, and the higher one will win.",
            correct: false,
            explanation:
              "It keeps both if each bid is a row of its own, but the shown price was overwritten, and the next bidders act on the wrong one.",
          },
          {
            text: "The servers' clocks differ. Compare the times of the two bids, not their amounts.",
            correct: false,
            explanation:
              "The amounts decide here. Clocks on different machines disagree by milliseconds, which is the very difference in question.",
          },
        ],
      },
    },
    {
      title: "Bidding up to a maximum",
      body: `Few people want to sit and watch. With automatic bidding, each person enters the most they would pay, and the site bids for them, one step above the next highest.

Place some bids in the diagram. Try the same maximum from two people, in both orders.`,
      widget: "auction",
      question: {
        prompt: "Why must one item's bids be handled strictly one after another?",
        options: [
          {
            text: "The result depends on the order, as each bid is judged against the leader's maximum.",
            correct: true,
            explanation:
              "When two maximums are equal, the first one leads. Reading the leader and their maximum, comparing, and writing the new price is one decision. A lock on the item's row, or one worker that takes all bids of an item in order, keeps two of them from being made at once.",
          },
          {
            text: "The site can then charge the highest price that any of the bidders would have paid.",
            correct: false,
            explanation:
              "The price follows the second highest maximum, not the highest. A fixed order is about every bid being judged against the price that really stood when it came in.",
          },
          {
            text: "A database can handle only one bid at a time, whichever item the bid is meant for.",
            correct: false,
            explanation:
              "It handles thousands at once for different items. Only bids on the same item have to wait for each other.",
          },
        ],
      },
    },
    {
      title: "One item everyone wants",
      body: `Millions of auctions run at a time, and most get a bid now and then. One, a signed guitar, gets 3,000 bids a second in its last minute, while a row in the database can be locked and changed perhaps a few hundred times a second.`,
      design: drawing(`
          user o 0,0 Other auctions
          user g 0,1.4 A signed guitar
          service s 1.13,0.7 Servers
          data d 2.41,0.7 A row for each item
          o > s : a bid now and then
          g > s : 3,000 bids a second
          s > d : one lock for each row
          note 2.41,1.5 The guitar's row can change perhaps 300 times a second.
        `),
      question: {
        prompt: "How does the site keep up with the guitar?",
        options: [
          {
            text: "Put bids in a log split by item, and let one worker decide each part's in memory.",
            correct: true,
            explanation:
              "All bids of one item land in the same part, in order, and need no locks; in memory one worker decides far more than 3,000 a second. The log keeps every bid, so a replacement worker can read it again after a crash. This is how a stock exchange does it too.",
          },
          {
            text: "Add several read replicas, so that the bids are spread over more than one database.",
            correct: false,
            explanation:
              "Replicas answer reads. Every bid is a write to the same row, which all still meet in one place.",
          },
          {
            text: "Split the guitar's bids over several shards, by the bidder that each came from.",
            correct: false,
            explanation:
              "Then each shard knows only some of the bids, and finding the leader means asking all of them for every bid.",
          },
        ],
      },
    },
    {
      title: "The price everyone sees",
      body: `Fifty thousand people have the guitar's page open. The price changes many times a second.`,
      design: drawing(`
          data p 0,0 The guitar's price
          service s 1.16,0 Servers
          user v 2.49,0 50,000 open pages
          p > s : many times a second
          s > v : what, and how often?
        `),
      question: {
        prompt: "What should their pages show, and how exact must it be?",
        options: [
          {
            text: "A price pushed about once a second; the real check comes with the bid.",
            correct: true,
            explanation:
              "Nobody can read changes faster than that, and pushing only the latest price keeps the messages few. A bid based on an old price is compared with the real one and gets a clear answer: accepted, or outbid.",
          },
          {
            text: "The exact price at every moment, so that nobody ever bids too little.",
            correct: false,
            explanation:
              "By the time any price reaches a screen, it may have changed. Only the place that decides the bids knows the current one.",
          },
          {
            text: "No price at all in the last minute, so that nobody can be misled by it.",
            correct: false,
            explanation: "That would be simple, but watching the price is what brings people to an auction.",
          },
        ],
      },
    },
    {
      title: "Closing time",
      body: `The auction ends at 20:00:00. Millions of auctions end each day, at times known in advance, and many bids arrive in the last second.`,
      design: drawing(`
          user a 0,0 Bid at 19:59:59.990
          user b 0,1.4 Bid at 20:00:00.010
          logs l 1.33,0.7 Log of this item
          service w 2.49,0.7 Decides the bids
          a > l : arrives late
          b > l : arrives late
          l > w : one after another
          note 1.33,1.5 The auction ends at 20:00:00.
        `),
      question: {
        prompt: "How should an auction be closed?",
        options: [
          {
            text: "The worker that decides the item's bids also closes it, with an entry in the same log.",
            correct: true,
            explanation:
              "A bid that comes after that entry is late. One place then decides both what counts as in time and who won, so they cannot disagree. Extending the end after a late bid gives others the chance to answer, which takes away the reason to bid in the very last second. Payment follows as a job that can be retried, with an [[idempotency|idempotency key]].",
          },
          {
            text: "Each of the servers stops accepting bids when its own clock says that it is 20:00:00.",
            correct: false,
            explanation:
              "Their clocks differ a little, so one server would accept a bid that another refuses.",
          },
          {
            text: "A job looks at all auctions once a minute, and closes those that are past their time.",
            correct: false,
            explanation:
              "Bids could still be accepted for up to a minute after the end. Such a job is a useful safety net for auctions that were missed, not the rule.",
          },
        ],
      },
    },
  ],
});
