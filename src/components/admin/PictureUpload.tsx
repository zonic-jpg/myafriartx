import { useState } from "react";
import { pmUploadImage } from "@/lib/portraitmasters";

const btnGhost = "inline-flex min-h-10 items-center justify-center rounded-md border border-border px-4 py-2 text-sm font-medium disabled:opacity-60";

/**
 * A picture chosen from the admin's own device. It is uploaded to the site's storage and its address is
 * placed in the field, so a picture no longer has to be online somewhere first.
 */
export function PictureUpload({ value, onChange, name, wide }: { value: string; onChange: (url: string) => void; name: string; wide?: boolean }) {
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const pick = async (file: File | undefined) => {
    if (!file) return;
    setBusy(true); setErr("");
    try { onChange(await pmUploadImage(file, 15)); } catch (e) { setErr((e as Error).message); } finally { setBusy(false); }
  };
  return (
    <div className="flex flex-wrap items-center gap-2" data-pm-picture={name}>
      {value ? <img src={value} alt="" className={`${wide ? "h-14 w-24" : "h-12 w-12"} rounded-none border border-border bg-background object-contain`} /> : null}
      <label className={`${btnGhost} cursor-pointer`} aria-disabled={busy}>
        {busy ? "Uploading…" : value ? "Change picture" : "Choose a picture from this device"}
        <input type="file" accept="image/jpeg,image/png,image/webp" className="sr-only" disabled={busy} data-pm-picture-file={name}
          onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ""; void pick(f); }} />
      </label>
      {value ? <button type="button" className={btnGhost} disabled={busy} data-pm-picture-remove={name} onClick={() => onChange("")}>Remove picture</button> : null}
      {err ? <p role="alert" className="basis-full text-xs text-destructive" data-pm-picture-error={name}>{err}</p> : null}
    </div>
  );
}
