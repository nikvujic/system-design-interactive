import { ProblemSchema } from "@sdi/schema";
import { design } from "../foundations-designs";
import { clients, database, edge, loadBalancer, peak, server, steady } from "../parts";

/**
 * A chat service where half the requests send a message, which the database must write. The
 * database is the largest machine on offer (8 cores, locked); copies and shards are the levers.
 */
const chatMessages = (rate: number, { replicas = 0, shards = 1 } = {}) => {
  const ids = ["api-1", "api-2", "api-3"];
  return design(
    [
      { ...clients(rate), writeShare: 0.5 },
      loadBalancer(),
      ...ids.map((id) => server(id, 8)),
      { ...database(8, replicas), shards },
    ],
    [edge("users", "lb"), ...ids.flatMap((id) => [edge("lb", id), edge(id, "db")])],
  );
};

export const WRITES_OUTGROW_ONE_DATABASE = ProblemSchema.parse({
  id: "found-11-writes-outgrow-one-database",
  version: 1,
  title: "Writes outgrow one database",
  track: "foundations",
  difficulty: 4,
  concepts: ["sharding", "read-replicas", "write-scaling", "hot-keys"],
  lessons: ["lesson-42-sharding", "lesson-13-shard-keys"],
  unlockedComponents: ["server", "cache"],
  story: `Your chat service handles about 6,000 requests a second, and half of them send a message that the database has to save. The database already runs on the largest machine your provider offers, 8 cores, and it is refusing about one request in fourteen. In the evenings traffic rises to 7,500 requests a second for a while.

The database's machine cannot grow, but you can add copies of it (read replicas) or split its data into shards. Serve both the usual traffic and the evening peak with under 0.1% errors and a p99 under 30 ms, for at most $2,500 a month.`,
  startingDesign: chatMessages(6000),
  locks: [
    { node: "users", fields: ["dataItems", "popularitySkew", "writeShare"] },
    { node: "db", fields: ["cores", "maxConnections", "readTime", "writeTime"] },
  ],
  visibleScenario: peak("Evening peak", 7500, 20, 6000),
  hiddenScenarios: [steady("Usual traffic", 6000)],
  targets: [
    { metric: "errorRate", max: 0.001 },
    { metric: "latencyP99Ms", max: 30 },
    { metric: "monthlyCost", max: 2500 },
  ],
  hints: [
    "Select the database while it runs. How busy would it be with the writes alone, if replicas took every read?",
    "A read replica applies every write the primary makes. Does adding one take any writes off anybody?",
    "Each shard holds part of the data, so each one saves only the messages for its part.",
  ],
  referenceSolutions: [chatMessages(6000, { shards: 2 }), chatMessages(6000, { shards: 3 })],
  debrief: `Writes are what make this database hard to scale. [[readReplica|Read replicas]] take reads off the primary, but every write still goes to the primary, and every replica must apply it too. Here the writes alone keep the primary about 84% busy at 6,000 requests a second, so in the evening it runs out no matter how many replicas there are, and each replica is busy with the same writes before it answers a single read.

[[sharding|Sharding]] splits the data instead: each shard holds some of the conversations and saves only their messages, so two shards each do about half the writes. The split is decided by a [[shardKey|shard key]], here the item a request asks for. It is not perfectly even: the most popular items each live on one shard, which is why one shard is a little busier than the other. With a key where one item takes a large share of the traffic (a [[hotKey|hot key]]), that one shard decides when the database fills up, however many shards there are. Sharding also has costs this simulation does not show: a query that needs data from every shard has to ask all of them, and moving to more shards later means moving data, which is what [[consistentHashing|consistent hashing]] keeps small.`,
  guide: [
    {
      title: "Too many writes",
      body: `First see where the requests fail.`,
      task: {
        instruction: "Press play and select the database.",
        done: { kind: "metric", metric: "errorRate", above: 0.01 },
        feedback: `The database is fully busy and refuses some requests; the servers have room to spare. Its machine cannot grow, so the work has to be spread across more databases.`,
      },
    },
    {
      title: "Copies take reads, not writes",
      body: `Read replicas worked when the database was busy with reads. Try them here.`,
      task: {
        instruction:
          "Give the database 2 read replicas, then drag the traffic slider to 7,500 requests a second.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "readReplicas", atLeast: 2 },
            { kind: "metric", metric: "errorRate", above: 0.01 },
          ],
        },
        feedback: `At 6,000 requests a second two replicas just cope, but the primary stays about 84% busy with writes alone. At 7,500 it cannot keep up, and the replicas, which apply every write too, are overloaded as well. More replicas would not change that.`,
        example: chatMessages(7500, { replicas: 2 }),
      },
    },
    {
      title: "Split the data",
      body: `Shards divide the data, so each one saves only the messages it holds. A sharded database cannot have read replicas here, so remove them first.`,
      task: {
        instruction:
          "Set read replicas back to 0 and shards to 2, keeping the traffic at 7,500 requests a second.",
        done: {
          kind: "all",
          conditions: [
            { kind: "setting", type: "database", field: "readReplicas", atMost: 0 },
            { kind: "setting", type: "database", field: "shards", atLeast: 2 },
            { kind: "metric", metric: "errorRate", below: 0.001 },
          ],
        },
        feedback: `Each shard does about half the writes and half the reads, so neither is near full even in the evening, for $1,700 a month. The two shards are not equally busy: the most popular conversations each live on one of them. Press **Check solution** to replay the usual traffic and the peak.`,
        example: chatMessages(7500, { shards: 2 }),
      },
    },
  ],
});
