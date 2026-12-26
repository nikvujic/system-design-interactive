import { LessonSchema } from "@sdi/schema";
import { clients, server } from "../../problems/parts";
import { design, single } from "../designs";

export const FIRST_DESIGN = LessonSchema.parse({
  id: "lesson-00-first-design",
  title: "Your first design",
  level: 1,
  summary: "How to put components on the canvas, connect them and run the simulation.",
  concepts: ["components", "connections", "simulation"],
  unlockedComponents: ["clients", "server"],
  startingDesign: design([], []),
  steps: [
    {
      title: "An empty canvas",
      body: `A design is built from **components**, the boxes on the canvas, joined by **connections** that show where requests go. The simulation then sends traffic through the design and measures what happens.

Start with the people using your app. The **Clients** component stands for all of them together.`,
      task: {
        instruction:
          "Drag Clients from the list on the left onto the canvas. Clicking it in the list works too.",
        done: { kind: "node", type: "clients" },
        feedback: `The clients send 1,000 [[rps|requests per second]] to begin with. The traffic slider under the canvas changes that, even while the simulation runs.`,
        example: design([clients(1000)], []),
      },
    },
    {
      title: "Something to answer",
      body: `Requests need something to answer them. A **server** is a machine that runs your app's code: it takes a [[request]], works on it, and sends back the answer.`,
      task: {
        instruction: "Add a Server the same way.",
        done: { kind: "node", type: "server" },
        feedback: `The server has 4 [[core|cores]]. Its card will show how busy it is once traffic reaches it, but nothing does yet: the two are not connected.`,
        example: design([clients(1000), server("api", 4)], []),
      },
    },
    {
      title: "Connect them",
      body: `A connection shows where requests go. Each component has a small handle on its right edge, for what it sends, and one on its left edge, for what it receives.`,
      task: {
        instruction: "Drag from the handle on the right edge of the clients to the left edge of the server.",
        done: {
          kind: "all",
          conditions: [{ kind: "connection", from: "clients", to: "server" }, { kind: "runs" }],
        },
        feedback: `The design is complete, so the warning that it cannot run is gone. Selecting a connection shows what travels along it, and Delete or Backspace removes it.`,
        example: single(1000, 4),
      },
    },
    {
      title: "Run it",
      body: `The controls under the canvas start and pause the simulation. Simulated time passes at real speed to begin with; the speed menu makes it faster.`,
      task: {
        instruction: "Press play (or the Space key) and let it run for a few seconds.",
        done: { kind: "runFor", seconds: 3 },
        feedback: `The tiles under the canvas show results for the whole design: how long requests take, how many fail, how many are answered each second, and what the machines would cost a month. Select the server to see its own numbers in the Inspect tab. The next lesson explains what they mean.`,
      },
    },
  ],
});
