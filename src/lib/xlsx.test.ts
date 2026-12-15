import { unzipSync, strFromU8 } from "fflate";
import { describe, expect, it } from "vitest";
import { readXlsx, writeXlsx } from "./xlsx";

const bytes = async (blob: Blob) => new Uint8Array(await blob.arrayBuffer());

describe("Excel files", () => {
  it("writes a sheet that reads back cell for cell: text, numbers, Arabic, and what XML would take for markup", async () => {
    const rows = [
      ["Date", "Reçu", "Nom", "Quantité"],
      ["14/12/2026", "R-0411", "Acide citrique <monohydraté> & \"sel\"", 25.5],
      ["13/12/2026", "R-0410", "كلوريد الصوديوم", 0],
      ["", "R-0409", "=SUM(A1:A2)", 1200],
    ];
    const file = await writeXlsx(rows, { sheet: "Archive", widths: [12, 12, 40, 10], rtl: true });
    expect(file.type).toBe("application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const back = await readXlsx(file);
    expect(back).toEqual([
      ["Date", "Reçu", "Nom", "Quantité"],
      ["14/12/2026", "R-0411", "Acide citrique <monohydraté> & \"sel\"", 25.5],
      ["13/12/2026", "R-0410", "كلوريد الصوديوم", 0],
      [null, "R-0409", "=SUM(A1:A2)", 1200],
    ]);
  });

  it("is the package Excel expects: the parts, a frozen heading row, right-to-left when asked, and no formula", async () => {
    const parts = unzipSync(await bytes(await writeXlsx([["A", "B"], ["=1+1", 2]], { sheet: "Feuille/1: essai*", rtl: true })));
    expect(Object.keys(parts).sort()).toEqual(["[Content_Types].xml", "_rels/.rels", "xl/_rels/workbook.xml.rels", "xl/styles.xml", "xl/workbook.xml", "xl/worksheets/sheet1.xml"]);
    const sheet = strFromU8(parts["xl/worksheets/sheet1.xml"]), book = strFromU8(parts["xl/workbook.xml"]);
    expect(sheet).toContain('rightToLeft="1"');
    expect(sheet).toContain('state="frozen"');
    // what starts with "=" stays the text it is: a cell from the lab's records is never run as a formula
    expect(sheet).toContain('<c r="A2" t="inlineStr"><is><t xml:space="preserve">=1+1</t></is></c>');
    expect(sheet).not.toContain("<f>");
    expect(sheet).toContain('<c r="B2"><v>2</v></c>');
    // a sheet name may not hold these characters
    expect(book).toContain('name="Feuille 1  essai "');
    for (const part of Object.values(parts)) expect(new DOMParser().parseFromString(strFromU8(part), "application/xml").querySelector("parsererror")).toBeNull();
    expect(strFromU8(parts["xl/worksheets/sheet1.xml"])).not.toContain('rightToLeft="0"');
    expect(strFromU8(unzipSync(await bytes(await writeXlsx([["A"]], { sheet: "S" })))["xl/worksheets/sheet1.xml"])).not.toContain("rightToLeft");
  });
});
