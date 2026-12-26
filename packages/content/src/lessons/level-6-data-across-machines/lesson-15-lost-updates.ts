import { LessonSchema } from "@sdi/schema";
import { design } from "../designs";
import { drawing } from "../drawing";

export const LOST_UPDATES = LessonSchema.parse({
  id: "lesson-15-lost-updates",
  title: "Transactions and lost updates",
  level: 6,
  summary:
    "How two correct transactions running at once can lose an update, and the ways databases prevent it.",
  concepts: ["transactions", "isolation-levels", "lost-updates", "locking"],
  unlockedComponents: [],
  startingDesign: design([], []),
  steps: [
    {
      title: "Two at once",
      body: `A [[transaction]] groups reads and writes so they succeed or fail together. Each one can be perfectly correct alone and still go wrong when another runs at the same moment.

In the diagram, transaction A adds 50 to a balance of 100 and B adds 20, at the same time. Each reads the balance, adds its amount, and writes the result. Step through it with **Next step**.`,
      widget: "lostUpdate",
      question: {
        prompt: "The balance ends at 120 instead of 170. What went wrong?",
        options: [
          {
            text: "Both read 100 before either wrote, so B's total left out what A had added.",
            correct: true,
            explanation:
              "B's 120 is based on the 100 it read earlier, and overwrites A's 150. A's +50 disappears without any error: a [[lostUpdate|lost update]].",
          },
          {
            text: "A's write failed without an error, so only the change made by B was stored.",
            correct: false,
            explanation: "A's write succeeded and the balance was 150 for a moment, until B overwrote it.",
          },
          {
            text: "The database added the two numbers wrongly, since both arrived at once.",
            correct: false,
            explanation:
              "The database stored exactly what each transaction wrote; the transactions computed from a stale value.",
          },
        ],
      },
    },
    {
      title: "Isolation levels",
      body: `Databases offer [[isolationLevel|isolation levels]] that decide how much transactions running at once can see of each other. Many use **read committed** by default: a transaction only sees committed data, but that does not stop a read-then-write like the one above from losing an update. Some databases detect lost updates at stricter levels and abort one of the transactions; others do not, so it is worth checking what yours does.

The strictest level, **serializable**, makes transactions behave as if they ran one after another. It prevents this and subtler problems, at the cost of transactions waiting for each other or being aborted and retried.`,
      design: drawing(`
          service t1 0,0 Transaction 1
          service t2 0,1.3 Transaction 2
          data row 1.4,0.6 Stock: 5
          t1 > row : reads 5, writes 4
          t2 > row : reads 5, writes 4
          note 2.2,-0.1 Read committed: each saw only saved data. Two were sold, and the stock is 4.
          note 2.2,1.2 Serializable: as if one had finished before the other began.
        `),
    },
    {
      title: "Ways to keep both updates",
      body: `Try the other choices in the diagram. An **atomic update** lets the database do the read and write in one step. A **lock** makes the second transaction wait until the first is done. A **version check** lets both proceed, but refuses a write if the row changed since it was read, and the loser starts again.`,
      widget: "lostUpdate",
      question: {
        prompt: 'A "likes" counter is increased thousands of times a second. Which fix fits best?',
        options: [
          {
            text: "An atomic update: SET likes = likes + 1.",
            correct: true,
            explanation:
              "The database adds 1 to whatever the current value is in one step, with no read beforehand to go stale, no waiting for locks, and nothing to retry.",
          },
          {
            text: "Lock the row, read it, write it.",
            correct: false,
            explanation:
              "It is correct, but every increment waits for the one before, so thousands a second queue up behind a single [[rowLock|row lock]].",
          },
          {
            text: "A version check, retrying when the row changed.",
            correct: false,
            explanation:
              "Also correct, but with thousands of increments a second nearly every write finds the version changed, so most attempts are refused and retried.",
          },
        ],
      },
    },
    {
      title: "Holding a seat",
      body: `Locks and version checks suit different situations. A lock is held while a transaction works; a version check holds nothing and catches conflicts at the end.`,
      design: drawing(`
          user ana 0,0 Ana
          user ben 0,1.4 Ben
          service site 1.2,0.7 Ticket site
          data seat 2.2,0.7 Seat 14C: free
          ana > site : filling in the form
          ben > site : filling in the form
          site > seat
          note 2.2,1.5 Both see the seat as free, and both will press Confirm in about two minutes.
        `),
      question: {
        prompt:
          "A ticket site shows a seat as free; the user spends two minutes filling in a form, then confirms. How should the site make sure two users cannot both get the seat?",
        options: [
          {
            text: "On confirming, write the booking only if the seat is still free, and otherwise say so.",
            correct: true,
            explanation:
              "A conditional write, such as UPDATE … WHERE seat is free, holds nothing during the two minutes and lets exactly one confirmation succeed. Many sites also hold a seat for a few minutes on purpose, with an expiry, which is the same idea with a timeout.",
          },
          {
            text: "Lock the seat's row in the database when the form opens, until the user confirms.",
            correct: false,
            explanation:
              "A database lock held for minutes blocks everyone else who touches that row, and users who abandon the form leave it locked until a timeout.",
          },
          {
            text: "Nothing: two users confirming the same seat in one instant is too unlikely to matter.",
            correct: false,
            explanation:
              "Popular events make exactly that likely: thousands of people try the best seats in the first seconds.",
          },
        ],
      },
    },
    {
      title: "Across machines",
      body: `All of this assumed one database. Once data is spread over [[sharding|shards]] or replicas, keeping concurrent updates safe gets harder: a transaction touching two shards needs both to agree, and replicas that accept writes independently can each take a conflicting update. Many large systems therefore keep the data that must change together on one shard, and use atomic or conditional writes wherever they can.`,
      design: drawing(`
          service t 0,0.7 One transaction
          data s1 1.4,0 Shard 1: account A
          data s2 1.4,1.4 Shard 2: account B
          t > s1 : takes 50
          t > s2 : adds 50
          note 2.2,0.4 Each shard can save or refuse its own half. Who makes sure that both do the same?
        `),
    },
    {
      title: "One row that everyone changes",
      body: `Whichever way a database keeps updates safe, it changes one row for one transaction at a time. An atomic update takes a [[rowLock|row lock]] too, only a short one, and it keeps the lock until its transaction is saved.

For most rows nobody notices. But when a shop sells a single popular product, every order lowers the same stock. If each keeps the row for 5 ms, that row takes at most 200 orders a second, on a database of any size.`,
      design: drawing(`
          user b1 0,0 Order 1
          user b2 0,0.9 Order 2
          user b3 0,1.8 Order 3
          data row 1.2,0.9 Stock of one shoe
          external pay 2.3,0.9 Payment provider
          b1 > row : wants the row
          b2 > row : wants the row
          b3 > row : wants the row
          row > pay : 300 ms
        `),
      question: {
        prompt:
          "An order's transaction lowers the stock, calls the payment provider for 300 ms, and then commits. What happens in a rush?",
        options: [
          {
            text: "The stock row is locked for the whole call, so only about 3 orders a second get through.",
            correct: true,
            explanation:
              "The lock ends with the transaction, not with the update. Reserve the pair in a short transaction, call the provider outside it, and confirm or release the reservation in a second one.",
          },
          {
            text: "Nothing special: the database has no work to do during the call to the provider.",
            correct: false,
            explanation:
              "It does no work, but the row stays locked and the connection stays taken. Other orders for the product wait, each holding a connection too, until none is left for anybody.",
          },
          {
            text: "Two orders may take the same pair, since the stock is not saved before the end.",
            correct: false,
            explanation:
              "The lock prevents that. The stock stays right; the trouble is how few orders get through.",
          },
        ],
      },
    },
  ],
});
