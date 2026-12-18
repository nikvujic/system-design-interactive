import { describe, expect, it } from "vitest";
import { bookDuringPartition } from "./partition";

describe("bookDuringPartition", () => {
  it("lets only the side with a majority of the 5 replicas accept, when staying consistent", () => {
    expect(bookDuringPartition("consistent", 3)).toEqual({ left: true, right: false, bookings: 1 });
    expect(bookDuringPartition("consistent", 2)).toEqual({ left: false, right: true, bookings: 1 });
  });

  it("lets both sides accept when staying available, so the last seat is sold twice", () => {
    expect(bookDuringPartition("available", 1)).toEqual({ left: true, right: true, bookings: 2 });
  });
});
