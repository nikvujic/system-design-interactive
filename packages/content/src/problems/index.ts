import type { Problem } from "@sdi/schema";
import { FOUNDATIONS } from "./foundations";

/** Every problem, in the order they are meant to be solved. */
export const PROBLEMS: readonly Problem[] = [...FOUNDATIONS];
