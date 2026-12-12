import { useState } from 'react';
import { motion } from 'motion/react';
import { MessageSquare, Video, Film, Share2, ArrowRight } from 'lucide-react';

interface IntroAuthScreenProps {
  onGoogleSignIn: () => Promise<void>;
  authError: string | null;
}

const INTRO_HERO_IMAGE = '/src/assets/images/chattrix_intro_hero_1797081336498.jpg';

export function IntroAuthScreen({ onGoogleSignIn, authError }: IntroAuthScreenProps) {
  const [signingIn, setSigningIn] = useState(false);
  const [heroLoadedError, setHeroLoadedError] = useState(false);

  const handleSignIn = async () => {
    if (signingIn) return;
    setSigningIn(true);
    try {
      await onGoogleSignIn();
    } finally {
      setSigningIn(false);
    }
  };

  return (
    <div className="min-h-screen bg-[#0B0C0E] text-[#F4F4F5] flex flex-col">
      {/* Clean 3-zone top bar */}
      <header className="w-full max-w-[1440px] mx-auto px-6 lg:px-12 h-20 flex items-center justify-between gap-8 border-b border-white/[0.06]">
        <div className="font-display text-xl font-bold tracking-tight text-white whitespace-nowrap shrink-0">
          Chattrix
        </div>

        <nav className="hidden md:flex items-center gap-8 text-sm text-zinc-400">
          <span className="whitespace-nowrap shrink-0">Messaging</span>
          <span className="whitespace-nowrap shrink-0">Voice &amp; Video</span>
          <span className="whitespace-nowrap shrink-0">Status Stories</span>
          <span className="whitespace-nowrap shrink-0">Trending Reels</span>
        </nav>

        <button
          type="button"
          onClick={handleSignIn}
          disabled={signingIn}
          className="px-4 py-2 rounded-xl bg-white/[0.06] hover:bg-white/[0.12] border border-white/10 text-sm font-medium text-white transition-colors cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
        >
          {signingIn ? 'Signing in...' : 'Sign in'}
        </button>
      </header>

      {/* Main split editorial intro */}
      <main className="flex-1 w-full max-w-[1440px] mx-auto px-6 lg:px-12 py-10 lg:py-16 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-14 items-stretch">
        {/* Left: Intro copy & Google Sign-In */}
        <motion.div
          initial={{ opacity: 0, y: 14 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.45, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 flex flex-col justify-center"
        >
          <p className="text-sm font-medium text-[#FF6B35] mb-4">
            Welcome to your late-night social lounge
          </p>

          <h1 className="font-display text-4xl sm:text-5xl xl:text-[3.75rem] font-bold leading-[1.06] tracking-tight text-white mb-6 max-w-xl">
            Chattrix — let&apos;s be friends.
          </h1>

          <p className="text-base sm:text-lg text-zinc-400 leading-relaxed max-w-lg mb-9">
            Real-time messaging, clear voice and video calls, effortless file sharing,
            24-hour status stories, and a non-stop vertical feed of Geh Geh clips and
            trending reels — built for effortless hangout in dark mode.
          </p>

          {/* Primary Google Sign-In CTA */}
          <div className="flex flex-col sm:flex-row sm:items-center gap-4 mb-12">
            <button
              type="button"
              onClick={handleSignIn}
              disabled={signingIn}
              className="group inline-flex items-center justify-center gap-3 px-6 py-3.5 rounded-xl bg-[#FF6B35] hover:bg-[#FF8254] active:scale-[0.99] text-white font-semibold text-base transition-all cursor-pointer whitespace-nowrap shrink-0 min-h-[48px] disabled:opacity-60"
            >
              <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M21.35 11.1h-9.18v2.98h5.27c-.23 1.47-1.69 4.31-5.27 4.31-3.17 0-5.76-2.62-5.76-5.86s2.59-5.86 5.76-5.86c1.81 0 3.01.77 3.7 1.43l2.52-2.43C16.77 4.16 14.68 3.2 12.17 3.2 7.12 3.2 3.02 7.3 3.02 12.35s4.1 9.15 9.15 9.15c5.28 0 8.79-3.71 8.79-8.94 0-.6-.07-1.06-.15-1.46z"
                />
              </svg>
              <span>{signingIn ? 'Connecting with Google...' : 'Continue with Google'}</span>
              <ArrowRight className="w-4 h-4 transition-transform group-hover:translate-x-0.5" />
            </button>
            <span className="text-xs text-zinc-500">
              Instant sign-in · No password to remember
            </span>
          </div>

          {authError && (
            <div
              role="alert"
              className="mb-8 px-4 py-3 rounded-xl bg-red-500/10 border border-red-500/25 text-sm text-red-300 max-w-lg"
            >
              {authError}
            </div>
          )}

          {/* Clean unboxed feature list with subtle hairline dividers */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-8 gap-y-6 pt-8 border-t border-white/[0.08] max-w-xl">
            <div className="flex items-start gap-3.5">
              <MessageSquare className="w-5 h-5 text-[#FF6B35] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-white">Real-time chat &amp; files</h2>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Direct messages, group rooms, inline video playback, and instant file sharing.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <Video className="w-5 h-5 text-[#FF6B35] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-white">Voice &amp; video calls</h2>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Peer-to-peer HD voice and video calls with mute, camera toggle, and screen share.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <Film className="w-5 h-5 text-[#FF6B35] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-white">Trending Reels &amp; Geh Geh</h2>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Swipe through viral Geh Geh clips, comedy skits, and share reels directly to chats.
                </p>
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <Share2 className="w-5 h-5 text-[#FF6B35] shrink-0 mt-0.5" />
              <div>
                <h2 className="text-sm font-semibold text-white">24-hour Status stories</h2>
                <p className="text-xs text-zinc-400 mt-1 leading-relaxed">
                  Post photos, short videos, or quick text vibes for friends to view and reply to.
                </p>
              </div>
            </div>
          </div>
        </motion.div>

        {/* Right: Atmospheric Editorial Showcase */}
        <motion.div
          initial={{ opacity: 0, scale: 0.985 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          className="lg:col-span-6 relative rounded-2xl overflow-hidden border border-white/[0.08] bg-[#13151A] min-h-[340px] lg:min-h-[560px]"
        >
          {!heroLoadedError ? (
            <img
              src={INTRO_HERO_IMAGE}
              alt="Warm amber smoked-glass lounge representing Chattrix conversations"
              referrerPolicy="no-referrer"
              onError={() => setHeroLoadedError(true)}
              className="w-full h-full object-cover lg:absolute lg:inset-0"
            />
          ) : (
            <div className="w-full h-full bg-gradient-to-br from-[#1A1614] via-[#13151A] to-[#0B0C0E]" />
          )}

          {/* Measured contrast scrim */}
          <div className="absolute inset-0 bg-gradient-to-t from-[#0B0C0E]/90 via-[#0B0C0E]/35 to-transparent" />

          <div className="absolute bottom-0 left-0 right-0 p-7 sm:p-9">
            <p className="font-display text-2xl sm:text-3xl font-semibold text-white leading-snug max-w-md">
              Where late-night chats, calls, and viral reels live together.
            </p>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-zinc-300">
              <span>Google Sign-In</span>
              <span aria-hidden="true">·</span>
              <span>Live Firestore Sync</span>
              <span aria-hidden="true">·</span>
              <span>WebRTC Calling</span>
              <span aria-hidden="true">·</span>
              <span>Vertical Reels</span>
            </div>
          </div>
        </motion.div>
      </main>
    </div>
  );
}
