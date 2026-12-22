import { describe, expect, test } from "vitest";
import { parseSheet } from "messy-sheet";
import { toCleanFile } from "../../src/renderer/clean-file";
import { DEFAULT_FIELDS, learnName, toSheet } from "../../src/renderer/fields";
import { NO_CORRECTIONS, readFile } from "../../src/renderer/reading";
import { readTemplate } from "../../src/renderer/template";

const bytes = (...lines: string[]) => new TextEncoder().encode(lines.join("\n"));

describe("a template", () => {
  test("gives its titles and order to the saved file", async () => {
    const template = bytes("კოდი *,დასახელება,კატეგორია,ფასი,რაოდენობა", "SAMPLE-1,ნიმუში,ნიმუშები,25,3");
    const fields = learnName(await readTemplate(template, DEFAULT_FIELDS), "კატეგორია", "Group");
    expect(fields.map(({ name, type }) => [name, type])).toEqual([
      ["code", "text"], ["name", "text"], ["კატეგორია", "text"], ["price", "money"], ["stock", "integer"],
    ]);

    const messy = bytes("Spring;;;;", "Price;Qty;Product;SKU;Group", "25,50 ₾;4;Desk lamp;00123;Lamps");
    const { result } = await readFile(messy, fields, NO_CORRECTIONS, {});
    const saved = await parseSheet(await toCleanFile(fields, result.rows), toSheet(fields));
    expect(saved.cells).toEqual([
      ["კოდი *", "დასახელება", "კატეგორია", "ფასი", "რაოდენობა"],
      ["00123", "Desk lamp", "Lamps", 25.5, 4],
    ]);
  });

  test("two columns with one meaning are not guessed", async () => {
    await expect(readTemplate(bytes("Code,Price,Unit price"), DEFAULT_FIELDS)).rejects.toThrow('mean "price"');
    await expect(readTemplate(bytes("Code,Colour,colour"), DEFAULT_FIELDS)).rejects.toThrow();
  });

  test("an empty or a wrong file says why", async () => {
    await expect(readTemplate(bytes(""), DEFAULT_FIELDS)).rejects.toThrow();
    await expect(readTemplate(new Uint8Array([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1]), DEFAULT_FIELDS)).rejects.toThrow(".xls");
  });
});
