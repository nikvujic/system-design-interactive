/**
 * Saving an order in the database and announcing it on a message queue, so other services (email,
 * shipping) can react: three ways to do both, and what each leaves behind when something fails.
 */
export type Approach = "writeThenPublish" | "publishThenWrite" | "outbox";

/**
 * `crash`: the order service crashes right after its first step. `queueDown`: the message queue
 * refuses messages for a while. `relayCrash`: the outbox relay crashes after publishing an event but
 * before marking it sent.
 */
export type Failure = "none" | "crash" | "queueDown" | "relayCrash";

export interface OutboxStep {
  /** Who acts: the order service, the outbox relay, or the message queue. */
  by: "service" | "relay" | "queue";
  action: string;
  /** What exists after this step: whether the order is in the database, and events published. */
  orderSaved: boolean;
  eventsSent: number;
  note?: string;
}

/** What the rest of the system ends up believing about the order. */
export type Outcome = "consistent" | "orderWithoutEvent" | "eventWithoutOrder" | "duplicateEvent";

/** Whether a failure can happen with an approach: only the outbox has a relay to crash. */
export function failureApplies(approach: Approach, failure: Failure): boolean {
  return failure !== "relayCrash" || approach === "outbox";
}

/** The steps of placing one order with this approach when this failure happens, in order. */
export function playOut(approach: Approach, failure: Failure): OutboxStep[] {
  const steps: OutboxStep[] = [];
  let orderSaved = false;
  let eventsSent = 0;
  const step = (by: OutboxStep["by"], action: string, note?: string) =>
    steps.push({ by, action, orderSaved, eventsSent, ...(note && { note }) });

  if (approach === "writeThenPublish") {
    orderSaved = true;
    step("service", "saves the order in the database and commits");
    if (failure === "crash") {
      step(
        "service",
        "crashes before publishing",
        "The order is saved, but no event was sent: no confirmation email, nothing shipped.",
      );
      return steps;
    }
    if (failure === "queueDown") {
      step(
        "queue",
        "refuses the event",
        "The order is already committed and cannot be taken back, so the service is left with an order nobody else knows about.",
      );
      return steps;
    }
    eventsSent = 1;
    step("service", "publishes “order placed” to the queue");
    return steps;
  }

  if (approach === "publishThenWrite") {
    if (failure === "queueDown") {
      step(
        "queue",
        "refuses the event",
        "Nothing has been saved yet, so the service can tell the customer it failed and they can try again.",
      );
      return steps;
    }
    eventsSent = 1;
    step("service", "publishes “order placed” to the queue");
    if (failure === "crash") {
      step(
        "service",
        "crashes before saving the order",
        "Email and shipping act on an order that is not in the database.",
      );
      return steps;
    }
    orderSaved = true;
    step("service", "saves the order in the database and commits");
    return steps;
  }

  orderSaved = true;
  step(
    "service",
    "saves the order and an “order placed” row in the outbox table, in one transaction",
    "Both rows commit together or not at all, because they are in the same database.",
  );
  if (failure === "crash")
    step(
      "service",
      "crashes",
      "The order and its outbox row are already committed, so the relay will still find it.",
    );
  if (failure === "queueDown") {
    step("queue", "refuses the event when the relay first tries");
    step("relay", "tries again a little later", "The outbox row stays unsent until the queue accepts it.");
  }
  eventsSent = 1;
  step("relay", "reads the unsent outbox row and publishes it to the queue");
  if (failure === "relayCrash") {
    step("relay", "crashes before marking the row sent");
    eventsSent = 2;
    step(
      "relay",
      "restarts, finds the row still unsent and publishes it again",
      "The event arrives twice. Consumers must recognise the repeat by its event id and ignore it.",
    );
  }
  step("relay", "marks the outbox row sent");
  return steps;
}

/** What the steps leave behind. */
export function outcome(steps: readonly OutboxStep[]): Outcome {
  const { orderSaved, eventsSent } = steps.at(-1)!;
  if (orderSaved && eventsSent === 0) return "orderWithoutEvent";
  if (!orderSaved && eventsSent > 0) return "eventWithoutOrder";
  if (eventsSent > 1) return "duplicateEvent";
  return "consistent";
}
