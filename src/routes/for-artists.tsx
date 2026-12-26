import { createFileRoute, Link } from "@tanstack/react-router";
import { SiteNav } from "@/components/SiteNav";

export const Route = createFileRoute("/for-artists")({
  head: () => ({ meta: [{ title: "What artists get — MyAfriArt" }, { name: "description", content: "What an artist or gallery gets on MyAfriArt: collectors who save a work and return to decide, real engagement, enquiries and a clear report." }] }),
  component: ForArtistsPage,
});

const POINTS: { key: string; head: string; body: string }[] = [
  { key: "later", head: "Saved for the right moment",
    body: "A collector who likes a work parks it with one tap and keeps browsing. They return at a time they chose, ready to look properly and decide. Your work is never an interruption." },
  { key: "engagement", head: "Real engagement",
    body: "African art only, on one trusted platform. Every work has its own page and code, and you see how many people open each one." },
  { key: "feedback", head: "Enquiries that reach you",
    body: "Collectors ask about a work or its price from the work's own page. Questions come to you through the MyAfriArt team, and contact details stay private on both sides." },
  { key: "analytics", head: "A clear report",
    body: "See views, works opened, saves and returns for your page. The full report with drill-down is part of the paid plan." },
];
const STEPS = [
  ["See the page we prepared for you", "Built from your public work. You receive a private link by email or WhatsApp."],
  ["Accept the simple terms, or decline", "Nothing goes public without your agreement."],
  ["Sign in and make it yours", "Edit your write-up, portrait and works to your taste."],
  ["Add your works", "Listed free up to a set number of works. The paid plan lifts the limit and adds more."],
  ["Follow your report", "Views, saves, reminders, returns and enquiries, in one place."],
];
const MEASURES = [
  ["Views of your works", "How often each work is opened."],
  ["Saved for later", "People who parked a work to come back to."],
  ["Reminders set", "People who chose a time to look at it again."],
  ["Came back", "People who returned to a work from their Saved list."],
  ["Enquiries", "Questions about a work or its price."],
];

function ForArtistsPage() {
  return (
    <div data-for-brands className="min-h-screen bg-white text-zinc-900">
      <SiteNav tone="plain" />
      <main className="mx-auto max-w-5xl px-4">
        <section className="py-12 sm:py-16">
          <p className="text-xs font-semibold uppercase tracking-widest text-zinc-500">For artists and galleries</p>
          <h1 className="mt-2 max-w-3xl text-3xl font-semibold tracking-tight sm:text-5xl">Seen by collectors. Saved for the right moment.</h1>
          <p className="mt-4 max-w-2xl text-base text-zinc-700 sm:text-lg">
            MyAfriArt puts your work in front of people looking for African art. Those who like a piece save it and return when they are ready to decide. We add to your Instagram and website; we do not replace them.
          </p>
          <div className="mt-6 flex flex-wrap gap-3">
            <Link to="/artist-account" data-fb-cta className="inline-flex min-h-11 items-center bg-zinc-900 px-5 text-sm font-medium text-white">Open my artist account</Link>
            <a href="#how" className="inline-flex min-h-11 items-center border border-zinc-300 bg-white px-5 text-sm font-medium text-zinc-900">How it works</a>
          </div>
        </section>
        <section aria-label="What you get" className="grid gap-px border border-zinc-200 bg-zinc-200 sm:grid-cols-2">
          {POINTS.map((p, i) => (
            <article key={p.key} data-fb-point={p.key} className="bg-white p-6">
              <p className="text-xs font-semibold tabular-nums text-zinc-500">0{i + 1}</p>
              <h2 className="mt-1 text-xl font-semibold">{p.head}</h2>
              <p className="mt-2 text-sm leading-relaxed text-zinc-700">{p.body}</p>
            </article>
          ))}
        </section>
        <section id="how" className="py-12">
          <h2 className="text-2xl font-semibold tracking-tight">How it works</h2>
          <ol className="mt-5 border border-zinc-200">
            {STEPS.map(([head, body], i) => (
              <li key={head} data-fb-step className="flex gap-4 border-b border-zinc-200 p-4 last:border-b-0">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center bg-zinc-900 text-sm font-semibold text-white">{i + 1}</span>
                <span><span className="block text-base font-semibold">{head}</span><span className="block text-sm text-zinc-700">{body}</span></span>
              </li>
            ))}
          </ol>
        </section>
        <section className="pb-12">
          <h2 className="text-2xl font-semibold tracking-tight">What you see for your works</h2>
          <div className="mt-5 overflow-x-auto border border-zinc-200">
            <table className="w-full min-w-[20rem] text-left text-sm" data-fb-measures>
              <tbody>
                {MEASURES.map(([head, body]) => (
                  <tr key={head} className="border-b border-zinc-200 last:border-b-0">
                    <th scope="row" className="w-2/5 bg-zinc-50 px-4 py-3 align-top font-semibold">{head}</th>
                    <td className="px-4 py-3 text-zinc-700">{body}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
        <section className="mb-16 border border-zinc-200 bg-zinc-50 p-6 sm:p-8">
          <h2 className="text-xl font-semibold">Start with your page</h2>
          <p className="mt-1 text-sm text-zinc-700">Open your artist account to manage your page, or see the free and paid options.</p>
          <Link to="/artist-account" className="mt-4 inline-flex min-h-11 items-center bg-zinc-900 px-5 text-sm font-medium text-white">Open my artist account</Link>
        </section>
      </main>
    </div>
  );
}
