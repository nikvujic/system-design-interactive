import { type Design, type PhasedProblem, ProblemSchema, problemPhase } from "@sdi/schema";
import { NODE_KIND } from "../design/node-kinds";

/** The id of the problem made from a design's own targets, which is never marked solved. */
export const OWN_TARGETS_ID = "own-targets";

/** Seconds of the design's own traffic each run of a check of its own targets lasts, and its warm-up. */
const RUN_SECONDS = 60;
const WARMUP_SECONDS = 10;

/**
 * A problem made of a Sandbox design and the targets its author set: one scenario of a minute at the
 * design's own traffic, run with three seeds, with nothing locked. Checking it is Check solution for a
 * design of one's own. Undefined when the design sets no targets.
 */
export function ownTargetsProblem(design: Design): PhasedProblem | undefined {
  const targets = design.targets ?? [];
  if (targets.length === 0) return undefined;
  const problem = ProblemSchema.parse({
    id: OWN_TARGETS_ID,
    version: 1,
    title: "Your targets",
    track: "sandbox",
    difficulty: 1,
    concepts: ["sandbox"],
    unlockedComponents: Object.keys(NODE_KIND),
    story: "A design of your own, against the targets you set for it.",
    startingDesign: design,
    visibleScenario: {
      name: "Your design's traffic",
      durationSeconds: RUN_SECONDS,
      warmupSeconds: WARMUP_SECONDS,
    },
    targets,
    referenceSolutions: [design],
    debrief: `Every target you set holds in a minute of your design's traffic, run three times with different random draws. Try more traffic, a crash or a slower part, and see which target goes first.`,
  });
  return problemPhase(problem, 0);
}
