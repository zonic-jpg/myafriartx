import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const sql = readFileSync(
  new URL("../supabase/migrations/20261222120000_claim_storage_key_not_token.sql", import.meta.url),
  "utf8",
);
const original = readFileSync(
  new URL("../supabase/migrations/20261222090000_artist_loader.sql", import.meta.url),
  "utf8",
);
const claimPage = readFileSync(new URL("../src/routes/claim.tsx", import.meta.url), "utf8");
const studio = readFileSync(new URL("../src/components/admin/ArtistLoaderAdmin.tsx", import.meta.url), "utf8");
const loader = readFileSync(new URL("../src/lib/artist-loader.ts", import.meta.url), "utf8");

function loadIntakeHelpers() {
  const start = loader.indexOf("export function intakeFolderFromUrl");
  const end = loader.indexOf("/** Upload one prepared photo");
  const sliced = loader
    .slice(start, end)
    .replaceAll("export ", "")
    .replace(/: string/g, "");
  return new Function(`${sliced}; return { intakeFolderFromUrl, intakeUploadPath };`)() as {
    intakeFolderFromUrl: (url: string) => string;
    intakeUploadPath: (storageKey: string) => string;
  };
}

describe("artist claim photos do not publish the secret link", () => {
  it("treats a published photo URL folder as storage_key, not the claim token", () => {
    const token = "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa";
    const folder = "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb";
    const { intakeFolderFromUrl, intakeUploadPath } = loadIntakeHelpers();
    const publicUrl = `https://proj.supabase.co/storage/v1/object/public/artist-intake/${folder}/123-ab.jpg`;
    expect(intakeFolderFromUrl(publicUrl)).toBe(folder);
    expect(intakeFolderFromUrl(publicUrl)).not.toBe(token);
    const path = intakeUploadPath(folder);
    expect(path.startsWith(`${folder}/`)).toBe(true);
    expect(path.includes(token)).toBe(false);
  });

  it("refuses a folder that looks like a path", () => {
    const { intakeUploadPath } = loadIntakeHelpers();
    expect(() => intakeUploadPath("")).toThrow();
    expect(() => intakeUploadPath("abc/../other")).toThrow();
  });

  it("keeps photo folders on storage_key and retires leaked tokens", () => {
    expect(sql).toMatch(/set storage_key = token/);
    expect(sql).toMatch(/set token = replace\(gen_random_uuid/);
    expect(sql).toMatch(/where token = storage_key/);
    expect(sql).toMatch(/c\.storage_key/);
    expect(sql).not.toMatch(/artist-intake\/' \|\| c\.token/);
    expect(sql).toMatch(/'folder', c\.storage_key/);
    expect(sql).toMatch(/aclaim_folder_ok/);
    expect(sql).toMatch(/storage_key <> token/);
    expect(original).toMatch(/artist-intake\/' \|\| c\.token/);
  });

  it("claim page and admin studio upload into the public folder, not the link token", () => {
    expect(claimPage).toMatch(/uploadIntake\(claim\.folder/);
    expect(claimPage).not.toMatch(/uploadIntake\(token/);
    expect(studio).toMatch(/uploadIntake\(c\.storage_key/);
    expect(studio).not.toMatch(/uploadIntake\(c\.token/);
    expect(loader).toMatch(/intakeUploadPath\(storageKey\)/);
  });
});
