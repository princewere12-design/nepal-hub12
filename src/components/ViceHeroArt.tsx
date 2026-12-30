export function ViceHeroArt() {
  return (
    <div
      className="pointer-events-none absolute inset-0 overflow-hidden rounded-[2rem]"
      aria-hidden="true"
    >
      {/* Sky gradient */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, #16072b 0%, #3b0d4c 34%, #8d1b5c 62%, #d94662 80%, #090512 100%)",
          opacity: 0.9,
        }}
      />

      {/* Glow halos */}
      <div className="absolute left-1/2 top-[28%] h-72 w-72 -translate-x-1/2 rounded-full bg-[#ff6b4a]/35 blur-[90px] sm:h-96 sm:w-96" />
      <div className="absolute -left-20 top-10 h-64 w-64 rounded-full bg-[#ff2e93]/30 blur-[80px]" />
      <div className="absolute -right-20 top-16 h-64 w-64 rounded-full bg-[#00e5ff]/25 blur-[80px]" />

      {/* Vice Sunset SVG Scene (100% original vector art, zero external loads) */}
      <svg
        viewBox="0 0 1200 520"
        preserveAspectRatio="xMidYMax slice"
        className="absolute inset-0 h-full w-full"
      >
        <defs>
          <linearGradient id="viceSun" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffe26f" />
            <stop offset="48%" stopColor="#ff7a45" />
            <stop offset="100%" stopColor="#ff2e93" />
          </linearGradient>
          <linearGradient id="viceGridFade" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#00e5ff" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#ff2e93" stopOpacity="0.06" />
          </linearGradient>
          <clipPath id="sunSlice">
            <rect x="430" y="65" width="340" height="150" />
            <rect x="430" y="223" width="340" height="16" />
            <rect x="430" y="247" width="340" height="14" />
            <rect x="430" y="269" width="340" height="12" />
            <rect x="430" y="290" width="340" height="10" />
          </clipPath>
        </defs>

        {/* Stars */}
        <g fill="#ffffff" opacity="0.65">
          <circle cx="120" cy="48" r="1.4" />
          <circle cx="240" cy="95" r="1" />
          <circle cx="380" cy="42" r="1.6" />
          <circle cx="810" cy="54" r="1.2" />
          <circle cx="940" cy="88" r="1.5" />
          <circle cx="1070" cy="46" r="1.2" />
          <circle cx="1010" cy="140" r="1" />
          <circle cx="170" cy="160" r="1.1" />
        </g>

        {/* Retro sliced sun */}
        <circle
          cx="600"
          cy="210"
          r="138"
          fill="url(#viceSun)"
          clipPath="url(#sunSlice)"
          opacity="0.92"
        />

        {/* Coastal skyline silhouettes */}
        <path
          d="M0,330 L0,275 L35,275 L35,245 L72,245 L72,290 L110,290 L110,210 L145,210 L145,275 L190,275 L190,255 L230,255 L230,305 L285,305 L285,260 L330,260 L330,295 L385,295 L385,278 L420,278 L420,330 Z
             M780,330 L780,285 L818,285 L818,255 L862,255 L862,295 L912,295 L912,225 L948,225 L948,268 L992,268 L992,202 L1030,202 L1030,280 L1080,280 L1080,248 L1120,248 L1120,292 L1165,292 L1165,260 L1200,260 L1200,330 Z"
          fill="#0c0519"
          opacity="0.92"
        />

        {/* Neon skyline window accents */}
        <g fill="#00e5ff" opacity="0.45">
          <rect x="118" y="222" width="4" height="32" />
          <rect x="132" y="228" width="4" height="24" />
          <rect x="922" y="238" width="4" height="36" />
          <rect x="1002" y="216" width="4" height="44" />
          <rect x="1016" y="226" width="4" height="28" />
        </g>

        {/* Horizon ground / ocean road */}
        <rect x="0" y="328" width="1200" height="192" fill="#070312" />
        <line
          x1="0"
          y1="328"
          x2="1200"
          y2="328"
          stroke="#00e5ff"
          strokeWidth="2"
          opacity="0.8"
        />

        {/* Perspective neon road grid */}
        <g stroke="url(#viceGridFade)" strokeWidth="1.2">
          <line x1="600" y1="328" x2="0" y2="520" />
          <line x1="600" y1="328" x2="180" y2="520" />
          <line x1="600" y1="328" x2="360" y2="520" />
          <line x1="600" y1="328" x2="500" y2="520" />
          <line x1="600" y1="328" x2="700" y2="520" />
          <line x1="600" y1="328" x2="840" y2="520" />
          <line x1="600" y1="328" x2="1020" y2="520" />
          <line x1="600" y1="328" x2="1200" y2="520" />
          <line x1="0" y1="352" x2="1200" y2="352" />
          <line x1="0" y1="382" x2="1200" y2="382" />
          <line x1="0" y1="422" x2="1200" y2="422" />
          <line x1="0" y1="472" x2="1200" y2="472" />
        </g>

        {/* Left palm silhouette */}
        <g fill="#080312">
          <path d="M90,520 Q112,380 148,215 Q162,216 158,224 Q130,378 118,520 Z" />
          <path d="M150,218 Q95,180 42,212 Q95,198 148,226 Z" />
          <path d="M150,218 Q105,148 56,146 Q102,165 148,222 Z" />
          <path d="M152,218 Q152,140 198,118 Q170,158 156,222 Z" />
          <path d="M154,220 Q218,176 268,200 Q215,198 158,228 Z" />
          <path d="M154,224 Q224,226 254,268 Q206,242 152,230 Z" />
        </g>

        {/* Right palm silhouette */}
        <g fill="#080312" transform="translate(1200,0) scale(-1,1)">
          <path d="M85,520 Q110,370 155,195 Q169,197 165,205 Q134,375 114,520 Z" />
          <path d="M156,198 Q98,158 40,192 Q96,178 154,206 Z" />
          <path d="M156,198 Q112,126 62,122 Q108,144 154,202 Z" />
          <path d="M158,198 Q160,118 208,96 Q178,138 162,202 Z" />
          <path d="M160,200 Q226,154 278,182 Q222,178 164,208 Z" />
          <path d="M160,204 Q232,212 260,256 Q212,226 158,210 Z" />
        </g>
      </svg>

      {/* Dark scrim for razor-sharp white typography */}
      <div
        className="absolute inset-0"
        style={{
          background:
            "linear-gradient(180deg, rgba(6,4,13,0.42) 0%, rgba(6,4,13,0.28) 40%, rgba(6,4,13,0.88) 92%, rgba(6,4,13,0.96) 100%)",
        }}
      />
    </div>
  );
}
