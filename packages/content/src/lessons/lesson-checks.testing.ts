import { describe } from "vitest";
import { testSteps } from "../steps.testing";
import { LESSONS } from "./index";

/** Test files the lessons are split over, so that they run at the same time: one for each part from 1. */
const PARTS = 4;

/** Checks every step of one part of the lessons. Every part from 1 to `PARTS` needs a test file that calls this. */
export function checkLessons(part: number) {
  LESSONS.forEach((lesson, i) => {
    if (i % PARTS === part - 1) describe(lesson.id, () => testSteps(lesson.startingDesign, lesson.steps));
  });
}
