import { z } from "zod";
import { DraftDesignSchema, type Node, NodeSchema } from "./design";

const NodeType = z.enum(
  NodeSchema.options.map((option) => option.shape.type.value) as [Node["type"], ...Node["type"][]],
);
const Bounds = { above: z.number().optional(), below: z.number().optional() };

/**
 * When a lesson task counts as done, judged on the design being edited and, for some kinds, on the
 * latest live metrics of the practice run. Every kind is data, so lessons stay content.
 */
export type Condition =
  /** At least `min` nodes of a kind (default 1), and at most `max`. */
  | { kind: "node"; type: Node["type"]; min?: number; max?: number }
  /**
   * A connection from a node of one kind to a node of another; with `every`, from every node of that kind,
   * and with `nodes`, from each of these, such as two of a problem's three groups of users.
   */
  | { kind: "connection"; from: Node["type"]; to: Node["type"]; every?: boolean; nodes?: string[] }
  /** The connection between two named nodes exists, or with `exists: false`, does not. */
  | { kind: "connectionBetween"; from: string; to: string; exists: boolean }
  /** Some node of a kind, or with `node`, that one, whose setting equals a value or is at least or at most a number. */
  | {
      kind: "setting";
      type: Node["type"];
      node?: string;
      field: string;
      equals?: string | number;
      atLeast?: number;
      atMost?: number;
    }
  /** The design passes every rule, so it can run. */
  | { kind: "runs" }
  /** The practice run has reached this much simulated time. */
  | { kind: "runFor"; seconds: number }
  /** A whole-design metric of the latest window, above or below a value. */
  | {
      kind: "metric";
      metric: "errorRate" | "latencyP99Ms" | "throughput" | "jobErrorRate";
      above?: number;
      below?: number;
    }
  /** Some node of a kind whose metric in the latest window is above or below a value. */
  | {
      kind: "nodeMetric";
      type: Node["type"];
      metric:
        | "utilization"
        | "hitRate"
        | "staleReadShare"
        | "searchLagMs"
        | "lateDroppedShare"
        | "resultDelayMs"
        | "queueLength"
        | "waitingForRow"
        | "oldestJobAgeMs"
        | "retriesPerSecond"
        | "serversRunning"
        | "serversStarting"
        | "completedPerSecond"
        | "instancesWarm";
      above?: number;
      below?: number;
    }
  /**
   * Some external service, server or database is down now, as its "Take it down" or "Crash it" button makes it; with
   * `type`, one of that type, and with `node`, that node. With `slow`, the node is slowed rather than down,
   * as its "Slow it down" button makes it, and it may also be a database.
   */
  | { kind: "outage"; type?: "external_service" | "server"; node?: string; slow?: boolean }
  /** Every condition listed holds. */
  | { kind: "all"; conditions: Condition[] };

export const ConditionSchema: z.ZodType<Condition> = z.lazy(() =>
  z.discriminatedUnion("kind", [
    z.object({
      kind: z.literal("node"),
      type: NodeType,
      min: z.number().int().positive().optional(),
      max: z.number().int().positive().optional(),
    }),
    z.object({
      kind: z.literal("connection"),
      from: NodeType,
      to: NodeType,
      every: z.boolean().optional(),
      nodes: z.array(z.string().min(1)).min(1).optional(),
    }),
    z.object({
      kind: z.literal("connectionBetween"),
      from: z.string().min(1),
      to: z.string().min(1),
      exists: z.boolean(),
    }),
    z.object({
      kind: z.literal("setting"),
      type: NodeType,
      node: z.string().min(1).optional(),
      field: z.string().min(1),
      equals: z.union([z.string(), z.number()]).optional(),
      atLeast: z.number().optional(),
      atMost: z.number().optional(),
    }),
    z.object({ kind: z.literal("runs") }),
    z.object({ kind: z.literal("runFor"), seconds: z.number().positive() }),
    z.object({
      kind: z.literal("metric"),
      metric: z.enum(["errorRate", "latencyP99Ms", "throughput", "jobErrorRate"]),
      ...Bounds,
    }),
    z.object({
      kind: z.literal("nodeMetric"),
      type: NodeType,
      metric: z.enum([
        "utilization",
        "hitRate",
        "staleReadShare",
        "searchLagMs",
        "lateDroppedShare",
        "resultDelayMs",
        "queueLength",
        "waitingForRow",
        "oldestJobAgeMs",
        "retriesPerSecond",
        "serversRunning",
        "serversStarting",
        "completedPerSecond",
        "instancesWarm",
      ]),
      ...Bounds,
    }),
    z.object({
      kind: z.literal("outage"),
      type: z.enum(["external_service", "server"]).optional(),
      node: z.string().min(1).optional(),
      slow: z.boolean().optional(),
    }),
    z.object({ kind: z.literal("all"), conditions: z.array(ConditionSchema).min(1) }),
  ]),
);

/**
 * Something the learner does in a step: an instruction, the condition that shows it is done, and
 * the comment shown once it is. `example` is a design that completes the task; the app can show it
 * on request, and the content tests check it really does complete it.
 */
export const TaskSchema = z.object({
  instruction: z.string().min(1),
  done: ConditionSchema,
  feedback: z.string().min(1),
  example: DraftDesignSchema.optional(),
});

/**
 * A chart shown with a step, for an idea a design on the canvas cannot show by itself, such as how
 * latency grows with load. One series of points, read from left to right; numbers in it should come
 * from the simulator, and the caption says how they were measured.
 */
export const FigureSchema = z.object({
  title: z.string().min(1),
  caption: z.string().min(1),
  x: z.object({ label: z.string().min(1), unit: z.string() }),
  y: z.object({ label: z.string().min(1), unit: z.string() }),
  points: z.array(z.object({ x: z.number(), y: z.number() })).min(2),
});

/**
 * A multiple-choice question, for ideas a simulation cannot show. Every option explains why it is
 * right or wrong, so a wrong answer still teaches; the step is done once a correct option is chosen.
 */
export const QuestionSchema = z
  .object({
    prompt: z.string().min(1),
    options: z
      .array(z.object({ text: z.string().min(1), correct: z.boolean(), explanation: z.string().min(1) }))
      .min(2),
  })
  .refine((question) => question.options.some((option) => option.correct), {
    message: "A question needs at least one correct option",
    path: ["options"],
  });

/**
 * Interactive diagrams a step can show in the side panel, by name. Each is built into the app and
 * computes what it shows, for ideas that need to be played with rather than simulated as traffic.
 */
export const WIDGETS = [
  "quorum",
  "consistentHashing",
  "shardKeys",
  "retries",
  "lostUpdate",
  "rateLimit",
  "fanout",
  "nearby",
  "bloomFilter",
  "lsmTree",
  "replication",
  "partition",
  "breaker",
  "versionVectors",
  "outbox",
  "availability",
  "errorBudget",
  "ordering",
  "migration",
  "bulkhead",
  "tail",
  "regions",
  "pagination",
  "storageLayout",
  "booking",
  "chunking",
  "windows",
  "countMin",
  "collab",
  "cardinality",
  "jitter",
  "invertedIndex",
  "consumerGroups",
  "tiles",
  "orderBook",
  "hyperLogLog",
  "batching",
  "liveComments",
  "auction",
  "hotKey",
  "rollout",
  "customerHistory",
  "consensus",
  "httpCaching",
  "vectorSearch",
  "exploring",
  "eventSourcing",
  "erasureCoding",
  "eviction",
  "deadlock",
  "monthlyBill",
] as const;
export type Widget = (typeof WIDGETS)[number];

/**
 * One step of a lesson: an explanation, optionally a design to show (the step's "phase", replacing
 * what is on the canvas the first time the learner reaches it), and optionally a task. A step
 * without a task is read and continued. The first step shows the lesson's starting design instead.
 * A step asks either a task on the canvas or a question, not both.
 */
export const StepSchema = z
  .object({
    title: z.string().min(1),
    body: z.string().min(1),
    design: DraftDesignSchema.optional(),
    figure: FigureSchema.optional(),
    widget: z.enum(WIDGETS).optional(),
    task: TaskSchema.optional(),
    question: QuestionSchema.optional(),
  })
  .refine((step) => !(step.task && step.question), {
    message: "A step asks either a task or a question, not both",
  });

/**
 * A lesson: a guided walk through one idea, mixing explanation with tasks on the canvas. Text may
 * mark glossary terms with `[[id]]` and emphasis with `**text**`.
 */
export const LessonSchema = z.object({
  id: z.string().regex(/^[a-z0-9-]+$/),
  title: z.string().min(1),
  /** 1 (first steps) to 10 (advanced). */
  level: z.number().int().min(1).max(10),
  summary: z.string().min(1),
  concepts: z.array(z.string().min(1)).min(1),
  /** The component kinds the palette offers; every kind when left out. */
  unlockedComponents: z.array(NodeType).optional(),
  /** What the canvas shows when the lesson opens; it may be incomplete, such as an empty canvas. */
  startingDesign: DraftDesignSchema,
  steps: z.array(StepSchema).min(1),
});

export type Task = z.infer<typeof TaskSchema>;
export type Figure = z.infer<typeof FigureSchema>;
export type Question = z.infer<typeof QuestionSchema>;
export type Step = z.infer<typeof StepSchema>;
export type Lesson = z.infer<typeof LessonSchema>;
