"use client";

export default function GlobalError({ error }: { error: Error & { digest?: string }; reset: () => void }) {
  return (
    <main className="flex min-h-screen items-center justify-center bg-void px-6 text-center">
      <div>
        <p className="label-technical text-mango">SOMETHING WENT WRONG</p>
        <h1 className="mt-4 type-display text-bone">WE HIT A ROUGH PATCH.</h1>
        <p className="mt-4 text-sm text-stone">Try again. Your saved bag and wishlist are kept locally.</p>
        <button
          // A full reload asks the server again; reset() would only redraw
          // the same failed result.
          onClick={() => window.location.reload()}
          className="mt-7 border border-line-strong px-6 py-3 text-xs tracking-[0.16em] text-bone hover:border-bone"
        >
          TRY AGAIN
        </button>
        {error.digest && (
          // The same code is next to the full error in the server logs.
          <p className="mt-6 font-mono text-[11px] text-stone">Error code: {error.digest}</p>
        )}
      </div>
    </main>
  );
}
