import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const PAYMENTS = LessonSchema.parse({
  id: "lesson-33-payments",
  title: "Case study: payments without double charges",
  level: 9,
  summary: "Charging a card exactly once when networks time out, requests repeat and servers crash halfway.",
  concepts: ["case-study", "idempotency", "transactions", "delivery-guarantees", "interviews"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user c 0,0 Customer
      service p 1,0 Payment service
      external x 2.4,0 Card processor
      c > p : pays
      p > x : charge $80
      note 1.7,0.8 10 seconds later, no answer has come back.
    `),
  steps: [
    {
      title: "The timeout that matters most",
      body: `"Design the checkout for an online shop." Most of it is ordinary, but one moment is not: the shop's payment service asks an outside card processor to charge the customer, and after 10 seconds there is still no answer.`,
      question: {
        prompt: "The request to charge the card timed out. What do you know?",
        options: [
          {
            text: "Nothing about the outcome: it may have failed, or only the answer was lost.",
            correct: true,
            explanation:
              "A [[timeout]] only says no answer arrived in time. Treating it as a failure and charging again risks charging twice; treating it as success risks shipping unpaid orders. The design has to find out, or make a repeat harmless.",
          },
          {
            text: "The charge failed, since no answer came, so it is safe to try it again.",
            correct: false,
            explanation:
              "The processor may have charged the card and only the reply was lost. A plain retry would then charge the customer a second time.",
          },
          {
            text: "The charge succeeded, since the processor had already received the request.",
            correct: false,
            explanation:
              "The request may have been lost on the way there, or rejected; there is no way to tell from silence.",
          },
        ],
      },
    },
    {
      title: "Making a repeat harmless",
      body: `The usual answer is an **idempotency key**: a unique value sent with the charge request. The processor remembers each key it has seen with its result, and a request repeating a known key gets the stored result back instead of a second charge. That makes the request [[idempotency|idempotent]], so the payment service can safely [[retry]] after a timeout.`,
      design: drawing(`
          service p 0,0 Payment service
          external x 1.36,0 Card processor
          data k 2.41,0 Keys it has seen
          p > x : charge $80, key 7f3a
          x > k : 7f3a: is it new?
          note 0,0.8 No answer. Sends the same charge again, with the same key.
          note 2.41,0.8 Key 7f3a: paid, receipt 5512.
        `),
      question: {
        prompt: "When should the idempotency key for a payment be created?",
        options: [
          {
            text: "Once, when the attempt is created, so that every retry sends the same key.",
            correct: true,
            explanation:
              "The key names the intended payment, not one request. Storing it with the order before the first call means even a payment service that crashes and restarts retries with the same key.",
          },
          {
            text: "Fresh for every request, so that no two requests can ever have the same one.",
            correct: false,
            explanation:
              "Then a retry looks like a brand-new payment to the processor, which charges again: exactly what the key was meant to prevent.",
          },
          {
            text: "After the charge has succeeded, so that it records what was really charged.",
            correct: false,
            explanation:
              "By then it is too late: the key has to travel with the request that might be repeated.",
          },
        ],
      },
    },
    {
      title: "Two copies at the same moment",
      body: `The shop's own API accepts idempotency keys from its apps too, because phones retry when a network drops. A customer taps "Pay" and the app, unsure whether the first tap went through, sends the same request again 50 ms later. Two servers receive the two copies at almost the same time.`,
      design: drawing(`
          app a 0,0.7 The app, one payment
          service s1 1.2,0 Server 1
          service s2 1.2,1.4 Server 2
          data k 2.4,0.7 Keys seen: none yet
          a > s1 : Pay, key 7f3a
          a > s2 : the same, 50 ms later
          s1 > k : seen 7f3a? no
          s2 > k : seen 7f3a? no
        `),
      question: {
        prompt:
          'Both servers check "have we seen this key?", both find no, and both charge. How is this prevented?',
        options: [
          {
            text: "Insert the key first, where keys must be unique. Only one insert succeeds.",
            correct: true,
            explanation:
              "Checking and then acting is the same gap as a [[lostUpdate|lost update]]. A unique constraint makes claiming the key a single step: the second insert fails, and that server waits for the first one's result or reports that the payment is in progress.",
          },
          {
            text: "Check for the key twice before charging, with a short pause in between.",
            correct: false,
            explanation:
              "Both servers can check twice before either one writes; more reads never close the gap.",
          },
          {
            text: "Ask the apps never to retry, so that a key cannot arrive a second time.",
            correct: false,
            explanation:
              "Then a dropped connection leaves the customer not knowing whether they paid. Retries are needed; the server must make them safe.",
          },
        ],
      },
    },
    {
      title: "Recording money",
      body: `Payment systems usually keep a **ledger**: an append-only list of entries, each moving an amount from one account to another. A customer's payment is one entry debiting the customer and crediting the shop. A refund is a new entry going the other way, never an edit of the old one. A balance is the sum of an account's entries.`,
      design: drawing(`
          data e1 0,0 Entry 1: $80
          data e2 1,0 Entry 2: $80
          data e3 2,0 Entry 3: $25
          note 0,1 From the customer to the shop: a purchase.
          note 1,1 From the shop to the customer: a refund.
          note 2,1 From the customer to the shop: another purchase.
          area Ledger: entries are only added : e1 e2 e3
        `),
      question: {
        prompt: "Why add entries instead of updating a balance column in place?",
        options: [
          {
            text: "Every change stays on record, and a mistake is fixed by a new entry.",
            correct: true,
            explanation:
              "With only a balance column, a bug or a lost update silently changes money and leaves no trace. An append-only record lets the system, auditors and support staff see how every balance came about.",
          },
          {
            text: "Only entries can store exact amounts; a balance has rounding errors.",
            correct: false,
            explanation:
              "Exact amounts come from storing whole cents (or decimals), not floating point; that applies to either design.",
          },
          {
            text: "It uses less storage, since an entry is smaller than an account row.",
            correct: false,
            explanation: "It uses more; the history is worth the space.",
          },
        ],
      },
    },
    {
      title: "Telling the rest of the system",
      body: `Once a payment succeeds, the warehouse must hear about it through a [[messageQueue|message queue]]. The payment service records the payment in its database and publishes a "paid" message. A crash can happen between those two steps.`,
      design: drawing(`
          service p 0,0.7 Payment service
          data d 1.4,0 Payments database
          data q 1.4,1.4 Message queue
          service w 2.4,1.4 Warehouse
          p > d : 1 saves the payment
          p > q : 2 publishes "paid"
          q > w : pack the order
          note 0,1.5 A crash between 1 and 2: paid for, and never packed.
        `),
      question: {
        prompt:
          "How can the record and the message never disagree, even if the service crashes between them?",
        options: [
          {
            text: "Write the message into an outbox table, in the same transaction as the payment.",
            correct: true,
            explanation:
              "A separate process publishes the rows of that table and marks them as sent. The [[transaction]] makes the payment and its message appear together or not at all. If the publisher crashes after sending but before marking a row, it sends again, so delivery is [[atLeastOnce|at least once]] and the warehouse ignores messages it has already handled.",
          },
          {
            text: "Publish the message first, and record the payment once the queue has confirmed it.",
            correct: false,
            explanation:
              "A crash after publishing leaves the warehouse shipping an order whose payment was never recorded.",
          },
          {
            text: "Record the payment, then publish the message, and retry that until it succeeds.",
            correct: false,
            explanation:
              "Retrying covers a failed publish, but not a crash right after the record is saved: the retry dies with the process, and the message is never sent.",
          },
        ],
      },
    },
    {
      title: "Checking against the outside world",
      body: `Even with all of this, the shop's records and the processor's can drift apart: a bug, a manual refund made in the processor's dashboard, a charge that was never confirmed. So payment systems run **reconciliation**: regularly comparing their ledger with the processor's settlement reports and flagging every difference for a fix. In an interview, mentioning reconciliation shows you expect failures that no single mechanism prevents.`,
      design: drawing(`
          data l 0,0 The shop's ledger
          data r 0,1.4 Processor's report
          service c 1.2,0.7 Compares every night
          service h 2.4,0.7 Someone looks into it
          l > c : 10,412 payments
          r > c : 10,413 payments
          c > h : one difference
        `),
    },
    {
      title: "Giving up, and trying again",
      body: `Shoppers' apps wait one second for a checkout, then give up and send it again, up to twice. The checkout server calls a payment provider, which usually answers in about 400 ms but sometimes takes seconds.`,
      design: {
        schemaVersion: 2,
        nodes: [
          {
            id: "shoppers",
            type: "clients",
            requestsPerSecond: 100,
            writeShare: 0,
            timeoutMs: 1000,
            retries: 2,
            retryDelayMs: 200,
          },
          {
            id: "checkout",
            type: "server",
            cores: 8,
            queueCapacity: 100,
            serviceTime: { kind: "lognormal", medianMs: 2, p99Ms: 8 },
          },
          {
            id: "payments",
            type: "external_service",
            responseTime: { kind: "lognormal", medianMs: 400, p99Ms: 3000 },
          },
        ],
        edges: [
          { from: "shoppers", to: "checkout" },
          { from: "checkout", to: "payments" },
        ],
      },
      task: {
        instruction:
          "Press play and select payments. Compare the calls it answers per second with the 100 checkouts shoppers send.",
        done: {
          kind: "all",
          conditions: [
            { kind: "runFor", seconds: 15 },
            { kind: "nodeMetric", type: "external_service", metric: "completedPerSecond", above: 105 },
          ],
        },
        feedback: `About 14 checkouts a second take longer than the app waits, so it sends them again. But the first try is not stopped: the server still waits for payments and gets its answer. Payments answers about 112 calls a second for 100 checkouts, and each extra one is a customer who may have been charged twice.`,
      },
    },
    {
      title: "Charging once",
      body: `Retries are needed, since the first try may really have failed. They must not charge twice.`,
      question: {
        prompt: "How does an idempotency key stop the second charge?",
        options: [
          {
            text: "Every try sends the same key, and the provider returns the first result again.",
            correct: true,
            explanation:
              "The key is made once per checkout, before the first try, and travels with every retry. Payment providers accept such a key on charge requests for exactly this reason.",
          },
          {
            text: "The server sees that the app has given up, and stops working on the request.",
            correct: false,
            explanation:
              "It does not know the app gave up, and even if it did, the provider may already be charging. The charge itself has to be safe to repeat.",
          },
          {
            text: "It gives the first charge more time, so that no try is made while it is running.",
            correct: false,
            explanation:
              "It makes them rarer, since fewer checkouts time out, but any timeout still leaves some.",
          },
        ],
      },
    },
  ],
});
