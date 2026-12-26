import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const HOW_SERVICES_TALK = LessonSchema.parse({
  id: "lesson-78-how-services-talk",
  title: "How clients and services talk",
  level: 8,
  summary:
    "What a new connection costs, when to use REST, gRPC or GraphQL, how a server can send news to a page, and why connections that stay open need care when you scale.",
  concepts: ["http", "grpc", "websockets", "polling", "load-balancing", "authentication"],
  unlockedComponents: [],
  startingDesign: drawing(`
      app phone 0,1.2 Phone
      service s1 1.73,0 Server
      service s2 1.73,0.8 Server
      service s3 1.73,1.6 Server
      service s4 1.73,2.4 Server
      phone > s1 : 1 connect (TCP): there and back
      phone > s2 : 2 encrypt (TLS): there and back
      phone > s3 : 3 the request: there and back
      note 2.41,-0.2 One and the same server, 100 ms away there and back.
      phone > s4 : 4 a second request
    `),
  steps: [
    {
      title: "Before the first byte",
      body: `Most requests travel over HTTP on top of TCP. TCP first agrees on a connection, which takes one round trip. [[tls|TLS]], which encrypts it, takes another in its current version. Only then does the request itself go out, for a third.`,
      question: {
        prompt:
          "A phone is 100 ms away from the server, there and back. The server answers in 5 ms. How long do a first and a second request on the same connection take?",
        options: [
          {
            text: "About 305 ms, then 105 ms.",
            correct: true,
            explanation:
              "The first pays three round trips, the second only its own. This is why apps and servers keep connections open and reuse them, and why a CDN helps even with answers it cannot keep: the setup happens with an edge nearby.",
          },
          {
            text: "About 105 ms for each of them.",
            correct: false,
            explanation:
              "That leaves out setting up the connection and the encryption, which cost two more round trips the first time.",
          },
          {
            text: "About 305 ms for each of them.",
            correct: false,
            explanation:
              "Only if the connection is closed after each request, which is what keeping it open avoids.",
          },
        ],
      },
    },
    {
      title: "Three styles of API",
      body: `**REST** has an address for each thing, such as /orders/42, and uses HTTP as it is: any client can call it and any cache can keep the answers. **[[grpc|gRPC]]** calls functions of another service with a shared definition of each message, in a compact binary form. With **[[graphql|GraphQL]]** the client writes which fields it wants, from several kinds of data, in one request.`,
      design: drawing(`
          app c1 0,0 Client
          service r 1.8,0 REST
          c1 > r : GET /orders/42
          service c2 0,1.2 Service
          service g 1.8,1.2 gRPC
          c2 > g : getOrder(42), in binary
          app c3 0,2.4 Client
          service q 1.8,2.4 GraphQL
          c3 > q : order 42: status, customer name
        `),
      question: {
        prompt:
          "Your own services call each other thousands of times a second, and a public API is used by hundreds of companies. What is the usual choice?",
        options: [
          {
            text: "gRPC between your own services, REST for the public.",
            correct: true,
            explanation:
              "Inside, both ends can share the definitions and gain from small, fast messages. Outside, what counts is that anyone can call it with any tool and read the answers. GraphQL earns its place when many different screens each need another mix of data.",
          },
          {
            text: "GraphQL for both, since it can answer any question in one request.",
            correct: false,
            explanation:
              "Between two services that know what they need, choosing fields adds work and no value. For the public, one request can ask for a huge amount, which makes limits harder.",
          },
          {
            text: "gRPC for both, since it is the fastest and has strict definitions.",
            correct: false,
            explanation:
              "Browsers cannot call it directly, and every outside company would need your definitions and tools.",
          },
        ],
      },
    },
    {
      title: "When the server has news",
      body: `HTTP waits for the client to ask. For news, the client can ask again and again (polling), ask once and let the server hold the request until there is something ([[longPolling|long polling]]), keep one answer open that the server adds to ([[serverSentEvents|server-sent events]]), or open a [[webSocket|WebSocket]], where both sides send at any time.`,
      design: drawing(`
          app a 0,0 Polling
          service s1 1.5,0 Server
          a > s1 : news? no. news? no. news?
          app b 0,1 Long polling
          service s2 1.5,1 Server
          b > s2 : news? ... wait ... yes
          app c 0,2 Server-sent events
          service s3 1.5,2 Server
          c > s3 : listening to one answer
          app d 0,3 WebSocket
          service s4 1.5,3 Server
          d > s4 : both send at any time
        `),
      question: {
        prompt: "A page shows live football scores to readers, who send nothing back. Which fits best?",
        options: [
          {
            text: "Server-sent events.",
            correct: true,
            explanation:
              "News flows one way, over ordinary HTTP, and the browser reconnects by itself. A WebSocket would work too, but its second direction goes unused, and you would write the reconnecting yourself.",
          },
          {
            text: "A WebSocket.",
            correct: false,
            explanation:
              "It is the right choice when both sides talk often, as in a chat, a game or a shared document. Here one side only listens.",
          },
          {
            text: "Polling every 100 ms.",
            correct: false,
            explanation:
              "Nearly every answer would say that nothing changed, at ten requests a second for each reader.",
          },
        ],
      },
    },
    {
      title: "What asking costs",
      body: `Polling is still the simplest: no open connections and nothing to reconnect. Whether it is good enough is a matter of arithmetic.`,
      design: drawing(`
          user u 0,0 100,000 open pages
          service s 1.4,0 Server
          data news 2.4,0 News: once a minute
          u > s : anything new? every 5 s
          s > news
        `),
      question: {
        prompt:
          "100,000 people keep a page open that asks for news every 5 seconds. News comes about once a minute. How much traffic is that, and how much of it is useful?",
        options: [
          {
            text: "20,000 requests a second, and about 1 in 12 brings news.",
            correct: true,
            explanation:
              "100,000 / 5 = 20,000. In a minute each page asks 12 times for one piece of news. Asking every 30 seconds cuts it to 3,300 a second, if news may be half a minute late. If not, open connections cost memory instead of requests.",
          },
          {
            text: "100,000 requests a second, all of them useful.",
            correct: false,
            explanation: "Each page asks once every 5 seconds, not every second, and most answers are empty.",
          },
          {
            text: "About 1,700 requests a second, one per page and minute.",
            correct: false,
            explanation: "That is how often there is news. The pages ask 12 times as often.",
          },
        ],
      },
    },
    {
      title: "Connections that stay",
      body: `A load balancer can work at two levels. At [[layer4Balancing|layer 4]] it shares out connections and does not look inside. At layer 7 it reads each request, so it can choose a server for every one of them, by address or by how busy the servers are.`,
      design: drawing(`
          service a 0,1.5 Orders service
          gateway lb 1.2,1.5 Layer 4 balancer
          service o1 2.4,0 Old server 1: full
          service o2 2.4,0.8 Old server 2: full
          service n1 2.4,1.8 New server 3
          service n2 2.4,2.6 New server 4
          service n3 2.4,3.4 New server 5
          a > lb : 2 connections, for days
          lb > o1
          lb > o2
        `),
      question: {
        prompt:
          "Two services talk gRPC over a few connections that stay open for days, through a layer 4 load balancer. You add three servers because the old ones are full. What happens?",
        options: [
          {
            text: "Nearly nothing: the open connections stay where they are, on the old servers.",
            correct: true,
            explanation:
              "A connection is assigned once. Balance the requests instead of the connections, with a layer 7 load balancer or in the client, or close connections now and then so that they are shared out again. Servers with many WebSockets have the same problem after a scale-up.",
          },
          {
            text: "The load spreads evenly over all of the servers within a few seconds.",
            correct: false,
            explanation:
              "It would if every request were assigned anew. At layer 4 only new connections are, and here there are none.",
          },
          {
            text: "The connections break, and the clients open new ones to all of the servers.",
            correct: false,
            explanation: "Adding servers does not touch existing connections, which is exactly the problem.",
          },
        ],
      },
    },
    {
      title: "Who is asking?",
      body: `Each request must prove who sent it. With a **session**, the client holds a random id and the server looks it up in a shared store. With a **[[signedToken|signed token]]**, such as a JWT, the user's id and an expiry time are in the token itself, and any server can check the signature without asking anyone.`,
      design: drawing(`
          app p1 0,0 Phone: session 8f2c
          service s1 1.2,0 Any server
          data store 2.4,0 Session store
          p1 > s1 : a random id
          s1 > store : whose is it?
          app p2 0,1.4 Phone: signed token
          service s2 1.2,1.4 Any server
          p2 > s2 : Ana, until 14:00
          note 1.9,1.3 Checks the signature by itself and asks nobody.
        `),
      question: {
        prompt: "A stolen phone must be logged out at once. Which is easier, and why?",
        options: [
          {
            text: "The session: delete it from the store, and the next request fails.",
            correct: true,
            explanation:
              "A signed token stays valid until it expires, wherever it is. That is why such tokens are given minutes to live, together with a longer-lived one that is looked up each time it is used to get the next: most requests need no lookup, and a logout takes effect within minutes.",
          },
          {
            text: "The signed token: set its expiry time to now, and it is over.",
            correct: false,
            explanation:
              "The token is on the phone, and changing it would break its signature. The server has no copy to edit.",
          },
          {
            text: "Neither: both of them stay valid until the time when they expire.",
            correct: false,
            explanation: "A session can: it lives in a store the servers read on every request.",
          },
        ],
      },
    },
    {
      title: "From a name to an address",
      body: `Before any of this, the browser has only a name, such as shop.example. The [[dns|DNS]] turns it into an address. The browser asks a resolver, usually run by the internet provider, which asks the servers responsible for the name and keeps the answer for as long as it may.`,
      design: drawing(`
  user b 0,0.7 Browser
  service r 1.1,0 Resolver
  service s 1.1,1.4 Load balancer
  service n 2.4,0 Servers for .example
  b > r : shop.example?
  r > n : who knows it?
  b > s : then: the request
`),
      question: {
        prompt:
          '"What happens when you open a web page?" is a well-known interview question. Which order is right?',
        options: [
          {
            text: "Look up the name, connect, agree on encryption, and send the request.",
            correct: true,
            explanation:
              "At every step, say what is kept so that it can be skipped the next time: the address, the connection, the files. The last step is often the longest, since a page refers to dozens of scripts and pictures.",
          },
          {
            text: "Agree on encryption, look up the name, connect, and send the request.",
            correct: false,
            explanation:
              "Encryption is agreed on with the server, so its address has to be known and a connection open.",
          },
          {
            text: "Send the request to the DNS, which looks up the server and passes it on.",
            correct: false,
            explanation:
              "The DNS only answers where the server is. The request itself never goes through it.",
          },
        ],
      },
    },
  ],
});
