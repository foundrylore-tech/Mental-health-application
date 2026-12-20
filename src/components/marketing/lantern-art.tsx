/** Decorative sunrise shared by the landing page and signed-in greeting. */
export function LagoonScene({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 480 380" preserveAspectRatio="xMidYMid slice" className={className} aria-hidden="true">
      <defs>
        <linearGradient id="calma-sky" x2="0" y2="1">
          <stop stopColor="var(--color-horizon)" />
          <stop offset="1" stopColor="var(--color-dawn)" />
        </linearGradient>
        <linearGradient id="calma-bay" x2="0" y2="1">
          <stop stopColor="var(--color-water)" />
          <stop offset="1" stopColor="var(--color-coast)" />
        </linearGradient>
      </defs>
      <path fill="url(#calma-sky)" d="M0 0h480v210H0z" />
      <g fill="var(--color-sunlight)">
        <circle cx="240" cy="159" r="102" opacity=".14" />
        <circle cx="240" cy="159" r="77" opacity=".27" />
        <path opacity=".75" d="M41 110h120q-8-7-29-7c-7-18-37-22-48-2q-31-2-43 9ZM311 132h124q-13-9-35-8c-10-25-37-20-44-4q-24-1-45 12Z" />
      </g>
      <circle cx="240" cy="159" r="55" fill="var(--color-sunrise)" />
      <path fill="var(--color-ridge)" d="M0 130c104-10 172 66 230 65 61 0 133-80 250-50v70H0Z" />
      <path fill="var(--color-coast)" d="M0 102c64-2 105 80 212 103h66c70-12 124-90 202-97v108H0Z" />
      <path fill="url(#calma-bay)" d="M0 205h480v175H0z" />
      <path fill="var(--color-forest)" d="M0 151c69 6 58 39 144 57l-85 4 66 6-125 9Zm480-12c-56 16-74 61-148 70l68 6-57 6 137 11Z" />
      <g fill="none" strokeLinecap="round">
        <path stroke="var(--color-forest)" strokeWidth="3.5" d="M278 87q11-1 17 8 1-12 16-17m-3 27q8-2 12 4 2-7 12-10m-90-29q7-1 12 5 1-9 11-13" />
        <path stroke="var(--color-sunlight)" strokeWidth="4" d="M192 209h97m-83 8h50m12 0h8m-52 9h47m-68 9h41m-18 12h37m-24 14h18" />
        <path stroke="var(--color-horizon)" opacity=".62" strokeWidth="3" d="M72 240h51m13 0h16m-98 16h35m246-18h39m12 0h38m-310 36h76m150-12h55m-136 28h60m-155 14h55m12 0h9m7 27h70" />
      </g>
      <path fill="var(--color-sunlight)" d="M295 221v41h-24q17-17 24-41Zm5 12 14 29h-14Z" />
      <path fill="var(--color-forest)" d="m266 266 55-1-9 9h-35Z" />
      <path fill="var(--color-coast)" d="M0 259q127 11 190 121H0Zm480 19q-112 4-184 102h184Z" />
      <path fill="var(--color-forest)" d="M0 228q60 17 71 89-7-58 38-85 9 56-22 93 34-41 72-27-18 38-53 43 49-2 85 39H0Zm480 12q-64 31-73 88-6-43-46-65-3 52 29 80-36-28-82-13 23 24 47 26-42 1-70 24h195Z" />
      <path fill="var(--color-water)" opacity=".8" d="M80 380q-46-12-55-57 40 9 55 57Zm8 0q15-32 48-28-14 22-48 28Zm335 0q6-41 40-57-4 39-40 57Zm-8 0q-26-6-38-27 28 2 38 27Z" />
    </svg>
  );
}

export function LagoonArt() {
  return (
    <div
      className="mx-auto aspect-[24/19] w-full max-w-md overflow-hidden shadow-card"
      style={{ borderRadius: "50% 50% 24px 24px / 60% 60% 24px 24px" }}
    >
      <LagoonScene className="size-full" />
    </div>
  );
}
