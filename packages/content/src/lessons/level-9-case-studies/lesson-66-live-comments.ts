import { LessonSchema } from "@sdi/schema";
import { clients, edge } from "../../problems/parts";
import { design } from "../designs";
import { drawing } from "../drawing";

/** Viewers posting and loading comments through a server group whose servers take a minute to start. */
const commentServers = (requestsPerSecond: number, minServers: number) =>
  design(
    [
      { ...clients(requestsPerSecond), id: "viewers", writeShare: 0 },
      {
        id: "comments",
        type: "server_group",
        cores: 4,
        queueCapacity: 100,
        serviceTime: { kind: "lognormal", medianMs: 10, p99Ms: 40 },
        minServers,
        maxServers: 15,
        targetUtilization: 0.6,
        bootSeconds: 60,
      },
    ],
    [edge("viewers", "comments")],
  );

export const LIVE_COMMENTS = LessonSchema.parse({
  id: "lesson-66-live-comments",
  title: "Case study: live comments",
  level: 9,
  summary:
    "Showing a stream's comments to a million viewers within a second: open connections, fan-out through connection servers, batching and sampling, catching up after a gap, and what gives way in a rush.",
  concepts: ["live-comments", "fan-out", "server-push", "batching", "graceful-degradation"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user w 0,0 A few people writing
      service s 1.23,0 Live comments
      user v 2.49,0 A million watching
      w > s : 500 a second
      s > v : within 2 seconds
    `),
  steps: [
    {
      title: "A room with a million people",
      body: `"Design live comments": while a stream plays, anyone watching can write a comment, and everyone else sees it within a second or two. A big stream has a million viewers and 500 new comments a second. Comments are few; showing them to everybody is the hard part.`,
      question: {
        prompt: "How should new comments reach the viewers' screens?",
        options: [
          {
            text: "The server pushes them over a connection that each viewer keeps open.",
            correct: true,
            explanation:
              "Viewers almost only receive, so server-sent events, a one-way stream over HTTP, are enough; a WebSocket works too. Writing a comment is an ordinary request to the API.",
          },
          {
            text: "Each viewer's app asks the server for new comments once every second.",
            correct: false,
            explanation:
              "That is a million requests a second, most of which would return the same comments. It is a fine fallback for small streams or when a connection cannot stay open.",
          },
          {
            text: "The page is loaded again whenever there is something new to show.",
            correct: false,
            explanation: "The app has no way of knowing when that is, and it would interrupt the video.",
          },
        ],
      },
    },
    {
      title: "From one comment to a million screens",
      body: `A new comment goes to the API, which saves it and publishes it on the stream's channel. Connection servers, each holding many viewers' open connections, subscribe to the channels of the streams their viewers watch, and push each comment on ([[fanout|fan-out]] in two steps).

The diagram counts what that takes. Try both options, one at a time and together.`,
      widget: "liveComments",
      question: {
        prompt: "A million viewers, 500 comments a second. What does each option save?",
        options: [
          {
            text: "Pushing once a second cuts only the messages; showing fewer comments also cuts the data.",
            correct: true,
            explanation:
              "Batching cuts the pushes from 500 million a second to 1 million, but the same 800 Gbit/s still has to go out, which takes 40 servers. Showing ten comments a second cuts the data to 16 Gbit/s. With both, the servers have little to do but hold the connections.",
          },
          {
            text: "Both save the same thing, so either of them is enough, and the second adds nothing.",
            correct: false,
            explanation:
              "Try them one at a time: batching leaves the data sent unchanged, while showing fewer comments cuts it fifty times.",
          },
          {
            text: "Neither saves much, since the number of servers depends only on the number of viewers.",
            correct: false,
            explanation:
              "With both off, the pushes take 500 servers. With both on, ten are enough for the same viewers.",
          },
        ],
      },
    },
    {
      title: "Which server knows which stream?",
      body: `A hundred thousand streams are live, most of them tiny, and there are dozens of connection servers. If every server received every stream's comments, each would spend its time throwing most of them away.`,
      design: drawing(`
          service c 0,1 A comment, stream 7
          service s1 1.4,0 Connection server 1
          service s2 1.4,1 Connection server 2
          service s3 1.4,2 Connection server 3
          c > s1 : ?
          c > s2 : ?
          c > s3 : ?
          note 2.2,-0.2 Viewers of streams 3 and 12.
          note 2.2,0.8 Viewers of streams 7 and 12.
          note 2.2,1.8 Viewers of stream 5.
        `),
      question: {
        prompt: "How should a comment find the right connection servers?",
        options: [
          {
            text: "Each server subscribes only to the streams that its own viewers are watching.",
            correct: true,
            explanation:
              "The load balancer also tends to send the viewers of one stream to the same servers. A small stream's viewers then share one or two servers, and its comments go nowhere else. A huge stream still spreads over many servers, which is what it needs.",
          },
          {
            text: "Every server gets every comment, and drops those that none of its viewers need.",
            correct: false,
            explanation:
              "That is simple and fine with a few servers, but each server added then receives everything too, so the waste grows with the system.",
          },
          {
            text: "Each stream is put on exactly one server, which then has all of its viewers.",
            correct: false,
            explanation: "That works for small streams, but a million viewers do not fit on one server.",
          },
        ],
      },
    },
    {
      title: "Joining late, and coming back",
      body: `Someone opens the stream halfway through, or loses their connection in a tunnel for ten seconds. Comments pushed in the meantime never reached them.`,
      design: drawing(`
          service s 0,0 Connection server
          app p 1.6,0 Phone, in a tunnel
          data d 1.6,1.4 Saved comments
          s > p : comments 101 to 105
          s > d : every comment
          note 2.4,-0.2 Has seen comments up to 100, and is back after ten seconds.
        `),
      question: {
        prompt: "How do they get what they missed?",
        options: [
          {
            text: "The app opens the push first, then fetches the latest comments and drops repeats.",
            correct: true,
            explanation:
              "Opening the push first leaves no moment in between where a comment is in neither. The messages pushed to a viewer are also numbered, so the app notices when one is missing and fetches it. The numbers count what was sent to that viewer, not every comment written, so comments left out on purpose do not look like gaps.",
          },
          {
            text: "The connection server keeps what each viewer missed, and sends it when they return.",
            correct: false,
            explanation: "Most never return, and the server would have to hold a list for each of them.",
          },
          {
            text: "They do not get it: with live comments, only those that arrive from now on matter.",
            correct: false,
            explanation:
              "An empty list for someone who just joined looks broken, and the recent comments are one cheap read, the same for everyone and easy to cache.",
          },
        ],
      },
    },
    {
      title: "When something happens on stage",
      body: `A goal is scored, and for ten seconds 20,000 people a second press send, while the video itself must keep playing.`,
      design: drawing(`
          user u 0,0.7 Goal!
          service c 1.32,0.7 Comment service
          data d 2.49,0 Saved comments
          user v 2.49,1.4 A million screens
          u > c : 20,000 a second
          c > d
          c > v : 20,000 lines a second?
        `),
      question: {
        prompt: "What should give way first?",
        options: [
          {
            text: "The comments: save them all, but show each viewer only a sample of them.",
            correct: true,
            explanation:
              "Nobody can read 20,000 comments a second, so a sample looks the same to a viewer. This is [[gracefulDegradation|graceful degradation]]: the extra gets simpler so the main thing keeps working. The writer's own app should always show their comment. A limit on how often one person can post helps too.",
          },
          {
            text: "Nothing: every comment has to reach every viewer, whatever that costs.",
            correct: false,
            explanation:
              "At a million viewers that is 20 billion comments a second to deliver, for something no one could read.",
          },
          {
            text: "New viewers: refuse them for a while, so that the others are not disturbed.",
            correct: false,
            explanation:
              "They came for the stream. Turning them away protects the least important part of the page.",
          },
        ],
      },
    },
    {
      title: "Kickoff",
      body: `A match starts and viewers pour in: comments and page loads jump from 600 to 2,400 requests a second. The comment servers run in a server group that adds servers when they are busy, but a new server takes a minute to start.`,
      design: commentServers(600, 2),
      task: {
        instruction:
          "Press play, then drag the traffic slider to 2,400 requests a second, as at kickoff. Watch the group.",
        done: {
          kind: "all",
          conditions: [
            { kind: "nodeMetric", type: "server_group", metric: "serversStarting", above: 0 },
            { kind: "metric", metric: "errorRate", above: 0.3 },
          ],
        },
        feedback: `For over a minute, most requests fail: two servers finish about 680 a second, and the servers the group starts need a minute before they help. It takes more than two minutes to catch up, which is most of the excitement of a kickoff.`,
        example: commentServers(2400, 2),
      },
    },
    {
      title: "Start before kickoff",
      body: `Kickoff is in the schedule. The group can be told to run more servers before it, by raising its fewest servers: scheduled scaling. This is the quiet time before the match again.`,
      design: commentServers(600, 2),
      task: {
        instruction:
          'Select comments and set "Fewest servers" to 10, as a schedule would just before kickoff. Press play, and once the servers have started, drag the traffic slider to 2,400.',
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "server_group", field: "minServers", atLeast: 9 },
            { kind: "metric", metric: "throughput", above: 2000 },
            { kind: "metric", metric: "errorRate", below: 0.01 },
          ],
        },
        feedback: `Ten servers are running when the rush arrives, so nothing fails, and the group adds a couple more on top. After the match, the schedule lowers the fewest again and the group stops what it no longer needs. Autoscaling handles the surprises; a schedule handles what is known.`,
        example: commentServers(2400, 10),
      },
    },
  ],
});
