import { useState } from 'react';
import { ArrowRight } from 'lucide-react';

interface LandingPageProps {
  onNavigateLogin: () => void;
  onNavigateSignup: () => void;
  onStartCreate: () => void;
  onStartJoin: () => void;
}

const POST_OFFICE_HERO = '/src/assets/images/christmas_post_office_hero_1797755999815.jpg';

export function LandingPage({
  onNavigateLogin,
  onNavigateSignup,
  onStartCreate,
  onStartJoin,
}: LandingPageProps) {
  const [heroFailed, setHeroFailed] = useState(false);

  return (
    <div className="post-office-canvas relative z-10 min-h-screen flex flex-col text-ink overflow-x-clip">
      {/* Subtle vintage airmail stripe across top edge */}
      <div aria-hidden="true" className="postal-airmail-edge h-[3.5px] w-full shrink-0" />

      {/* Vintage Christmas Post Office Header */}
      <header className="sticky top-0 z-30 bg-[#f7f0e2]/92 backdrop-blur-md border-b border-[#d9ccb2]">
        <div className="max-w-[1180px] mx-auto px-5 sm:px-6 py-3.5 sm:py-4 flex items-center justify-between gap-6 sm:gap-8">
          <button
            type="button"
            onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
            className="inline-flex items-center gap-2.5 text-left whitespace-nowrap shrink-0 group focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#8f272e]/40 rounded-md"
          >
            {/* Vintage circular postal emblem */}
            <svg
              aria-hidden="true"
              width="30"
              height="30"
              viewBox="0 0 32 32"
              fill="none"
              className="shrink-0 text-[#8f272e] transition-transform duration-200 group-hover:scale-105"
            >
              <circle cx="16" cy="16" r="14" stroke="currentColor" strokeWidth="1.35" />
              <circle cx="16" cy="16" r="11" stroke="#b08a3c" strokeWidth="0.9" strokeDasharray="2 2" />
              <path
                d="M9.5 13.2L16 17.6L22.5 13.2M9.5 13.2V19.6a1 1 0 001 1h11a1 1 0 001-1v-6.4M9.5 13.2a1 1 0 011-1h11a1 1 0 011 1"
                stroke="#16372b"
                strokeWidth="1.25"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
              <circle cx="16" cy="17.2" r="1.5" fill="#8f272e" />
            </svg>
            <span className="font-display text-lg sm:text-xl font-semibold tracking-tight text-evergreen whitespace-nowrap">
              Secret Santa, Sorted
            </span>
          </button>

          <div className="flex items-center gap-4 sm:gap-6 shrink-0">
            <button
              type="button"
              onClick={onNavigateLogin}
              className="text-sm font-medium text-[#2f3b34] hover:text-[#8f272e] transition-colors whitespace-nowrap shrink-0 underline-offset-4 hover:underline"
            >
              Login
            </button>
            <button
              type="button"
              onClick={onNavigateSignup}
              className="px-4 py-2 text-sm font-medium text-[#fbf6eb] bg-[#8f272e] hover:bg-[#771e24] rounded-md border border-[#721c22]/60 shadow-[0_2px_6px_rgba(143,39,46,0.2)] transition-colors whitespace-nowrap shrink-0"
            >
              Sign Up
            </button>
          </div>
        </div>
      </header>

      {/* Main Christmas Post Office Hero */}
      <main className="flex-1 flex flex-col justify-center">
        <section className="w-full max-w-[1180px] mx-auto px-5 sm:px-6 pt-10 pb-12 sm:pt-14 sm:pb-16 lg:pt-16 lg:pb-20">
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center">
            {/* Left column: Letter greeting & vintage postal CTAs */}
            <div className="lg:col-span-6 space-y-6">
              {/* Quiet unboxed postal inscription */}
              <p className="font-script text-[1.65rem] leading-none text-[#8f272e]">
                Sealed with Christmas Wishes
              </p>

              <h1 className="font-display text-[clamp(2.25rem,4.3vw,3.65rem)] font-semibold text-evergreen leading-[1.08] tracking-tight text-balance">
                You&apos;ve got a little Christmas magic coming!
              </h1>

              <p className="text-base sm:text-[1.075rem] text-[#4c5147] leading-[1.68] max-w-[46ch]">
                Gather your favourite people. Let the secret gifting begin!
              </p>

              {/* Vintage postal action buttons */}
              <div className="pt-2 flex flex-wrap items-center gap-3.5">
                <button
                  type="button"
                  onClick={onStartCreate}
                  className="inline-flex items-center justify-center gap-2.5 px-6 py-3 text-sm font-medium text-[#fbf6eb] bg-[#8f272e] hover:bg-[#771e24] border border-[#6e1c22]/70 rounded-md shadow-[0_6px_16px_-6px_rgba(143,39,46,0.45)] transition-all duration-200 hover:-translate-y-0.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#b08a3c]"
                >
                  <svg aria-hidden="true" width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round">
                    <rect x="2" y="4" width="20" height="16" rx="2" />
                    <path d="m22 7-8.97 5.7a1.94 1.94 0 0 1-2.06 0L2 7" />
                  </svg>
                  <span>Create an Exchange</span>
                  <ArrowRight className="w-4 h-4" />
                </button>

                <button
                  type="button"
                  onClick={onStartJoin}
                  className="inline-flex items-center justify-center gap-2 px-6 py-3 text-sm font-medium text-evergreen bg-[#fbf6eb]/90 hover:bg-[#f2e8d4] border border-evergreen/35 hover:border-evergreen/60 rounded-md shadow-[0_2px_8px_-4px_rgba(22,55,43,0.18)] transition-all duration-200 hover:-translate-y-0.5 whitespace-nowrap focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-evergreen/40"
                >
                  <span>Join an Exchange</span>
                </button>
              </div>
            </div>

            {/* Right column: Vintage Christmas Envelope & Stationery Composition */}
            <div className="lg:col-span-6 relative lg:pl-4">
              {/* Subtle circular postmark ink stamp overlapping top-left corner */}
              <div
                aria-hidden="true"
                className="pointer-events-none hidden sm:flex items-center justify-center absolute -top-6 -left-2 z-20 -rotate-12 opacity-80"
              >
                <svg width="118" height="72" viewBox="0 0 118 72" fill="none" className="text-[#16372b]/55">
                  <circle cx="34" cy="36" r="28" stroke="currentColor" strokeWidth="1.3" />
                  <circle cx="34" cy="36" r="22" stroke="currentColor" strokeWidth="0.9" />
                  <path
                    d="M34 21l1.2 3.5L38.5 26l-3.3 1.2L34 30.5l-1.2-3.3L29.5 26l3.3-1.5L34 21z"
                    fill="#b08a3c"
                  />
                  <text
                    x="34"
                    y="40.5"
                    textAnchor="middle"
                    fill="#8f272e"
                    fontSize="8.6"
                    fontWeight="600"
                    fontFamily="Georgia, serif"
                    letterSpacing="0.8"
                  >
                    25 DEC
                  </text>
                  <path d="M24 47h20" stroke="currentColor" strokeWidth="0.8" strokeOpacity="0.6" />
                  {/* Wavy postal cancellation lines */}
                  <path
                    d="M65 24c8-3 14 3 22 0s14 3 22 0M66 32c8-3 14 3 22 0s14 3 22 0M66 40c8-3 14 3 22 0s14 3 22 0M65 48c8-3 14 3 22 0s14 3 22 0"
                    stroke="currentColor"
                    strokeWidth="1.05"
                    strokeLinecap="round"
                  />
                </svg>
              </div>

              {/* Tiny twinkling brass gold star near upper-right */}
              <svg
                aria-hidden="true"
                width="18"
                height="18"
                viewBox="0 0 24 24"
                className="festive-twinkle fill-[#b89242] pointer-events-none absolute -top-3 right-6 z-20 opacity-85"
              >
                <path d="M12 2l2.1 7.2L21 12l-6.9 2.8L12 22l-2.1-7.2L3 12l6.9-2.8L12 2z" />
              </svg>

              {/* Framed heirloom stationery folio */}
              <div className="relative z-10 bg-[#fbf6eb] border border-[#d6c7ab] rounded-lg p-2.5 sm:p-3 postal-folio-shadow transition-transform duration-300 lg:rotate-[0.65deg] hover:rotate-0">
                <div className="relative rounded border border-[#c7b38e]/65 overflow-hidden aspect-[4/3] bg-[#ebe1cc]">
                  {!heroFailed ? (
                    <img
                      src={POST_OFFICE_HERO}
                      alt="Vintage Christmas Post Office envelope on aged parchment paper with a handwritten letter peeking out, deep postal red wax seal, green and gold Christmas stamp, circular cancellation postmark, evergreen pine sprig, winter berries, and tiny brass stars"
                      referrerPolicy="no-referrer"
                      onError={() => setHeroFailed(true)}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <div className="w-full h-full flex flex-col items-center justify-center p-8 bg-gradient-to-br from-[#f8f1e1] via-[#efe3ca] to-[#e4d2b1] text-center">
                      <svg width="96" height="68" viewBox="0 0 96 68" fill="none" className="text-evergreen mb-3">
                        <rect x="4" y="8" width="88" height="54" rx="4" fill="#fbf6eb" stroke="currentColor" strokeWidth="1.6" />
                        <path d="M5 10l43 30L91 10" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
                        <circle cx="48" cy="39" r="9" fill="#8f272e" />
                        <path d="M48 33l1.3 4.2L53.5 39l-4.2 1.8L48 45l-1.3-4.2L42.5 39l4.2-1.8L48 33z" fill="#e5c882" />
                      </svg>
                      <p className="font-script text-2xl text-[#8f272e]">Sealed with Christmas Wishes</p>
                    </div>
                  )}
                </div>
              </div>

              {/* Quiet handwritten postal note resting cleanly below bottom-right */}
              <div
                aria-hidden="true"
                className="hidden sm:flex items-center justify-end gap-2 mt-3 pr-2 text-[#6b5a42]"
              >
                <span className="font-script text-xl text-[#8f272e]/90">
                  Sealed with Christmas Wishes
                </span>
                <svg width="14" height="14" viewBox="0 0 24 24" className="fill-[#b89242] festive-twinkle" style={{ animationDelay: '1.1s' }}>
                  <path d="M12 2l2.1 7.2L21 12l-6.9 2.8L12 22l-2.1-7.2L3 12l6.9-2.8L12 2z" />
                </svg>
              </div>
            </div>
          </div>
        </section>
      </main>

      {/* Vintage Christmas Post Office Closing Greeting Footer */}
      <footer className="relative overflow-hidden bg-gradient-to-b from-transparent via-[#efe5cf]/55 to-[#e8dac0]/80">
        {/* Ambient botanical & postal flourishes */}
        <div aria-hidden="true" className="pointer-events-none absolute inset-0">
          {/* Top-left delicate pine sprig */}
          <svg
            width="132"
            height="76"
            viewBox="0 0 132 76"
            fill="none"
            className="hidden md:block absolute top-2 left-0 text-evergreen/28"
          >
            <path d="M-4 10C28 16 62 28 100 52" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            <path
              d="M16 13L30 5M20 15L15 32M38 19L53 10M40 21L34 39M61 29L77 20M63 31L56 48M83 41L98 36M84 43L77 58"
              stroke="currentColor"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
            <circle cx="32" cy="26" r="2.3" className="fill-[#8f272e]/50" />
            <circle cx="67" cy="39" r="2" className="fill-[#b89242]/70" />
            <circle cx="25" cy="31" r="1.5" className="fill-[#8f272e]/40" />
          </svg>

          {/* Top-right delicate pine sprig */}
          <svg
            width="132"
            height="76"
            viewBox="0 0 132 76"
            fill="none"
            className="hidden md:block absolute top-2 right-0 text-evergreen/28 -scale-x-100"
          >
            <path d="M-4 10C28 16 62 28 100 52" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" />
            <path
              d="M16 13L30 5M20 15L15 32M38 19L53 10M40 21L34 39M61 29L77 20M63 31L56 48M83 41L98 36M84 43L77 58"
              stroke="currentColor"
              strokeWidth="1.1"
              strokeLinecap="round"
            />
            <circle cx="32" cy="26" r="2.3" className="fill-[#8f272e]/50" />
            <circle cx="67" cy="39" r="2" className="fill-[#b89242]/70" />
            <circle cx="25" cy="31" r="1.5" className="fill-[#8f272e]/40" />
          </svg>

          {/* Subtle vintage postage stamp silhouette */}
          <div className="hidden lg:block absolute bottom-10 right-[9%] rotate-6 opacity-75">
            <svg width="66" height="78" viewBox="0 0 66 78" fill="none">
              <rect x="2" y="2" width="62" height="74" rx="2" fill="#fbf6eb" stroke="#b08a3c" strokeWidth="1" strokeDasharray="3 2.2" />
              <rect x="7" y="7" width="52" height="64" fill="#16372b" fillOpacity="0.08" stroke="#16372b" strokeOpacity="0.35" strokeWidth="0.9" />
              <path d="M33 24l-11 16h6.5l-4.5 11h18l-4.5-11H44L33 24z" fill="#16372b" fillOpacity="0.45" />
              <circle cx="33" cy="20" r="2.4" fill="#8f272e" fillOpacity="0.65" />
              <path d="M22 57h22" stroke="#b08a3c" strokeWidth="0.9" strokeOpacity="0.7" />
            </svg>
          </div>

          {/* Twinkling stars */}
          <svg
            width="14"
            height="14"
            viewBox="0 0 24 24"
            className="festive-twinkle fill-[#b89242] absolute top-10 left-[16%] opacity-75"
          >
            <path d="M12 2l2.1 7.2L21 12l-6.9 2.8L12 22l-2.1-7.2L3 12l6.9-2.8L12 2z" />
          </svg>
          <svg
            width="11"
            height="11"
            viewBox="0 0 24 24"
            className="festive-twinkle fill-[#8f272e] absolute top-14 right-[18%] opacity-55"
            style={{ animationDelay: '1.5s' }}
          >
            <path d="M12 2l2.1 7.2L21 12l-6.9 2.8L12 22l-2.1-7.2L3 12l6.9-2.8L12 2z" />
          </svg>

          {/* Soft floating snowflake crystal */}
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            strokeWidth="1.2"
            strokeLinecap="round"
            className="festive-float stroke-evergreen/28 hidden sm:block absolute bottom-14 left-[14%]"
          >
            <path d="M12 2v20M2 12h20M4.93 4.93l14.14 14.14M19.07 4.93L4.93 19.07" />
            <path d="M10 4l2 2 2-2M10 20l2-2 2 2M4 10l2 2-2 2M20 10l-2 2 2 2" />
          </svg>
        </div>

        <div className="relative max-w-[740px] mx-auto px-6 py-12 sm:py-16 text-center">
          {/* Symmetrical pine sprig & miniature sealed Christmas letter motif */}
          <div aria-hidden="true" className="flex items-center justify-center gap-4 mb-5">
            <svg width="64" height="18" viewBox="0 0 64 18" fill="none" className="text-evergreen/60">
              <path d="M62 9C44 9 26 9 4 9" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
              <path
                d="M49 9L41 3M49 9L41 15M35 9L27 2.5M35 9L27 15.5M21 9L13 4.5M21 9L13 13.5"
                stroke="currentColor"
                strokeWidth="1.05"
                strokeLinecap="round"
              />
              <circle cx="53" cy="6" r="1.5" className="fill-[#8f272e]/80" />
              <circle cx="43" cy="12.5" r="1.2" className="fill-[#b89242]" />
            </svg>

            {/* Tiny sealed letter illustration */}
            <svg width="42" height="30" viewBox="0 0 42 30" fill="none" className="festive-float shrink-0">
              <rect x="2" y="3" width="38" height="24" rx="2.5" fill="#fbf6eb" stroke="#16372b" strokeWidth="1.35" />
              <path d="M3 4.5l18 12.5L39 4.5" stroke="#16372b" strokeWidth="1.2" strokeLinejoin="round" />
              <circle cx="21" cy="16.5" r="4.8" fill="#8f272e" />
              <path d="M21 13.4l.75 2.3L24 16.5l-2.25.8L21 19.6l-.75-2.3L18 16.5l2.25-.8L21 13.4z" fill="#e8cd8b" />
            </svg>

            <svg width="64" height="18" viewBox="0 0 64 18" fill="none" className="text-evergreen/60 -scale-x-100">
              <path d="M62 9C44 9 26 9 4 9" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" />
              <path
                d="M49 9L41 3M49 9L41 15M35 9L27 2.5M35 9L27 15.5M21 9L13 4.5M21 9L13 13.5"
                stroke="currentColor"
                strokeWidth="1.05"
                strokeLinecap="round"
              />
              <circle cx="53" cy="6" r="1.5" className="fill-[#8f272e]/80" />
              <circle cx="43" cy="12.5" r="1.2" className="fill-[#b89242]" />
            </svg>
          </div>

          <h2 className="font-display text-3xl sm:text-4xl lg:text-[2.7rem] font-semibold text-evergreen leading-[1.12] tracking-tight text-balance">
            Let the merry little surprises begin!
          </h2>

          <p className="mt-2.5 font-script text-2xl sm:text-[1.85rem] text-[#8f272e] leading-snug">
            One group. Many smiles. A little mystery.
          </p>

          <p className="mt-3.5 text-sm sm:text-base text-[#4c5147] leading-relaxed max-w-md mx-auto">
            Bring your favourite people together and let the gifting magic unfold.
          </p>

          <div className="mt-8 flex flex-col items-center gap-1.5">
            <div aria-hidden="true" className="flex items-center gap-2.5 mb-2.5 w-36">
              <span className="h-px flex-1 bg-[#c9b99c]" />
              <span className="w-1.5 h-1.5 rotate-45 bg-[#8f272e]/65" />
              <span className="h-px flex-1 bg-[#c9b99c]" />
            </div>
            <span className="font-display text-base font-semibold tracking-tight text-evergreen">
              Secret Santa, Sorted
            </span>
            <span className="text-xs text-[#8a6827] tracking-wide">
              Made for merry memories ✨
            </span>
          </div>
        </div>

        {/* Subtle vintage airmail stripe closing bottom edge */}
        <div aria-hidden="true" className="postal-airmail-edge h-[3.5px] w-full" />
      </footer>
    </div>
  );
}
