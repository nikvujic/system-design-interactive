import { LessonSchema } from "@sdi/schema";
import { clients, edge } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/**
 * Orders for one busy stock (3,500 a second) and for all the others (2,000 a second) on matching
 * engines of one core each, about 0.17 ms an order. Shared, both go to engine-1; split, the other
 * stocks have engine-2.
 */
const stockEngines = (split: boolean) => {
  const engine = (id: string) => ({
    id,
    type: "server" as const,
    cores: 1,
    queueCapacity: 1000,
    serviceTime: { kind: "lognormal" as const, medianMs: 0.15, p99Ms: 0.4 },
  });
  const orders = (id: string, requestsPerSecond: number) => ({
    ...clients(requestsPerSecond),
    id,
    writeShare: 0,
  });
  return design(
    [
      orders("busy-stock", 3500),
      orders("other-stocks", 2000),
      engine("engine-1"),
      ...(split ? [engine("engine-2")] : []),
    ],
    [edge("busy-stock", "engine-1"), edge("other-stocks", split ? "engine-2" : "engine-1")],
  );
};

export const STOCK_EXCHANGE = LessonSchema.parse({
  id: "lesson-63-stock-exchange",
  title: "Case study: a stock exchange",
  level: 9,
  summary:
    "Matching buy and sell orders fairly in microseconds: one matching engine per stock, an order book with price-time priority, a sequenced log that makes everything replayable, and market data for everyone watching.",
  concepts: ["matching-engine", "order-book", "event-log", "determinism", "fan-out"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user a 0,0 Buy 100 at $20.00
      user b 0,1 Buy 100 at $20.00
      user c 0,2 Sell 100 at $20.00
      service e 1.4,1 Matching, one stock
      a > e : first
      b > e : 2 µs later
      c > e : 5 µs later
      note 2.2,0.7 Only 100 are for sale. Who gets them?
    `),
  steps: [
    {
      title: "One engine per stock",
      body: `An exchange matches buyers with sellers for thousands of stocks. Orders must be handled strictly in the order they arrive, in microseconds, and none may ever be lost.`,
      question: {
        prompt:
          "Why do exchanges usually match each stock on a single thread, rather than spreading one stock's orders over many machines?",
        options: [
          {
            text: "Fairness needs one exact order of arrival, which a single thread keeps without locks.",
            correct: true,
            explanation:
              "One thread handling one stock's orders in memory can do millions a second. Different stocks are independent, so the exchange scales by giving each engine its own set of stocks.",
          },
          {
            text: "The rules for matching are too complicated to be written as a program for many machines.",
            correct: false,
            explanation:
              "The rules are simple; what matters is that everyone agrees on one order of events for each stock.",
          },
          {
            text: "Even a busy stock has only a few orders a second, so more than one would be a waste.",
            correct: false,
            explanation:
              "Busy stocks see huge volumes; a single in-memory thread is simply very fast when it never waits.",
          },
        ],
      },
    },
    {
      title: "Matching orders",
      body: `Each stock has an [[orderBook|order book]]: buy orders (bids) and sell orders (asks) waiting at their prices. A new order trades with the best price on the other side first, and among orders at the same price, with the one that arrived first: price-time priority.`,
      widget: "orderBook",
      question: {
        prompt:
          "A new order buys 40 shares at up to 101. Two sell orders wait at 101: A1 (30 shares, earlier) and A3 (20 shares). What trades?",
        options: [
          {
            text: "30 shares with A1, then 10 with A3, both at 101.",
            correct: true,
            explanation:
              "A1 was first at that price, so it fills completely before A3 gets anything. A3 keeps its other 10 shares in the book.",
          },
          {
            text: "20 shares with each of A1 and A3, both at 101.",
            correct: false,
            explanation: "Orders at the same price are not shared equally here; the earlier one goes first.",
          },
          {
            text: "40 shares with A2, at 102, in a single trade.",
            correct: false,
            explanation: "102 is above the buyer's limit of 101, and cheaper shares are available.",
          },
        ],
      },
    },
    {
      title: "A log in front of the engine",
      body: `Before matching, every order passes a sequencer that stamps it with the next number and writes it to a log. The engine reads the log in that order.`,
      design: drawing(`
          user o 0,0.7 Orders
          service s 0.75,0.7 Sequencer
          logs l 1.61,0.7 Log: 1, 2, 3, 4, ...
          service e 2.49,0 Matching engine
          service e2 2.49,1.4 Another reader
          o > s
          s > l : gives numbers
          l > e : in that order
          l > e2 : in that order
        `),
      question: {
        prompt:
          "What does that log, together with matching that always gives the same result for the same orders, make possible?",
        options: [
          {
            text: "A standby can read it and hold the same book, and any day can be replayed exactly.",
            correct: true,
            explanation:
              "Because matching is deterministic, the log of orders is the whole truth: the book and every trade can be rebuilt from it. This is the same idea as replaying an [[eventLog|event log]].",
          },
          {
            text: "Orders that pay a higher fee can be moved ahead of the others before matching.",
            correct: false,
            explanation: "The sequence number is what makes arrival order fair and visible to all.",
          },
          {
            text: "The engine needs no memory of its own, since it can look up everything in the log.",
            correct: false,
            explanation: "The book still lives in memory for speed; the log is how it survives a crash.",
          },
        ],
      },
    },
    {
      title: "Not a database per order",
      body: `A matching step takes a few microseconds in memory. Writing each order to a database and committing it would take a millisecond or more.`,
      design: drawing(`
          user o 0,0.7 Orders
          service e 1.15,0.7 Matching: 5 µs each
          data m 2.49,0 Book in memory
          data d 2.49,1.4 Database
          o > e : 100,000 a second
          e > m : under 1 µs
          e > d : 1 ms for each commit
        `),
      question: {
        prompt: "How do exchanges stay that fast without losing orders?",
        options: [
          {
            text: "Append each order to a fast, replicated log, and keep the book only in memory.",
            correct: true,
            explanation:
              "Appending to a log is far cheaper than updating database rows, and copies on other machines protect it. Trades and balances flow to databases afterwards, outside the time-critical path.",
          },
          {
            text: "Keep the orders only in memory, since an exchange has very reliable machines.",
            correct: false,
            explanation: "Losing an order is unacceptable; the log is what makes recovery exact.",
          },
          {
            text: "Commit each order to a database that is large enough to do it in microseconds.",
            correct: false,
            explanation: "A commit per order still costs far more than the matching itself.",
          },
        ],
      },
    },
    {
      title: "Telling everyone what traded",
      body: `Thousands of trading firms want every trade and every change to the book the moment it happens.`,
      design: drawing(`
          service e 0,1 Exchange
          user a 1.6,0 Firm 1
          user b 1.6,1 Firm 2
          user c 1.6,2 Firm 3,000
          e > a : sent first?
          e > b : sent second?
          e > c : sent last?
          note 0,1.8 Trade: 100 at $20.00. Whoever knows it first can act on it first.
        `),
      question: {
        prompt: "How does an exchange publish market data fairly to all of them?",
        options: [
          {
            text: "Send one numbered stream of updates that reaches all subscribers the same way.",
            correct: true,
            explanation:
              "It is fan-out at its most demanding: the same data to many, at the same moment. Sequence numbers let a subscriber notice a missed update and ask for it again.",
          },
          {
            text: "Let each firm ask for the order book whenever it wants, as often as it likes.",
            correct: false,
            explanation:
              "Thousands of firms polling would slow the engine and give whoever polls fastest an edge.",
          },
          {
            text: "Send each firm a summary at the end of the day, to all of them at the same time.",
            correct: false,
            explanation: "Traders need each update within microseconds, not hours.",
          },
        ],
      },
    },
    {
      title: "One engine for many stocks",
      body: `Here each clients node is the order flow for some stocks, and each server is a matching engine: one core, about 0.17 ms an order. One busy stock sends 3,500 orders a second, all the others together 2,000, and both go to engine-1.`,
      design: stockEngines(false),
      task: {
        instruction: "Press play and look at the p50 and p99 latency.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "latencyP99Ms", above: 3 },
          ],
        },
        feedback: `engine-1 is about 90% busy. A typical order still takes under a millisecond, but the slowest 1% wait about 5 ms behind the orders ahead of them. One core cannot be helped by more threads: that would lose the single order of events that makes matching fair.`,
      },
    },
    {
      title: "Give the busy stock room",
      body: `Different stocks are independent, so other stocks can move to another engine. Exchanges do this between trading days, so that each engine has headroom for its busiest moments.`,
      task: {
        instruction:
          "Select engine-1 and press Duplicate in its toolbar. Then select the connection from other-stocks to engine-1, press Delete, and connect other-stocks to the new engine.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 2 },
            { kind: "connectionBetween", from: "other-stocks", to: "engine-1", exists: false },
            { kind: "runs" },
            { kind: "runFor", seconds: 5 },
            { kind: "metric", metric: "latencyP99Ms", below: 1.5 },
          ],
        },
        feedback: `The busy stock now has engine-1 to itself, at under 60% busy, and the other stocks use about a third of the new engine. The p99 falls from about 5 ms to under 1 ms. The busy stock's own 3,500 orders a second are still handled one after another, as fairness requires.`,
        example: stockEngines(true),
      },
    },
    {
      title: "Busier than one core",
      body: `Moving the other stocks away only helps until the busy stock alone fills its engine.`,
      question: {
        prompt: "What can an exchange do when one stock alone needs more than its single core can match?",
        options: [
          {
            text: "Make each order take less time, with no disk, network or checks inside the engine.",
            correct: true,
            explanation:
              "The book stays in memory, and the checks are done before an order reaches the engine. That is why matching engines are built so carefully for speed. Splitting one stock over several engines would need them to agree on the order of every event, which costs more time than it saves.",
          },
          {
            text: "Put a load balancer in front of several engines, which share that stock's orders.",
            correct: false,
            explanation:
              "Each engine would see only part of the orders, so a buyer on one and a seller on another would never be matched, and the order of arrival would no longer be one sequence.",
          },
          {
            text: "Accept that this stock's orders wait longer, since only the busiest one is affected.",
            correct: false,
            explanation:
              "Close to full, waits grow very quickly, as the p99 above showed at 90%. Exchanges plan for headroom instead.",
          },
        ],
      },
    },
  ],
});
