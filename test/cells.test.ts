import { expect, test } from "vitest";
import { cellAddress, cellText } from "../src/cells.js";

test("addresses match what Excel shows", () => {
  expect(cellAddress(0, 0)).toBe("A1");
  expect(cellAddress(13, 2)).toBe("C14");
  expect(cellAddress(0, 25)).toBe("Z1");
  expect(cellAddress(0, 26)).toBe("AA1");
  expect(cellAddress(0, 701)).toBe("ZZ1");
  expect(cellAddress(0, 702)).toBe("AAA1");
  expect(cellAddress(1_048_575, 16_383)).toBe("XFD1048576");
});

test("any cell becomes one line of text", () => {
  expect(cellText(null)).toBe("");
  expect(cellText(undefined)).toBe("");
  expect(cellText(0)).toBe("0");
  expect(cellText(false)).toBe("false");
  expect(cellText("  Unit\n price ")).toBe("Unit price");
  expect(cellText(new Date("2026-03-05T00:00:00Z"))).toBe("2026-03-05");
  expect(cellText(new Date(Number.NaN))).toBe("Invalid Date");
});
