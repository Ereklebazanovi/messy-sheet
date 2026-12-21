import { expect, test } from "vitest";
import { parseCsv } from "../src/csv.js";

test.each<[string, string, string[][]]>([
  ["plain", "a,b\nc,d", [["a", "b"], ["c", "d"]]],
  ["Windows line ends and a final line end", "a,b\r\nc,d\r\n", [["a", "b"], ["c", "d"]]],
  ["empty fields", ",a,\n,,", [["", "a", ""], ["", "", ""]]],
  ["empty lines keep their row number", "a\n\nb", [["a"], [""], ["b"]]],
  ["the delimiter inside quotes", '"Lamp, white",25', [["Lamp, white", "25"]]],
  ["a line break inside quotes", '"Oak\n40 x 60",25\nb,1', [["Oak\n40 x 60", "25"], ["b", "1"]]],
  ["doubled quotes", '"19"" screen",5', [['19" screen', "5"]]],
  ["a quote inside plain text", '19" screen,5', [['19" screen', "5"]]],
  ["an empty quoted field", '"",a', [["", "a"]]],
  ["empty text", "", []],
])("%s", (_name, text, expected) => {
  expect(parseCsv(text, ",")).toEqual(expected);
});
