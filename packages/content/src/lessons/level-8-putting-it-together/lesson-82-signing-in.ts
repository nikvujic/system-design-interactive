import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const SIGNING_IN = LessonSchema.parse({
  id: "lesson-82-signing-in",
  title: "Signing in and permissions",
  level: 8,
  summary:
    "How to store passwords, where to keep sessions, how signing in through another company works, and where to check what a user may do.",
  concepts: ["authentication", "authorization", "sessions", "passwords", "oauth", "encryption"],
  unlockedComponents: [],
  startingDesign: drawing(`
      user ana 0,0.7 Ana, signed in
      service shop 1.2,0.7 Shop
      data o1 2.4,0 Order 42: Ana's
      data o2 2.4,1.4 Order 43: Ben's
      ana > shop : /orders/43
      shop > o1
      shop > o2
      note 1.2,1.6 Who is this? Ana. That question is answered.
    `),
  steps: [
    {
      title: "Two different questions",
      body: `Every request raises two questions. **Authentication** asks who is calling. **[[authorization|Authorization]]** asks whether that person may do this. A design that answers only the first one leaks data to its own users.`,
      question: {
        prompt:
          "Ana is signed in and opens /orders/42, her own order. She changes the address to /orders/43 and sees the order of a stranger. What is missing?",
        options: [
          {
            text: "A check that order 43 belongs to the user who asks for it.",
            correct: true,
            explanation:
              "The app knows who Ana is, and never asks whether the order is hers. This is one of the most common security holes in web services. Every read and write of an item needs the check, such as adding the user's id to the query.",
          },
          {
            text: "A stronger way of signing in, such as a second factor.",
            correct: false,
            explanation:
              "Ana signed in properly, and a second factor would confirm the same person. The app has to limit what that person can reach.",
          },
          {
            text: "Order numbers that are long, random and cannot be guessed.",
            correct: false,
            explanation:
              "Random ids make guessing harder, which is a useful extra. But ids end up in links, emails and logs, and whoever has one would still get in.",
          },
        ],
      },
    },
    {
      title: "Storing passwords",
      body: `A database can leak, so it never holds the passwords themselves. It holds a [[passwordHash|hash]] of each: easy to compute from the password, practically impossible to turn back. Each user gets a random **salt** that is mixed in, so that two people with the same password have different hashes.

The hash is slow on purpose. For someone who signs in, a quarter of a second is nothing. For someone who tries billions of guesses on a stolen copy, it is what stops them.`,
      design: drawing(`
          user ana 0,0 Ana: "sunflower"
          user ben 0,1.2 Ben: "sunflower"
          service h 1.2,0.6 Slow hash
          data ra 2.4,0 Ana: salt k3, 91f0...
          data rb 2.4,1.2 Ben: salt x8, 5ad2...
          ana > h : + salt k3
          ben > h : + salt x8
          h > ra
          h > rb
          note 1.15,1.5 250 ms of one CPU core for each.
        `),
      question: {
        prompt:
          "One hash takes 250 ms of a CPU core. On Monday morning, 80 people a second sign in. How many cores does that keep busy?",
        options: [
          {
            text: "20 cores",
            correct: true,
            explanation:
              "80 × 0.25 s = 20 seconds of work every second. Signing in can cost more CPU than the rest of an app, so it often gets its own servers and a limit on attempts, which also slows down password guessing.",
          },
          {
            text: "1 core",
            correct: false,
            explanation:
              "One core finishes 4 hashes a second. The request is small, the work behind it is not.",
          },
          {
            text: "320 cores",
            correct: false,
            explanation:
              "That multiplies by 4 instead of dividing: one core does 4 hashes a second, so 80 need 80 / 4.",
          },
        ],
      },
    },
    {
      title: "Where sessions live",
      body: `After signing in, the browser holds a random session id and sends it with every request. The server has to find the session that belongs to it.`,
      design: drawing(`
          user ana 0,1.2 Ana: session 8f2c
          gateway lb 1,1.2 Load balancer
          service s1 2.2,0 Server 1
          service s2 2.2,0.8 Server 2: has 8f2c
          service s3 2.2,1.6 Server 3
          service s4 2.2,2.4 Server 4
          ana > lb
          lb > s1 : any of the four
          lb > s2 : any of the four
          lb > s3 : any of the four
          lb > s4 : any of the four
        `),
      question: {
        prompt:
          "Each server keeps sessions in its own memory. A load balancer sends every request to any of four servers. What do users notice?",
        options: [
          {
            text: "They appear signed out on most requests, since three servers do not know them.",
            correct: true,
            explanation:
              "Sessions belong in a store that all servers share, usually an in-memory one. Always sending a user to the same server hides the problem, until that server restarts and signs out everyone on it.",
          },
          {
            text: "Nothing, since the browser sends the session id along with every request.",
            correct: false,
            explanation:
              "The id is only a key. A server that does not hold the session cannot tell whose it is.",
          },
          {
            text: "Requests get slower, since the servers have to ask each other for the session.",
            correct: false,
            explanation:
              "Servers do not do that by themselves. A server that does not find the session treats the user as signed out.",
          },
        ],
      },
    },
    {
      title: "When the session store stops",
      body: `Every request now depends on the session store. An app reads sessions from a cache that has no copy on disk and no replica.`,
      design: drawing(`
          user u 0,0 200,000 signed in
          service s 1.2,0 Servers
          data c 2.4,0 Session cache: empty
          u > s : every request
          s > c : whose session is this?
          note 2.4,0.8 In memory only, on one machine. It has just been restarted.
        `),
      question: {
        prompt: "The cache restarts empty. What happens, and what would prevent it?",
        options: [
          {
            text: "Everyone is signed out at once. Keep the sessions in a store with a replica.",
            correct: true,
            explanation:
              "This cache is the only place that has the data, so it is not really a cache. The wave of sign-ins makes it worse, because each one costs a slow password hash.",
          },
          {
            text: "Nothing that users notice. A cache fills itself again as requests come in.",
            correct: false,
            explanation:
              "It does when there is something behind it to read from. Here the sessions existed nowhere else.",
          },
          {
            text: "The first request of each user is slower. Fill the cache before it goes live.",
            correct: false,
            explanation:
              "That would be the case with a database behind the cache, which is one of the ways to fix this design.",
          },
        ],
      },
    },
    {
      title: "Signing in through another company",
      body: `"Sign in with…" uses [[oauth|OAuth]] together with OpenID Connect. The app sends the browser to the other company's page, where the user signs in and agrees. The browser returns with a short-lived **code**. The app's server exchanges the code for tokens, directly with the other company and with a secret that only the server knows.`,
      design: drawing(`
          app b 0,0.8 Browser
          external g 1.4,0 The other company
          service s 1.4,1.6 The app's server
          b > g : 1 signs in and agrees
          b > s : 2 brings back a code
          note 2.2,0.7 3 The server and the other company talk directly: code and secret for tokens.
        `),
      question: {
        prompt: "Why does the browser bring back a code, and not the token itself?",
        options: [
          {
            text: "What passes through the browser can leak. The code is useless without the server's secret.",
            correct: true,
            explanation:
              "The token travels from server to server. Apps without a server of their own, such as mobile apps, cannot keep a secret and prove in another way that they are the one who asked: with a random value made for each sign-in, called PKCE.",
          },
          {
            text: "The token is too long for an address in the browser, so a short code has to stand in for it.",
            correct: false,
            explanation:
              "It would usually fit. An older variant did send it that way, and is no longer recommended because it leaked.",
          },
          {
            text: "The app should never learn who the user is, and the token would tell it their name.",
            correct: false,
            explanation:
              "Learning that is the purpose. What the app never sees is the user's password at the other company.",
          },
        ],
      },
    },
    {
      title: "Where to check permissions",
      body: `Behind an [[apiGateway|API gateway]] there are many services. The gateway can check the session or token once, and pass on the id of the user.`,
      design: drawing(`
          user u 0,0.8 Ana
          gateway g 1,0.8 API gateway
          service d 2.2,0 Documents
          service b 2.2,0.8 Billing
          service s 2.2,1.6 Search
          u > g : edit document 9
          g > d : user 7, document 9
          g > b
          g > s
          note 1,1.6 Session checked: this is user 7.
        `),
      question: {
        prompt: "Who should decide whether this user may edit this document?",
        options: [
          {
            text: "The service that owns the documents.",
            correct: true,
            explanation:
              "It knows the owner, the people it was shared with and its state. The gateway answers who is calling and can turn away whole groups, such as visitors without an account from admin pages.",
          },
          {
            text: "The gateway, so that the check exists in one place only.",
            correct: false,
            explanation:
              "It would need the sharing rules of every document, from every service, and a change to any of them would mean changing the gateway.",
          },
          {
            text: "The page in the browser, by hiding the edit button.",
            correct: false,
            explanation:
              "That is good for the user and no protection at all: anyone can send the request without the page.",
          },
        ],
      },
    },
    {
      title: "Permissions that change",
      body: `Checking permissions on every request adds load, so services often [[cache]] the answers for a while.`,
      design: drawing(`
          user e 0,0.7 Dismissed at 12:00
          service s 1.2,0.7 Service
          data c 2.4,0 Cached: may read
          data p 2.4,1.4 Permissions: none
          e > s : 12:04, a request
          s > c : kept for 10 minutes
          s > p : only when not cached
        `),
      question: {
        prompt:
          "Answers are cached for 10 minutes. An employee is dismissed, and their access is removed at 12:00. What is the risk, and a sensible answer to it?",
        options: [
          {
            text: "They may keep access until 12:10. Clear the entry when access is removed.",
            correct: true,
            explanation:
              "A stale profile picture is harmless, a stale permission is not. The time an answer is kept is the longest time that removed access can still work, so it is a security decision as well as a performance one.",
          },
          {
            text: "They lose access at 12:00. The cache notices that the permission has changed.",
            correct: false,
            explanation:
              "A cache keeps what it has until the entry expires or something clears it. Nothing tells it by itself.",
          },
          {
            text: "They may keep access for good. Permissions must never be kept in a cache.",
            correct: false,
            explanation:
              "Access ends when the entry expires. Caching is reasonable with a short time, and the most sensitive actions can skip the cache.",
          },
        ],
      },
    },
    {
      title: "Encryption, and what it covers",
      body: `Data is encrypted **in transit**, with [[tls|TLS]] between client and server and also between services, so that nobody on the way can read it. It is encrypted **at rest**, on disks and in backups.

Services should not trust a request just because it comes from inside the network. Each one proves its identity to the others and gets only the access it needs, so that one broken service does not open all the rest.`,
      design: drawing(`
          app c 0,0 Client
          service a 1.2,0 App
          service b 2.4,0 Other service
          data d 2.4,1.4 Database
          c > a : TLS
          a > b : TLS, and who I am
          a > d : TLS, runs queries
          note 1.55,1.9 On disk, everything in this database is encrypted.
        `),
      question: {
        prompt:
          "The database is encrypted at rest. An attacker finds a bug in the app that lets them run their own queries. Does the encryption help?",
        options: [
          {
            text: "No: the database decrypts the data for any query that it accepts.",
            correct: true,
            explanation:
              "Encryption at rest protects a stolen disk or a copied backup. Against a broken app, what helps is an account with few rights, and encrypting the most sensitive fields with a key that this app does not hold.",
          },
          {
            text: "Yes: the attacker gets rows, but everything in them is encrypted.",
            correct: false,
            explanation:
              "The queries run through the app's own connection, and the database returns readable rows, as it does for the app.",
          },
          {
            text: "Yes, as long as the app's connection to the database uses TLS too.",
            correct: false,
            explanation:
              "TLS stops someone from listening between the app and the database. This attacker does not listen, they ask.",
          },
        ],
      },
    },
  ],
});
