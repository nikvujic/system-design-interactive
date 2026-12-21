import { type Lesson, LessonSchema } from "@sdi/schema";
import { loadBalancer, server, withUnconnected } from "../problems/parts";
import { balanced, functionApi, scalingGroup, sharedDatabase, single } from "./designs";

/** Level 2: Sharing the load. */
export const SHARING_THE_LOAD: Lesson[] = [
  {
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
  },
  {
    id: "lesson-04-bottlenecks",
    title: "Databases and bottlenecks",
    level: 2,
    summary: "Finding the component that holds a whole system back, and fixing the right thing.",
    concepts: ["bottlenecks", "databases"],
    unlockedComponents: ["clients", "server", "load_balancer", "database"],
    startingDesign: sharedDatabase({}),
    steps: [
      {
        title: "Servers that wait",
        body: `Real servers rarely answer on their own: most requests need data, so the server asks a database and waits for its answer. Here three servers share one database, at 4,000 [[rps|requests per second]].`,
        task: {
          instruction:
            "Press play and look at each component: which ones are Busy, and which one is Saturated?",
          done: { kind: "runFor", seconds: 5 },
          feedback: `The servers are Busy, about 80%, but the database is Saturated at 100% and turns queries away. Over a third of requests fail. The servers show how many requests failed because the database refused them.`,
        },
      },
      {
        title: "More servers?",
        body: `When a system fails under load, adding servers is a common first reaction.`,
        task: {
          instruction:
            "Add a fourth server behind the load balancer, connect it to the database too, and watch the error rate for a few seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "node", type: "server", min: 4 },
              { kind: "runFor", seconds: 8 },
            ],
          },
          feedback: `The servers are less busy now, but the error rate has not moved. Every request still needs the same database, and it was already at its limit. The database is the [[bottleneck]]: the component that limits the whole system. Improving anything else does not help.`,
          example: sharedDatabase({ servers: 4 }),
        },
      },
      {
        title: "Fix the bottleneck",
        body: `To help, the extra capacity has to go where the bottleneck is. The quickest way here is a bigger database.`,
        task: {
          instruction: "Select the database and give it more cores until the errors stop.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "cores", atLeast: 4 },
              { kind: "metric", metric: "errorRate", below: 0.001 },
            ],
          },
          feedback: `With 4 cores the database keeps up, and the errors are gone. The fourth server is not needed anymore; you could remove it to save money. Finding the bottleneck first is the most useful habit in system design: it tells you what to fix and what to leave alone.`,
          example: sharedDatabase({ databaseCores: 4 }),
        },
      },
    ],
  },
  {
    id: "lesson-71-autoscaling",
    title: "Servers that come and go",
    level: 2,
    summary:
      "How a server group starts servers when busy and stops them when idle, why it reacts late to a sudden rise, and what a lower target and a faster start-up buy.",
    concepts: ["autoscaling", "scaling-out", "capacity-planning"],
    unlockedComponents: [],
    startingDesign: scalingGroup(600),
    steps: [
      {
        title: "A sudden rise",
        body: `Traffic changes through the day, and paying for the busiest hour all day is wasteful. A server group, also called an auto scaling group, keeps the number of servers following the load: [[autoscaling]]. This one has 2 to 10 servers, each finishing about 340 requests a second. Every 10 seconds it checks how busy they are and aims for 60%. A new server takes 30 seconds to start.`,
        task: {
          instruction:
            "Press play. Then drag the traffic slider to 1,500 requests a second and watch the group for two minutes of simulated time; a faster speed helps.",
          done: {
            kind: "all",
            conditions: [
              { kind: "nodeMetric", type: "server_group", metric: "serversRunning", above: 6 },
              { kind: "runFor", seconds: 100 },
            ],
          },
          feedback: `It got there, but slowly. Two servers finish about 680 requests a second, so about half of the requests failed for the first 40 seconds. The next check started two servers, which took 30 seconds to start. With four, a tenth still failed; the next round started three more, and the one after that the eighth. Two minutes from the rise to enough servers.`,
          example: scalingGroup(1500),
        },
      },
      {
        title: "Why in rounds?",
        body: `At the first check, two servers were 100% busy.`,
        question: {
          prompt: "Why did the group not start all the servers it needed at once?",
          options: [
            {
              text: "100% busy only says the servers had at least as much work as they could do. The requests they turned away do not show, so it started enough for what it could see.",
              correct: true,
              explanation:
                "Eight busy cores at a 60% target means four servers. Only when those four were full did it see more. Real groups behave the same way, which is why a group should rarely run near 100%.",
            },
            {
              text: "It may only start two servers at a time.",
              correct: false,
              explanation:
                "It starts as many as its numbers call for, up to its most. In the second round it started three.",
            },
            {
              text: "It waits to be sure the rise is real.",
              correct: false,
              explanation: "It acts at the next check. What it cannot see is how far over capacity it is.",
            },
          ],
        },
      },
      {
        title: "Room to rise",
        body: `A group running at 90% has little room: a rise fills it before new servers can start. At 60%, each server can take half as much again while the next ones start.`,
        question: {
          prompt: "What does a lower target, such as 40%, cost and buy?",
          options: [
            {
              text: "More servers all the time, so a higher bill, in return for absorbing a faster rise without errors.",
              correct: true,
              explanation:
                "The target is the headroom: the share of each server kept free for the minutes it takes to start more. Choose it from how fast traffic can rise and how long a server takes to start.",
            },
            {
              text: "Fewer servers, since each does less.",
              correct: false,
              explanation: "Each server doing less work means more servers for the same traffic.",
            },
            {
              text: "Faster start-ups.",
              correct: false,
              explanation:
                "The start-up time is the machine's and the app's; the target only decides how many servers run.",
            },
          ],
        },
      },
      {
        title: "Start sooner, or start faster",
        body: `With a 90-second start-up, the same rise fails half of the requests for about 100 seconds instead of 40.`,
        question: {
          prompt: "Which of these make a group cope with a rise it knows is coming every morning?",
          options: [
            {
              text: "Raising the fewest servers on a schedule before the morning, and making servers start faster, with the app built into the machine image.",
              correct: true,
              explanation:
                "Scheduled scaling starts the servers before the rise, so there is no lag at all. A faster start-up shortens the lag for rises nobody predicted. Many teams also keep a few servers started but idle, ready to join.",
            },
            {
              text: "Checking every second instead of every 10.",
              correct: false,
              explanation:
                "That saves a few seconds of a lag that is mostly the start-up, and makes the group react to every short burst.",
            },
            {
              text: "Raising the most servers.",
              correct: false,
              explanation:
                "The most is only a cap. Here the group never reached it; it was late, not limited.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-73-serverless",
    title: "Serverless functions",
    level: 2,
    summary:
      "How a serverless function runs one instance per request and bills by use, what a cold start costs at a sudden rise, what instances kept always warm buy, and where its limit and its price stop it.",
    concepts: ["serverless", "cold-starts", "cost"],
    unlockedComponents: [],
    startingDesign: functionApi(20),
    steps: [
      {
        title: "Paid per request",
        body: `A [[serverless|serverless function]] is code the provider runs for you. There are no servers to size: each request gets an instance of its own, and the bill counts requests and the seconds instances run, not machines. Here a quiet internal tool sends 20 requests a second to a function whose work takes about 20 ms.`,
        task: {
          instruction: "Press play and let it run for ten seconds. Look at the cost.",
          done: { kind: "runFor", seconds: 10 },
          feedback: `About $35 a month. Two of the smallest servers, enough to survive one failing, would cost $240 and sit almost idle all day. For light or uneven traffic, paying by use is hard to beat.`,
        },
      },
      {
        title: "Busy all day",
        body: `The same function at 2,000 requests a second costs about $3,500 a month: $0.20 for every million requests, plus every second an instance runs.`,
        question: {
          prompt: "What would servers cost for the same steady 2,000 requests a second?",
          options: [
            {
              text: "Less: about 17 servers of 4 cores, some $2,000 a month, run the same work at a comfortable load.",
              correct: true,
              explanation:
                "2,000 requests a second at about 24 ms each keep about 48 cores busy. At 70% busy that is 17 servers of 4 cores at $120. At high, steady traffic, paying per request costs more than machines kept busy.",
            },
            {
              text: "More: servers always cost more than functions.",
              correct: false,
              explanation:
                "Only when they sit idle. A function's price per second of work is higher than a busy server's.",
            },
            {
              text: "The same, since the work is the same.",
              correct: false,
              explanation:
                "The work is the same, but it is priced differently: per machine-month or per request and second.",
            },
          ],
        },
      },
      {
        title: "A sudden rise",
        body: `An instance that finishes stays warm for a while and takes the next request at once. A request that finds no idle warm instance starts a new one first: a [[coldStart|cold start]], here 500 ms. This function gets 50 requests a second.`,
        design: functionApi(50),
        task: {
          instruction: "Press play. After a few seconds, drag the traffic up to 1,000 requests a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 900 },
              { kind: "nodeMetric", type: "function", metric: "instancesWarm", above: 60 },
            ],
          },
          feedback: `For a moment the p99 jumps past half a second: every request that arrived before enough instances were warm waited for one to start, about 60 of them each second. A second or two later the new instances are warm and the p99 is back under 100 ms, and the card shows far more instances idle and warm than the traffic needs, each started by one waiting request. Servers that scale are slower to react, but a function's users pay the start-up one request at a time.`,
          example: functionApi(1000),
        },
      },
      {
        title: "Kept warm",
        body: `[[provisionedConcurrency|Always-warm instances]] are kept running whether used or not, so a rise starts on them.`,
        design: functionApi(50),
        task: {
          instruction:
            'Select the function and set "Always warm" to 40. Press play, then drag the traffic up to 1,000 requests a second.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "function", field: "alwaysWarm", atLeast: 40 },
              { kind: "setting", type: "clients", field: "requestsPerSecond", atLeast: 900 },
              { kind: "runFor", seconds: 3 },
              { kind: "metric", metric: "latencyP99Ms", below: 150 },
            ],
          },
          feedback: `No spike: about 24 instances are busy on average at 1,000 requests a second, and 40 warm ones cover the rise. They cost about $11 each a month, $440 in all, at night too. Always-warm instances are a way to pay for being ready, like the spare servers of a group with a low target.`,
          example: functionApi(1000, { alwaysWarm: 40 }),
        },
      },
      {
        title: "The limit",
        body: `Every function has a limit on instances at once, and so does every account. A request that finds them all busy is refused at once: it is [[throttling|throttled]], not queued. Here the limit is 10.`,
        design: functionApi(1000, { maxConcurrency: 10 }),
        task: {
          instruction:
            'Press play. Then select the function and raise "Most at once" until nothing is throttled.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "function", field: "maxConcurrency", atLeast: 40 },
              { kind: "runFor", seconds: 3 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `With 10, six requests in ten were refused. 1,000 requests a second at about 24 ms each keep 24 instances busy on average (Little's law), and moments busier than that need more, so 40 is enough. On a real account the limit is shared by every function, so one busy function can throttle another.`,
          example: functionApi(1000, { maxConcurrency: 40 }),
        },
      },
      {
        title: "Many instances, many connections",
        body: `A function that reads from a database usually opens its own connection in each instance.`,
        question: {
          prompt: "Why do functions often overwhelm a database that a few servers used without trouble?",
          options: [
            {
              text: "At a rise, hundreds of new instances each open a connection, far more than a few servers sharing small connection pools ever did.",
              correct: true,
              explanation:
                "A database accepts only so many connections, and setting each one up costs it work too. Common fixes are a connection proxy shared by the instances, or a concurrency limit low enough for the database.",
            },
            {
              text: "Functions send larger queries than servers.",
              correct: false,
              explanation: "The queries are the same; the number of connections is what changes.",
            },
            {
              text: "Functions cannot use databases.",
              correct: false,
              explanation: "They can, and often do. The connections are what need care.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
