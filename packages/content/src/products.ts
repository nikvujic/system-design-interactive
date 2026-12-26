import type { Node } from "@sdi/schema";

/** What a component is called where people rent or run it: a few well-known names, not a full list. */
export interface Products {
  /** Where such a component runs, or what it is in practice, in a sentence or two. */
  inPractice: string;
  aws: string;
  googleCloud: string;
  azure: string;
  /** Software to run on machines of one's own, or other companies that offer it. */
  other: string;
}

/** The names shown for each provider, in the order they are listed. */
export const PROVIDERS = [
  { key: "aws", label: "AWS" },
  { key: "googleCloud", label: "Google Cloud" },
  { key: "azure", label: "Azure" },
  { key: "other", label: "Others" },
] as const satisfies { key: Exclude<keyof Products, "inPractice">; label: string }[];

/** Real products for every component except the users, who are not one. */
export const PRODUCTS: Record<Exclude<Node["type"], "clients">, Products> = {
  server: {
    inPractice: "A virtual machine, or a container that a platform keeps running.",
    aws: "EC2; ECS or EKS for containers",
    googleCloud: "Compute Engine; Cloud Run or GKE for containers",
    azure: "Virtual Machines; Container Apps or AKS for containers",
    other: "DigitalOcean, Hetzner, Render, a machine of your own",
  },
  server_group: {
    inPractice: "A group of equal machines or containers, with a rule for adding and removing them.",
    aws: "EC2 Auto Scaling",
    googleCloud: "Managed instance groups",
    azure: "Virtual Machine Scale Sets",
    other: "Kubernetes, with its pod autoscaler",
  },
  function: {
    inPractice: "Code handed to a provider, which starts it for each request.",
    aws: "Lambda",
    googleCloud: "Cloud Run functions",
    azure: "Azure Functions",
    other: "Cloudflare Workers, Vercel Functions",
  },
  load_balancer: {
    inPractice: "Usually rented, and made of several machines behind one address.",
    aws: "Elastic Load Balancing",
    googleCloud: "Cloud Load Balancing",
    azure: "Azure Load Balancer, Application Gateway",
    other: "NGINX, HAProxy, Envoy",
  },
  dns: {
    inPractice: "Rented from a provider with name servers all over the world.",
    aws: "Route 53",
    googleCloud: "Cloud DNS",
    azure: "Azure DNS, Traffic Manager",
    other: "Cloudflare; BIND on a machine of your own",
  },
  cache: {
    inPractice: "A managed store in memory, or the same software on a machine of your own.",
    aws: "ElastiCache",
    googleCloud: "Memorystore",
    azure: "Azure Managed Redis",
    other: "Redis, Valkey, Memcached",
  },
  database: {
    inPractice: "Most teams rent it managed: backups, updates and failover are then the provider's work.",
    aws: "RDS, Aurora",
    googleCloud: "Cloud SQL, AlloyDB",
    azure: "Azure SQL Database, Azure Database for PostgreSQL",
    other: "PostgreSQL, MySQL",
  },
  nosql_database: {
    inPractice: "A managed service that hides the machines, or a cluster of your own.",
    aws: "DynamoDB",
    googleCloud: "Bigtable, Firestore",
    azure: "Cosmos DB",
    other: "Cassandra, ScyllaDB",
  },
  search_index: {
    inPractice: "A cluster of search machines, managed or your own.",
    aws: "OpenSearch Service",
    googleCloud: "Elastic Cloud, run there by Elastic",
    azure: "Foundry IQ, until 2026 Azure AI Search",
    other: "Elasticsearch, OpenSearch",
  },
  queue: {
    inPractice: "Usually rented, and paid by the message.",
    aws: "SQS",
    googleCloud: "Cloud Tasks, Pub/Sub",
    azure: "Service Bus, Queue Storage",
    other: "RabbitMQ",
  },
  stream: {
    inPractice: "A managed log service, or a Kafka cluster that somebody runs.",
    aws: "Kinesis Data Streams, MSK",
    googleCloud: "Pub/Sub, Managed Service for Apache Kafka",
    azure: "Event Hubs",
    other: "Apache Kafka, Redpanda",
  },
  worker: {
    inPractice: "Runs where servers run, as a program that takes jobs instead of requests.",
    aws: "EC2 or ECS; AWS Batch for large jobs",
    googleCloud: "Cloud Run jobs, Compute Engine",
    azure: "Container Apps jobs",
    other: "Celery, Sidekiq and similar, on any machine",
  },
  cdn: {
    inPractice: "Always rented: its value is having machines in hundreds of places.",
    aws: "CloudFront",
    googleCloud: "Cloud CDN",
    azure: "Azure Front Door",
    other: "Cloudflare, Fastly, Akamai",
  },
  object_storage: {
    inPractice: "Rented by the gigabyte. Many others copy the interface of S3, the oldest of them.",
    aws: "S3",
    googleCloud: "Cloud Storage",
    azure: "Blob Storage",
    other: "Cloudflare R2, Backblaze B2, Ceph",
  },
  external_service: {
    inPractice: "Another company's service, called over the internet and billed by use.",
    aws: "SES for email",
    googleCloud: "Maps Platform for maps",
    azure: "Communication Services for texts",
    other: "Stripe or Adyen for payments, Twilio for texts",
  },
  api_gateway: {
    inPractice: "Rented and paid by the request, or a proxy of your own with the same job.",
    aws: "API Gateway",
    googleCloud: "API Gateway, Apigee",
    azure: "API Management",
    other: "Kong, Envoy, NGINX",
  },
};
