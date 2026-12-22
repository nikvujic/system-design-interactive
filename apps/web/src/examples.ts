import { type Design, parseDesign } from "@sdi/schema";
import autoscaling from "../../../examples/autoscaling.json";
import backgroundJobs from "../../../examples/background-jobs.json";
import cdnImages from "../../../examples/cdn-images.json";
import databaseBottleneck from "../../../examples/database-bottleneck.json";
import databaseWithCache from "../../../examples/database-with-cache.json";
import eventStream from "../../../examples/event-stream.json";
import externalPayments from "../../../examples/external-payments.json";
import lateEvents from "../../../examples/late-events.json";
import nosqlDatabase from "../../../examples/nosql-database.json";
import oneServerOverloaded from "../../../examples/one-server-overloaded.json";
import photoSharingPlan from "../../../examples/photo-sharing-plan.json";
import productSearch from "../../../examples/product-search.json";
import readReplicas from "../../../examples/read-replicas.json";
import scheduledBatch from "../../../examples/scheduled-batch.json";
import serverlessApi from "../../../examples/serverless-api.json";
import shardedDatabase from "../../../examples/sharded-database.json";
import twoRegions from "../../../examples/two-regions.json";
import twoServersJson from "../../../examples/two-servers.json";
import unevenServers from "../../../examples/uneven-servers.json";

function load(file: string, json: unknown): Design {
  const parsed = parseDesign(json);
  if (!parsed.ok) throw new Error(`examples/${file} is invalid:\n${parsed.errors.join("\n")}`);
  return parsed.design;
}

export interface Example {
  /** File name in the repository's `examples/` folder. */
  file: string;
  title: string;
  design: Design;
}

/** The example designs bundled with the app, simplest first, validated when the app loads. */
export const EXAMPLES: readonly Example[] = [
  { file: "two-servers.json", title: "Two servers behind a load balancer", json: twoServersJson },
  { file: "one-server-overloaded.json", title: "One overloaded server", json: oneServerOverloaded },
  { file: "uneven-servers.json", title: "A small and a large server", json: unevenServers },
  { file: "database-bottleneck.json", title: "Servers sharing a busy database", json: databaseBottleneck },
  { file: "database-with-cache.json", title: "Database with a cache", json: databaseWithCache },
  { file: "read-replicas.json", title: "Database with read replicas", json: readReplicas },
  { file: "sharded-database.json", title: "Database split into shards", json: shardedDatabase },
  { file: "nosql-database.json", title: "Shopping carts in a NoSQL database", json: nosqlDatabase },
  { file: "product-search.json", title: "Product search beside the database", json: productSearch },
  { file: "background-jobs.json", title: "Background jobs through a queue", json: backgroundJobs },
  { file: "cdn-images.json", title: "Images served through a CDN", json: cdnImages },
  { file: "external-payments.json", title: "Checkout with a payment provider", json: externalPayments },
  { file: "autoscaling.json", title: "A server group that scales", json: autoscaling },
  { file: "two-regions.json", title: "Two regions behind DNS", json: twoRegions },
  { file: "serverless-api.json", title: "A serverless function and a database", json: serverlessApi },
  { file: "event-stream.json", title: "Orders through an event stream", json: eventStream },
  { file: "late-events.json", title: "Clicks counted in windows of time", json: lateEvents },
  { file: "scheduled-batch.json", title: "A batch job that runs every minute", json: scheduledBatch },
  { file: "photo-sharing-plan.json", title: "A planned photo-sharing system", json: photoSharingPlan },
].map(({ file, title, json }) => ({ file, title, design: load(file, json) }));

/** The design the Sandbox starts with on a first visit. */
export const twoServers = EXAMPLES[0]!.design;
