import { LessonSchema } from "@sdi/schema";
import { single } from "../designs";

export const CAPACITY = LessonSchema.parse({
  id: "lesson-01-capacity",
  title: "Requests, servers and capacity",
  level: 1,
  summary: "What a server's capacity is, what happens near it, and what happens past it.",
  concepts: ["requests", "capacity", "utilization", "queues"],
  unlockedComponents: ["clients", "server"],
  startingDesign: single(1000, 4),
  steps: [
    {
      title: "Users send requests",
      body: `On the canvas, **users** stands for everyone using your app. Each time someone loads a page or taps a button, their device sends a [[request]] to your server. Together they send 1,000 [[rps|requests per second]].

The server answers each request with its [[core|cores]]. It has 4, so it can work on 4 requests at the same moment; a request takes about 2 milliseconds, though a few take much longer.`,
      task: {
        instruction: "Press play (or the Space key) and let the simulation run for a few seconds.",
        done: { kind: "runFor", seconds: 3 },
        feedback: `The dashes moving along the connection are requests on their way. The numbers on the server show how many it finished per second and how busy it is: about 60% at this traffic.`,
      },
    },
    {
      title: "How busy is busy?",
      body: `The bar on the server is its [[utilization]]: the share of time its cores are working. At 60% there is usually a free core when a request arrives.

The more traffic, the busier the server gets. In this app a component is marked **Busy** from 70% and **Saturated** from 90%.`,
      task: {
        instruction: "Drag the traffic slider under the canvas up until the server shows Busy.",
        done: { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.7 },
        feedback: `Busy means requests now often find every core taken and have to wait. Nothing fails yet, but some answers come back later than before.`,
        example: single(1300, 4),
      },
    },
    {
      title: "Past the limit",
      body: `Every server has a [[capacity]]: the most requests per second it can finish. For this one it is about 1,670, set by its 4 cores and how long requests take.

Requests that arrive while every core is busy wait in the server's [[queue]]. If they keep arriving faster than the server can finish them, the queue fills up.`,
      task: {
        instruction: "Push the traffic well past 1,700 requests per second and watch the error rate tile.",
        done: { kind: "metric", metric: "errorRate", above: 0.01 },
        feedback: `Once the queue is full, the server has nowhere to put new requests, so it turns them away and they fail. That is what the [[errorRate|error rate]] counts. Notice the server still finishes as many requests as it can; the rest are simply lost.`,
        example: single(2500, 4),
      },
    },
    {
      title: "More cores",
      body: `The simplest fix is a bigger machine: more cores means more requests at once, so more capacity. This is called [[scalingUp|scaling up]].`,
      task: {
        instruction:
          "Select the server and give it more cores (the toolbar above it has a + button) until the errors stop.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server", field: "cores", atLeast: 6 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `With enough cores, the server can finish requests as fast as they arrive, so its queue stays short and nothing is turned away. The cost tile went up too: capacity costs money, which is the trade-off behind most of system design.`,
        example: single(2500, 8),
      },
    },
  ],
});
