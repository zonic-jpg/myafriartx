import { EnlargeableImage } from "@/components/EnlargeableImage";
import { SiteNav } from "@/components/SiteNav";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useServerFn } from "@tanstack/react-start";
import { fallback, zodValidator } from "@tanstack/zod-adapter";
import { useEffect, useMemo, useRef, useState } from "react";
import { z } from "zod";
import { supabase } from "@/integrations/supabase/client";
import { recordEntryClick } from "@/lib/entry-clicks.functions";
import { useSessionId } from "@/hooks/use-session-id";
import { localImageForKey } from "@/lib/local-image-assets";
import {
  listListings,
  createListing,
  closeListing,
  openThread,
  listMyThreads,
  getThread,
  sendMessage,
  deleteMessage,
  requestBrokerage,
  makeLoungeOffer,
  answerLoungeOffer,
} from "@/lib/lounge.functions";
import { getThreadEscrow } from "@/lib/escrow.functions";
import { initializePayment } from "@/lib/payments.functions";
import { toast } from "sonner";
import { fileToUploadBlob } from "@/components/image-dropzone";

// The lounge: owners put works up privately for offers, any day. No auction clock.
// Members appear to each other by a code, never by name. A price is agreed with a real offer,
// and that agreed price is what the handover and the payment use.

const loungeSearchSchema = z.object({
  tab: fallback(z.enum(["sell", "buy", "threads"]), "sell").default("sell"),
});

export const Route = createFileRoute("/lounge")({
  validateSearch: zodValidator(loungeSearchSchema),
  head: () => ({
    meta: [
      { title: "The Art Lounge — MyAfriArt" },
      {
        name: "description",
        content:
          "A private room for members. Owners put works up for offers any day, buyers make an offer, and MyAfriArt sees the handover through.",
      },
      { property: "og:title", content: "The Art Lounge — MyAfriArt" },
      { property: "og:description", content: "A private room where members offer and buy works, any day." },
    ],
  }),
  component: LoungePage,
});

type Listing = Awaited<ReturnType<typeof listListings>>[number];
type ThreadDetail = Awaited<ReturnType<typeof getThread>>;
type ThreadSummary = Awaited<ReturnType<typeof listMyThreads>>[number];
type Tab = "sell" | "buy" | "threads";

const BTN = "inline-flex min-h-11 items-center justify-center bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50";
const BTN_LINE = "inline-flex min-h-11 items-center justify-center border border-foreground bg-background px-4 text-sm font-semibold text-foreground disabled:opacity-50";
const BTN_RED = "inline-flex min-h-11 items-center justify-center border border-red-700 bg-background px-4 text-sm font-semibold text-red-700 disabled:opacity-50";
const FIELD = "h-11 w-full border border-border bg-background px-3 text-base text-foreground outline-none focus:border-foreground";
const EYEBROW = "text-xs font-semibold uppercase tracking-[0.18em] text-muted-foreground";

/** ₦1,800,000 · US$2,500 · GBP 900 */
function money(currency: string | null | undefined, amount: number | string | null | undefined): string {
  const v = Number(amount);
  if (amount == null || amount === "" || !Number.isFinite(v)) return "";
  const c = String(currency || "NGN").trim().toUpperCase();
  const n = Math.round(v).toLocaleString("en-NG");
  return c === "NGN" ? `₦${n}` : c === "USD" ? `US$${n}` : `${c} ${n}`;
}

const friendly = (e: unknown, fallbackText = "Something went wrong. Please try again.") =>
  e instanceof Error && /^[A-Z][^{}<>]{3,240}$/.test(e.message) ? e.message : fallbackText;

/** Chat lines the offer buttons write, shown as notes rather than as ordinary messages. */
const isOfferNote = (body: string) => /^(Offer: |Counter-offer: |Accepted the offer of |Declined the offer of |Withdrew the offer of )/.test(body);

function LoungePage() {
  const search = Route.useSearch();
  const [authed, setAuthed] = useState<boolean | null>(null);
  const [userId, setUserId] = useState<string | null>(null);
  const navigate = useNavigate();
  const sessionId = useSessionId();
  const recordClick = useServerFn(recordEntryClick);

  useEffect(() => {
    const { data: sub } = supabase.auth.onAuthStateChange((_e, s) => {
      setAuthed(!!s);
      setUserId(s?.user?.id ?? null);
    });
    supabase.auth.getSession().then(({ data }) => {
      setAuthed(!!data.session);
      setUserId(data.session?.user?.id ?? null);
    });
    return () => sub.subscription.unsubscribe();
  }, []);

  return (
    <div className="min-h-screen bg-background text-foreground" data-lounge>
      <SiteNav tone="plain" />
      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <header className="flex flex-wrap items-end justify-between gap-4">
          <div className="max-w-2xl">
            <p className={EYEBROW}>The Art Lounge · always open</p>
            <h1 className="mt-2 font-display text-3xl sm:text-4xl">Works offered privately, any day.</h1>
            <p className="mt-3 text-sm leading-relaxed text-muted-foreground sm:text-base">
              Owners put a work up for offers. There is no auction and no clock. Make an offer, agree a price, and MyAfriArt sees the
              handover through.
            </p>
          </div>
          <Link
            to="/studio"
            className="text-sm font-semibold underline underline-offset-4"
            onClick={() => {
              if (!sessionId) return;
              recordClick({
                data: { entry_point: "stage_virtually", location: "lounge_header", session_id: sessionId, user_id: userId },
              }).catch(() => {});
            }}
          >
            See a work on your wall →
          </Link>
        </header>

        <LoungeGuide />

        {authed === null ? (
          <p className="py-16 text-center text-muted-foreground">Opening the lounge…</p>
        ) : !authed ? (
          <SignInGate onSignIn={() => navigate({ to: "/login" })} />
        ) : (
          <LoungeInterior initialTab={search.tab} />
        )}
      </main>
    </div>
  );
}

// ---------- The lounge in plain words ----------

type Who = "sell" | "buy" | "look";
const GUIDE_TABS: { key: Who; label: string }[] = [
  { key: "buy", label: "I want to buy" },
  { key: "sell", label: "I want to sell" },
  { key: "look", label: "I am just looking" },
];
const GUIDE: Record<Who, [string, string][]> = {
  buy: [
    ["Browse the works", "Under For sale you see each work, its picture, and the price the owner is asking."],
    ["Make an offer", "Press Make an offer and type an amount. You can offer the asking price or less."],
    ["The owner answers", "The owner can accept, decline, or come back with a different price. You answer in the same way."],
    ["A price is agreed", "Once one side accepts, the price is fixed. Neither side can change it."],
    ["Ask for a safe handover", "MyAfriArt checks the work, arranges delivery with tracking, and issues a certificate."],
    ["Pay into safekeeping", "Your money is held by MyAfriArt and passed to the owner only after the work reaches you."],
  ],
  sell: [
    ["Post your work", "Add a picture, a title, the price you are asking, and anything a buyer should know about its history and condition."],
    ["You stay private", "Other members see you as a code such as Collector 4F2A. Your name is not shown."],
    ["Offers come to you", "You are told in My conversations. Accept, decline, or reply with your own price."],
    ["A price is agreed", "Once one side accepts, the price is fixed and the handover can begin."],
    ["MyAfriArt sees it through", "We check the work, arrange delivery and issue a certificate. The buyer's money is held until delivery."],
    ["Want a way back to the work?", "You can sell with a buyback instead: the buyer owns the work, and you keep a way to buy it back at a set price by a set date."],
  ],
  look: [
    ["Members only", "The lounge is for signed-in members. Joining is free."],
    ["Two lists", "For sale shows works owners are offering. Wanted shows works members are looking for."],
    ["No clock", "Unlike the auction, nothing here ends at a set time. A work stays until its owner closes it or it is sold."],
    ["Who is who", "Members appear as codes such as Collector 4F2A, never by name."],
    ["Ask before you offer", "Press Ask a question on any work. The chat is private between you and the owner."],
  ],
};

function LoungeGuide() {
  const [who, setWho] = useState<Who>("buy");
  const [open, setOpen] = useState(false);
  return (
    <section className="mt-6 border border-border" data-lounge-guide aria-label="How the lounge works">
      <button
        type="button"
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left"
        aria-expanded={open}
        data-lounge-guide-toggle
        onClick={() => setOpen((v) => !v)}
      >
        <span className="text-sm font-semibold">How the lounge works, step by step</span>
        <span className="text-sm text-muted-foreground">{open ? "Hide" : "Show"}</span>
      </button>
      {open && (
        <div className="border-t border-border px-4 py-4">
          <div className="flex flex-wrap gap-2" role="tablist">
            {GUIDE_TABS.map((t) => (
              <button
                key={t.key}
                type="button"
                role="tab"
                aria-selected={who === t.key}
                data-lounge-guide-tab={t.key}
                onClick={() => setWho(t.key)}
                className={`min-h-11 border px-4 text-sm font-semibold ${who === t.key ? "border-foreground bg-primary text-primary-foreground" : "border-border bg-background text-foreground"}`}
              >
                {t.label}
              </button>
            ))}
          </div>
          <ol className="mt-4 grid gap-3 sm:grid-cols-2" data-lounge-guide-steps>
            {GUIDE[who].map(([head, text], i) => (
              <li key={head} className="flex gap-3" data-lounge-guide-step>
                <span className="flex h-7 w-7 flex-none items-center justify-center bg-primary text-xs font-bold text-primary-foreground">{i + 1}</span>
                <span className="text-sm leading-relaxed">
                  <b className="block">{head}</b>
                  <span className="text-muted-foreground">{text}</span>
                </span>
              </li>
            ))}
          </ol>
          {who === "sell" && <BuybackNote className="mt-4" />}
        </div>
      )}
    </section>
  );
}

/** A reminder to both sides that a sale can carry a way back to the work. */
function BuybackNote({ className = "", who = "seller" }: { className?: string; who?: "seller" | "buyer" | "both" }) {
  return (
    <div className={`border-l-4 border-foreground bg-muted/60 px-4 py-3 text-sm leading-relaxed ${className}`} data-buyback-note>
      <b className="block">A buyback is worth exploring</b>
      {who === "buyer"
        ? "The owner may want a way back to this work one day. You can agree a buyback: you own the work now, and the owner may buy it back at a price and by a date you both set today."
        : who === "both"
          ? "If the owner would like a way back to this work, the two of you can agree a buyback: the buyer owns the work now, and the owner may buy it back at a price and by a date you both set today."
          : "Selling to release cash, but hoping to own the work again? You can sell with a buyback: the buyer owns the work now, and you may buy it back at a price and by a date you both set today."}{" "}
      It is a sale, not a loan: nothing is owed and no interest is charged.{" "}
      <Link to="/buyback" className="font-semibold underline underline-offset-4">How a buyback works →</Link>
    </div>
  );
}

function SignInGate({ onSignIn }: { onSignIn: () => void }) {
  return (
    <div className="mx-auto mt-10 max-w-xl border border-border p-8 text-center" data-lounge-gate>
      <h2 className="font-display text-2xl">Members only</h2>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        The lounge is for members buying or selling art privately. Sign in to see the works on offer, make an offer, and chat with an
        owner in private. Joining is free.
      </p>
      <button type="button" className={`${BTN} mt-5`} onClick={onSignIn}>
        Sign in to enter
      </button>
    </div>
  );
}

function LoungeInterior({ initialTab }: { initialTab: Tab }) {
  const fetchListings = useServerFn(listListings);
  const fetchThreads = useServerFn(listMyThreads);
  const openThreadFn = useServerFn(openThread);
  const closeListingFn = useServerFn(closeListing);
  const [tab, setTab] = useState<Tab>("sell");
  const [listings, setListings] = useState<Listing[] | null>(null);
  const [threads, setThreads] = useState<ThreadSummary[]>([]);
  const [activeThreadId, setActiveThreadId] = useState<string | null>(null);
  const [startWithOffer, setStartWithOffer] = useState(false);
  const [showCreate, setShowCreate] = useState<null | "sell" | "buy">(null);
  const [me, setMe] = useState<string | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab]);
  useEffect(() => {
    supabase.auth.getUser().then(({ data }) => setMe(data.user?.id ?? null));
  }, []);

  const refreshListings = () => {
    fetchListings({ data: { type: tab === "threads" ? "all" : tab } })
      .then(setListings)
      .catch(() => setListings([]));
  };
  const refreshThreads = () => {
    fetchThreads()
      .then(setThreads)
      .catch(() => {});
  };
  useEffect(() => {
    if (tab === "threads") refreshThreads();
    else refreshListings();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tab]);

  const filtered = useMemo(() => (listings ?? []).filter((l) => tab === "threads" || l.type === tab), [listings, tab]);

  const start = async (listingId: string, withOffer: boolean) => {
    try {
      const { id } = await openThreadFn({ data: { listing_id: listingId } });
      setStartWithOffer(withOffer);
      setActiveThreadId(id);
      setTab("threads");
      refreshThreads();
      window.scrollTo({ top: 0, behavior: "smooth" });
    } catch (e) {
      toast.error(friendly(e));
    }
  };

  return (
    <div className="mt-6" data-lounge-inside>
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-3">
        <div className="flex flex-wrap gap-2" role="tablist">
          {(
            [
              ["sell", "For sale"],
              ["buy", "Wanted"],
              ["threads", "My conversations"],
            ] as const
          ).map(([k, label]) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={tab === k}
              data-lounge-tab={k}
              onClick={() => setTab(k)}
              className={`min-h-11 border px-4 text-sm font-semibold ${tab === k ? "border-foreground bg-primary text-primary-foreground" : "border-border bg-background text-foreground"}`}
            >
              {label}
            </button>
          ))}
        </div>
        {tab !== "threads" && (
          <button type="button" className={BTN_LINE} data-lounge-post={tab} onClick={() => setShowCreate(tab)}>
            {tab === "sell" ? "+ Put a work up for offers" : "+ Say what you are looking for"}
          </button>
        )}
      </div>

      {tab !== "threads" && (
        <ListingGrid
          loading={listings === null}
          listings={filtered}
          kind={tab}
          me={me}
          onOffer={(id) => void start(id, true)}
          onAsk={(id) => void start(id, false)}
          onClose={async (id) => {
            try {
              await closeListingFn({ data: { id } });
              refreshListings();
              toast.success("Your listing is closed.");
            } catch (e) {
              toast.error(friendly(e));
            }
          }}
        />
      )}

      {tab === "threads" && (
        <div className="mt-5 grid gap-5 lg:grid-cols-[320px_minmax(0,1fr)]">
          <aside className={activeThreadId ? "hidden lg:block" : ""}>
            <ThreadList threads={threads} activeId={activeThreadId} onPick={(id) => { setStartWithOffer(false); setActiveThreadId(id); }} />
          </aside>
          <section className={activeThreadId ? "" : "hidden lg:block"}>
            {activeThreadId ? (
              <ThreadView
                key={activeThreadId}
                threadId={activeThreadId}
                focusOffer={startWithOffer}
                onChanged={refreshThreads}
                onBack={() => setActiveThreadId(null)}
              />
            ) : (
              <p className="border border-dashed border-border p-8 text-center text-sm text-muted-foreground">
                Choose a conversation on the left. To start a new one, open For sale or Wanted and press Make an offer or Ask a question.
              </p>
            )}
          </section>
        </div>
      )}

      {showCreate && (
        <CreateListingModal
          kind={showCreate}
          onClose={() => setShowCreate(null)}
          onCreated={() => {
            setShowCreate(null);
            refreshListings();
          }}
        />
      )}
    </div>
  );
}

function ListingGrid({
  listings,
  loading,
  kind,
  me,
  onOffer,
  onAsk,
  onClose,
}: {
  listings: Listing[];
  loading: boolean;
  kind: "sell" | "buy";
  me: string | null;
  onOffer: (id: string) => void;
  onAsk: (id: string) => void;
  onClose: (id: string) => void;
}) {
  if (loading) return <p className="py-12 text-center text-sm text-muted-foreground">Loading…</p>;
  if (!listings.length)
    return (
      <p className="mt-5 border border-dashed border-border p-8 text-center text-sm text-muted-foreground" data-lounge-empty>
        {kind === "sell" ? "No work is on offer just now. Be the first to put one up." : "Nobody has posted a request yet."}
      </p>
    );
  return (
    <ul className="mt-5 grid gap-5 sm:grid-cols-2 lg:grid-cols-3" data-lounge-grid>
      {listings.map((l, index) => {
        const mine = l.member_id === me;
        const price = money(l.currency, l.price);
        return (
          <li key={l.id} className="flex flex-col border border-border bg-background" data-lounge-card={l.id}>
            <div className="relative aspect-[4/3] overflow-hidden bg-muted">
              <EnlargeableImage
                src={l.image_url || localImageForKey(l.id || l.title, index)}
                alt={l.title}
                className="h-full w-full object-cover"
              />
              <div className="pointer-events-none absolute left-2 top-2 flex gap-1.5">
                <span className="bg-primary px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-primary-foreground">
                  {l.type === "sell" ? "For sale" : "Wanted"}
                </span>
                {(l as { is_demo?: boolean }).is_demo && (
                  <span className="border border-border bg-background px-2 py-1 text-[11px] font-bold uppercase tracking-wider text-foreground" data-lounge-sample>
                    Sample
                  </span>
                )}
              </div>
            </div>
            <div className="flex flex-1 flex-col p-4">
              <h3 className="font-display text-lg leading-snug">{l.title}</h3>
              <p className="mt-1 text-xs text-muted-foreground" data-lounge-owner>
                {mine ? "Your listing" : l.member_name}
                {l.medium ? ` · ${l.medium}` : ""}
              </p>
              <p className="mt-3 text-base font-semibold" data-lounge-price>
                {price ? `${l.type === "sell" ? "Asking" : "Budget up to"} ${price}` : l.type === "sell" ? "Open to offers" : "Budget open"}
              </p>
              {l.notes && <p className="mt-2 line-clamp-3 text-sm leading-relaxed text-muted-foreground">{l.notes}</p>}
              <div className="mt-auto flex flex-wrap gap-2 pt-4">
                {mine ? (
                  <button type="button" className={BTN_LINE} data-lounge-close onClick={() => onClose(l.id)}>
                    Close this listing
                  </button>
                ) : (
                  <>
                    <button type="button" className={BTN} data-lounge-offer-open onClick={() => onOffer(l.id)}>
                      {l.type === "sell" ? "Make an offer" : "Offer your work"}
                    </button>
                    <button type="button" className={BTN_LINE} data-lounge-ask onClick={() => onAsk(l.id)}>
                      Ask a question
                    </button>
                  </>
                )}
              </div>
            </div>
          </li>
        );
      })}
    </ul>
  );
}

function ThreadList({ threads, activeId, onPick }: { threads: ThreadSummary[]; activeId: string | null; onPick: (id: string) => void }) {
  if (!threads.length)
    return <p className="border border-dashed border-border p-6 text-sm text-muted-foreground">You have no conversations yet.</p>;
  return (
    <ul className="grid gap-2" data-lounge-threads>
      {threads.map((t) => (
        <li key={t.id}>
          <button
            type="button"
            data-lounge-thread-pick={t.id}
            onClick={() => onPick(t.id)}
            className={`w-full border px-4 py-3 text-left ${activeId === t.id ? "border-foreground bg-muted/60" : "border-border bg-background"}`}
          >
            <div className="text-sm font-semibold">{t.listing?.title ?? "(listing closed)"}</div>
            <div className="mt-0.5 text-xs text-muted-foreground">
              with {t.other_name} · you are the {t.you_are}
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

function CreateListingModal({ kind, onClose, onCreated }: { kind: "sell" | "buy"; onClose: () => void; onCreated: () => void }) {
  const create = useServerFn(createListing);
  const [title, setTitle] = useState("");
  const [medium, setMedium] = useState("");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("NGN");
  const [notes, setNotes] = useState("");
  const [imageFile, setImageFile] = useState<File | null>(null);
  const [imagePreview, setImagePreview] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const onPickImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0] ?? null;
    setImageFile(f);
    setImagePreview((prev) => {
      if (prev) URL.revokeObjectURL(prev);
      return f ? URL.createObjectURL(f) : null;
    });
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      let image_url: string | null = null;
      if (imageFile) {
        const { data: auth } = await supabase.auth.getUser();
        const uid = auth.user?.id;
        if (!uid) throw new Error("Sign in again to upload a photo.");
        // Large phone photos are resized first so the upload is quick and within the bucket limit.
        const prepared = await fileToUploadBlob(imageFile);
        const path = `${uid}/${crypto.randomUUID()}.${prepared.ext}`;
        const { error: uploadError } = await supabase.storage
          .from("listings")
          .upload(path, prepared.blob, { contentType: prepared.contentType, upsert: false });
        if (uploadError) throw new Error("The photo could not be uploaded. Please try a smaller one.");
        const { data: pub } = supabase.storage.from("listings").getPublicUrl(path);
        image_url = pub.publicUrl;
      }
      const payload = {
        type: kind,
        title: title.trim(),
        medium: medium.trim() || null,
        price: price.trim() !== "" && Number.isFinite(Number(price)) && Number(price) > 0 ? Number(price) : null,
        currency: currency === "USD" ? "USD" : "NGN",
        notes: notes.trim() || null,
        image_url,
      };
      if (!payload.title) throw new Error("Please give the work a title.");
      try {
        await create({ data: payload });
      } catch (serverErr) {
        // Server function unavailable: post directly. Row-level security still
        // restricts the insert to the signed-in member's own listings.
        console.warn("createListing server function failed, posting directly:", serverErr);
        const { data: auth2 } = await supabase.auth.getUser();
        const memberId = auth2.user?.id;
        if (!memberId) throw new Error("Please sign in again to post.");
        const { error: insertError } = await supabase.from("listings").insert({ ...payload, member_id: memberId });
        if (insertError) throw new Error("Your listing could not be posted. Please try again.");
      }
      toast.success(kind === "sell" ? "Your work is now in the lounge." : "Your request is now in the lounge.");
      onCreated();
    } catch (err) {
      toast.error(friendly(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/50 sm:items-center" onClick={onClose}>
      <form
        className="max-h-[94dvh] w-full max-w-lg overflow-y-auto bg-background p-5 text-foreground sm:p-6"
        onClick={(e) => e.stopPropagation()}
        onSubmit={submit}
        data-lounge-create={kind}
      >
        <h3 className="font-display text-2xl">{kind === "sell" ? "Put a work up for offers" : "Say what you are looking for"}</h3>
        <p className="mt-1 text-sm text-muted-foreground">
          {kind === "sell"
            ? "Members will see the work and your asking price. They will not see your name."
            : "Owners who have such a work can offer it to you. They will not see your name."}
        </p>

        <label className="mt-4 block text-sm font-semibold">{kind === "sell" ? "Title of the work" : "What are you looking for?"}</label>
        <input required className={`${FIELD} mt-1`} value={title} onChange={(e) => setTitle(e.target.value)} data-lounge-create-title />

        <label className="mt-4 block text-sm font-semibold">Photo {kind === "sell" ? "of the work" : "(if you have an example)"}</label>
        <input type="file" accept="image/*" onChange={onPickImage} className="mt-1 block w-full text-sm" />
        {imagePreview && (
          <div className="mt-2 aspect-[4/3] overflow-hidden bg-muted">
            <img src={imagePreview} alt="The photo you chose" className="h-full w-full object-cover" />
          </div>
        )}

        <label className="mt-4 block text-sm font-semibold">What it is made of</label>
        <input className={`${FIELD} mt-1`} value={medium} onChange={(e) => setMedium(e.target.value)} placeholder="For example: oil on canvas" />

        <label className="mt-4 block text-sm font-semibold">{kind === "sell" ? "Price you are asking" : "The most you would pay"}</label>
        <div className="mt-1 grid grid-cols-[1fr_110px] gap-2">
          <input className={FIELD} value={price} onChange={(e) => setPrice(e.target.value)} type="number" min="0" inputMode="numeric" placeholder="Leave empty if open" data-lounge-create-price />
          <select className={FIELD} value={currency} onChange={(e) => setCurrency(e.target.value)} aria-label="Currency">
            <option value="NGN">Naira ₦</option>
            <option value="USD">US dollars</option>
          </select>
        </div>
        <p className="mt-1 text-xs text-muted-foreground">{kind === "sell" ? "Leave it empty to invite offers." : "Leave it empty if you would rather hear a price."}</p>

        <label className="mt-4 block text-sm font-semibold">Anything a {kind === "sell" ? "buyer" : "seller"} should know</label>
        <textarea
          className="mt-1 w-full border border-border bg-background px-3 py-2 text-base outline-none focus:border-foreground"
          value={notes}
          onChange={(e) => setNotes(e.target.value)}
          placeholder={kind === "sell" ? "Where the work came from, who owned it before, its condition, any papers you hold." : "Artist, period, size, or anything else that matters to you."}
          rows={3}
        />

        {kind === "sell" && <BuybackNote className="mt-4" />}

        <div className="mt-5 flex flex-wrap justify-end gap-2">
          <button type="button" className={BTN_LINE} onClick={onClose}>
            Cancel
          </button>
          <button className={BTN} disabled={busy} data-lounge-create-post>
            {busy ? "Posting…" : "Post to the lounge"}
          </button>
        </div>
      </form>
    </div>
  );
}

const HANDOVER: Record<string, string> = {
  requested: "Asked for. The MyAfriArt team will confirm shortly.",
  accepted: "Confirmed. We are arranging to check the work.",
  rejected: "We could not take this one on. Send a message if you would like to know why.",
  verified: "The work has been checked.",
  in_transit: "The work is on its way.",
  delivered: "The work has been delivered.",
  certified: "Delivered, and the certificate has been issued.",
  closed: "Completed.",
};
const HELD: Record<string, string> = {
  held: "held safely by MyAfriArt until the work is delivered",
  released: "passed to the owner",
  refunded: "returned to the buyer",
};

function ThreadView({ threadId, focusOffer, onChanged, onBack }: { threadId: string; focusOffer: boolean; onChanged: () => void; onBack: () => void }) {
  const fetchThread = useServerFn(getThread);
  const send = useServerFn(sendMessage);
  const delMsg = useServerFn(deleteMessage);
  const reqBroker = useServerFn(requestBrokerage);
  const fetchEscrow = useServerFn(getThreadEscrow);
  const payFn = useServerFn(initializePayment);
  const makeOffer = useServerFn(makeLoungeOffer);
  const answerOffer = useServerFn(answerLoungeOffer);
  const [detail, setDetail] = useState<ThreadDetail | null>(null);
  const [failed, setFailed] = useState(false);
  const [escrow, setEscrow] = useState<Record<string, unknown> | null>(null);
  const [body, setBody] = useState("");
  const [amount, setAmount] = useState("");
  const [countering, setCountering] = useState(false);
  const [busy, setBusy] = useState(false);
  const [confirmDel, setConfirmDel] = useState<string | null>(null);
  const offerInput = useRef<HTMLInputElement>(null);

  const refresh = () =>
    fetchThread({ data: { thread_id: threadId } })
      .then((d) => {
        setDetail(d);
        setFailed(false);
      })
      .catch(() => setFailed(true));
  const refreshEscrow = () =>
    fetchEscrow({ data: { threadId } })
      .then(setEscrow)
      .catch(() => setEscrow(null));

  useEffect(() => {
    void refresh();
    void refreshEscrow();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  useEffect(() => {
    const ch = supabase.channel(`thread:${threadId}`);
    for (const table of ["messages", "broker_requests", "lounge_offers"]) {
      ch.on("postgres_changes" as never, { event: "*", schema: "public", table, filter: `thread_id=eq.${threadId}` } as never, () => void refresh());
    }
    ch.subscribe();
    return () => {
      supabase.removeChannel(ch);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [threadId]);

  const loaded = !!detail;
  useEffect(() => {
    if (loaded && focusOffer) offerInput.current?.focus();
  }, [loaded, focusOffer]);

  if (failed && !detail) return <p className="border border-border p-6 text-sm text-muted-foreground">This conversation could not be opened. Please try again.</p>;
  if (!detail) return <p className="p-6 text-sm text-muted-foreground">Loading…</p>;

  const { listing, messages, broker_request, other_name, open_offer, agreed, fee_percent } = detail;
  const meId = detail.me;
  const isBuyer = detail.thread.you_are === "buyer";
  const cur = agreed?.currency || open_offer?.currency || listing?.currency || "NGN";
  const asking = money(listing?.currency, listing?.price);
  const canPay = isBuyer && !!agreed && !escrow;
  const handoverOpen = !!broker_request && !["rejected", "closed"].includes(broker_request.status);

  const act = async (fn: () => Promise<unknown>, done?: string) => {
    setBusy(true);
    try {
      await fn();
      if (done) toast.success(done);
      setAmount("");
      setCountering(false);
      await refresh();
      onChanged();
    } catch (e) {
      toast.error(friendly(e));
    } finally {
      setBusy(false);
    }
  };
  const typed = Number(amount);
  const typedOk = Number.isFinite(typed) && typed > 0;

  const onPay = async () => {
    setBusy(true);
    try {
      const res = await payFn({
        data: { purpose: "artwork_purchase", metadata: { escrow: "true", thread_id: threadId, title: listing?.title ?? "" } },
      });
      if (res.authorizationUrl) window.location.href = res.authorizationUrl;
    } catch (e) {
      toast.error(friendly(e, "The payment could not be started. Please try again."));
    } finally {
      setBusy(false);
    }
  };

  const onSend = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!body.trim()) return;
    const text = body;
    setBody("");
    try {
      await send({ data: { thread_id: threadId, body: text } });
      await refresh();
      onChanged();
    } catch (err) {
      toast.error(friendly(err));
      setBody(text);
    }
  };

  return (
    <div className="border border-border" data-lounge-thread={threadId}>
      <header className="border-b border-border p-4">
        <button type="button" className="mb-3 text-sm font-semibold underline underline-offset-4 lg:hidden" onClick={onBack} data-lounge-thread-back>
          ← All conversations
        </button>
        <div className="flex gap-3">
          <div className="h-20 w-20 flex-none overflow-hidden bg-muted">
            <img src={listing?.image_url || localImageForKey(listing?.id || listing?.title || "lounge", 0)} alt="" className="h-full w-full object-cover" />
          </div>
          <div className="min-w-0">
            <h2 className="font-display text-xl leading-snug">{listing?.title ?? "(listing closed)"}</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              With {other_name} · you are the {detail.thread.you_are}
            </p>
            {listing && (
              <p className="mt-1 text-sm">
                {listing.type === "sell" ? (asking ? `Asking ${asking}` : "Open to offers") : asking ? `Budget up to ${asking}` : "Budget open"}
              </p>
            )}
          </div>
        </div>
      </header>

      <section className="border-b border-border p-4" data-offer-panel data-state={agreed ? "agreed" : open_offer ? (open_offer.mine ? "waiting" : "answer") : "none"}>
        {agreed ? (
          <div data-agreed>
            <p className={EYEBROW}>Price agreed</p>
            <p className="mt-1 font-display text-2xl">{money(agreed.currency, agreed.amount)}</p>
            <p className="mt-1 text-sm text-muted-foreground">This price is fixed. It is the amount used for the handover and the payment.</p>

            <ol className="mt-4 grid gap-3">
              <li className="border border-border p-3" data-handover>
                <b className="block text-sm">Step 1 · A safe handover by MyAfriArt</b>
                <p className="mt-1 text-sm text-muted-foreground">
                  We check the work, arrange delivery with tracking, and issue a certificate. Fee: {fee_percent}% of the agreed price (
                  {money(cur, (agreed.amount * fee_percent) / 100)}).
                </p>
                {handoverOpen || broker_request ? (
                  <p className="mt-2 text-sm font-semibold" data-handover-state={broker_request?.status}>
                    {HANDOVER[broker_request?.status ?? ""] ?? "In progress."}
                    {broker_request?.carrier ? ` Carrier: ${broker_request.carrier} ${broker_request.tracking_ref ?? ""}` : ""}
                  </p>
                ) : null}
                {broker_request?.certificate_url && (
                  <a href={broker_request.certificate_url} target="_blank" rel="noreferrer" className="mt-2 inline-block text-sm font-semibold underline underline-offset-4">
                    Download the certificate
                  </a>
                )}
                {!handoverOpen && (
                  <button
                    type="button"
                    className={`${BTN} mt-3`}
                    disabled={busy}
                    data-handover-ask
                    onClick={() => void act(() => reqBroker({ data: { thread_id: threadId } }), "Asked for. The MyAfriArt team will confirm shortly.")}
                  >
                    Ask for a safe handover
                  </button>
                )}
              </li>
              <li className="border border-border p-3" data-safekeeping>
                <b className="block text-sm">Step 2 · The buyer pays into safekeeping</b>
                <p className="mt-1 text-sm text-muted-foreground">
                  The money is held by MyAfriArt and passed to the owner only after the work is delivered.
                  {cur === "USD" ? " The charge is made in naira at the day's rate." : ""}
                </p>
                {escrow ? (
                  <p className="mt-2 text-sm font-semibold" data-safekeeping-state>
                    ₦{Number(escrow.amount_ngn).toLocaleString("en-NG")} {HELD[String(escrow.status)] ?? String(escrow.status)}.
                  </p>
                ) : canPay ? (
                  <button type="button" className={`${BTN} mt-3`} disabled={busy} data-safekeeping-pay onClick={() => void onPay()}>
                    {busy ? "Please wait…" : `Pay ${money(agreed.currency, agreed.amount)} into safekeeping`}
                  </button>
                ) : (
                  <p className="mt-2 text-sm" data-safekeeping-wait>Waiting for the buyer to pay.</p>
                )}
              </li>
            </ol>
          </div>
        ) : open_offer && !open_offer.mine ? (
          <div data-offer-received>
            <p className={EYEBROW}>An offer for you</p>
            <p className="mt-1 font-display text-2xl">{money(open_offer.currency, open_offer.amount)}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              From {other_name}. Accept it to fix the price, reply with a different price, or decline.
            </p>
            {!countering ? (
              <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className={BTN} disabled={busy} data-offer-accept onClick={() => void act(() => answerOffer({ data: { offer_id: open_offer.id, action: "accept" } }), "Accepted. The price is agreed.")}>
                  Accept {money(open_offer.currency, open_offer.amount)}
                </button>
                <button type="button" className={BTN_LINE} disabled={busy} data-offer-counter-open onClick={() => setCountering(true)}>
                  Reply with a different price
                </button>
                <button type="button" className={BTN_RED} disabled={busy} data-offer-decline onClick={() => void act(() => answerOffer({ data: { offer_id: open_offer.id, action: "decline" } }), "Declined.")}>
                  Decline
                </button>
              </div>
            ) : (
              <div className="mt-3 flex flex-wrap items-end gap-2">
                <label className="min-w-40 flex-1 text-sm font-semibold">
                  Your price ({cur === "NGN" ? "₦" : cur})
                  <input className={`${FIELD} mt-1`} type="number" min="1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} data-offer-counter-input autoFocus />
                </label>
                <button type="button" className={BTN} disabled={busy || !typedOk} data-offer-counter-send onClick={() => void act(() => answerOffer({ data: { offer_id: open_offer.id, action: "counter", amount: typed } }), "Sent.")}>
                  Send {typedOk ? money(cur, typed) : "my price"}
                </button>
                <button type="button" className={BTN_LINE} disabled={busy} onClick={() => { setCountering(false); setAmount(""); }}>
                  Cancel
                </button>
              </div>
            )}
          </div>
        ) : open_offer ? (
          <div data-offer-waiting>
            <p className={EYEBROW}>Your offer</p>
            <p className="mt-1 font-display text-2xl">{money(open_offer.currency, open_offer.amount)}</p>
            <p className="mt-1 text-sm text-muted-foreground">Waiting for {other_name} to accept, decline, or reply with a different price.</p>
            <button type="button" className={`${BTN_RED} mt-3`} disabled={busy} data-offer-withdraw onClick={() => void act(() => answerOffer({ data: { offer_id: open_offer.id, action: "withdraw" } }), "Your offer was withdrawn.")}>
              Withdraw my offer
            </button>
          </div>
        ) : (
          <div data-offer-none>
            <p className={EYEBROW}>{isBuyer ? "Make an offer" : "Name your price"}</p>
            <p className="mt-1 text-sm text-muted-foreground">
              {isBuyer
                ? "Type the amount you would pay. The owner can accept, decline, or reply with a different price."
                : "Type the price you would accept. The buyer can accept, decline, or reply with a different price."}
            </p>
            <div className="mt-3 flex flex-wrap items-end gap-2">
              <label className="min-w-40 flex-1 text-sm font-semibold">
                Amount ({cur === "NGN" ? "₦" : cur})
                <input ref={offerInput} className={`${FIELD} mt-1`} type="number" min="1" inputMode="numeric" value={amount} onChange={(e) => setAmount(e.target.value)} data-offer-input />
              </label>
              <button type="button" className={BTN} disabled={busy || !typedOk} data-offer-send onClick={() => void act(() => makeOffer({ data: { thread_id: threadId, amount: typed } }), "Your offer was sent.")}>
                {isBuyer ? "Offer" : "Send"} {typedOk ? money(cur, typed) : ""}
              </button>
            </div>
          </div>
        )}
        {!agreed && listing?.type === "sell" && <BuybackNote className="mt-4" who={isBuyer ? "buyer" : "seller"} />}
      </section>

      <div className="max-h-[52vh] overflow-y-auto p-4" data-lounge-messages>
        <ul className="grid gap-2">
          {messages.map((m) => {
            const mine = m.sender_id === meId;
            const note = !m.deleted_at && isOfferNote(m.body);
            if (note)
              return (
                <li key={m.id} className="my-1 text-center text-xs text-muted-foreground" data-lounge-note>
                  <span className="inline-block border border-border bg-muted/60 px-3 py-1.5">
                    <b className="text-foreground">{mine ? "You" : other_name}</b> · {m.body}
                  </span>
                </li>
              );
            return (
              <li key={m.id} className={`flex ${mine ? "justify-end" : "justify-start"}`} data-lounge-msg>
                <div className={`max-w-[85%] px-3 py-2 text-sm leading-relaxed ${mine ? "bg-primary text-primary-foreground" : "border border-border bg-background"}`}>
                  {m.deleted_at ? <span className="italic opacity-70">This message was deleted</span> : <span className="whitespace-pre-wrap break-words">{m.body}</span>}
                  <div className={`mt-1 flex flex-wrap items-center gap-2 text-[11px] ${mine ? "text-primary-foreground/75" : "text-muted-foreground"}`}>
                    <span>{new Date(m.created_at).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" })}</span>
                    {mine && !m.deleted_at && confirmDel !== m.id && (
                      <button type="button" className="underline" onClick={() => setConfirmDel(m.id)}>
                        Delete
                      </button>
                    )}
                    {confirmDel === m.id && (
                      <>
                        <span>Delete for both of you?</span>
                        <button
                          type="button"
                          className="font-bold underline"
                          onClick={async () => {
                            setConfirmDel(null);
                            try {
                              await delMsg({ data: { message_id: m.id } });
                              await refresh();
                            } catch {
                              toast.error("That message could not be deleted. Please try again.");
                            }
                          }}
                        >
                          Yes, delete
                        </button>
                        <button type="button" className="underline" onClick={() => setConfirmDel(null)}>
                          Keep
                        </button>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
          {!messages.length && <p className="py-6 text-center text-sm text-muted-foreground">No messages yet. Say hello, or make an offer above.</p>}
        </ul>
      </div>

      <form onSubmit={onSend} className="flex gap-2 border-t border-border p-3">
        <input className={FIELD} value={body} onChange={(e) => setBody(e.target.value)} placeholder="Write a message…" aria-label="Write a message" data-lounge-msg-input />
        <button className={BTN} data-lounge-msg-send>
          Send
        </button>
      </form>
    </div>
  );
}
