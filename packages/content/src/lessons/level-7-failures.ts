import { type Lesson, LessonSchema } from "@sdi/schema";
import {
  busyDatabaseFarUsers,
  crashPair,
  design,
  farData,
  gatewayInFront,
  hangingExtra,
  hangingProvider,
  loadTest,
  optionalReviews,
  regionalCopy,
  retrying,
  timeoutQueue,
  twoContinents,
  twoRegions,
  unevenRegions,
  zonedPair,
} from "./designs";
import { drawing } from "./drawing";

/** Level 7: When things fail. */
export const FAILURES: Lesson[] = [
  {
    id: "lesson-40-availability",
    title: "Availability, SLOs and error budgets",
    level: 7,
    summary:
      "How available a system is when it needs many parts, why spare copies help so much, and how a target with an error budget decides when to slow down.",
    concepts: ["availability", "redundancy", "slo", "error-budget"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user u 0,0 Users
      service s 1,0 Service
      u > s : a month: 720 hours
      note 2,-1 99%: 7 hours down
      note 2,-0.2 99.9%: 43 minutes down
      note 2,0.6 99.99%: 4 minutes down
      note 2,1.4 99.999%: 26 seconds down
    `),
    steps: [
      {
        title: "Counting nines",
        body: `[[availability|Availability]] is the share of time, or of requests, that a system works. It is usually quoted in "nines": 99.9% is three nines. Each extra nine is ten times less downtime. Over a 30-day month, 99% allows about 7 hours down, 99.9% about 43 minutes, 99.99% about 4 minutes, and 99.999% about 26 seconds.`,
        question: {
          prompt: "A service is down for one hour this month. Which target did it still meet?",
          options: [
            {
              text: "99%: about 7 hours a month are allowed.",
              correct: true,
              explanation:
                "One hour is about 0.14% of a 30-day month, so the service was up about 99.86% of the time: above 99%, below 99.9%.",
            },
            {
              text: "99.9%: an hour is a small part of a month.",
              correct: false,
              explanation: "99.9% allows only about 43 minutes a month, so a full hour misses it.",
            },
            {
              text: "99.99%: it was up almost the whole month.",
              correct: false,
              explanation: "99.99% allows about 4 minutes a month; an hour is fifteen times that.",
            },
          ],
        },
      },
      {
        title: "Parts in a row",
        body: `A request often passes through several parts, and fails if any one of them is down. The availabilities then multiply: three parts at 99.9% each give 0.999 × 0.999 × 0.999, about 99.7%, roughly three times the downtime of any one part. The more parts a request needs, the lower the whole, so a system is less available than its weakest part.

Try it with one copy of each part. Then give the app server and the database a second copy each.`,
        widget: "availability",
        question: {
          prompt: "With one copy each, which change raises the path's availability most?",
          options: [
            {
              text: "A second copy of one of the 99.9% parts, such as the database.",
              correct: true,
              explanation:
                "Two copies at 99.9% are both down only 0.1% of 0.1% of the time, so that part goes from 99.9% to 99.9999% and stops being a weak link.",
            },
            {
              text: "A second load balancer, since every one of the requests passes it.",
              correct: false,
              explanation:
                "The load balancer is already the most available part at 99.99%. Doubling it helps least; the 99.9% parts set the limit.",
            },
            {
              text: "None: the availability of a path is fixed by its hardware.",
              correct: false,
              explanation:
                "Spare copies are exactly how designs get past the availability of a single machine.",
            },
          ],
        },
      },
      {
        title: "Spare copies",
        body: `A part with spare copies works as long as any one copy does, so it fails only when all of them fail at once. Two copies at 99% are both down 1% of 1% of the time: 99.99%. This is why a design removes every [[singlePointOfFailure|single point of failure]].

The arithmetic assumes copies fail independently. Copies in the same rack, the same data center or running the same bad release fail together, and then a second copy helps far less. Real designs spread copies across machines, zones and regions, and roll out changes to one copy at a time.`,
        widget: "availability",
        question: {
          prompt: "Two copies of a database sit on the same machine. Why is that not 99.99%?",
          options: [
            {
              text: "When the machine fails, both of the copies fail with it.",
              correct: true,
              explanation:
                "The multiplication only holds when one copy failing says nothing about the other. Copies on shared hardware, power or network fail together.",
            },
            {
              text: "Because two copies of a database can never be independent.",
              correct: false,
              explanation: "Databases are commonly copied; the problem is where the copies run.",
            },
            {
              text: "It is 99.99%: only the number of copies counts, not the place.",
              correct: false,
              explanation:
                "It matters a great deal: shared failure causes are the main reason real availability falls short of the arithmetic.",
            },
          ],
        },
      },
      {
        title: "Targets: SLIs, SLOs and SLAs",
        body: `Teams make availability measurable in three layers. A **service level indicator** ([[sli|SLI]]) is the measurement, such as the share of requests that succeed in under 300 ms. A **service level objective** ([[slo|SLO]]) is the target for it, such as 99.9% over 30 days. A **service level agreement** ([[sla|SLA]]) is a promise to customers, with refunds if it is broken; it is set looser than the SLO, so the team notices trouble before it costs money.

Good SLIs measure what users feel: successful, fast answers, counted where the request arrives, not how busy a server's processor is.`,
        design: drawing(`
          data sli 0,0 SLI: what is measured
          data slo 1.1,0 SLO: the team's target
          data sla 2.2,0 SLA: the promise
          sli > slo : compared with
          slo > sla : stricter than
          note 0,0.8 99.93% of requests succeeded in under 300 ms.
          note 1.1,0.8 99.9% over 30 days.
          note 2.2,0.8 99.5%, or customers get money back.
        `),
        question: {
          prompt: "Which is the best SLI for a checkout service?",
          options: [
            {
              text: "The share of checkout requests that succeed within 500 ms.",
              correct: true,
              explanation:
                "It counts what customers experience, failures and slowness alike, and turns directly into a target such as 99.9%.",
            },
            {
              text: "The average processor use of the checkout servers.",
              correct: false,
              explanation:
                "Servers can be calm while checkouts fail, or busy while every customer is served well. It is useful for capacity, not as a measure of service.",
            },
            {
              text: "The number of checkout servers that are running.",
              correct: false,
              explanation:
                "Servers running says nothing about whether checkouts work; a running server can still return errors.",
            },
          ],
        },
      },
      {
        title: "The error budget",
        body: `An SLO of 99.9% also says how much failure is acceptable: 0.1% of requests, about 43 minutes of full outage a month. That allowance is the [[errorBudget|error budget]]. Incidents spend it, in proportion to the share of requests they fail: three hours at 10% failing costs as much as 18 minutes of complete outage.

The budget turns reliability into a decision. While budget is left, the team ships features and takes risks. Once it is spent, releases stop and the effort goes to reliability until it recovers. Pick a target and some incidents.`,
        widget: "errorBudget",
        question: {
          prompt: "Why not set the SLO at 100%?",
          options: [
            {
              text: "No budget would be left for change, and users cannot tell 100% from a little less.",
              correct: true,
              explanation:
                "Every release, migration and experiment risks some failure. A 100% target forbids all of them, and the extra effort buys nothing users notice.",
            },
            {
              text: "It would be too easy to meet, since a service that is well built hardly ever fails.",
              correct: false,
              explanation: "It is impossible to meet: hardware, networks and releases all fail sometimes.",
            },
            {
              text: "An SLO must be below 99%, since the providers underneath promise no more than that.",
              correct: false,
              explanation:
                "Many services target 99.9% or 99.95%. The point is to choose a level users need, not the highest number.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-70-server-crashes",
    title: "When a server crashes",
    level: 7,
    summary:
      "Why two servers are not safe until the load balancer notices a crash, how health checks find one, how outlier detection catches a server that is slow, and why the servers left need room for the load.",
    concepts: ["redundancy", "health-checks", "load-balancing"],
    unlockedComponents: [],
    startingDesign: crashPair(),
    steps: [
      {
        title: "One crash, half the errors",
        body: `Servers crash: a bad release, a full disk, a machine that fails. Two servers behind a load balancer are meant to make that harmless. Here, 1,200 requests a second go to two servers that could each carry them alone.`,
        task: {
          instruction:
            "Press play and let it run for a few seconds. Then select api-1 and, in the Inspect tab, press Crash it.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", type: "server" },
              { kind: "metric", metric: "errorRate", above: 0.3 },
            ],
          },
          feedback: `Half of all requests fail, though api-2 is only about a third busy. The load balancer does not know api-1 is gone, so it keeps sending it every other request, and api-1 refuses them all.`,
        },
      },
      {
        title: "Worse with least connections",
        body: `Least connections sends each request to the server with the fewest requests in progress. That sounds like it should steer traffic away from a server in trouble.`,
        task: {
          instruction:
            "Select the load balancer and set its algorithm to least connections. Crash api-1 again if it is not down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
              { kind: "outage", type: "server" },
              { kind: "metric", metric: "errorRate", above: 0.6 },
            ],
          },
          feedback: `Now three in four requests fail. A crashed server refuses each request at once, so it never has any in progress, and it always looks like the least busy server. A server that fails fast looks just like a fast server.`,
          example: crashPair("least_connections"),
        },
      },
      {
        title: "Health checks",
        body: `A [[healthCheck|health check]] is a small request the load balancer sends to each server at a fixed interval. A server that fails a set number of checks in a row gets no more traffic until it passes one again. Here that number is 2.`,
        task: {
          instruction:
            'Select the load balancer and set "Health check every" to 1,000 ms. Crash api-1 again if it is not down.',
          done: {
            kind: "all",
            conditions: [
              {
                kind: "setting",
                type: "load_balancer",
                field: "healthCheckIntervalMs",
                atLeast: 100,
                atMost: 2000,
              },
              { kind: "outage", type: "server" },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Within two seconds of a crash, api-1 fails two checks and the load balancer shows it out of rotation. Everything goes to api-2, which is now about 70% busy, and nothing fails. Bring api-1 back: one passed check, and it gets traffic again.`,
          example: crashPair("round_robin", 1000),
        },
      },
      {
        title: "How quickly?",
        body: `Until a crash is found, the crashed server still gets its share. With checks every 5 seconds, a common default, and two failures needed, that can last ten seconds.`,
        question: {
          prompt: "Why not check every 100 ms and take a server out after a single failed check?",
          options: [
            {
              text: "One slow or lost check would take a healthy server out and load the others more.",
              correct: true,
              explanation:
                "A busy server sometimes answers a check late, and a network sometimes drops one. Needing a few failures in a row tells a crash from bad luck. Frequent checks from many load balancers to many servers also add up to real traffic.",
            },
            {
              text: "Health checks cannot run more often than once a second on most load balancers.",
              correct: false,
              explanation:
                "They can; the interval is a setting. The question is what a faster, stricter check costs.",
            },
            {
              text: "It would find crashes more slowly, since each of the checks would take up time.",
              correct: false,
              explanation:
                "It would find them sooner. The cost is in false alarms: healthy servers taken out for one late answer.",
            },
          ],
        },
      },
      {
        title: "Room to spare",
        body: `With both servers up, each was about 35% busy; alone, api-2 was about 70% busy. Health checks only help if the servers that are left can carry the load. Having enough servers that any one of them can fail is [[redundancy]], often called N+1.`,
        question: {
          prompt:
            "What would a crash do at 2,000 requests a second, with the same two servers and health checks?",
          options: [
            {
              text: "The server left would need about 120% of what it can do. A third server fixes it.",
              correct: true,
              explanation:
                "Each server finishes about 1,650 requests a second. Two at 60% become one at 120%. Three servers at 40% each become two at 60%, which leaves room. The spare costs money every month, for the night it is needed.",
            },
            {
              text: "Nothing: health checks take the crashed server out, and users notice none of it.",
              correct: false,
              explanation:
                "They stop sending to the crashed server. Its share then lands on the other one, which has to have room for it.",
            },
            {
              text: "The same as without health checks: half of the requests fail until api-1 returns.",
              correct: false,
              explanation:
                "Fewer fail than that, since the remaining server finishes about 1,650 of the 2,000 a second. But it is overloaded, its queue fills and the latency climbs.",
            },
          ],
        },
      },
      {
        title: "Slow, not dead",
        body: `Servers also fail by getting slow: a failing disk, a busy neighbor on the same machine, a long pause. The load balancer here checks every second, and the servers share the traffic in turn again.`,
        design: crashPair("round_robin", 1000),
        task: {
          instruction: "Press play. Select api-1 and, in the Inspect tab, press Slow it down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "api-1", slow: true },
              { kind: "metric", metric: "errorRate", above: 0.2 },
            ],
          },
          feedback: `api-1 still answers, so it passes every health check and stays in rotation. But each request now takes ten times as long, so it can finish only a fraction of its half: its queue fills and it turns the rest away. About a third of all requests fail, and the slowest that get through take most of a second.`,
        },
      },
      {
        title: "Let the counting notice",
        body: `Least connections sends each request to the server with the fewest requests in progress.`,
        task: {
          instruction:
            "Select the load balancer and set its algorithm to least connections. Slow api-1 again if it is back to normal.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "load_balancer", field: "algorithm", equals: "least_connections" },
              { kind: "outage", node: "api-1", slow: true },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `No errors. api-1's requests stay open ten times longer, so it always has more in progress, and least connections sends it only what it can finish, about 150 a second; api-2 takes the rest. The counting that made a crashed server look free makes a slow one look busy. Real load balancers add [[outlierDetection|outlier detection]] for this: taking out servers whose answers are slow or failing, not only the ones that stop answering.`,
          example: crashPair("least_connections", 1000),
        },
      },
      {
        title: "Out for its errors",
        body: `[[outlierDetection|Outlier detection]] is the other answer. The load balancer watches the answers to the requests it sends anyway, and a server that answers several in a row with an error is taken out of rotation for a while. No extra check requests are needed, and it catches servers that are up but failing.`,
        task: {
          instruction:
            'Select the load balancer, set its algorithm back to round robin and set "Out after errors in a row" to 5. Slow api-1 again if it is back to normal.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "load_balancer", field: "algorithm", equals: "round_robin" },
              { kind: "setting", type: "load_balancer", field: "ejectAfterErrors", atLeast: 1, atMost: 10 },
              { kind: "outage", node: "api-1", slow: true },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Within a moment of its queue filling, api-1 turns away five requests in a row and goes out of rotation for 10 seconds. Then it gets its turn again, fills up and goes out again. About one request in 1,500 fails, and p99 is around 17 ms, lower than least connections managed, because the slow server gets almost nothing. The count has to be "in a row": api-1 still finishes some requests between its errors, and with 20 needed, its successes keep resetting the count, so it stays in and a third of its requests fail.`,
          example: crashPair("round_robin", 1000, 5),
        },
      },
      {
        title: "Never all of them",
        body: `The load balancer here never takes out more than half of its servers for errors, whatever they answer.`,
        question: {
          prompt: "Why stop at half, when the other servers are failing too?",
          options: [
            {
              text: "The fault is then usually further down, and nothing would be left to serve once it is fixed.",
              correct: true,
              explanation:
                "Outlier detection assumes one bad server among good ones. If they all fail together, the servers are not the problem. Real load balancers have the same kind of limit, often a percentage of the hosts.",
            },
            {
              text: "Every server that is taken out of rotation still costs money, and half of them is a lot.",
              correct: false,
              explanation: "Servers taken out of rotation still run and still cost the same.",
            },
            {
              text: "Half of the servers are enough to carry all of the traffic, so the others can be spared.",
              correct: false,
              explanation:
                "Not always: that depends on how much room the servers have. The limit is about faults further down, not capacity.",
            },
          ],
        },
      },
      {
        title: "A whole zone fails",
        body: `A cloud region is made of [[availabilityZone|availability zones]]: separate data centers a millisecond or two apart, each with its own power and network. Here both servers run in zone a.`,
        design: zonedPair("a"),
        task: {
          instruction: "Press play. Select api-1 and, in the Inspect tab, press Take zone a down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "api-1" },
              { kind: "outage", node: "api-2" },
              { kind: "metric", metric: "errorRate", above: 0.9 },
            ],
          },
          feedback: `Both servers crash together. The health checks take them out, and the load balancer has nothing left to send to. Two servers protect against one machine failing, not against the data center they share.`,
        },
      },
      {
        title: "Spread over zones",
        body: `The same two servers, back up, both in zone a again.`,
        design: zonedPair("a"),
        task: {
          instruction:
            'Press play. Select api-2 and set its "Zone" to Zone b. Then select api-1 and press Take zone a down.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "zone", equals: "b" },
              { kind: "outage", node: "api-1" },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `Zone a takes only api-1 with it. Within two seconds the health checks take it out, and api-2 in zone b carries everything at about 70% busy. Spreading copies over zones is how a region survives a data center failing; its servers still need room for the load, as before.`,
          example: zonedPair("b"),
        },
      },
      {
        title: "Zones or regions?",
        body: `Regions protect against a whole region failing, as a later lesson shows. Zones protect against one data center failing.`,
        question: {
          prompt: "Why do most systems spread over zones first, and over regions only when they must?",
          options: [
            {
              text: "Zones are a millisecond or two apart, so servers in all of them can share one database.",
              correct: true,
              explanation:
                "Across zones, a synchronous copy adds a couple of milliseconds to each write; across an ocean it adds about 90. That is why the usual setup is a database copied synchronously within a region, across zones, and asynchronously to other regions.",
            },
            {
              text: "Regions are more likely to fail than zones, so spreading over them brings less safety.",
              correct: false,
              explanation:
                "A whole region failing is rarer than one data center failing. Regions cost more because of distance, not because they fail more.",
            },
            {
              text: "A zone outage cannot affect a database, so only the servers have to be spread out.",
              correct: false,
              explanation:
                "It can take down any machine in that zone, the database included. That is why databases also keep a copy in another zone.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-14-retries",
    title: "Retries without a storm",
    level: 7,
    summary:
      "How retrying failed requests can keep a service down, and how backoff, jitter and budgets prevent it.",
    concepts: ["retries", "exponential-backoff", "jitter", "retry-budgets", "idempotency"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Retry right away?",
        body: `Requests fail now and then, and trying again is often the right answer: a [[retry]] gets past a brief glitch. The diagram replays a worse moment: a service goes down for 2 seconds and 1,000 requests fail at once. Each client retries up to 8 times. After the outage the service can take 120 attempts per 100 milliseconds.

Start with the simplest policy: retry after 100 ms.`,
        widget: "retries",
        question: {
          prompt: "With a retry every 100 ms, what happens to the 1,000 requests?",
          options: [
            {
              text: "All of them give up before the service is back, after 8 attempts each.",
              correct: true,
              explanation:
                "Eight attempts 100 ms apart are used up within a second, while the outage lasts two. The retries achieved nothing except 8,000 attempts against a service that was down.",
            },
            {
              text: "They all get through as soon as the service is back, a little later.",
              correct: false,
              explanation: "By the time it is back, every client has used its 8 attempts.",
            },
            {
              text: "Half of them get through, since the service recovers halfway.",
              correct: false,
              explanation: "No attempt lands after the outage: they are all within its first second.",
            },
          ],
        },
      },
      {
        title: "Back off",
        body: `[[exponentialBackoff|Exponential backoff]] doubles the wait after each failure: 100 ms, 200 ms, 400 ms and so on. The waits now add up to longer than the outage. Choose it in the diagram.`,
        widget: "retries",
        question: {
          prompt: "With backoff, clients outlast the outage, but most still fail. Why?",
          options: [
            {
              text: "They failed at the same moment and wait the same times, so they return together.",
              correct: true,
              explanation:
                "All 1,000 come back in the same 100 ms, over 8 times the capacity. Most fail again, back off again, and return together again: a [[thunderingHerd|thundering herd]].",
            },
            {
              text: "The waits grow too long, so most of the clients give up before the service is back.",
              correct: false,
              explanation:
                "Look at the chart: the attempts arrive in tall spikes after the outage, not too late. They fail because they all arrive at once.",
            },
            {
              text: "The service is still down when they return, since the retries keep it from recovering.",
              correct: false,
              explanation:
                "It is back after 2 seconds. The spikes after that are the clients arriving together.",
            },
          ],
        },
      },
      {
        title: "Add jitter",
        body: `[[jitter|Jitter]] makes each client wait a random time up to the backoff delay instead of exactly that delay. Choose it.`,
        widget: "retries",
        question: {
          prompt: "What does jitter change?",
          options: [
            {
              text: "Retries spread over time, so they arrive at a rate that the service can serve.",
              correct: true,
              explanation:
                "The same clients and the same outage, but the random waits turn spikes into a trickle under the capacity line. Almost every request succeeds.",
            },
            {
              text: "Clients retry fewer times, so the service has less to do once it is back up.",
              correct: false,
              explanation: "The number of allowed attempts is the same; only when they happen changes.",
            },
            {
              text: "The outage ends sooner, since fewer requests reach the service while it is down.",
              correct: false,
              explanation:
                "The service is down for the same 2 seconds; jitter only changes how clients come back.",
            },
          ],
        },
      },
      {
        title: "A retry budget",
        body: `Retries multiply load: in the diagram, the service saw up to 8 attempts per request. When a service is overloaded rather than down, that extra load can keep it overloaded. A [[retryBudget|retry budget]] caps it: retries may be at most 20% of requests, and beyond that, failures are returned at once. Turn it on.`,
        widget: "retries",
        question: {
          prompt:
            "With the budget, no request gets through this 2-second outage. Why would a team want it anyway?",
          options: [
            {
              text: "It caps the extra load at 1.2 times the requests, so retries can never multiply it.",
              correct: true,
              explanation:
                "During a long, total outage no retry policy helps. The budget keeps retries from turning an overload into a collapse, and clients get a fast error instead of waiting through attempts that cannot succeed.",
            },
            {
              text: "It makes more requests succeed in the end, though it cannot show it in this outage.",
              correct: false,
              explanation:
                "Here it makes fewer succeed. Its value is limiting the harm retries can do, not rescuing more requests.",
            },
            {
              text: "It removes the need for backoff, since there are too few retries left to spread out.",
              correct: false,
              explanation:
                "They work together: backoff and jitter spread the retries out, and the budget caps how many there are.",
            },
          ],
        },
      },
      {
        title: "Is it safe to retry?",
        body: `A request can fail after doing its work: the server charged the card, then the answer was lost on the way back. The client only sees a timeout. Retrying is safe only for [[idempotency|idempotent]] operations, where doing it twice changes nothing, such as setting a profile name.`,
        design: drawing(`
          app phone 0,0 Phone
          service pay 1.34,0 Payments
          data card 2.49,0 Card: $20 taken
          phone > pay : 1 charge $20
          pay > card : 2 works
          note 1.28,0.8 3 The answer is lost on the way back.
          note 0,0.8 4 No answer for 10 seconds. Try again?
        `),
        question: {
          prompt:
            'A client times out on "charge $20" and retries. What can go wrong, and how is it prevented?',
          options: [
            {
              text: "A double charge. The client sends an idempotency key, and the server remembers it.",
              correct: true,
              explanation:
                "A timeout does not mean the charge failed. With a unique key per payment, the server recognizes the retry and does not charge again.",
            },
            {
              text: "Nothing. A timeout means that the first attempt failed, so the retry is harmless.",
              correct: false,
              explanation:
                "A timeout only says the answer did not arrive. The charge may well have gone through.",
            },
            {
              text: "A slow answer. The client should retry at once, without any backoff in between.",
              correct: false,
              explanation:
                "Backoff is still right; the danger is doing the charge twice, which only an idempotency key prevents.",
            },
          ],
        },
      },
      {
        title: "Retries in the simulation",
        body: `The simulation's users can retry too. Here 3,000 requests a second reach a server that can answer about 1,700, so about 44% fail. Select the users: their **Retries**, **Retry delay** and **Backoff** settings decide what the app does after a failure.`,
        design: retrying(3000, 4, 0),
        task: {
          instruction: "Press play, then set the users' Retries to 3.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "retries", atLeast: 3 },
              { kind: "nodeMetric", type: "clients", metric: "retriesPerSecond", above: 1000 },
            ],
          },
          feedback: `Almost 6,000 retries a second, and the error rate is still 44%. The server was already full: it answers the same 1,700 a second and now turns away over 7,000 tries a second instead of 1,300. The only change users notice is that failures take longer, and the p99 rises from about 70 ms to over 350 ms.`,
          example: retrying(3000, 4, 3),
        },
      },
      {
        title: "Retries cannot add capacity",
        body: `Retries help when failures are brief and the server has room soon after, as after the 2-second outage earlier. Under steady overload there is no later moment with room to spare.`,
        question: {
          prompt: "Traffic stays above what the server can answer. What actually reduces the failures?",
          options: [
            {
              text: "More capacity, or turning some work away on purpose, so that the rest succeeds.",
              correct: true,
              explanation:
                "Only capacity raises the number of requests answered. A [[retryBudget|retry budget]] at least stops retries from multiplying the load on a server that is already full.",
            },
            {
              text: "Exponential backoff with jitter, so that the retries spread out and get through.",
              correct: false,
              explanation:
                "Backoff spreads retries out in time, which helps after a brief failure. With overload that never ends, the retries still arrive while the server is full.",
            },
            {
              text: "More retries, so that each request has more chances to find the server free.",
              correct: false,
              explanation: "Each extra retry is another try the full server must turn away.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-21-rate-limiting",
    title: "Rate limiting with a token bucket",
    level: 7,
    summary: "Protecting a service from clients that send too much, while still allowing normal bursts.",
    concepts: ["rate-limiting", "token-bucket", "distributed-limits"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Too many requests",
        body: `A buggy script, an eager customer or an attacker can send far more requests than a service should take from one client. [[rateLimiting|Rate limiting]] caps each client, and a common way is a [[tokenBucket|token bucket]]: the bucket holds up to a fixed number of tokens and refills at a steady rate. Each request spends one token; when none is left, the request is rejected straight away, usually with HTTP status 429, "too many requests".

The diagram limits one client that normally sends 10 requests a second, with a burst of 40 at 3 seconds and a busy spell of 30 a second from 6 to 8 seconds.`,
        widget: "rateLimit",
        question: {
          prompt:
            "With a bucket of 10 tokens refilled at 10 a second, what happens to the burst of 40 at 3 seconds?",
          options: [
            {
              text: "About 10 pass at once, and the others are rejected.",
              correct: true,
              explanation:
                "The steady traffic uses tokens exactly as fast as they refill, so the bucket is full when the burst arrives. Its 10 tokens let 10 requests through; the others find it empty.",
            },
            {
              text: "All 40 pass, since the average stays near 10 a second.",
              correct: false,
              explanation:
                "The bucket only knows its tokens: at most 10 can be spent at once, whatever the average is.",
            },
            {
              text: "None pass, since the burst as a whole is over the limit.",
              correct: false,
              explanation: "Requests are allowed one by one while tokens last, so the first 10 get through.",
            },
          ],
        },
      },
      {
        title: "Size and rate",
        body: `The two settings do different jobs: the bucket's size is the biggest burst allowed at once, and the refill rate is the most allowed over time. Try a bigger bucket and then a faster refill.`,
        widget: "rateLimit",
        question: {
          prompt:
            "A mobile app syncs by sending about 30 requests at once each minute, and averages well under one request a second. Which limit suits it?",
          options: [
            {
              text: "A bucket of about 30 to 40 tokens, refilled at about 1 a second.",
              correct: true,
              explanation:
                "The bucket lets each sync burst through at once, and by the next minute it has refilled. A client that tried to keep sending 30 a second would be held to about 1.",
            },
            {
              text: "A bucket of 1 token, refilled at about 30 a second.",
              correct: false,
              explanation:
                "Each burst would be cut to one request at a time, while a client sending a steady 30 a second, far more than this app needs, would get through.",
            },
            {
              text: "No limit at all, since the app's average is so low.",
              correct: false,
              explanation:
                "The limit is there for clients that misbehave, such as a bug that loops; well-behaved ones never notice a well-chosen limit.",
            },
          ],
        },
      },
      {
        title: "A flood at the front door",
        body: `Here users send 4,000 requests a second through an [[apiGateway|API gateway]] with no limit, to two servers that can finish about 3,300 a second together.`,
        design: gatewayInFront(4000, 0),
        task: {
          instruction: "Press play and select one of the servers.",
          done: { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.95 },
          feedback: `Both servers are full and their queues stay full: every request waits in line, so half of them take about 60 ms instead of 3, and about one in six is refused anyway because the queues have no room. The servers finish as much as they can, but slowly for everyone.`,
        },
      },
      {
        title: "A limit just under capacity",
        body: `The gateway can refuse what goes over a rate limit before it reaches any server, using a token bucket like the one above.`,
        task: {
          instruction: "Select the gateway and set its rate limit to 3,000 requests a second.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "api_gateway", field: "rateLimitPerSecond", atLeast: 1, atMost: 3100 },
              { kind: "metric", metric: "latencyP99Ms", below: 15 },
            ],
          },
          feedback: `The gateway now refuses about a quarter of the requests at once, and the servers, about 90% busy, keep almost no queue: the requests let through take about 4 ms instead of 60. The system finishes a little less (3,000 a second instead of about 3,400), but every request it takes is fast, and the refused ones can be told when to try again. A limit just below capacity trades a little throughput for predictable latency; set it much lower and you refuse work the servers could have done.`,
          example: gatewayInFront(4000, 3000),
        },
      },
      {
        title: "Many servers, one limit",
        body: `In a real deployment, the API runs on many servers behind a load balancer, and the question is where each user's bucket lives.`,
        question: {
          prompt:
            "An API runs on 10 servers, and each keeps its own bucket allowing a user 100 requests a minute. The load balancer spreads each user's requests over all of them. What limit does a user actually get?",
          options: [
            {
              text: "Up to about 1,000 a minute, since each server allows 100 on its own count.",
              correct: true,
              explanation:
                "Each server only sees a tenth of the user's requests. Keeping the counts in one shared store, or routing each user to the same server, makes the limit apply once. Many systems accept a small error from local counts in exchange for speed.",
            },
            {
              text: "Exactly 100 a minute, since that is the limit set on every one of the servers.",
              correct: false,
              explanation:
                "Each server counts only the requests it sees, so the user's requests are counted ten times over, a tenth at a time.",
            },
            {
              text: "About 10 a minute, since the limit of 100 is divided between the 10 servers.",
              correct: false,
              explanation: "Nothing divides the limit; each server applies its own full 100.",
            },
          ],
        },
      },
      {
        title: "Clients on the other side",
        body: `A rejected request should tell the client when to come back, for example with a Retry-After header, and well-behaved clients back off with jitter instead of retrying at once, as the retries lesson showed. Rate limits usually sit at the edge of a system, in an API gateway or load balancer, so rejected requests cost almost nothing to turn away.`,
      },
      {
        title: "Counting by the minute",
        body: `A token bucket is one way to limit. A simpler one is a **fixed window**: allow 100 requests in each minute of the clock, and start again from 0 when the next minute begins.`,
        design: drawing(`
  user c 0,0.7 One client
  service a 1.3,0 12:00:59 sends 100
  service b 1.3,1.4 12:01:00 sends 100
  service r 2.49,0.7 Limit: 100 a minute
  c > a
  c > b
  a > r
  b > r
`),
        question: {
          prompt: "A client sends 100 requests at 12:00:59 and 100 more at 12:01:00. What happens?",
          options: [
            {
              text: "All 200 pass within two seconds, since they count for two different minutes.",
              correct: true,
              explanation:
                "Around the change of a window, twice the limit can get through. It is easy to build, one number for each client, and often good enough for a daily quota. It is a poor protection for a server that cannot take 200 at once.",
            },
            {
              text: "The first 100 pass, and the others are refused until a minute has gone by.",
              correct: false,
              explanation: "That is what a sliding window does. A fixed one forgets everything at 12:01:00.",
            },
            {
              text: "All of them are refused, since 200 are more than are allowed in a minute.",
              correct: false,
              explanation: "Neither minute has more than 100, and each is counted by itself.",
            },
          ],
        },
      },
      {
        title: "A window that moves",
        body: `A **sliding window** looks at the last 60 seconds, whenever a request comes. Storing the time of every request is exact but takes memory. The usual shortcut keeps two numbers, for this minute and the one before, and counts the earlier one only for the part of it that lies within the last 60 seconds.`,
        design: drawing(`
  data p 0,0 12:00: 80 requests
  data n 0,1 12:01: 30 requests
  service r 1.4,0.5 Now: 12:01:15
  p > r : for 45 seconds
  n > r : all of them
`),
        question: {
          prompt: "The limit is 100. At 12:01:15, how many requests does it count?",
          options: [
            {
              text: "About 90: three quarters of the 80, and the 30",
              correct: true,
              explanation:
                "The last 60 seconds cover 45 seconds of the minute before: 80 × 0.75 = 60, plus 30. It assumes that the 80 were spread evenly, so it is slightly off at times. Two numbers for each client are enough, and there is no jump at the full minute.",
            },
            {
              text: "About 50: a quarter of the 80, and the 30",
              correct: false,
              explanation:
                "15 seconds of the new minute have passed, so 45 seconds of the old one still count.",
            },
            {
              text: "110: all of the 80, and the 30 on top",
              correct: false,
              explanation: "The requests from the first 15 seconds of 12:00 are more than a minute old.",
            },
          ],
        },
      },
      {
        title: "An even pace",
        body: `A **leaky bucket** puts requests in a short queue and lets them out at a steady rate, however they came in. When the queue is full, more are refused.

So there are four common ways: the token bucket, which allows bursts; the leaky bucket, which evens them out; the fixed window, which is the simplest; and the sliding window, which is the fairest over time.`,
        design: drawing(`
  user a 0,0.7 50 at once
  data q 1.2,0.7 Queue for 100
  service p 2.4,0.7 Partner: 10 a second
  a > q
  q > p : one every 100 ms
`),
        question: {
          prompt: "An app calls a partner that refuses more than 10 calls in any second. Which way fits?",
          options: [
            {
              text: "A leaky bucket: the calls go out one every 100 ms, and bursts wait.",
              correct: true,
              explanation:
                "Here the limit is on what you send, and waiting is better than being refused. The last of 50 calls waits for 5 seconds, so it suits work in the background and not a page that someone is looking at.",
            },
            {
              text: "A token bucket of 50: bursts pass at once, and the average is right.",
              correct: false,
              explanation:
                "The burst would reach the partner in one go, and 40 of the calls would be refused.",
            },
            {
              text: "A fixed window of 600 a minute, which is 10 a second on average.",
              correct: false,
              explanation: "It would let all 600 through in the first second of the minute.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-25-timeouts-and-breakers",
    title: "Timeouts and circuit breakers",
    level: 7,
    summary: "Keeping one slow dependency from taking everything down with it.",
    concepts: ["timeouts", "circuit-breakers", "cascading-failures", "graceful-degradation"],
    unlockedComponents: [],
    startingDesign: drawing(`
      user u 0,0 Shoppers
      service c 1,0 Checkout
      external f 2.2,0 Fraud check: hanging
      data db 2.2,1.4 Orders database
      u > c : 100 a second
      c > f : no answer, no error
      c > db : works fine
      note 1,1.2 Each request holds a thread here until it is done. There are 200 threads.
    `),
    steps: [
      {
        title: "Waiting forever",
        body: `Services call other services. A dependency that fails quickly is easy to handle; one that hangs, answering nothing, is far worse. A [[timeout]] limits how long a caller waits.`,
        question: {
          prompt:
            "A checkout service calls a fraud-check service that starts hanging, with no timeout set. What happens to checkout?",
          options: [
            {
              text: "Its waiting requests use up its threads, and it stops answering anything at all.",
              correct: true,
              explanation:
                "Every waiting request holds resources. Once they are all taken, checkout fails as well, and services calling checkout start failing next: a [[cascadingFailure|cascading failure]].",
            },
            {
              text: "Checkout slows down a little while it waits, but it keeps working for everyone.",
              correct: false,
              explanation:
                "Without a timeout, waiting requests never give up, so they accumulate until nothing is left to serve new ones.",
            },
            {
              text: "The fraud check soon recovers, since the waiting requests send it no new calls.",
              correct: false,
              explanation:
                "Nothing about checkout's waiting helps the fraud service; it only drags checkout down with it.",
            },
          ],
        },
      },
      {
        title: "Full, with nothing to do",
        body: `This checkout server calls a payment provider, a service run by another company. Most calls take about 150 ms, but a few hang for seconds. The server can have 100 requests open at once, each holding a thread, and it waits for the provider as long as it takes.`,
        design: hangingProvider(0),
        task: {
          instruction:
            "Press play and watch the checkout server: how busy it is, and how many requests are open.",
          done: { kind: "metric", metric: "errorRate", above: 0.15 },
          feedback: `The server turns checkouts away while its cores are hardly used. Nearly all of its 100 open requests are waiting for the provider, and the ones that hang keep their thread the longest. More cores would not help: the server is not short of processing, but of room to wait.`,
        },
      },
      {
        title: "Give up in time",
        body: `A [[timeout]] on the call gives the thread back after a set wait. The checkouts that were waiting fail, but they make room for others.`,
        task: {
          instruction: 'Select payments and set "Callers give up after" to 1,000 ms.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "external_service", field: "timeoutMs", atLeast: 500, atMost: 2000 },
              { kind: "metric", metric: "errorRate", below: 0.15 },
            ],
          },
          feedback: `Failures drop from about 30% to about 10%. What is left are the calls that took longer than a second; the rest go through, because the hanging ones no longer hold every thread. The value matters: at 500 ms, many calls that would have succeeded are cut off, and failures rise again. A common choice is a little above the slowest normal answer.`,
          example: hangingProvider(1000),
        },
      },
      {
        title: "Answers nobody waits for",
        body: `Here the users' app gives up on a request after 200 ms (a [[timeout]]) and retries it twice. The server is just over capacity, and its queue holds up to 1,000 waiting requests.`,
        design: timeoutQueue(1000),
        task: {
          instruction: "Press play and select the server.",
          done: { kind: "metric", metric: "errorRate", above: 0.5 },
          feedback: `The server is fully busy and finishes about 1,700 requests a second, yet most requests fail. Each waits about half a second in the queue, far past the 200 ms the app waits, so the server spends its time on answers nobody is waiting for any more, and the retries pile on more of them. Only about 200 a second reach a user still waiting.`,
        },
      },
      {
        title: "A queue shorter than the timeout",
        body: `A queue only helps if callers are still there when their turn comes. Here a full queue of 1,000 takes over half a second to work through.`,
        task: {
          instruction: "Select the server and set its queue size to 100.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "server", field: "queueCapacity", atMost: 100 },
              { kind: "metric", metric: "errorRate", below: 0.05 },
            ],
          },
          feedback: `Now no request waits more than about 60 ms, well inside the timeout. The few that do not fit are refused at once and retried a moment later, and nearly every answer the server produces reaches someone waiting for it: the same busy server, about eight times as many useful answers. Never let work wait longer than the caller will.`,
          example: timeoutQueue(100),
        },
      },
      {
        title: "Stop calling for a while",
        body: `A timeout still waits the full timeout on every call. A [[circuitBreaker|circuit breaker]] goes further: after enough failures it opens, and calls fail immediately without trying the dependency. After a pause it lets a few calls through to test, and closes again if they succeed.

On the diagram, a service is called 10 times a second and hangs for 10 seconds. Compare the calls with and without a breaker, then change how long it stays open.`,
        widget: "breaker",
        question: {
          prompt: "What does an open circuit breaker achieve?",
          options: [
            {
              text: "The caller answers quickly instead of waiting, and the dependency can recover.",
              correct: true,
              explanation:
                "Fast failures keep the caller's resources free, and not sending traffic to a struggling service avoids keeping it overloaded, much as retry budgets do.",
            },
            {
              text: "It repairs the dependency, by restarting it after a number of failed calls.",
              correct: false,
              explanation: "It only stops sending it requests; recovery happens in the dependency itself.",
            },
            {
              text: "It repeats each of the failed calls in the background until it succeeds.",
              correct: false,
              explanation: "That is the opposite: an open breaker sends fewer calls, not more.",
            },
          ],
        },
      },
      {
        title: "Fail softly",
        body: `When a call fails fast, the caller still has to decide what to show. Often a part of the page can simply be left out.`,
        question: {
          prompt: "A product page's recommendations service is down. What should the page do?",
          options: [
            {
              text: "Show the product without recommendations, or with a simple list of best sellers.",
              correct: true,
              explanation:
                "Buying the product is what matters; recommendations are extra. [[gracefulDegradation|Graceful degradation]] keeps the main function working while a part is missing.",
            },
            {
              text: "Show an error page, so that nobody buys without seeing them.",
              correct: false,
              explanation: "That turns a broken extra into a broken store.",
            },
            {
              text: "Wait until the recommendations service answers, then show the page.",
              correct: false,
              explanation:
                "That is the hanging call again: the whole page waits on its least important part.",
            },
          ],
        },
      },
      {
        title: "Separate compartments",
        body: `Ships are divided into watertight compartments, or [[bulkhead|bulkheads]], so one leak does not sink the ship. Services do the same with their resources.`,
        question: {
          prompt: "Why give calls to each dependency their own limited pool of connections or threads?",
          options: [
            {
              text: "A slow dependency can only use up its own pool, and the others keep working.",
              correct: true,
              explanation:
                "With one shared pool, a single slow dependency can hold every connection. Separate pools are called bulkheads, after the ship compartments.",
            },
            {
              text: "Each call gets faster, since it does not share its connection with others.",
              correct: false,
              explanation: "Calls are no faster; the point is that one dependency's trouble stays contained.",
            },
            {
              text: "Timeouts are no longer needed, since a pool can never hold too many calls.",
              correct: false,
              explanation:
                "Timeouts are still needed so the calls inside each pool give up; bulkheads limit how much a slow dependency can take.",
            },
          ],
        },
      },
      {
        title: "Soft, but still slow",
        body: `This shop fails softly: its product pages go without recommendations when the service does not answer within a second. The recommendations service has now stopped answering altogether. The server can have 100 requests open at once.`,
        design: hangingExtra(0),
        task: {
          instruction: "Press play and watch the shop's server.",
          done: { kind: "metric", metric: "errorRate", above: 0.4 },
          feedback: `More than half the pages fail, though none of them needs the recommendations. Every page still waits a full second to find out that they are not coming. 300 pages a second, each open for a second, need 300 places, and the server has 100 ([[littlesLaw|Little's law]]). Each page goes without the extra, but only after paying for it.`,
        },
      },
      {
        title: "Stop asking",
        body: `After twenty timeouts in a row, the twenty-first call is not worth a second of waiting. A [[circuitBreaker|circuit breaker]] notices and stops calling, so the page goes without the recommendations at once. Every few seconds it lets one call through, to see whether the service is back.`,
        task: {
          instruction: "Select recommendations and set its circuit breaker to 20 failures in a row.",
          done: {
            kind: "all",
            conditions: [
              {
                kind: "setting",
                type: "external_service",
                field: "breakerFailures",
                atLeast: 1,
                atMost: 100,
              },
              { kind: "metric", metric: "errorRate", below: 0.01 },
              { kind: "metric", metric: "latencyP99Ms", below: 100 },
            ],
          },
          feedback: `The pages are whole except for the extra, and as fast as ever. The server now makes one call every few seconds instead of hundreds. All three parts were needed: the timeout to notice, going without to survive, and the breaker to stop paying for it. To see it recover, set the response time to 50 ms: within a few seconds the recommendations are back.`,
          example: hangingExtra(20),
        },
      },
    ],
  },
  {
    id: "lesson-44-schema-migrations",
    title: "Changing a database without downtime",
    level: 7,
    summary:
      "Why renaming a column breaks a running app, and how expand, migrate and contract changes a schema in steps that every running version can live with.",
    concepts: ["schema-migrations", "rolling-deploys", "backfills", "expand-contract", "rollbacks"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Old and new code at once",
        body: `A [[schemaMigration|schema migration]] changes a database that is already full of data and in use. Here the team renames the column **name** to **display_name**. Version v1 of the app uses **name**; v4 uses **display_name**.

Servers are updated with a [[rollingDeploy|rolling deploy]], a few at a time, so the site stays up. That means old and new versions run side by side for minutes. Step through the first plan in the diagram.`,
        widget: "migration",
        question: {
          prompt:
            "The rename and the deploy happen one right after the other. Why do users still see errors?",
          options: [
            {
              text: "Until every server runs v4, the old ones ask for a column that is gone.",
              correct: true,
              explanation:
                "The rename takes effect for every server at once, but the deploy reaches them one by one. Deploying v4 first would fail the other way: v4 would ask for display_name before it exists.",
            },
            {
              text: "The rename deletes the data in the column, so the new one is still empty.",
              correct: false,
              explanation: "A rename keeps the data. The problem is the code that still uses the old name.",
            },
            {
              text: "Databases cannot rename a column while they are answering queries.",
              correct: false,
              explanation:
                "Most can, often in an instant. The schema change itself is fine; the running code is not ready for it.",
            },
          ],
        },
      },
      {
        title: "Expand, migrate, contract",
        body: `[[expandContract|Expand and contract]] splits the change into steps that each work for every version running at that moment.

1. **Expand:** add **display_name** next to **name**. v1 ignores it.

2. Deploy v2, which writes both columns but still reads **name**.

3. **Migrate:** [[backfill]] **display_name** for the rows that existed before.

4. Deploy v3, which reads **display_name** and still writes both.

5. Deploy v4, which uses only **display_name**.

6. **Contract:** drop **name**.

Pick the second plan and step through it. Nothing fails at any step.`,
        widget: "migration",
        question: {
          prompt: "Why does v2 write both columns before the backfill, instead of backfilling first?",
          options: [
            {
              text: "Servers on v1 keep saving only to name, so rows changed after the backfill would lack it.",
              correct: true,
              explanation:
                "Pick the last plan to see it: the backfill copies every row once, but v1 keeps writing name only, so those changes never reach display_name, and v3 later shows old names.",
            },
            {
              text: "The backfill is faster once two columns are written, since half of its work is then done.",
              correct: false,
              explanation: "The speed is the same. The order matters for correctness, not speed.",
            },
            {
              text: "Either order works: in the end, both columns are written and every old row is filled in.",
              correct: false,
              explanation:
                "Try the last plan in the diagram: backfilling before both columns are written leaves a gap.",
            },
          ],
        },
      },
      {
        title: "A backfill on a large table",
        body: `On a small table, the backfill is one quick statement. On a table with hundreds of millions of rows, one statement that updates every row can hold locks for a long time, fill the database's log, and leave read replicas far behind ([[replicationLag|replication lag]]).`,
        widget: "migration",
        question: {
          prompt: "How is a backfill of 500 million rows usually run?",
          options: [
            {
              text: "In small batches, such as 1,000 rows, with a pause between them for normal traffic.",
              correct: true,
              explanation:
                "Each batch is a short transaction, so locks are brief and replicas keep up. It takes longer, but the database stays healthy, and the job can stop and resume where it left off.",
            },
            {
              text: "In one statement, at night when traffic is low, so that it is all done by morning.",
              correct: false,
              explanation:
                "It can still run for hours, holding locks and causing replication lag, and if it fails halfway it may roll back for hours too.",
            },
            {
              text: "By copying the whole table to a new one, and switching over once it is complete.",
              correct: false,
              explanation:
                "Some tools do this, but they copy in batches and capture changes made meanwhile; a plain copy would miss writes that happen during it.",
            },
          ],
        },
      },
      {
        title: "A way back",
        body: `Each step of expand and contract can be undone until the contract. If v3 has a bug, the team can deploy v2 again: it reads **name**, which v3 kept writing.`,
        widget: "migration",
        question: {
          prompt: "When is it safe to drop the old column?",
          options: [
            {
              text: "Once v4 runs everywhere, and no rollback to a version that reads it will be needed.",
              correct: true,
              explanation:
                "After v4 stops writing name, rolling back to v2 or v3 would read stale names, and after the drop it would fail outright. Teams often wait days before contracting.",
            },
            {
              text: "Right after the backfill, since every row then has its value in the new column.",
              correct: false,
              explanation: "v1 and v2 still read name then; dropping it breaks them, as in the first plan.",
            },
            {
              text: "Never: old columns should be kept, since something may still depend on them.",
              correct: false,
              explanation:
                "Unused columns cost storage and confuse readers of the schema. Dropping them is the last step, once nothing needs them.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-45-bulkheads",
    title: "When one part hangs",
    level: 7,
    summary:
      "How a single hanging dependency can take down unrelated features by using up every thread, and how bulkheads, timeouts and fallbacks keep the rest working.",
    concepts: ["bulkheads", "timeouts", "fallbacks", "graceful-degradation", "cascading-failures"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "One slow dependency",
        body: `A shop's app server has 10 threads. Product pages call a recommendations service; checkouts call payments. From second 2 to 8, recommendations stop answering, but payments works the whole time.

The diagram plays those ten seconds. With no protection, see what happens to checkouts.`,
        widget: "bulkhead",
        question: {
          prompt: "Payments never had a problem. Why do checkouts fail?",
          options: [
            {
              text: "Product pages that wait for recommendations hold every thread.",
              correct: true,
              explanation:
                "Each product page keeps its thread while it waits. At 20 a second, the 10 threads are gone half a second into the hang, and every request, checkout or not, is turned away: a [[cascadingFailure|cascading failure]].",
            },
            {
              text: "Checkouts also call recommendations, and so they wait as well.",
              correct: false,
              explanation: "They do not; they only call payments. They fail because they share the threads.",
            },
            {
              text: "The payments service slowed down too, as the shop got busier.",
              correct: false,
              explanation: "Payments answers in 50 ms throughout. The server never gets to call it.",
            },
          ],
        },
      },
      {
        title: "Bulkheads",
        body: `A [[bulkhead]] gives each dependency its own limited share: here, at most 3 of the 10 threads may wait on recommendations at once. A product page that would need a fourth is turned away at once, and the other 7 threads stay free for everything else.

Turn on the bulkhead in the diagram. In real systems the share is often a separate thread pool or connection pool per dependency, or separate servers per feature.`,
        widget: "bulkhead",
        question: {
          prompt: "With the bulkhead, checkouts all succeed. What does it cost?",
          options: [
            {
              text: "While recommendations hang, product pages beyond the three slots fail at once.",
              correct: true,
              explanation:
                "The bulkhead does not make recommendations work; it stops their failure from spreading. Those pages would have failed anyway, only more slowly and taking checkouts with them.",
            },
            {
              text: "Checkouts get slower, since they now have fewer threads for themselves.",
              correct: false,
              explanation: "They keep their threads and take the same 50 ms as before.",
            },
            {
              text: "Nothing at all: each kind of page now has the threads that it needs.",
              correct: false,
              explanation:
                "Look at the product pages in the table: during the hang, those beyond the three slots fail. A smaller share also limits recommendations on a normal day, so it must be sized for normal traffic.",
            },
          ],
        },
      },
      {
        title: "Timeouts",
        body: `A [[timeout]] limits **how long** a thread waits; a bulkhead limits **how many** wait. With a 200 ms timeout alone, each product page gives its thread back after 200 ms, so only about four are ever waiting. Try the timeout alone, then both.`,
        widget: "bulkhead",
        question: {
          prompt: "The timeout alone works here. When would it not be enough?",
          options: [
            {
              text: "With much more traffic: at 100 product pages a second, the waits fill 20 threads.",
              correct: true,
              explanation:
                "Threads held = arrivals per second × wait. A timeout caps the wait, so the number held still grows with traffic; a bulkhead caps the number directly. Systems use both.",
            },
            {
              text: "When it is shorter than a normal answer, so that healthy calls are given up too.",
              correct: false,
              explanation:
                "That would be a badly chosen timeout, failing healthy calls; it does not explain when a good one falls short.",
            },
            {
              text: "Never: with a timeout, no call can hold a thread for long, whatever the traffic is.",
              correct: false,
              explanation: "It only shortens each wait. Enough waits at once still use up every thread.",
            },
          ],
        },
      },
      {
        title: "Degrade, do not fail",
        body: `Turned-away product pages still show an error. A [[fallback]] shows the page without recommendations instead. That is [[gracefulDegradation|graceful degradation]]: the main thing, the product and the buy button, keeps working while an extra is missing. Turn on the fallback with the other two.`,
        widget: "bulkhead",
        question: {
          prompt: "Which of these can a shop safely replace with a fallback when its service fails?",
          options: [
            {
              text: "Recommendations and review counts: show the page without them.",
              correct: true,
              explanation:
                "They are extras, and a missing or slightly stale one does little harm. Plan fallbacks for these before an outage, and test them.",
            },
            {
              text: "Charging the card: assume that it worked, and ship the order.",
              correct: false,
              explanation:
                "Pretending a payment succeeded ships goods that were never paid for. Core steps should fail clearly, or be queued and confirmed later.",
            },
            {
              text: "Checking stock: say that every item in the shop is in stock.",
              correct: false,
              explanation:
                "Selling items that are not there causes cancellations and angry customers. Some shops accept that risk briefly, but it is a business decision, not a safe default.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-46-tail-latency",
    title: "The slow tail, and seeing it",
    level: 7,
    summary:
      "Why a page that waits on many backends is slow far more often than any one of them, how hedged requests trim that tail, and which signals show where the time went.",
    concepts: ["tail-latency", "fan-out", "hedged-requests", "observability", "tracing"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Waiting on many",
        body: `A search page asks many backends at once, each holding part of the index, and can only answer when the last one has. So the page is as slow as its slowest backend.

Each backend is slow only 1% of the time: its [[p99]]. Drag the slider in the diagram to see how often the page is slow as it waits on more of them.`,
        widget: "tail",
        question: {
          prompt:
            "Each backend is slow 1% of the time. A page waits on 100 of them. About how often is the page slow?",
          options: [
            {
              text: "About 63% of the time.",
              correct: true,
              explanation:
                "The page is fast only if all 100 are fast: 0.99 multiplied by itself 100 times, about 37%. So about 63% of pages wait on at least one slow answer. The backends' rare [[tailLatency|tail latency]] becomes the page's usual latency.",
            },
            {
              text: "1% of the time, like each backend.",
              correct: false,
              explanation:
                "That holds for one backend. With 100, the chance that at least one is slow adds up.",
            },
            {
              text: "100% of the time.",
              correct: false,
              explanation: "Some pages get lucky: about 37% find all 100 backends fast.",
            },
          ],
        },
      },
      {
        title: "Hedged requests",
        body: `A [[hedgedRequest|hedged request]] is a second copy of a call, sent to another replica of the same backend when the first has not answered in the usual time, say by the 95th percentile. Whichever answers first wins, so a call is slow only if both copies are. Turn on hedging in the diagram.`,
        widget: "tail",
        question: {
          prompt: "Hedging cuts slow pages from 63% to about 1%. What does it cost?",
          options: [
            {
              text: "About 5% more calls to the backends, one for each that is late.",
              correct: true,
              explanation:
                "Because copies go out only for the slowest 5% of calls, the extra load is small. Sending two copies of every call from the start would trim the tail a little more, but double the load.",
            },
            {
              text: "Twice the load, since every call is now sent to two backends.",
              correct: false,
              explanation: "Only calls that are already late get a copy, about 5% of them.",
            },
            {
              text: "Nothing: the copy that comes back second is simply thrown away.",
              correct: false,
              explanation:
                "The copies are real work for the backends. If backends are slow because they are overloaded, hedging adds to the load, so it is usually capped.",
            },
          ],
        },
      },
      {
        title: "Seeing where the time went",
        body: `To fix a slow tail, someone first has to see it. [[observability|Observability]] comes from three kinds of signal: **metrics**, numbers over time such as the p99 of each service; **logs**, records of individual events; and [[distributedTrace|traces]], which follow one request through every service with the time each step took.`,
        widget: "tail",
        question: {
          prompt:
            "The search page's p99 jumped to 2 seconds. Which signal shows which backend made a slow page slow?",
          options: [
            {
              text: "A trace of a slow page, which shows each backend call and how long it took.",
              correct: true,
              explanation:
                "Metrics show that the p99 went up, and for which service, but averaged over many requests. A trace of one slow request points at the exact call that held it up.",
            },
            {
              text: "The average latency of every backend, next to that of the page itself.",
              correct: false,
              explanation:
                "An average hides the tail: a few very slow requests barely move it. That is why services track percentiles.",
            },
            {
              text: "The CPU usage of the servers, since a busy one answers more slowly.",
              correct: false,
              explanation:
                "It may hint at a busy machine, but it does not tie a slow request to the call that made it slow.",
            },
          ],
        },
      },
      {
        title: "What to alert on",
        body: `Alerts wake people up, so they should fire when users are affected. A useful rule is to alert on symptoms users feel, such as the error rate or the p99 breaking an [[slo|SLO]], and to keep causes, such as CPU or memory, on dashboards for diagnosis.`,
        widget: "tail",
        question: {
          prompt: "Which alert is most worth waking someone up for?",
          options: [
            {
              text: "The checkout p99 has been above its SLO for 10 minutes.",
              correct: true,
              explanation:
                "Users are affected, and for long enough that it is not a blip. The on-call engineer then uses dashboards and traces to find the cause.",
            },
            {
              text: "One server's CPU has been above 90% for the last 10 minutes.",
              correct: false,
              explanation:
                "That may be fine: a busy server that still answers quickly needs no one at night. It is a cause to look at, not a symptom.",
            },
            {
              text: "A single checkout request took 5 seconds instead of 200 ms.",
              correct: false,
              explanation:
                "One slow request among millions is noise. Alerts look at rates and percentiles over a window.",
            },
          ],
        },
      },
      {
        title: "Follow one request",
        body: `A trace follows one request through the system and shows where its time went. The app traces a few requests a second. Here, users are 40 ms away from a server that reads from a busy database.`,
        design: busyDatabaseFarUsers(),
        task: {
          instruction:
            "Press play. Open Charts at the bottom and choose Requests. Compare the typical request with the slowest one.",
          done: { kind: "runFor", seconds: 10 },
          feedback: `A typical request takes about 45 ms, 40 of them the users' network round trip, drawn as two halves at the ends. The slowest takes 55 to 75 ms: the same 40 ms of network, and then up to half as much again waiting for a core in the database, which is about 90% busy.`,
        },
      },
      {
        title: "Where to look",
        body: `The tail is made of the requests that were unlucky somewhere. The trace shows where.`,
        question: {
          prompt: "What would make the slowest requests here faster?",
          options: [
            {
              text: "More database cores, or a cache in front: they waited for a free core.",
              correct: true,
              explanation:
                "At about 90% busy, a free core is often a wait away, and the unlucky requests wait longest. Less load on the database shortens exactly that wait.",
            },
            {
              text: "More servers, since each of the requests spends its time on a server.",
              correct: false,
              explanation:
                "The server's own work is a few milliseconds. The waiting happens in the database, which more servers would only call more.",
            },
            {
              text: "Moving the servers closer to the users, since the trip takes 40 ms.",
              correct: false,
              explanation:
                "That takes the same 40 ms off every request, fast and slow alike. It helps, but the gap between typical and slowest stays.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-96-finding-the-fault",
    title: "Something is wrong: finding it and learning from it",
    level: 7,
    summary:
      "Log lines that can be searched, one id for a whole request, what logs cost and must not contain, helping users before looking for the cause, and what to do the day after.",
    concepts: ["observability", "incidents", "logs", "feature-flags"],
    unlockedComponents: [],
    startingDesign: drawing(`
  user c 0,0.7 Customer
  service s 1.1,0.7 Four services
  logs l 2.3,0.7 200 million lines
  c > s : order 4711
  s > l
`),
    steps: [
      {
        title: "Lines that can be asked",
        body: `A customer writes that their order was never confirmed. Somewhere among 200 million log lines from today is the reason. This is what one service writes: "Could not send, trying later".`,
        question: {
          prompt: "Which line would help most?",
          options: [
            {
              text: 'Fields: time, service, order id 4711, event "email failed", reason "address refused".',
              correct: true,
              explanation:
                "This is a structured log. With fields, one search gives everything about order 4711, and another one counts how many emails were refused today, by reason.",
            },
            {
              text: 'A longer sentence: "Could not send the email to the customer because something went wrong".',
              correct: false,
              explanation:
                "It has more words and still does not say which order or why. No search can find it for this customer.",
            },
            {
              text: "A line for every function that was called, so that nothing about any order can be missing.",
              correct: false,
              explanation: "Then there are 20 billion lines, and none of them names the order either.",
            },
          ],
        },
      },
      {
        title: "One id for the whole way",
        body: `The order went through a gateway, an order service, a queue and an email worker. Each wrote its own lines, at nearly the same time as a thousand other orders.`,
        design: drawing(`
  gateway g 0,0 Gateway
  service o 0.8,0 Order service
  data q 1.6,0 Queue
  service w 2.4,0 Email worker
  g > o
  o > q
  q > w
  note 0.8,0.8 Which lines belong together?
`),
        question: {
          prompt: "How can all lines about one request be found?",
          options: [
            {
              text: "The gateway gives each request an id, which every service passes on and writes down.",
              correct: true,
              explanation:
                "One search for the id shows the whole way in order. [[distributedTrace|Traces]] are built on the same idea. Give the id to the customer in an error message, and support can start from it.",
            },
            {
              text: "By the time: lines about one request are written within the same second or two.",
              correct: false,
              explanation: "A thousand orders share that second, and the machines' clocks differ a little.",
            },
            {
              text: "Each of the services makes an id of its own and writes it into all of its lines.",
              correct: false,
              explanation: "Then there are four ids, and nothing says that they belong together.",
            },
          ],
        },
      },
      {
        title: "What they cost",
        body: `An app gets 5,000 requests a second. Each writes 20 lines of about 500 bytes.`,
        design: drawing(`
  service a 0,0 5,000 requests/s
  logs l 1.5,0 Logs, 30 days
  a > l : 20 lines of 500 bytes
`),
        question: {
          prompt: "How much is that a day, and what is a good way to have less?",
          options: [
            {
              text: "About 4.3 TB. Keep every request that failed or was slow, and 1% of the others.",
              correct: true,
              explanation:
                "5,000 × 20 × 500 bytes are 50 MB a second, times 86,400. Normal requests are all alike, and a sample shows what they look like. Choose by the request's id, so that a request is kept as a whole or not at all, and count everything in metrics, which stay small.",
            },
            {
              text: "About 4.3 TB. Keep only the errors, since nobody reads about what went well.",
              correct: false,
              explanation:
                "Then there is nothing to compare with: what does a request that works look like? Slow ones that succeed would be missing as well.",
            },
            {
              text: "About 50 GB. That is little enough to keep every line of it for a month.",
              correct: false,
              explanation: "That is what comes in in about 17 minutes. A day has 86,400 seconds.",
            },
          ],
        },
      },
      {
        title: "What must not be in them",
        body: `To find a bug in the sign-in, a developer logs each request as a whole. It works, and the line stays in the code.`,
        design: drawing(`
  user u 0,0.7 Sign-in
  service a 1,0.7 App
  logs l 2.2,0.7 Logs, 30 days
  u > a : name, password
  a > l : the whole request
`),
        question: {
          prompt: "What has happened?",
          options: [
            {
              text: "Passwords now lie readable in the logs, for everyone who may search them.",
              correct: true,
              explanation:
                "Logs are read by more people and guarded less than the user database. List the fields that may be logged, and leave out all others: passwords, tokens, card numbers. If it happens, removing the line is not enough: delete the logs, and have the passwords changed.",
            },
            {
              text: "Nothing, since the logs are only ever used by people inside the company.",
              correct: false,
              explanation:
                "Leaks often begin inside, or with one stolen account. A whole month of passwords is a reward for either.",
            },
            {
              text: "The logs get larger, so they cost more and searches in them get slower.",
              correct: false,
              explanation: "They do, and that is the smallest of the problems.",
            },
          ],
        },
      },
      {
        title: "Help first",
        body: `At 02:45 a new version went out. At 02:50 the error rate rose from 0.1% to 8%. At 03:00 the alert wakes you.`,
        design: drawing(`
  service v 0,0 02:45 new version
  service e 1.2,0 02:50 errors at 8%
  user y 2.4,0 03:00 you
  v > e
  e > y : alert
`),
        question: {
          prompt: "What do you do first?",
          options: [
            {
              text: "Go back to the version before, then look for the cause.",
              correct: true,
              explanation:
                "Something changed five minutes before the trouble, and undoing it is quick and safe. The logs and the traces are still there in the morning. The first question in an outage is not why, but what brings the service back soonest: going back, switching something off, adding servers, moving traffic away.",
            },
            {
              text: "Read the code of the new version until the bug is found.",
              correct: false,
              explanation:
                "Every minute of it fails 8% of all requests. The search can go on once nobody suffers from it.",
            },
            {
              text: "Wait a while, to see whether it goes away.",
              correct: false,
              explanation: "Trouble that begins right after a release rarely does.",
            },
          ],
        },
      },
      {
        title: "Off with a switch",
        body: `A new checkout is built into the app behind a [[featureFlag|feature flag]]: a setting, read while the app runs, that says who gets the new one. It is on for 5% of the customers when payments begin to fail.`,
        design: drawing(`
  user a 0,0 95% of customers
  user b 0,1.4 5% of customers
  service o 1.3,0 Old checkout
  service n 1.3,1.4 New checkout
  a > o : flag off
  b > n : flag on
`),
        question: {
          prompt: "What does the flag change, compared with going back to an old version?",
          options: [
            {
              text: "The new checkout is off within seconds, and the rest of the version stays.",
              correct: true,
              explanation:
                "Putting code on the servers and letting customers use it become two separate steps. The price is that both ways exist in the code and need testing. So remove a flag once its feature is on for everyone: old flags pile up, and some day someone turns the wrong one.",
            },
            {
              text: "Nothing: both take the same time, since each has to reach every server.",
              correct: false,
              explanation:
                "Going back replaces the app on every server, and takes the other changes of that release away with it.",
            },
            {
              text: "The payments that failed go through after all, on the old checkout.",
              correct: false,
              explanation: "What failed has failed. The switch stops more from failing.",
            },
          ],
        },
      },
      {
        title: "Where the time went",
        body: `An outage, afterwards: 14:00 the first errors. 14:40 the first alert. 14:50 the cause is known. 14:55 all is well again.`,
        design: drawing(`
  service a 0,0 14:00 first errors
  service b 0.8,0 14:40 alert
  service c 1.6,0 14:50 cause known
  service d 2.4,0 14:55 all is well
  a > b
  b > c
  c > d
`),
        question: {
          prompt: "What would have shortened it most?",
          options: [
            {
              text: "Noticing it sooner: 40 of the 55 minutes passed before anyone knew.",
              correct: true,
              explanation:
                "Find out why no alert came. Perhaps it watched the processors, which were calm, and not the customers' errors. Splitting an outage into noticing, understanding and repairing shows where work pays off.",
            },
            {
              text: "A quicker repair, since that is the part that ended the outage.",
              correct: false,
              explanation: "The repair took 5 minutes. Halving it saves two and a half.",
            },
            {
              text: "Better tools for finding the cause, so that no time is lost on it.",
              correct: false,
              explanation: "That took 10 minutes. It is worth improving, after the 40.",
            },
          ],
        },
      },
      {
        title: "The day after",
        body: `An engineer wanted to delete the data of a test system. The command ran against the real one, since both windows looked alike. The next day, the team writes a [[postmortem]]: what happened, how it was noticed, what helped, and what will change.`,
        design: drawing(`
  user e 0,0.7 An engineer
  data t 1.4,0 Test database
  data p 1.4,1.4 Real database
  e > t : meant
  e > p : done
`),
        question: {
          prompt: 'Which entry under "what will change" helps most?',
          options: [
            {
              text: "Deleting on the real system needs a second person, and everyday accounts cannot do it at all.",
              correct: true,
              explanation:
                "The next tired person will make the same mistake, unless the system makes it hard. That is why such a report does not look for someone to blame: people who fear blame leave things out, and then nobody learns how it really happened.",
            },
            {
              text: "The engineer checks the window twice and will be more careful before any deletion.",
              correct: false,
              explanation:
                "They already meant to be. It also protects from one person only, for a few weeks.",
            },
            {
              text: "Everyone reads the instructions for deleting data again and confirms having done so.",
              correct: false,
              explanation:
                "Instructions are forgotten by the next year. A limit in the system is still there.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-47-regions",
    title: "When a whole region fails",
    level: 7,
    summary:
      "What a second region protects against, and the trade-off between how much data a regional failover loses, how long it takes, and what it costs every write.",
    concepts: ["regions", "failover", "rpo", "rto", "active-active", "dns"],
    unlockedComponents: [],
    startingDesign: design([], []),
    steps: [
      {
        title: "Two numbers for a disaster",
        body: `Spare servers and replicas protect against one machine failing. A whole [[region]] can fail too, from a power or network fault, or a bad change rolled out everywhere at once. Plans for that are judged by two numbers: the [[rpo|RPO]], how much recent data may be lost, and the [[rto|RTO]], how long users may be cut off.

Start with nightly backups copied to another region.`,
        widget: "regions",
        question: {
          prompt: "With nightly backups only, what does losing the region cost?",
          options: [
            {
              text: "Up to a day of writes, and hours to restore the backup.",
              correct: true,
              explanation:
                "On average the last backup is half a day old: at 200 writes a second, millions of writes. And restoring a large database takes hours. Backups protect against losing everything, not against a long outage.",
            },
            {
              text: "A few seconds of writes, and about a minute of downtime.",
              correct: false,
              explanation: "That needs a standby that is kept up to date continuously, not a nightly copy.",
            },
            {
              text: "Nothing, since the backup is safe in the other region.",
              correct: false,
              explanation:
                "Everything written since the backup is gone, and the service is down while it is restored.",
            },
          ],
        },
      },
      {
        title: "A standby region",
        body: `A standby region runs a copy of the database, kept up to date by replication. With asynchronous replication, the main region confirms a write before the standby has it, so the standby trails by its [[replicationLag|replication lag]]. When the main region fails, the standby is promoted and traffic is sent to it.

Pick the asynchronous standby, then try both lags.`,
        widget: "regions",
        question: {
          prompt: "With a 2-second lag, how many confirmed writes are lost when the main region fails?",
          options: [
            {
              text: "About 400: the writes of 2 seconds, at 200 a second.",
              correct: true,
              explanation:
                "Users were told those writes were saved, and they are gone. Synchronous replication avoids this by waiting for the standby before confirming, which adds a cross-region round trip to every write.",
            },
            {
              text: "None: replication copies every one of the writes.",
              correct: false,
              explanation:
                "It copies every write eventually. The ones still on their way when the region fails never arrive.",
            },
            {
              text: "All of the writes since the standby was set up.",
              correct: false,
              explanation: "The standby has everything except the last few seconds.",
            },
          ],
        },
      },
      {
        title: "Why failover takes minutes",
        body: `Even with an up-to-date standby, users wait: health checks must notice the failure, the standby must be promoted, and DNS must point users at the new region. Resolvers may keep the old answer for as long as its [[dnsTtl|DNS TTL]]. Try the two TTLs.`,
        widget: "regions",
        question: {
          prompt: "Why not set the DNS TTL to one second, so users move at once?",
          options: [
            {
              text: "Resolvers would ask again all the time, and some ignore very short TTLs anyway.",
              correct: true,
              explanation:
                "Short TTLs of 30 to 60 seconds are a common compromise. Some setups avoid DNS changes entirely with a global load balancer or anycast addresses that move traffic within seconds.",
            },
            {
              text: "DNS does not allow a TTL under five minutes, to protect its own servers from load.",
              correct: false,
              explanation: "It allows them; the cost is more lookups, and not every resolver honors them.",
            },
            {
              text: "It would not change the downtime, which depends only on how soon it is noticed.",
              correct: false,
              explanation:
                "The TTL is part of the downtime: users keep reaching the dead region until their cached answer expires.",
            },
          ],
        },
      },
      {
        title: "Both regions active",
        body: `In an [[activeActive|active-active]] setup, both regions serve users all the time, each taking writes and replicating them to the other. When one fails, nothing needs promoting: its users are moved to the region already running. Pick it in the diagram.`,
        widget: "regions",
        question: {
          prompt: "Active-active fails over fastest. What new problem does it bring?",
          options: [
            {
              text: "Two users can change the same record in different regions at the same moment.",
              correct: true,
              explanation:
                "With writes in both places and asynchronous replication, conflicting changes are possible. Systems avoid them by giving each record a home region, or resolve them with rules such as last write wins or [[versionVector|version vectors]].",
            },
            {
              text: "It cannot use replication, since each region already takes writes of its own.",
              correct: false,
              explanation: "It replicates in both directions; that is where conflicts come from.",
            },
            {
              text: "It loses more data than a standby does, since both regions have new writes.",
              correct: false,
              explanation:
                "It loses about as much: the writes made in the failed region that had not been copied yet.",
            },
          ],
        },
      },
      {
        title: "Lose a region",
        body: `This design has two regions behind a DNS that sends everyone to east while east passes its checks, every 5 seconds. Users' devices keep the DNS answer for its [[dnsTtl|time to live]], here 300 seconds.`,
        design: twoRegions(300),
        task: {
          instruction:
            "Press play. Then crash east-1 and east-2: select each and press Crash it in the Inspect tab. Watch the DNS and the error rate.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "east-1" },
              { kind: "outage", node: "east-2" },
              { kind: "metric", metric: "errorRate", above: 0.5 },
            ],
          },
          feedback: `Within ten seconds the DNS sends new answers to west. Errors fall only slowly: two minutes later, about three in five requests still fail, because most devices still have the answer that says east. They ask again only when it runs out, spread over five minutes.`,
        },
      },
      {
        title: "A shorter time to live",
        body: `The TTL decides how long a switch takes to reach everyone. Records that may need to fail over are often given 30 to 60 seconds.`,
        task: {
          instruction:
            'Select the DNS and set "Time to live" to 30 s. Crash east-1 and east-2 again if they are not down, and wait about 40 seconds.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "dns", field: "ttlSeconds", atMost: 60 },
              { kind: "outage", node: "east-1" },
              { kind: "outage", node: "east-2" },
              { kind: "runFor", seconds: 45 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `The switch still takes up to ten seconds, and then 30 for the cached answers to run out: about 40 seconds from the crash to no errors, instead of over five minutes. Bring east back, and users return to it the same way after it passes a check.`,
          example: twoRegions(30),
        },
      },
      {
        title: "Why not a TTL of zero?",
        body: `Zero would move every user at the next request.`,
        question: {
          prompt: "Why do services not set the TTL to zero?",
          options: [
            {
              text: "Every request would need a lookup first, and many resolvers keep answers anyway.",
              correct: true,
              explanation:
                "A lookup can take tens of milliseconds. Some providers and devices also ignore very short TTLs. A short TTL is a trade between failing over quickly and looking up often.",
            },
            {
              text: "A TTL of zero is not allowed, since the answer would be too old when it arrives.",
              correct: false,
              explanation: "It is allowed; the cost is in lookups, and in resolvers that do not respect it.",
            },
            {
              text: "It would make the health checks slower, since they would have to ask DNS as well.",
              correct: false,
              explanation:
                "The checks run on their own schedule. The TTL only decides how long users keep an answer.",
            },
          ],
        },
      },
      {
        title: "Users on two continents",
        body: `Half of these users are in North America and half in Europe, and there is a region in each place. But the DNS fails over: it sends everyone to the first region, North America, while it passes its checks. A request from Europe crosses the Atlantic and back, about 90 ms, where the region next door would be about 20 ms away.`,
        design: twoContinents("failover"),
        task: {
          instruction:
            'Press play and look at the p99 latency. Then select the DNS and set "Routing" to Nearest region.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "dns", field: "routing", equals: "nearest" },
              { kind: "runFor", seconds: 5 },
              { kind: "metric", metric: "latencyP99Ms", below: 40 },
            ],
          },
          feedback: `The p99 falls from over 90 ms to under 30: each group of users now reaches the region in its own part of the world. This is [[latencyRouting|latency-based routing]]: the DNS knows where users and regions are, and answers each user with the closest region that passes its checks.`,
          example: twoContinents("nearest"),
        },
      },
      {
        title: "Nearest, and still a failover",
        body: `Routing to the nearest region does not give up failover. Among the regions that pass their checks, the DNS picks the closest.`,
        task: {
          instruction:
            "Crash eu-1 and eu-2: select each and press Crash it in the Inspect tab. Wait about 45 seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "eu-1" },
              { kind: "outage", node: "eu-2" },
              { kind: "runFor", seconds: 45 },
              { kind: "metric", metric: "errorRate", below: 0.01 },
              { kind: "metric", metric: "latencyP99Ms", above: 80 },
            ],
          },
          feedback: `After the switch and the 30-second TTL, the European users are served from North America again: slower, about 90 ms of travel, but working. North America now carries everyone, so each region needs room for the other's users too.`,
        },
      },
      {
        title: "Data in both places",
        body: `With nearest routing, both regions serve users all the time: an [[activeActive|active-active]] setup.`,
        question: {
          prompt: "What does serving every user from their nearest region ask of the data?",
          options: [
            {
              text: "Each region needs the data of its users: copied between regions, or kept in a home region.",
              correct: true,
              explanation:
                "Servers in Europe are no faster for Europeans if every query crosses the ocean to a database in North America. So the data is replicated both ways, with conflicts to resolve, or split so that each user's records live in the region they use.",
            },
            {
              text: "Nothing: only the servers have to be near the users, and the database can stay where it is.",
              correct: false,
              explanation:
                "The servers would then query a database on another continent, and every request would pay that trip, often several times.",
            },
            {
              text: "Every write has to wait for both of the regions, or else the routing does not work at all.",
              correct: false,
              explanation:
                "That is one choice, synchronous replication, and it adds the ocean trip to every write. Many systems replicate asynchronously and accept a short lag.",
            },
          ],
        },
      },
      {
        title: "Servers near, data far",
        body: `Here the regions share one database, in North America. The European servers are in Europe, like their load balancer, so each of their queries crosses the ocean and back, about 90 ms, while the server keeps the request open.`,
        design: farData("none"),
        task: {
          instruction: "Press play and look at the p99 latency.",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 5 },
              { kind: "metric", metric: "latencyP99Ms", above: 110 },
            ],
          },
          feedback: `The p99 is back above 110 ms, worse than sending Europeans to North America in the first place: they now save the trip to the servers but pay it on every query. Servers near the users help only if their data is near too.`,
        },
      },
      {
        title: "A cache in Europe",
        body: `A cache next to the European servers can answer reads it has seen before without crossing the ocean. Here is one, cache-eu, not connected yet.`,
        design: farData("unconnected"),
        task: {
          instruction:
            "Connect eu-1 and eu-2 to cache-eu: it is then in Europe, since only European servers use it. Press play and run for about 20 seconds.",
          done: {
            kind: "all",
            conditions: [
              { kind: "connection", from: "server", to: "cache", nodes: ["eu-1", "eu-2"] },
              { kind: "runFor", seconds: 15 },
              { kind: "nodeMetric", type: "cache", metric: "hitRate", above: 0.4 },
            ],
          },
          feedback: `About half of the European reads are now answered in Europe, and the average latency drops. The p99 does not: the misses and every write still cross the ocean to the database, and they are more than 1% of requests. A cache hides distance only for reads that repeat.`,
          example: farData("connected"),
        },
      },
      {
        title: "Writes from far away",
        body: `Writes cannot be answered by a cache: they have to reach the database that owns the data.`,
        question: {
          prompt: "How do services keep European users' writes from crossing the ocean?",
          options: [
            {
              text: "They keep each user's records in a home region, here a database in Europe.",
              correct: true,
              explanation:
                "Splitting data by user's region keeps most reads and writes local. What crosses is the rare request that touches another region's users, or a copy kept elsewhere for failover.",
            },
            {
              text: "They make the database faster, so that the time of the trip is won back.",
              correct: false,
              explanation:
                "The query already takes a millisecond or two. The 90 ms is the distance, which no database speed removes.",
            },
            {
              text: "They add more European servers, so that fewer writes wait for a free one.",
              correct: false,
              explanation:
                "More servers each make the same trip. They help when servers are busy, not when requests are slow from traveling.",
            },
          ],
        },
      },
      {
        title: "A copy in Europe",
        body: `Another answer: give Europe a copy of the whole database. db-na copies every change it saves to db-eu, and the European servers read from db-eu. Their writes still have to reach db-na, which owns the data, so db-eu passes them on across the ocean.`,
        design: regionalCopy("asynchronous"),
        task: {
          instruction: "Press play and run for about 10 seconds. Look at db-eu: how far behind is it?",
          done: {
            kind: "all",
            conditions: [
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "database", metric: "staleReadShare", above: 0.01 },
            ],
          },
          feedback: `European reads are answered in Europe now, but the p99 stays around 115 ms: the writes, one in ten European requests, still cross to North America. And each change reaches db-eu only after its trip over, so db-eu runs up to about 45 ms behind, and about 4% of its reads return data that has already changed. That [[replicationLag|replication lag]] is the distance between the regions, not a slow database.`,
        },
      },
      {
        title: "Copy synchronously",
        body: `If North America is lost, the changes still on their way to Europe are lost with it, although their users were told they were saved. Copying synchronously closes that gap: db-na answers a write only once db-eu has it too.`,
        task: {
          instruction: 'Select db-eu and set "Copying" to Synchronous. Run for about 10 seconds.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "replication", equals: "synchronous" },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", above: 180 },
            ],
          },
          feedback: `The p99 jumps to about 205 ms. Every write now waits for its change to cross the ocean and be confirmed, Americans' writes too, which never needed Europe before. In return no confirmed write exists only in North America: losing it loses nothing users were told was saved, an [[rpo|RPO]] of zero.`,
          example: regionalCopy("synchronous"),
        },
      },
      {
        title: "Which to copy how",
        body: `Synchronous copying across regions costs a round trip on every write; asynchronous copying can lose the last moments of writes in a disaster.`,
        question: {
          prompt:
            "A service stores payments and the likes on its posts. How should each be copied to the other region?",
          options: [
            {
              text: "Payments synchronously, since a lost one is costly; likes asynchronously.",
              correct: true,
              explanation:
                "The extra round trip is worth paying where a lost write is expensive and writes are few. Many systems split their data this way, or copy synchronously to a nearby second site and asynchronously to a far region.",
            },
            {
              text: "Both synchronously, since data that a user has saved should never be lost.",
              correct: false,
              explanation:
                "Every like would then wait for the ocean too. For data whose loss hardly matters, that slows every user to protect little.",
            },
            {
              text: "Both asynchronously, since the lag is only some tens of milliseconds.",
              correct: false,
              explanation:
                "The lag is small, but in a disaster those tens of milliseconds of payments are gone after their customers were told they succeeded.",
            },
          ],
        },
      },
      {
        title: "The American database fails",
        body: `So far North America lost its servers. Now its database goes: db-na is the one that saves every write, for both continents.`,
        design: regionalCopy("asynchronous"),
        task: {
          instruction: "Press play. Select db-na and, in the Inspect tab, press Take it down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "db-na" },
              { kind: "metric", metric: "errorRate", above: 0.3 },
            ],
          },
          feedback: `More than half the requests fail. Every American request needs db-na, so all of them fail, and so do the European writes it would have saved. European reads still work: db-eu answers them from its copy. The DNS cannot help, because the American servers are healthy; it is their data that is gone.`,
        },
      },
      {
        title: "Let the copy take over",
        body: `db-eu has almost all the data. It can become the database: save writes itself, and answer the queries that were meant for db-na. Making a copy the new main database is called [[failover|failing over]] to it.`,
        task: {
          instruction:
            'Bring db-na back. Select db-eu and set "Takes over after" to 10 s. Run for a few seconds, then take db-na down again and wait.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "database", field: "takeOverAfterSeconds", atLeast: 1 },
              { kind: "outage", node: "db-na" },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `For 10 seconds requests failed as before; then db-eu took over and nearly all of them succeed. Those seconds are the [[rto|RTO]]. The American servers still query db-na's address, but the queries now cross the ocean to Europe, so the p99 is about 118 ms instead of about 30. And db-eu's card counts a few writes lost, about five: changes that were on their way when db-na went down. Users were told those were saved. That is the [[rpo|RPO]] of asynchronous copying, the lag at the moment of the failure.`,
          example: regionalCopy("asynchronous", 10),
        },
      },
      {
        title: "Why wait before taking over",
        body: `db-eu waited 10 seconds before taking over. Real systems often wait longer, or ask a person to decide.`,
        question: {
          prompt: "Why not take over the moment db-na stops answering?",
          options: [
            {
              text: "db-na may only look down, and while it still takes writes, the two would disagree.",
              correct: true,
              explanation:
                "Two databases that both believe they are the main one is called [[splitBrain|split brain]], and their writes conflict. Waiting, and checking from more than one place, makes a false alarm less likely. The cost is a longer RTO, and with asynchronous copying every takeover also loses the writes still on their way.",
            },
            {
              text: "The copy needs that time to fetch the last changes, or they would be lost for good.",
              correct: false,
              explanation:
                "It already has everything except the last changes on their way, which never arrive. Waiting does not bring them back.",
            },
            {
              text: "Taking over makes reads in Europe slower, so it should be avoided for short outages.",
              correct: false,
              explanation:
                "European reads were answered by db-eu all along. It is the American queries that get slower, and only because db-na is gone.",
            },
          ],
        },
      },
      {
        title: "Two regions of different sizes",
        body: `Regions are not always the same size. Here east has two servers and west one, and the users have no location, so nearest routing has nothing to go on. With failover, everyone goes to east, which runs almost full while west waits. A third routing shares users out by weight ([[weightedRouting|weighted routing]]): each region's DNS weight says how much of the traffic it gets, compared with the others.`,
        design: unevenRegions("failover"),
        task: {
          instruction:
            "Select the DNS and set Routing to Weighted. Press play and run for about 10 seconds. Both regions have the default weight, 1.",
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "dns", field: "routing", equals: "weighted" },
              { kind: "runFor", seconds: 10 },
              { kind: "nodeMetric", type: "server", metric: "utilization", above: 0.9 },
            ],
          },
          feedback: `Equal weights send half the users to each region, about 1,600 requests a second each. East's two servers are half busy, but west-1 alone gets as much as both of them and runs about 96% busy, so its queue grows and the p99 rises to roughly 35 to 45 ms.`,
          example: unevenRegions("weighted"),
        },
      },
      {
        title: "Weights that match the sizes",
        body: `A region's weight should match what it can serve. East has twice west's servers.`,
        task: {
          instruction: 'Select lb-east and set its "DNS weight" to 2. Run for about 10 seconds.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "dns", field: "routing", equals: "weighted" },
              { kind: "setting", type: "load_balancer", field: "dnsWeight", atLeast: 2 },
              { kind: "runFor", seconds: 10 },
              { kind: "metric", metric: "latencyP99Ms", below: 15 },
            ],
          },
          feedback: `East now gets two thirds of the users and west one third, and every server is about 64% busy. The p99 falls to about 9 ms. The change did not reach everyone at once: each user kept their cached answer until it ran out, so the shares moved over the 30 seconds of the TTL. If a region fails its checks, its share goes to the others, as with failover.`,
          example: unevenRegions("weighted", 2),
        },
      },
      {
        title: "Moving users carefully",
        body: `Weights also move users on purpose. A team has built a new region and wants it to take half the users eventually.`,
        question: {
          prompt: "How should they start sending users to it?",
          options: [
            {
              text: "Give it a small weight first, such as 1 against 99, and raise it in steps.",
              correct: true,
              explanation:
                "Watch its errors and latency at every step. A problem in the new region then reaches about 1% of users, and setting its weight back to 0 undoes it within one TTL. Sending a small share to something new before everyone is a [[canaryRelease|canary release]].",
            },
            {
              text: "Give it half the weight at once, and let the health checks catch any problem.",
              correct: false,
              explanation:
                "Health checks only see whether servers answer. A region that answers slowly or with wrong results passes them, and half the users would see it.",
            },
            {
              text: "Give it a weight of 0 until it is ready, and then switch the old region to 0.",
              correct: false,
              explanation:
                "A weight of 0 keeps it as a standby, which is useful, but switching everyone at once moves every user onto a region no real traffic has tested.",
            },
          ],
        },
      },
    ],
  },
  {
    id: "lesson-89-load-tests-and-drills",
    title: "Load tests and failure drills",
    level: 7,
    summary:
      "Finding a system's limits before its users do: how far to push, how a test can mislead, which kinds of test find what, and breaking parts on purpose to check that the rest keeps working.",
    concepts: ["load-testing", "capacity", "failure-drills", "timeouts", "graceful-degradation"],
    unlockedComponents: [],
    startingDesign: loadTest(1_000, 100),
    steps: [
      {
        title: "Find the limit",
        body: `A shop expects a busy sale and wants to know how much traffic its product pages can take. A **[[loadTest|load test]]** answers that before the sale does: it sends made-up traffic, raises it step by step, and watches where answers slow down.

Here the testers ask for product pages at 1,000 requests a second.`,
        task: {
          instruction:
            "Press play. Drag the traffic slider up in steps, giving each a few seconds, until the p99 passes 40 ms.",
          done: { kind: "metric", metric: "latencyP99Ms", above: 40 },
          feedback: `Up to about 2,500 requests a second almost nothing changes: the p99 stays below 10 ms. At 3,000 it is about 15 ms, at 3,200 it swings between 20 and 30, and by 3,400 it is near 70 and the servers turn requests away. The useful answer is not that last number but the one before the curve bends: about 2,500 a second with room to spare. The servers are the first part to run out; the database has done nothing at all, which should look suspicious.`,
          example: loadTest(3_400, 100),
        },
      },
      {
        title: "Too kind a test",
        body: `The test asked for the same 100 products again and again. All of them fit in the cache, so the database was never asked. Real visitors look at far more: this shop sells 100,000 products.`,
        design: loadTest(2_500, 100),
        task: {
          instruction:
            'The testers now send 2,500 requests a second, which looked safe. Select them, set "Data items" to 100,000 and run for about 15 seconds.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "clients", field: "dataItems", atLeast: 100_000 },
              { kind: "runFor", seconds: 15 },
              { kind: "nodeMetric", type: "database", metric: "utilization", above: 0.95 },
            ],
          },
          feedback: `The same rate now overloads the database. The cache answers a little under half of the requests, the rest reach the database, and some 8% of requests fail. With realistic products the trouble starts near 2,000 a second, not past 3,000, and a different part sets the limit. A load test is only as good as its traffic: the spread of items, the mix of reads and writes, and the amount of stored data should all look like the real thing.`,
          example: loadTest(2_500, 100_000),
        },
      },
      {
        title: "Testers who wait",
        body: `Many load testing tools imitate a fixed number of users. Each sends a request, waits for the answer, and only then sends the next. Take 100 such users. While answers take 50 ms, each sends 20 requests a second, 2,000 in all.`,
        question: {
          prompt: "The system gets into trouble and answers now take 1 second. What does the test do?",
          options: [
            {
              text: "It drops to 100 requests a second, so it eases off just when the system struggles.",
              correct: true,
              explanation:
                "Each of the 100 users now sends one request a second. Real visitors do not wait for each other: new ones keep arriving at the same rate however slow the site is. To test for that, use a tool that sends at a set rate whatever the answers do, as the traffic in this simulator does. The results then look better than a real sale would.",
            },
            {
              text: "It keeps on sending 2,000 a second, and the requests that are not answered pile up.",
              correct: false,
              explanation:
                "That is what real visitors would do. These testers cannot: each has only one request open at a time, so there are never more than 100 open.",
            },
            {
              text: "It sends more than before, since users try again when a page takes too long.",
              correct: false,
              explanation:
                "Real users often do, which makes things worse. These testers only send the next request after an answer.",
            },
          ],
        },
      },
      {
        title: "Short, long and too much",
        body: `One test does not find everything. Common kinds are a test at the **expected peak**, a **sudden jump** in traffic, a **long run** at a normal rate for many hours, and a test **beyond the limit**, to see how the system fails and whether it recovers.`,
        question: {
          prompt:
            "A new version passes a 10-minute test at peak traffic. In production every server runs out of memory after about two days. Which test would have found it?",
          options: [
            {
              text: "A long run at a normal rate, watching the memory.",
              correct: true,
              explanation:
                "Something is kept that should be let go, a little with every request. Ten minutes are too short to notice; over many hours the line on the memory chart climbs and never comes down. Full disks, growing logs and connections that are never closed show up the same way.",
            },
            {
              text: "A run at twice the peak rate, for 10 minutes.",
              correct: false,
              explanation:
                "This shows what happens beyond the limit. The leak would grow twice as fast, but in 10 minutes that is still a tiny part of two days' worth.",
            },
            {
              text: "A sudden jump from no traffic at all to the peak.",
              correct: false,
              explanation:
                "This finds slow starts: empty caches, new servers that take minutes to arrive. A leak needs time, not a jump.",
            },
          ],
        },
      },
      {
        title: "Where to test",
        body: `A test needs a system to run against. A copy of the system is safe but rarely the same size as the real one, or holds as much data. The real system gives true answers, with real customers on it.`,
        question: {
          prompt:
            "The copy has 1 server and a database with 1% of the data. It handles 500 requests a second. The real system has 10 servers. What does this say about it?",
          options: [
            {
              text: "Little about the total, though it shows whether a new version is slower than the last.",
              correct: true,
              explanation:
                "The real limit needs a test at full size, such as on the real system at a quiet hour, raised slowly and stopped at the first trouble. Ten servers may share one database, and a query that is quick on 1% of the data can be slow on all of it. When testing the real system, mark the test traffic, so that it sends no emails, charges no cards and stays out of the sales reports.",
            },
            {
              text: "The real system can take about 5,000 requests a second, since it has ten times the servers.",
              correct: false,
              explanation:
                "Only if everything grew tenfold, and the shared parts, such as the database, did not. The first two steps showed that the part that runs out first can change with the traffic alone.",
            },
            {
              text: "Nothing at all: a test on a copy says nothing about the real system, whatever is compared.",
              correct: false,
              explanation:
                "Run for every new version, the same test on the same copy finds the change that made things slower, before customers do.",
            },
          ],
        },
      },
      {
        title: "Break it on purpose",
        body: `Load is one thing to test; failure is another. This product page shows reviews from a separate service. They are optional: when a call for them fails, the page is meant to appear without them. That is an expectation, and nobody has checked it. A **[[failureDrill|failure drill]]** does: it breaks a part on purpose and compares what happens with what was expected.

Expected: without reviews, every page still loads.`,
        design: optionalReviews(0),
        task: {
          instruction:
            "Press play and let it run for a few seconds. Then select reviews and, in the Inspect tab, press Take it down.",
          done: {
            kind: "all",
            conditions: [
              { kind: "outage", node: "reviews" },
              { kind: "metric", metric: "errorRate", above: 0.5 },
            ],
          },
          feedback: `Not one page loads. The service does not answer with an error; it does not answer at all, and the shop waits for it as long as it takes. Each waiting page holds one of the server's 100 places, so within a second all are taken and new visitors are turned away. The page could do without the reviews, but it never found out that it had to. Better to learn that in a drill than during a sale.`,
        },
      },
      {
        title: "Fix it, and drill again",
        body: `The shop needs a [[timeout]]: after a set wait, the call counts as failed and the page appears without reviews. Normally reviews take about 50 ms, and nearly always less than 150 ms.

How long to wait is worth working out. With 400 pages a second, a wait of 0.3 seconds means 400 × 0.3 = 120 pages open at once ([[littlesLaw|Little's law]]).`,
        task: {
          instruction:
            'Select reviews and set "Callers give up after" so that pages keep loading. Then run the same drill: let it run for a few seconds, take reviews down, and see whether errors stay near zero.',
          done: {
            kind: "all",
            conditions: [
              { kind: "setting", type: "external_service", field: "timeoutMs", atLeast: 100 },
              { kind: "outage", node: "reviews" },
              { kind: "metric", metric: "errorRate", below: 0.01 },
            ],
          },
          feedback: `With 200 ms, about 80 pages are open at once, which fits in the server's 100 places, and every page loads, a little slower and without reviews. With 300 ms the drill would still have failed: 120 do not fit, and about a sixth of the visitors are turned away. A timeout looked like the fix in both cases; only the drill tells them apart. A [[circuitBreaker|circuit breaker]] would go further and stop asking, so pages would not wait at all.`,
          example: optionalReviews(200),
        },
      },
      {
        title: "Drills on a real system",
        body: `Some teams run such drills on the live system, since only that shows whether the alarms ring, whether the instructions are right and whether the people know what to do. The practice is also called **chaos engineering**, though a good drill is anything but chaotic.`,
        question: {
          prompt: "A team wants to run its first drill on the live system. Which plan is best?",
          options: [
            {
              text: "Write down what should happen, tell those on duty, and break one server for a few users in working hours.",
              correct: true,
              explanation:
                "Agree beforehand when to stop, and how. A written expectation turns the drill into a test with a result. A small share of users and a quick way back limit the harm if the expectation is wrong. Once small drills pass, larger ones follow, such as a whole zone, and they are repeated, because the system keeps changing.",
            },
            {
              text: "Switch off a random database at night without telling anyone, since real failures give no warning either.",
              correct: false,
              explanation:
                "Surprise drills suit teams that have passed many planned ones. As a first drill it risks a long outage with few people awake to end it, and with nothing written down there is no expectation to check.",
            },
            {
              text: "Wait until the system has had no failures for a year, and drill then.",
              correct: false,
              explanation:
                "A year without failures leaves the backups, alarms and instructions untested for a year. That is the time when a drill is needed most, not a sign that it is safe to skip.",
            },
          ],
        },
      },
    ],
  },
].map((lesson) => LessonSchema.parse(lesson));
