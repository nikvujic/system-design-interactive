import { LessonSchema } from "@sdi/schema";
import { drawing } from "../drawing";

export const WHERE_IT_RUNS = LessonSchema.parse({
  id: "lesson-99-where-it-runs",
  title: "Where it all runs",
  level: 8,
  summary:
    "From a box in a diagram to something that runs: virtual machines, containers, managed services, functions and machines of your own, what each leaves for you to do, and what the boxes are called at the large providers.",
  concepts: ["hosting", "containers", "managed-services", "stateless"],
  unlockedComponents: [],
  startingDesign: drawing(`
  service a 1.2,0 Yours: 4 cores
  service b 1.2,0.8 Someone else's: 16
  service c 1.2,1.6 Someone else's: 8
  area One machine, 64 cores : a b c
  user u 0,0 You
  u > a : signs in
`),
  steps: [
    {
      title: "A machine made of software",
      body: `The servers in a design are rarely whole machines. A cloud provider divides a large one into many [[virtualMachine|virtual machines]], each with its own operating system, and rents them out by the second. At AWS the service is called EC2, at Google Compute Engine, at Azure Virtual Machines.`,
      question: {
        prompt: "You rent a virtual machine with 4 cores. What is still your work?",
        options: [
          {
            text: "All that runs on it: the operating system, its updates, the app and the logs.",
            correct: true,
            explanation:
              "The provider looks after the building, the power, the network and the hardware. If the machine below breaks, your virtual one stops, and starting another is up to you or to a rule you have set. Most ways to run an app differ in where this line is drawn.",
          },
          {
            text: "The hardware below it: you replace the disks and the memory when they fail.",
            correct: false,
            explanation: "That is what the rent pays for. You never see the hardware.",
          },
          {
            text: "Only the app's code: the provider installs, updates and watches everything else.",
            correct: false,
            explanation: "That describes a function or a platform for apps, which come later in this lesson.",
          },
        ],
      },
    },
    {
      title: "The app in a box",
      body: `An app needs more than its code: a language runtime, libraries, settings. A **[[container]]** packs all of it into one image. Containers on one machine share its operating system, so they start in about a second and take little room, where a virtual machine takes a minute or so.`,
      design: drawing(`
  files i 0,0.7 Image: app + libraries
  service l 1.4,0 A laptop
  service t 1.4,0.7 The test server
  service p 1.4,1.4 100 servers
  i > l
  i > t
  i > p : the same image
`),
      question: {
        prompt:
          "An app works on a laptop and fails on the server, which has an older library. What changes with containers?",
        options: [
          {
            text: "The app brings its own libraries, so it finds the same ones everywhere.",
            correct: true,
            explanation:
              "What was tested is what runs. It also lets two apps that need different versions share a machine. The walls between containers are thinner than those between virtual machines, so code from strangers gets a virtual machine or a stronger sandbox.",
          },
          {
            text: "The server gets the newest libraries whenever a container starts on it.",
            correct: false,
            explanation:
              "The image does not change after it was built, and that is its point. New libraries come with a new image.",
          },
          {
            text: "The app runs on a whole machine of its own, and nothing else can disturb it.",
            correct: false,
            explanation: "Containers share the machine and its operating system. A greedy one needs a limit.",
          },
        ],
      },
    },
    {
      title: "Who decides what runs where",
      body: `Two hundred containers on thirty machines are too many to place by hand. An **orchestrator** does it. You write down what should run, such as nine copies of the api, and it keeps comparing that with what does run. [[kubernetes|Kubernetes]] is the best known, and every large provider rents it out: EKS at AWS, GKE at Google, AKS at Azure.`,
      design: drawing(`
  service o 0,0.7 Wanted: 9 api copies
  service a 1.3,0 Machine 1: 3 copies
  service b 1.3,0.7 Machine 2: 3 copies
  service c 1.3,1.4 Machine 3: stopped
  o > a
  o > b
  o > c : 3 copies lost
`),
      question: {
        prompt: "A machine with three of the nine copies dies at night. What happens?",
        options: [
          {
            text: "It counts six where nine should run, and starts three on the other machines.",
            correct: true,
            explanation:
              "Nobody has to wake up, provided that the other machines have room. It also rolls out new versions a few copies at a time and stops when they do not become healthy. The price is a system of its own to learn and look after: for three servers, it is more trouble than it saves.",
          },
          {
            text: "It repairs the machine, and brings the three copies back once that is done.",
            correct: false,
            explanation: "It cannot repair hardware, and does not need to. Any machine with room will do.",
          },
          {
            text: "It sends a message to the team, which then decides where the copies go.",
            correct: false,
            explanation: "An alert is useful, but placing copies is just the work it takes over.",
          },
        ],
      },
    },
    {
      title: "Run it or rent it",
      body: `A database can run on a virtual machine that you look after, or you rent it **managed**: RDS at AWS, Cloud SQL at Google, Azure SQL Database. It costs about twice the bare machine. The provider then takes the backups, installs the updates, and moves to a replica when the primary fails.`,
      design: drawing(`
  user t 0,0.7 Your team
  data o 1.3,0 PostgreSQL on a VM
  data m 1.3,1.4 The same, managed
  t > o : everything
  t > m : what is left
`),
      question: {
        prompt: "What is left for the team with a managed database?",
        options: [
          {
            text: "The tables, the indexes, slow queries, its size, and trying out a restore.",
            correct: true,
            explanation:
              "The provider does not know what your queries are for. For a small team, the higher price is usually far below the hours it saves. It is worth running your own when you need something the managed one lacks, or at a size where the difference pays for people.",
          },
          {
            text: "Nothing at all, since looking after the database is what the price is for.",
            correct: false,
            explanation:
              "A missing index is as slow on a managed database, and a wrong DELETE deletes just as well.",
          },
          {
            text: "Its backups and its updates, since only you know when they are convenient.",
            correct: false,
            explanation: "Those are the provider's work. You choose the hour at which they happen.",
          },
        ],
      },
    },
    {
      title: "The right place for each part",
      body: `A shop's website is busy all day, with a few hundred requests a second. Its sellers upload about 200 photos a day, and each has to be made smaller, which takes 2 seconds.`,
      design: drawing(`
  user c 0,0 Customers
  service w 1.3,0 Website: busy all day
  user s 0,1 Sellers
  service r 1.3,1 Photos: 7 minutes a day
  c > w : 300 a second
  s > r : 200 a day
`),
      question: {
        prompt: "Where should the two parts run?",
        options: [
          {
            text: "The website on servers or containers, and the photos in a function.",
            correct: true,
            explanation:
              "200 × 2 seconds are under 7 minutes of work a day. A [[serverless|function]] (AWS Lambda, Azure Functions, Cloud Run functions) costs cents for that, where a server would wait all day. For steady traffic it is the other way round: a server that is always busy costs less than paying for each request, and has no cold starts.",
          },
          {
            text: "Both in functions, since then there are no servers left to look after.",
            correct: false,
            explanation:
              "It works, and some teams do it for that reason. With this much steady traffic, they pay more, and now and then a customer waits for a cold start.",
          },
          {
            text: "Both on a server of their own, so that neither can slow down the other.",
            correct: false,
            explanation:
              "Keeping them apart is right. But the photo server would do nothing for 99.5% of the day.",
          },
        ],
      },
    },
    {
      title: "Servers that keep nothing",
      body: `An app saves uploaded photos on the disk of the server that received them. It ran well on one server. Now it runs in a group that adds servers in the morning and removes them at night.`,
      design: drawing(`
  user u 0,0.7 Users
  service a 1.3,0 api-1: photos on disk
  service b 1.3,1.4 api-2: other photos
  u > a : upload
  u > b : photo not found
`),
      question: {
        prompt: "What goes wrong, and what is the fix?",
        options: [
          {
            text: "Photos are missing on other servers and vanish at night. Use object storage.",
            correct: true,
            explanation:
              "A server that keeps nothing of its own is called **[[stateless]]**: files go to object storage, sessions to a shared store, data to the database. Any server can then answer any request, and any of them can be replaced at any moment. Everything in this lesson that adds, moves or restarts servers depends on it.",
          },
          {
            text: "The disks fill up. Give each server a larger one, or delete the oldest photos.",
            correct: false,
            explanation:
              "Full disks may come later. The photos on a removed server are gone however large its disk was.",
          },
          {
            text: "Users reach a different server each time. Always send them to the same one.",
            correct: false,
            explanation:
              "These are called **sticky sessions**. They hide the trouble until that server is removed, others still cannot see the photos, and load no longer spreads evenly.",
          },
        ],
      },
    },
    {
      title: "What the internet can reach",
      body: `At a cloud provider, machines are placed in a private network, called a VPC or virtual network. Each part of it is either open to the internet or not.`,
      design: drawing(`
  user i 0,0.7 The internet
  service l 0.9,0.7 Load balancer
  service s 1.7,0.7 Servers
  data d 2.49,0.7 Database
  i > l
  l > s
  s > d
`),
      question: {
        prompt: "Which of these should have an address that the internet can reach?",
        options: [
          {
            text: "Only the load balancer. The others accept calls from within the network.",
            correct: true,
            explanation:
              "What cannot be reached cannot be attacked directly. Rules narrow it further: the database accepts only the servers, on one port. Servers that must call outside do so through a gateway that lets nothing in, and people get in through a VPN or a similar door that knows who they are.",
          },
          {
            text: "The load balancer and the database, so that the team can look things up.",
            correct: false,
            explanation:
              "Databases open to the internet are found within hours by programs that try passwords all day. Many large leaks began like this.",
          },
          {
            text: "All of them, as each asks for a password and encrypts its connections.",
            correct: false,
            explanation:
              "One weak password or one old version is then enough. Two walls are better than one.",
          },
        ],
      },
    },
    {
      title: "Written down, not clicked together",
      body: `The whole system was set up by hand on the provider's website, over two years. Now the company needs the same system in a second region.`,
      design: drawing(`
  user p 0,0.7 Hundreds of clicks
  service e 1.3,0 Region 1: works
  service w 1.3,1.4 Region 2: ?
  p > e : over two years
  p > w : again?
`),
      question: {
        prompt: "What would have made this easy?",
        options: [
          {
            text: "Files that describe every part, kept with the code and applied by a tool.",
            correct: true,
            explanation:
              "This is **infrastructure as code**, with tools such as Terraform, OpenTofu, Pulumi or a provider's own. A second region is then the same files with another name in them. Changes are reviewed like code, can be undone, and after a disaster the files say what there was.",
          },
          {
            text: "A document with a picture of every page, to be followed step by step.",
            correct: false,
            explanation:
              "It is out of date after the first change that nobody wrote down, and following it takes days.",
          },
          {
            text: "One person who has done it before, and who can do it once more by hand.",
            correct: false,
            explanation: "They will forget a setting, and they may be on holiday when a region is gone.",
          },
        ],
      },
    },
    {
      title: "Cloud or machines of your own",
      body: `A video company sends the same huge amount of data every day and keeps 2,000 servers busy around the clock. It pays a cloud provider for each hour and each gigabyte.`,
      design: drawing(`
  service v 0,0.7 2,000 busy servers
  service c 1.4,0 Cloud: by the hour
  service o 1.4,1.4 Own: bought for years
  v > c : today
  v > o : or?
`),
      question: {
        prompt: "When do machines of one's own pay off?",
        options: [
          {
            text: "When the load is large and steady, and there are people to run them.",
            correct: true,
            explanation:
              "Renting pays for the freedom to change your mind by the hour. Someone who needs the same 2,000 servers for years buys that freedom without using it. The price of owning is weeks to get a new machine, a spare for everything, and a team. Many companies do both: their own machines for the steady part, the cloud for the rest.",
          },
          {
            text: "From the start, since a bought machine is cheaper than a rented one.",
            correct: false,
            explanation:
              "A new product does not know yet whether it needs 2 servers or 200. Bought machines are cheap only while they are busy.",
          },
          {
            text: "Never, since providers buy in bulk and pass on the lower prices.",
            correct: false,
            explanation: "They do buy at low prices. They also earn well on it, above all on data sent out.",
          },
        ],
      },
    },
    {
      title: "The same boxes by other names",
      body: `The canvas shows an ordinary web shop with the names it would have at AWS. At other providers the boxes are the same and the names differ: S3 is called Cloud Storage at Google and Blob Storage at Azure.

In the Sandbox, select any component to see what it is called at three providers, and what to run on machines of your own. In an interview, say the kind first and the product second: "a [[messageQueue|message queue]], such as SQS". The kind shows that you know why it is there.`,
      design: drawing(`
  cdn c 0,0 CloudFront
  service l 0.83,0 Load Balancing (ALB)
  service e 1.66,0 ECS: containers
  data r 2.49,0 RDS: orders
  files s 0.83,1.1 S3: photos
  c > l
  l > e
  e > r
  c > s
`),
    },
  ],
});
