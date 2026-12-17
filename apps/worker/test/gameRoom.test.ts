import { describe, expect, it } from "vitest";
import { normalizeRoomCode } from "../src/index.js";

describe("room code normalization", () => {
  it("accepts six-character codes without ambiguous symbols", () => {
    expect(normalizeRoomCode(" abcde2 ")).toBe("ABCDE2");
  });

  it("rejects malformed or ambiguous codes", () => {
    expect(normalizeRoomCode("INVALID")).toBeNull();
    expect(normalizeRoomCode("ABC0EF")).toBeNull();
    expect(normalizeRoomCode("ABCDEF")).toBe("ABCDEF");
  });
});
