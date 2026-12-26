import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const SAGAS = LessonSchema.parse({
  id: "lesson-34-sagas",
  title: "Transactions across services",
  level: 6,
  summary:
    "Keeping several services consistent when no single database transaction covers them all: two-phase commit and sagas.",
  concepts: ["transactions", "two-phase-commit", "sagas", "microservices"],
  unlockedComponents: [],
  startingDesign: drawing(`
      service site 0,1 Travel site
      service f 1.2,0 Flights
      service h 1.2,1 Hotels
      service p 1.2,2 Payments
      data df 2.2,0 Seat reserved
      data dh 2.2,1 No room left
      data dp 2.2,2 Not charged yet
      site > f : 1 a seat
      site > h : 2 a room
      site > p : 3 charge the card
      f > df
      h > dh
      p > dp
    `),
  steps: [
    {
      title: "One booking, three databases",
      body: `A travel site books a trip in three steps: reserve a seat with the flights service, reserve a room with the hotels service, and charge the card through the payments service. Each service has its own database, so no single [[transaction]] can cover all three.`,
      question: {
        prompt: "The seat is reserved, then the hotel turns out to be full. What has to happen?",
        options: [
          {
            text: "The seat must be released, or the customer holds a flight without a trip.",
            correct: true,
            explanation:
              "Within one database, a failed step rolls back the whole transaction. Across services nothing does that for free: the design has to either make all three agree before anything is final, or undo the steps that already happened.",
          },
          {
            text: "Nothing: the flights database rolls its change back when the hotel fails.",
            correct: false,
            explanation:
              "The flights service already committed its reservation in its own database. It has no idea the hotel step failed unless someone tells it.",
          },
          {
            text: "The hotel has to be tried again and again until somebody gives up a room.",
            correct: false,
            explanation:
              "A full hotel is a real answer, not a passing glitch; retrying only delays the moment the seat has to be released.",
          },
        ],
      },
    },
    {
      title: "Two-phase commit",
      body: `[[twoPhaseCommit|Two-phase commit]] makes several databases commit together. A coordinator first asks every participant to **prepare**: do the work, lock what it touched, and promise it can commit. Only if every participant says yes does the coordinator tell them all to **commit**; if any says no, all of them roll back.`,
      design: drawing(`
          service c 0,1 Coordinator
          data f 1.4,0 Flights
          data h 1.4,1 Hotels
          data p 1.4,2 Payments
          c > f : 1 prepare? yes
          c > h : 1 prepare? yes
          c > p : 1 prepare? yes
          note 2.1,0.6 All three did the work, locked what it touched, and promised that they can commit.
          note 0,1.9 2 Now it should tell them the decision.
        `),
      question: {
        prompt:
          "Every participant has prepared, and then the coordinator crashes before sending its decision. What happens?",
        options: [
          {
            text: "They are stuck with their locks: they cannot decide until the coordinator returns.",
            correct: true,
            explanation:
              "A prepared participant may neither commit (another may have voted no) nor roll back (the coordinator may have decided to commit). Rows stay locked meanwhile, which is why two-phase commit is used sparingly across services.",
          },
          {
            text: "They all roll back after a short timeout, since no decision has reached any of them.",
            correct: false,
            explanation:
              "If the coordinator had decided to commit and told one participant before crashing, the others rolling back would leave the databases disagreeing.",
          },
          {
            text: "They all commit, since a prepared participant knows that everyone has said yes.",
            correct: false,
            explanation:
              "A participant only knows its own vote. Another may have voted no, in which case committing would be wrong.",
          },
        ],
      },
    },
    {
      title: "Sagas",
      body: `A [[saga]] gives up on committing everything at once. It runs each step as an ordinary local transaction, and gives each step a **compensating action** that undoes it in business terms: cancel the seat, release the room, refund the charge. If a step fails, the saga runs the compensations for the steps already done, newest first.`,
      design: drawing(`
          service s1 0,0 1 Reserve the seat
          service s2 1,0 2 Reserve the room
          service s3 2,0 3 Charge: declined
          s1 > s2 : done
          s2 > s3 : done
          service c1 0,1.4 Cancel the seat
          service c2 1,1.4 Release the room
          note 2,1.2 The room is released first, then the seat: the newest step is undone first.
          area Compensating actions : c1 c2
        `),
      question: {
        prompt: "What does a saga give up compared with a single transaction?",
        options: [
          {
            text: "Isolation: between the steps, others can see a booking that is only partly done.",
            correct: true,
            explanation:
              "Each step is visible as soon as it commits. Another customer may see the seat taken and pick a different flight, even though the reservation is canceled a second later. Designs live with this or mark such records as pending.",
          },
          {
            text: "Durability: a step that was completed can still be lost before the last one is.",
            correct: false,
            explanation:
              "Each step is a normal committed transaction in its service's database, as durable as any other.",
          },
          {
            text: "Nothing: with a compensation for each step, the result is that of a transaction.",
            correct: false,
            explanation:
              "The end state matches, but the steps in between are visible, and a compensation is a new action, not a rollback that erases what happened.",
          },
        ],
      },
    },
    {
      title: "Some steps cannot be undone",
      body: `A refund is not the same as never charging: the customer sees both on their statement. A confirmation email cannot be unsent at all. So the order of a saga's steps matters.`,
      design: drawing(`
          service mail 0,0 Send the email
          service seat 1,0 Reserve the seat
          service card 0,1.4 Charge the card
          service room 1,1.4 Reserve the room
          note 0,0.6 Cannot be undone.
          note 1,0.6 Undone by canceling it. Nobody notices.
          note 0,2 Undone by a refund, which the customer sees.
          note 1,2 Undone by releasing it. Nobody notices.
        `),
      question: {
        prompt: "In which order should the trip's steps run?",
        options: [
          {
            text: "Reserve the seat and the room, then charge the card, and send the email last.",
            correct: true,
            explanation:
              "Reservations are cheap to cancel, so they go first. The charge comes once the trip is certain, so a refund is rarely needed, and the step that cannot be undone at all comes when nothing can fail after it.",
          },
          {
            text: "Charge the card first, so that the money is secured before anything is reserved.",
            correct: false,
            explanation:
              "Then every failed reservation needs a refund, which the customer sees and which costs fees.",
          },
          {
            text: "In any order, since every step has a compensation that can undo it later on.",
            correct: false,
            explanation:
              "Compensations are not free or invisible, and some steps have none. Running the easily undone steps first keeps the damage of a failure small.",
          },
        ],
      },
    },
    {
      title: "Who runs the saga?",
      body: `With **orchestration**, one service holds the saga's state and tells each service what to do next. With **choreography**, there is no central service: each service listens for events (seat reserved, room reserved) and reacts with its own step. Either way, the messages between them are delivered [[atLeastOnce|at least once]], so every step and compensation must be [[idempotency|idempotent]].`,
      design: drawing(`
          service o 0,1 Orchestrator
          service of 1.2,0 Flights
          service oh 1.2,1 Hotels
          service op 1.2,2 Payments
          o > of : 1 reserve
          o > oh : 2 reserve
          o > op : 3 charge
          area Orchestration : o of oh op
          service cf 0,3.6 Flights
          service ch 1.1,3.6 Hotels
          service cp 2.2,3.6 Payments
          cf > ch : event: seat reserved
          ch > cp : event: room reserved
          area Choreography : cf ch cp
        `),
      question: {
        prompt: "Which is a fair reason to prefer orchestration?",
        options: [
          {
            text: "The flow and the state of each booking are in one place, easier to follow and debug.",
            correct: true,
            explanation:
              "With choreography, the flow exists only as the sum of which service reacts to which event, which is hard to see once there are more than a few steps. The orchestrator is one more service to run, but it can be scaled and replicated like any other.",
          },
          {
            text: "It removes the need for compensating actions, since the orchestrator checks first.",
            correct: false,
            explanation:
              "The orchestrator still has to run compensations when a step fails; it only decides when.",
          },
          {
            text: "It makes the saga atomic, since one service decides whether all the steps commit.",
            correct: false,
            explanation:
              "Neither style makes the steps commit together; that is what a saga gave up in the first place.",
          },
        ],
      },
    },
  ],
});
