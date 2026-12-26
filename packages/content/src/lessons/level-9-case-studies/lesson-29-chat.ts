import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const CHAT = LessonSchema.parse({
  id: "lesson-29-chat",
  title: "Case study: a chat system",
  level: 9,
  summary: "Delivering messages instantly, across servers, in order, and to people who are offline.",
  concepts: ["case-study", "websockets", "ordering", "sharding", "interviews"],
  unlockedComponents: [],
  startingDesign: drawing(`
      app a 0,0 Alice's app
      service s 1.2,0 Messaging service
      app b 2.4,0 Bob's app
      a > s : "Lunch?"
      note 2,0.8 Bob's app is open. It has asked for nothing, so how does it find out?
      note 0,0.8 23,000 messages a second on average.
    `),
  steps: [
    {
      title: "Instant delivery",
      body: `"Design a chat app" with one-to-one and group chats, message history, and messages that appear instantly. Suppose 50 million daily users send 40 messages each: 2 billion a day, about 23,000 a second on average.

The first question is how a message reaches the recipient's app the moment it is sent.`,
      question: {
        prompt: "How should the recipient's app learn about new messages?",
        options: [
          {
            text: "Keep a connection open to a chat server, which sends messages as they arrive.",
            correct: true,
            explanation:
              "With a [[webSocket|WebSocket]], the server pushes each message the moment it has it. Millions of mostly idle open connections are the cost, which chat servers are built to hold.",
          },
          {
            text: "Ask the server for new messages every second, which is fast enough for people.",
            correct: false,
            explanation:
              'With 50 million users that is tens of millions of requests a second, nearly all answered "nothing new", and messages still arrive up to a second late.',
          },
          {
            text: "Let phones send their messages to each other directly, without any server.",
            correct: false,
            explanation:
              "Phones go offline, change networks and sit behind firewalls; a server in the middle is what makes delivery and history reliable.",
          },
        ],
      },
    },
    {
      title: "Across servers",
      body: `One chat server holds perhaps tens of thousands of connections, so millions of users are spread over many servers. The sender and the recipient are usually connected to different ones.`,
      design: drawing(`
          app a 0,0 Alice's app
          service s1 1.2,0 Connection server 1
          app b 0,1.6 Bob's app
          service s7 1.2,1.6 Connection server 7
          a > s1 : open connection
          b > s7 : open connection
          note 2,0.5 Server 1 has the message, and hundreds of servers could be the one that Bob is on.
        `),
      question: {
        prompt:
          "Alice's app is connected to chat server 1 and Bob's to server 7. How does Alice's message reach Bob?",
        options: [
          {
            text: "A shared registry says which server holds Bob's connection; server 1 passes it on there.",
            correct: true,
            explanation:
              "The registry, often kept in a fast in-memory store, maps users to servers, and servers forward messages to each other, directly or through a publish-subscribe system.",
          },
          {
            text: "Server 1 sends the message to every chat server, and the one that has Bob delivers it.",
            correct: false,
            explanation:
              "It works for a handful of servers, but with hundreds, every message would be sent hundreds of times.",
          },
          {
            text: "Bob's app is told to reconnect to server 1, and receives the message over there.",
            correct: false,
            explanation:
              "Apps would be constantly reconnecting to whichever server each sender happened to use.",
          },
        ],
      },
    },
    {
      title: "In order",
      body: `In a group chat, everyone should see messages in the same order, even when several people send at once.`,
      design: drawing(`
          app a 0,0 Ana: Pizza or sushi?
          app b 0,1 Ben: Pizza!
          app c 0,2 Cleo: Not again
          service s1 1.2,0 Server 1
          service s2 1.2,1 Server 2
          service s3 1.2,2 Server 3
          a > s1 : 12:00:00.120
          b > s2 : 12:00:00.115
          c > s3 : 12:00:00.121
          note 2,0.8 Each server has its own clock, and clocks differ by a few milliseconds.
        `),
      question: {
        prompt: "How should the order of a group's messages be decided?",
        options: [
          {
            text: "Give each message the next number in its conversation, all at one place.",
            correct: true,
            explanation:
              "One place per conversation, such as the shard or server responsible for it, gives a single agreed order. Different conversations can still be handled in parallel.",
          },
          {
            text: "Sort by the time on each sender's phone, which the app sends along.",
            correct: false,
            explanation:
              "Phone clocks differ by seconds or more, so replies could appear before the messages they answer.",
          },
          {
            text: "Sort by the time at which each message reached its chat server.",
            correct: false,
            explanation:
              "Different servers have slightly different clocks, so two servers can disagree about which of two messages came first.",
          },
        ],
      },
    },
    {
      title: "When the recipient is offline",
      body: `Many recipients are not connected when a message is sent.`,
      design: drawing(`
          app a 0,0 Alice's app
          service s 1.2,0 Messaging service
          app b 2.4,0 Bob's phone: off
          a > s : "See you at 8"
          note 1.2,0.8 There is no connection to Bob. What now?
        `),
      question: {
        prompt: "What happens to a message for someone who is offline?",
        options: [
          {
            text: "It is stored first, and the app fetches what it has missed when it reconnects.",
            correct: true,
            explanation:
              "Storing every message before delivering it means nothing is lost if a server or connection fails, and reconnecting apps catch up from where they stopped. A push notification tells the person that something has arrived.",
          },
          {
            text: "It is dropped, since nobody was connected to receive it, and the sender is told.",
            correct: false,
            explanation:
              "Chat apps promise delivery; losing messages to someone briefly offline would break that.",
          },
          {
            text: "The sender's app keeps it, and tries again until the recipient comes online.",
            correct: false,
            explanation:
              "The sender may go offline too; the server is what holds the message until it can be delivered.",
          },
        ],
      },
    },
    {
      title: "Storing billions of messages",
      body: `At 2 billion messages a day, history outgrows one database quickly.`,
      design: drawing(`
          service s 0,1 Messaging service
          data d1 1.4,0 Shard 1
          data d2 1.4,1 Shard 2
          data d3 1.4,2 Shard 3
          s > d1 : 2 billion a day
          s > d2 : split by what?
          s > d3
          note 2.2,0.7 Almost every read is: the latest messages of one conversation.
        `),
      question: {
        prompt: "What is a good shard key for messages?",
        options: [
          {
            text: "The conversation id.",
            correct: true,
            explanation:
              "Opening a chat reads one conversation's recent messages, which then sit on one shard, and there are so many conversations that load spreads evenly, as the shard key lesson showed.",
          },
          {
            text: "The date the message was sent.",
            correct: false,
            explanation:
              "All of today's writes would land on one shard, and reading a conversation would touch a shard per day.",
          },
          {
            text: "The sender's country.",
            correct: false,
            explanation:
              "A few countries would carry most traffic, and a conversation between countries would be split across shards.",
          },
        ],
      },
    },
    {
      title: "Who is online",
      body: `The app shows a green dot next to friends who are online. On a train, a phone loses its connection for a few seconds, again and again.`,
      design: drawing(`
  app p 0,0.7 Phone on a train
  service s 1.2,0.7 Presence service
  user f 2.4,0.7 200 friends
  p > s : every 5 seconds
  s > f : on, off, on, off?
`),
      question: {
        prompt: "How should the service decide that someone is offline?",
        options: [
          {
            text: "When no sign of life has come for 30 seconds or so, though one is due every 5.",
            correct: true,
            explanation:
              "The app sends a small **heartbeat** every few seconds, and one or two may get lost. The dot stays green through a tunnel, and turns gray half a minute late when someone really leaves, which nobody minds. Friends are told only when it changes, and in large groups only when someone opens the list of members.",
          },
          {
            text: "As soon as its connection closes, since a server learns of that immediately.",
            correct: false,
            explanation:
              "Each short gap would then go out to 200 friends twice. And when a phone just disappears, the server may not notice for minutes.",
          },
          {
            text: "When the app says so, by sending a last message just before it is closed.",
            correct: false,
            explanation: "A phone with an empty battery sends nothing, and would stay online forever.",
          },
        ],
      },
    },
    {
      title: "One person, several devices",
      body: `Bob reads on a phone and on a laptop. The laptop was closed for two days. Messages in each conversation have rising numbers.`,
      design: drawing(`
  app p 0,0 Phone: has up to 940
  app l 0,1.2 Laptop: has up to 610
  data m 1.4,0.6 Messages up to 940
  p > m : nothing new
  l > m : after 610?
`),
      question: {
        prompt: "How does the laptop catch up?",
        options: [
          {
            text: "It remembers the last number it has, and asks for everything after that.",
            correct: true,
            explanation:
              "Each device keeps a position of its own, so any number of them can catch up independently, as readers of a log do. What the person has read is kept once for all devices, so that a message read on the phone does not show up as new on the laptop.",
          },
          {
            text: "The server keeps a list for each device of the messages it has not had yet.",
            correct: false,
            explanation:
              "That works, but a tablet in a drawer makes its list grow forever. One number for each device says the same.",
          },
          {
            text: "It fetches the whole conversation, and leaves out what it already shows.",
            correct: false,
            explanation: "That is 940 messages to get 330, and it gets worse with every year.",
          },
        ],
      },
    },
  ],
});
