import { cn } from "@/lib/cn";

/**
 * Hero artwork: a softly glowing lantern on organic shapes ("Warm Lantern").
 * Pure SVG + CSS variables, so it follows light/dark themes with zero image weight.
 * Entirely decorative (aria-hidden); the glow animation is disabled for reduced motion.
 */
export function LanternArt({ className }: { className?: string }) {
  return (
    <div className={cn("relative mx-auto aspect-[10/11] w-full max-w-md", className)} aria-hidden="true">
      <svg viewBox="0 0 400 440" fill="none" className="absolute inset-0 size-full">
        <defs>
          <radialGradient id="kalma-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" style={{ stopColor: "var(--color-apricot)", stopOpacity: 0.42 }} />
            <stop offset="55%" style={{ stopColor: "var(--color-apricot)", stopOpacity: 0.14 }} />
            <stop offset="100%" style={{ stopColor: "var(--color-apricot)", stopOpacity: 0 }} />
          </radialGradient>
        </defs>

        {/* organic shapes */}
        <path
          d="M64 226C52 124 146 36 240 52c92 16 152 94 142 186s-82 168-174 172S76 328 64 226Z"
          fill="var(--color-primary-soft)"
        />
        <circle cx="78" cy="352" r="52" fill="var(--color-lavender-soft)" />
        <circle cx="336" cy="96" r="34" fill="var(--color-apricot-soft)" />
        <circle cx="316" cy="372" r="16" fill="var(--color-sky-soft)" />

        {/* glow */}
        <circle
          cx="200"
          cy="212"
          r="170"
          fill="url(#kalma-glow)"
          className="animate-glow"
          style={{ transformOrigin: "200px 212px", transformBox: "view-box" }}
        />

        {/* lantern */}
        <path d="M200 40v66" stroke="var(--color-ink-soft)" strokeWidth="3.5" strokeLinecap="round" />
        <circle cx="200" cy="38" r="7" fill="var(--color-ink-soft)" />
        <rect x="168" y="104" width="64" height="20" rx="10" fill="var(--color-primary)" />
        <rect x="146" y="120" width="108" height="160" rx="54" fill="var(--color-apricot-soft)" stroke="var(--color-apricot)" strokeWidth="4" />
        <path d="M200 122v156M173 128c-14 38-14 90 0 146M227 128c14 38 14 90 0 146" stroke="var(--color-apricot)" strokeOpacity="0.28" strokeWidth="2.5" strokeLinecap="round" />
        <g transform="translate(88 78) scale(7)">
          <path
            d="M16 12.2c2.1 2.1 3.2 3.7 3.2 5.5a3.2 3.2 0 0 1-6.4 0c0-1.1.5-2 1.2-2.8.2 1 .8 1.5 1.3 1.6-.3-1.6-.2-3 .7-4.3Z"
            fill="var(--color-apricot)"
          />
        </g>
        <rect x="168" y="276" width="64" height="18" rx="9" fill="var(--color-primary)" />

        {/* little lights */}
        <circle cx="112" cy="140" r="4" fill="var(--color-apricot)" fillOpacity="0.55" />
        <circle cx="300" cy="196" r="3" fill="var(--color-lavender)" fillOpacity="0.6" />
        <circle cx="132" cy="392" r="3.5" fill="var(--color-primary)" fillOpacity="0.5" />
        <circle cx="270" cy="60" r="3" fill="var(--color-apricot)" fillOpacity="0.5" />
      </svg>

      {/* soft floating notes (decorative, non-interactive) */}
      <div className="absolute right-0 top-6 max-w-[11rem] rounded-card border border-line bg-surface px-4 py-3 text-sm font-medium text-ink shadow-card sm:-right-4">
        You&apos;re not alone in this.
      </div>
      <div className="absolute bottom-8 left-0 rounded-card border border-line bg-surface px-4 py-3 shadow-card sm:-left-4">
        <p className="text-sm font-medium text-ink">How are you, really?</p>
        <div className="mt-2 flex gap-1.5">
          {["bg-sky", "bg-lavender", "bg-primary", "bg-moss", "bg-apricot"].map((color) => (
            <span key={color} className={cn("size-3 rounded-full opacity-80", color)} />
          ))}
        </div>
      </div>
    </div>
  );
}
