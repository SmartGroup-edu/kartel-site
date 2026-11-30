// Bus 181 F4b (audit 180 C1): no tracked file carries the family's names or chronicle. The tokens come from the local
// copy at ~/.kartel-keys/family-private.json only; where it does not exist (CI, other machines) this is skipped. Locally
// it fails as soon as a name comes back into the repo. Nothing of the real value is printed: a hit is reported as the
// file and a short hash of the token.
import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { localFamilyPrivate, nameTokens, tokenRegex } from "./family-names.mjs";

const real = localFamilyPrivate();
const skip = real ? false : "no local ~/.kartel-keys/family-private.json";
const hash = (t) => createHash("sha256").update(t.toLowerCase(), "utf8").digest("hex").slice(0, 12);

// Known coincidences, left as they are (bus 181 F4b): a common given name in a synthetic typograph fixture.
const ALLOWED = new Set(["tests/qa158.test.mjs:bb8f447c5dba"]);

test("no tracked file contains a name, or a chronicle entry, from the local family key file", { skip }, () => {
  const tokens = nameTokens(real);
  const regexes = tokens.map((t) => [t, tokenRegex([t])]);
  const long = [...new Set(real.events.flatMap((e) => [e.titleEN, e.titleRU, e.descEN, e.descRU]).filter((t) => t.length >= 20))];
  const files = execFileSync("git", ["ls-files", "-z"], { encoding: "utf8" }).split("\0").filter(Boolean);
  const hits = [];
  for (const f of files) {
    let buf;
    try { buf = readFileSync(f); } catch { continue; } // deleted in the working tree
    if (buf.includes(0)) continue; // binary
    const s = buf.toString("utf8");
    for (const [t, re] of regexes) if (re.test(s) && !ALLOWED.has(`${f}:${hash(t)}`)) hits.push(`${f}:${hash(t)}`);
    for (const t of long) if (s.includes(t)) hits.push(`${f}:chronicle:${hash(t)}`);
  }
  assert.ok(tokens.length > 0 && files.length > 0);
  assert.deepEqual(hits, []);
});
