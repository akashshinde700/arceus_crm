/**
 * Tiny robust CSV parser + flexible header mapping for
 * Google Maps / IndiaMART / Meta Lead Ads exports.
 */

export interface CsvRow {
  [header: string]: string;
}

/** Parse CSV text (handles quoted fields, commas, newlines inside quotes). */
export function parseCsv(text: string): CsvRow[] {
  const rows: string[][] = [];
  let cur: string[] = [];
  let field = "";
  let inQuotes = false;
  const src = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === ",") {
      cur.push(field);
      field = "";
    } else if (ch === "\n") {
      cur.push(field);
      field = "";
      if (cur.some((c) => c.trim() !== "")) rows.push(cur);
      cur = [];
    } else {
      field += ch;
    }
  }
  cur.push(field);
  if (cur.some((c) => c.trim() !== "")) rows.push(cur);

  if (rows.length === 0) return [];
  const headers = rows[0].map((h) => h.trim());
  return rows.slice(1).map((cells) => {
    const row: CsvRow = {};
    headers.forEach((h, i) => {
      row[h] = (cells[i] ?? "").trim();
    });
    return row;
  });
}

/** Case/space-insensitive header lookup with synonym support. */
export function pickColumn(row: CsvRow, candidates: string[]): string {
  const normalized = Object.fromEntries(
    Object.entries(row).map(([k, v]) => [k.toLowerCase().replace(/[^a-z0-9]/g, ""), v])
  );
  for (const cand of candidates) {
    const key = cand.toLowerCase().replace(/[^a-z0-9]/g, "");
    if (normalized[key]) return normalized[key];
  }
  return "";
}

/** Map an IndiaMART lead row (CSV or API JSON) into a CRM contact payload. */
export function mapIndiaMartRow(row: Record<string, unknown>): {
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  city?: string;
  machineInterest?: string;
  notes?: string;
} | null {
  const get = (...keys: string[]) => {
    for (const k of keys) {
      const v = row[k];
      if (typeof v === "string" && v.trim()) return v.trim();
      if (typeof v === "number") return String(v);
    }
    return "";
  };
  const name = get("Sender Name", "SENDER_NAME", "name", "contactName");
  const phone = get("Sender Mobile", "SENDER_MOBILE", "Sender Mobile Alt", "mobile", "phone", "SENDER_MOBILE_ALT");
  const email = get("Sender Email", "SENDER_EMAIL", "email");
  const company = get("Sender Company", "SENDER_COMPANY", "company", "companyName");
  const city = get("Sender City", "SENDER_CITY", "city", "SENDER_CITYIFSC");
  const product = get("Product Name", "PRODUCT_NAME", "productName");
  const message = get("Message", "MESSAGE", "Query Message", "message", "QUERY_MESSAGE");
  if (!name && !company && !phone && !email) return null;
  return {
    name: name || company || phone || email,
    email: email || undefined,
    phone: phone || undefined,
    company: company || undefined,
    city: city || undefined,
    machineInterest: product || undefined,
    notes: message || undefined,
  };
}

/** Map a Meta (Facebook) Lead Ads CSV/JSON row into a CRM contact payload. */
export function mapMetaRow(row: Record<string, unknown>): {
  name: string;
  email?: string;
  phone?: string;
  company?: string;
  city?: string;
  notes?: string;
} | null {
  // Case/space-insensitive header matching - Meta form headers vary wildly
  const pick = (...keys: string[]) => pickColumn(row as never, keys);
  const name = pick("name", "full name", "full_name", "fullname", "your name", "first name");
  const email = pick("email", "e-mail", "work email", "email address");
  const phone = pick("phone number", "phone", "mobile", "whatsapp number", "phone_number", "contact number");
  const company = pick("company name", "company", "business name", "organization", "organisation");
  const city = pick("city", "town", "location");
  if (!name && !email && !phone) return null;
  return {
    name: name || email?.split("@")[0] || phone,
    email: email || undefined,
    phone: phone || undefined,
    company: company || undefined,
    city: city || undefined,
  };
}
