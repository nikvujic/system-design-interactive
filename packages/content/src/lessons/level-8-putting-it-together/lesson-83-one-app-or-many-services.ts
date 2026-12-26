import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const ONE_APP_OR_MANY_SERVICES = LessonSchema.parse({
  id: "lesson-83-one-app-or-many-services",
  title: "One application or many services",
  level: 8,
  summary:
    "What splitting an application into services gains and costs, how to divide the data, and how to move step by step.",
  concepts: ["microservices", "monolith", "service-discovery", "availability", "data-ownership"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service cat 0,0 Catalog
      service ord 1,0 Orders
      service pay 2,0 Payments
      area One application, released as a whole : cat ord pay
      service c2 0,2 Catalog
      service o2 1,2 Orders
      service p2 2,2 Payments
      o2 > p2 : over the network
      c2 > o2 : over the network
    `),
  steps: [
    {
      title: "Start with one",
      body: `A [[monolith]] is one application that is built and released as a whole. [[microservices|Microservices]] split the same work into small applications that are released separately and call each other over the network.

One application can still run on many servers. Splitting the code and adding copies are separate decisions.`,
      question: {
        prompt: "Five developers build a new shop that expects 50 requests a second. How should they start?",
        options: [
          {
            text: "One application with clear internal parts, on a few servers with one database.",
            correct: true,
            explanation:
              "The load is small, and nobody knows yet where the natural borders are. Moving code between two parts of one application takes an afternoon. Moving it between two services, each with its own data, takes weeks.",
          },
          {
            text: "One service each for users, products, carts, orders and payments, to be ready for growth.",
            correct: false,
            explanation:
              "Five people would run five services, five releases and the network between them, before the shop has a customer. One application can grow far beyond 50 requests a second by adding copies.",
          },
          {
            text: "One application on one server, since it cannot be copied.",
            correct: false,
            explanation:
              "It can: if the servers keep no state of their own, a load balancer spreads the requests over as many copies as needed.",
          },
        ],
      },
    },
    {
      title: "Good reasons to split",
      body: `A split pays off when parts of an application pull in different directions: different teams that wait for each other's releases, very different needs for hardware, or a part whose crash must not take the rest down.`,
      design: drawing(`
          service cat 0,0 Catalog
          service chk 1,0 Checkout
          service rep 0,1 Reports
          service vid 1,1 Video conversion
          area One application, on the same machines : cat chk rep vid
          note 2,-0.2 Three teams, one release a week.
          note 2,0.9 Which of these parts has a reason to leave?
        `),
      question: {
        prompt: "Which of these is the strongest reason to move a part into its own service?",
        options: [
          {
            text: "Video conversion sometimes uses up all the memory, which also stops the checkout.",
            correct: true,
            explanation:
              "It needs other hardware, grows separately and fails in a way that harms the rest. All three problems go away when it runs on its own.",
          },
          {
            text: "The code has become messy, and nobody dares to change the oldest parts any more.",
            correct: false,
            explanation:
              "Services do not tidy code. The same tangle comes back as calls over the network, which are harder to change.",
          },
          {
            text: "Each request should become faster, and small services answer sooner than a large one.",
            correct: false,
            explanation: "Usually the opposite: what was a function call becomes a trip over the network.",
          },
        ],
      },
    },
    {
      title: "Calls that can fail",
      body: `A function call inside an application nearly always works and takes almost no time. A call to another service takes a millisecond or more, and may fail, hang, or succeed without the answer arriving.`,
      design: drawing(`
          service page 0,2 Page
          service s1 1.2,0 Service 1: 99.9%
          service s2 1.2,0.8 Service 2: 99.9%
          service s3 1.2,1.6 Service 3: 99.9%
          service s4 1.2,2.4 Service 4: 99.9%
          service s5 1.2,3.2 Service 5: 99.9%
          service s6 1.2,4 Service 6: 99.9%
          page > s1
          page > s2
          page > s3
          page > s4
          page > s5
          page > s6
          note 2,1.9 The page works only while all six do.
        `),
      question: {
        prompt:
          "Showing a page now needs six services, and each is up 99.9% of the time, independently of the others. How often does the page work?",
        options: [
          {
            text: "About 99.4% of the time, or over 4 hours of failure a month.",
            correct: true,
            explanation:
              "0.999 multiplied by itself six times is 0.994. One service alone would fail for about 44 minutes. This is why services need timeouts, [[fallback|fallbacks]] and [[circuitBreaker|circuit breakers]], and why a page should still work without its less important parts.",
          },
          {
            text: "About 99.9% of the time, the same as for each one of them.",
            correct: false,
            explanation:
              "That would need all six to fail at the same moments. When they fail independently, their failures add up.",
          },
          {
            text: "Nearly 100%, since six services can stand in for each other.",
            correct: false,
            explanation:
              "Copies of the same service do that. These six do different work, and the page needs all of them.",
          },
        ],
      },
    },
    {
      title: "One after another",
      body: `How the calls are arranged decides how long the page takes.`,
      design: drawing(`
          service page 0,1.6 Page
          service s1 1.2,0 Prices
          service s2 1.2,0.8 Stock
          service s3 1.2,1.6 Reviews
          service s4 1.2,2.4 Pictures
          service s5 1.2,3.2 Suggestions
          page > s1 : 20 ms
          page > s2 : 30 ms
          page > s3 : 40 ms
          page > s4 : 50 ms
          page > s5 : 60 ms
        `),
      question: {
        prompt:
          "The page calls five services that take 20, 30, 40, 50 and 60 ms. None needs the answer of another. How long do the calls take one after another, and how long all at once?",
        options: [
          {
            text: "200 ms, and about 60 ms.",
            correct: true,
            explanation:
              "In a row the times add up; at once, the slowest decides. A long chain in which each service waits for the next is a sign that the borders are in the wrong place.",
          },
          {
            text: "200 ms, and about 40 ms, the average.",
            correct: false,
            explanation: "The page is complete only when the last answer is there, and that one takes 60 ms.",
          },
          {
            text: "60 ms both times.",
            correct: false,
            explanation:
              "One after another, each call starts only when the one before has finished, so all five times count.",
          },
        ],
      },
    },
    {
      title: "Who owns the data",
      body: `Each service keeps its own data, and the others reach it only through that service's API or the events it sends.`,
      design: drawing(`
          service o 0,0 Orders
          service s 0,1.4 Shipping
          data t 1.4,0.7 Shared tables
          o > t : reads and writes
          s > t : reads and writes
          note 2.2,0.5 Orders wants to rename a column on Monday.
        `),
      question: {
        prompt:
          "Orders and shipping are separate services that read and write the same tables. What goes wrong first?",
        options: [
          {
            text: "Neither can change a table without the other, so they are released together.",
            correct: true,
            explanation:
              "This is a **distributed monolith**: all the costs of the network and none of the independence. If two parts always need the same tables and change together, they are probably one service.",
          },
          {
            text: "The database refuses connections that come from two different applications.",
            correct: false,
            explanation: "It accepts them without complaint, which is why this happens so easily.",
          },
          {
            text: "Nothing: sharing the tables avoids copies, so it is the better design here.",
            correct: false,
            explanation:
              "It avoids copies and ties the services together. Inside one application, shared tables are fine; between services, they are a hidden contract that nobody wrote down.",
          },
        ],
      },
    },
    {
      title: "What the split takes away",
      body: `In one application with one database, creating an order and reducing the stock is a single [[transaction]], and a report can join both tables.`,
      design: drawing(`
          service one 0,0 One application
          data db 1.2,0 One database
          one > db : one transaction
          service o 0,1.4 Orders
          data od 1.2,1.4 Orders database
          service s 0,2.4 Stock
          data sd 1.2,2.4 Stock database
          o > od : its own transaction
          s > sd : its own transaction
        `),
      question: {
        prompt: "Orders and stock now have a database each. How does an order reduce the stock safely?",
        options: [
          {
            text: "Each service commits its own step, and another step undoes it if a later one fails.",
            correct: true,
            explanation:
              "This is a [[saga]]. For a moment, one side knows about the order and the other does not, and the product has to allow for that. An [[outbox]] makes sure that the message between the two is not lost. Reports read from copies of the data gathered in one place.",
          },
          {
            text: "With one transaction around both changes, just as it was done in the one application.",
            correct: false,
            explanation:
              "A database's transaction covers only its own tables. Two-phase commit can cover both, but it holds locks while waiting for the slowest side, and few systems accept that.",
          },
          {
            text: "The order service writes to the stock database directly, right after its own database.",
            correct: false,
            explanation:
              "That brings back the shared tables, and the two writes still do not commit together.",
          },
        ],
      },
    },
    {
      title: "Finding each other",
      body: `Copies of a service come and go with every release and every scale-up, so their addresses cannot be written into a configuration file. With [[serviceDiscovery|service discovery]], the callers ask for a name and get the copies that are healthy now. Often a load balancer or the platform does this for them.

Clients outside see none of this. They talk to an [[apiGateway|API gateway]], which knows which service handles which address.`,
      design: drawing(`
          app client 0,0.8 Clients
          gateway gw 1,0.8 API gateway
          service a 2.2,0 Orders, copy 1
          service b 2.2,0.8 Orders, copy 2
          service c 2.2,1.6 Copy 3: crashed
          client > gw : /orders/42
          gw > a
          gw > b
          gw > c
          note 1,1.7 Healthy copies of "orders": 1, 2, 3
        `),
      question: {
        prompt: "A copy crashes without signing off. How do callers stop sending requests to it?",
        options: [
          {
            text: "Its health checks fail, and it is taken off the list.",
            correct: true,
            explanation:
              "Until that happens, some calls still reach the dead copy, so callers also need a timeout and a retry on another copy.",
          },
          {
            text: "An operator notices it and removes its address.",
            correct: false,
            explanation:
              "With copies that change many times a day, nobody could keep up. The list has to maintain itself.",
          },
          {
            text: "It tells the others so, and they drop its address.",
            correct: false,
            explanation:
              "One that is shut down properly does. One that crashes says nothing, which is why something else has to check.",
          },
        ],
      },
    },
    {
      title: "Moving step by step",
      body: `A large application is not rewritten in one go. The gateway first sends everything to the old application. Then one part is built as a service, and the gateway sends the addresses of that part there, at first for a few users. If something is wrong, it sends them back.

In an interview, name the parts first and split only where there is a reason: a different load, different hardware, a separate team, or a failure that must stay contained.`,
      design: drawing(`
          user u 0,0.7 Users
          gateway gw 1,0.7 API gateway
          service old 2.3,0 The old application
          service new 2.3,1.4 First new service
          u > gw
          gw > old : everything else
          gw > new : one part, 5% of users
        `),
      question: {
        prompt: "Which part is a good first one to move?",
        options: [
          {
            text: "Sending notifications: few others depend on it, and an outage only delays them.",
            correct: true,
            explanation:
              "The first move is mostly about learning: releases, monitoring, calls that fail. A part at the edge, with little data of its own, keeps the mistakes cheap.",
          },
          {
            text: "The orders: they are the heart of the business, so moving them gains the most.",
            correct: false,
            explanation:
              "Nearly everything touches them, and a mistake costs money at once. They come later, when the way of moving has been tried.",
          },
          {
            text: "All of them together: the old application can then be switched off much sooner.",
            correct: false,
            explanation:
              "Then nothing works until everything does, and there is no way back for a single part.",
          },
        ],
      },
    },
  ],
});
