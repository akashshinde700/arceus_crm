import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { parseCsv, pickColumn, mapIndiaMartRow, mapMetaRow } from "@/lib/csv";
import { normalizePhone, normalizeEmail, dedupeIdentity } from "@/lib/dedupe";

describe("csv parser and mappers", () => {
  it("parses quoted CSV rows with embedded commas and BOM", () => {
    const csv = `\uFEFFName,Company,City,Notes\n"Vikram Singh","Bright Foods, Pvt Ltd",Mumbai,"Needs 2 machines, urgent"`;
    const rows = parseCsv(csv);
    assert.equal(rows.length, 1);
    assert.equal(rows[0].Name, "Vikram Singh");
    assert.equal(rows[0].Company, "Bright Foods, Pvt Ltd");
    assert.equal(rows[0].City, "Mumbai");
    assert.equal(rows[0].Notes, "Needs 2 machines, urgent");
  });

  it("picks columns case- and punctuation-insensitively", () => {
    const row = { "Full Name": "Asha Rao", "Phone_Number": "+91 9876543210" };
    assert.equal(pickColumn(row, ["full_name", "name"]), "Asha Rao");
    assert.equal(pickColumn(row, ["phone number", "mobile"]), "+91 9876543210");
  });

  it("maps IndiaMART and Meta rows cleanly", () => {
    const im = mapIndiaMartRow({
      SENDER_NAME: "Ramesh",
      SENDER_MOBILE: "9811122334",
      SENDER_COMPANY: "Ramesh Foods",
      PRODUCT_NAME: "Pouch Packer",
    });
    assert.ok(im);
    assert.equal(im.name, "Ramesh");
    assert.equal(im.machineInterest, "Pouch Packer");

    const meta = mapMetaRow({ "Full Name": "Priya", "E-Mail": "priya@co.in", "City": "Pune" });
    assert.ok(meta);
    assert.equal(meta.email, "priya@co.in");
    assert.equal(meta.city, "Pune");
  });
});

describe("dedupe normalization and identity", () => {
  it("normalizes Indian phone formats to last 10 digits", () => {
    assert.equal(normalizePhone("+91 98200-11223"), "9820011223");
    assert.equal(normalizePhone("09820011223"), "9820011223");
    assert.equal(normalizePhone("12345"), null);
  });

  it("normalizes emails and builds company|city identity", () => {
    assert.equal(normalizeEmail("  Sales@Arceus.IN "), "sales@arceus.in");
    assert.equal(normalizeEmail("not-an-email"), null);

    const id = dedupeIdentity({
      company: "Bright Foods Pvt. Ltd.",
      city: "Mumbai",
      phone: "+91 98111 22334",
      email: "VIKRAM@brightfoods.in",
    });
    assert.equal(id.phoneKey, "9811122334");
    assert.equal(id.emailKey, "vikram@brightfoods.in");
    assert.equal(id.companyKey, "brightfoodspvtltd|mumbai");
  });
});
