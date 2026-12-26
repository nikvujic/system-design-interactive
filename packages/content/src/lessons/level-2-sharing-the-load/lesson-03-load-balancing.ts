import { LessonSchema } from "@sdi/schema";
import { loadBalancer, server, withUnconnected } from "../../problems/parts";
import { balanced, single } from "../designs";

export const LOAD_BALANCING = LessonSchema.parse({
  id: "lesson-03-load-balancing",
  title: "Load balancing",
  level: 2,
  summary: "Sharing traffic between servers, and how the way it is shared matters.",
  concepts: ["scaling-out", "load-balancer", "round-robin", "least-connections"],
  unlockedComponents: ["clients", "server", "load_balancer"],
  startingDesign: single(2500, 4),
  steps: [
    {
      title: "One server is not enough",
      body: `This server gets 2,500 [[rps|requests per second]], far more than its 4 cores can finish, so a third of requests fail. Instead of one bigger machine, you can add more machines that share the work. This is called [[scalingOut|scaling out]].

For that you need a [[loadBalancer|load balancer]]: users send every request to it, and it passes each one on to one of the servers.`,
      task: {
        instruction: "Drag a load balancer from the components list onto the canvas.",
        done: { kind: "node", type: "load_balancer" },
        feedback: `The load balancer is on the canvas but nothing goes through it yet. Requests only travel along connections.`,
        example: withUnconnected(single(2500, 4), loadBalancer()),
      },
    },
    {
      title: "Put it in front",
      body: `The users should send to the load balancer, and the load balancer to the server. Clients can only send to one place, so the old connection from users to the server has to go.`,
      task: {
        instruction:
          "Delete the connection from users to the server (select it, then Delete), then connect users to the load balancer and the load balancer to the server.",
        done: {
          kind: "all",
          conditions: [
            { kind: "connection", from: "clients", to: "load_balancer" },
            { kind: "connection", from: "load_balancer", to: "server" },
          ],
        },
        feedback: `Requests now pass through the load balancer. With one server behind it nothing has changed yet: the same server still gets all 2,500 requests per second.`,
        example: balanced(2500, [server("api", 4)]),
      },
    },
    {
      title: "A second server",
      body: `The point of a load balancer is to have more than one server behind it. By default it uses [[roundRobin|round robin]]: each request goes to the next server in turn.`,
      task: {
        instruction:
          "Add a second server, connect the load balancer to it, and press play until the errors stop.",
        done: {
          kind: "all",
          conditions: [
            { kind: "node", type: "server", min: 2 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `Each server now gets half the traffic, about 1,250 requests per second, and stays around 75% busy. Scaling out has another benefit: if one server goes down, the other can keep serving.`,
        example: balanced(2500, [server("api-1", 4), server("api-2", 4)]),
      },
    },
    {
      title: "When servers differ",
      body: `Here is a different setup: two servers of different sizes, a 2-core and a 6-core machine, behind a round robin load balancer. Round robin gives each the same share, whatever its size.`,
      design: balanced(2000, [server("small", 2), server("large", 6)]),
      task: {
        instruction:
          "Press play and see which server struggles. Then select the load balancer and change its algorithm so that the errors stop.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `With [[leastConnections|least connections]], each request goes to the server with the fewest requests in progress. The small server falls behind sooner, so it automatically gets fewer requests, and the large one takes the rest.`,
        example: balanced(2000, [server("small", 2), server("large", 6)], "least_connections"),
      },
    },
  ],
});
