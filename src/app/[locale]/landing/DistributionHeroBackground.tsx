'use client';

type DistributionHeroVariant = 'home' | 'features' | 'pricing' | 'solutions';

/**
 * Lightweight, page-specific distribution illustrations for the public landing heroes.
 * The artwork is decorative only and stays behind each page's real content.
 */
export function DistributionHeroBackground({
  variant,
}: {
  variant: DistributionHeroVariant;
}) {
  return (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 z-0 overflow-hidden"
    >
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_50%_35%,rgba(255,255,255,0.12),transparent_70%)]" />
      <svg
        viewBox="0 0 1000 520"
        preserveAspectRatio="xMidYMid meet"
        className={`absolute -right-24 top-5 h-[88%] w-[min(86%,980px)] opacity-60 sm:-right-12 sm:top-0 sm:h-full sm:w-[min(78%,1040px)] ${variant === 'home' ? 'opacity-45' : ''}`}
        fill="none"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <defs>
          <linearGradient id={`hero-scene-blue-${variant}`} x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#0a61d7" stopOpacity="0.22" />
            <stop offset="100%" stopColor="#60a5fa" stopOpacity="0.08" />
          </linearGradient>
          <linearGradient id={`hero-scene-glass-${variant}`} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#dbeafe" stopOpacity="0.88" />
            <stop offset="100%" stopColor="#eff6ff" stopOpacity="0.52" />
          </linearGradient>
        </defs>

        {variant === 'home' ? (
          <g stroke="#79a8e8" strokeWidth="2.2">
            {/* Warehouse loading bay */}
            <path d="M410 360V182l145-88 145 88v178" fill="#eff6ff" fillOpacity=".66" />
            <path d="M450 360V208h210v152" fill="url(#hero-scene-glass-home)" />
            <path d="M470 226h170v134H470z" fill="#dbeafe" fillOpacity=".5" />
            <path d="M485 242h140M485 260h140" stroke="#bfdbfe" />
            {/* Loading dock and pallet stacks */}
            <path d="M365 380h420" stroke="#94a3b8" strokeWidth="3" />
            <path d="M510 332h50v48h-50zM565 342h44v38h-44zM620 326h53v54h-53z" fill="#dbeafe" />
            <path d="M510 332l14-13h50l-14 13M565 342l12-12h44l-12 12M620 326l13-13h53l-13 13" fill="#eff6ff" />
            <path d="M518 356h35M573 362h27M628 350h35" stroke="#0a61d7" strokeOpacity=".55" />
            {/* Delivery truck */}
            <path d="M80 304h255v104H80z" fill="url(#hero-scene-blue-home)" />
            <path d="M335 334h78l44 44v30H335z" fill="#dbeafe" />
            <path d="M357 344h48l31 30h-79z" fill="#bfdbfe" />
            <path d="M80 408h382" stroke="#64748b" strokeWidth="5" />
            <circle cx="150" cy="410" r="20" fill="#334155" stroke="#fff" strokeWidth="6" />
            <circle cx="370" cy="410" r="20" fill="#334155" stroke="#fff" strokeWidth="6" />
            <circle cx="150" cy="410" r="6" fill="#bfdbfe" stroke="none" />
            <circle cx="370" cy="410" r="6" fill="#bfdbfe" stroke="none" />
            {/* Boxes in the truck */}
            <path d="M108 269h54v35h-54zM165 254h54v50h-54zM222 271h82v33h-82z" fill="#dbeafe" />
            <path d="M108 269l15-14h54l-15 14M165 254l15-14h54l-15 14M222 271l15-14h82l-15 14" fill="#eff6ff" />
            <path d="M135 269v35M192 254v50M263 271v33" stroke="#0a61d7" strokeOpacity=".5" />
            {/* Worker with scanner */}
            <circle cx="735" cy="272" r="15" fill="#f5c9a8" stroke="#64748b" />
            <path d="M720 293q15-13 30 0l10 52h-52z" fill="#0a61d7" />
            <path d="M726 342l-9 38M749 342l12 38" stroke="#475569" strokeWidth="9" />
            <path d="M716 307l-25 21M752 306l25-18" stroke="#64748b" strokeWidth="8" />
            <rect x="774" y="280" width="17" height="23" rx="3" fill="#fff" stroke="#0a61d7" />
            <path d="M800 275q18 10 0 22M809 267q30 19 0 38" stroke="#0a61d7" strokeWidth="2.2" />
            {/* Grounded small labels / RFID */}
            <path d="M820 140h84v48h-84z" fill="#fff" />
            <path d="M836 155v17M844 150v27M852 155v17M860 150v27M868 155v17" stroke="#0a61d7" strokeWidth="3" />
            <path d="M904 162q22 12 0 24M912 151q39 22 0 44" stroke="#60a5fa" />
          </g>
        ) : null}

        {variant === 'features' ? (
          <g stroke="#79a8e8" strokeWidth="2.2">
            {/* Warehouse shelving */}
            <path d="M400 115v300M575 115v300M750 115v300M925 115v300" stroke="#94a3b8" strokeWidth="8" />
            <path d="M380 185h565M380 290h565M380 397h565" stroke="#64748b" strokeWidth="7" />
            {[0, 1, 2].map((row) => (
              <g key={row}>
                {[0, 1, 2, 3].map((col) => {
                  const x = 420 + col * 130;
                  const y = 125 + row * 105;
                  return (
                    <g key={col}>
                      <rect x={x} y={y} width="82" height="52" rx="5" fill="#dbeafe" />
                      <path d={`M${x + 12} ${y + 15}h58M${x + 41} ${y + 3}v46`} stroke="#0a61d7" strokeOpacity=".42" />
                      <path d={`M${x + 12} ${y + 34}h22M${x + 55} ${y + 34}h16`} stroke="#94a3b8" />
                    </g>
                  );
                })}
              </g>
            ))}
            {/* Picker / inventory controller */}
            <circle cx="285" cy="260" r="17" fill="#f5c9a8" stroke="#64748b" />
            <path d="M268 282q17-15 34 0l9 68h-52z" fill="#0a61d7" />
            <path d="M276 345l-9 49M298 345l12 49" stroke="#475569" strokeWidth="10" />
            <path d="M266 295l-28 32M302 297l45-14" stroke="#64748b" strokeWidth="9" />
            <rect x="340" y="268" width="23" height="34" rx="4" fill="#fff" stroke="#0a61d7" />
            <path d="M367 268q25 17 0 34M376 258q42 27 0 54" stroke="#0a61d7" strokeWidth="2.5" />
            {/* Barcode / RFID callout */}
            <rect x="460" y="40" width="160" height="54" rx="12" fill="#fff" />
            <path d="M481 55v24M489 55v24M498 55v24M508 55v24M519 55v24M527 55v24M539 55v24M549 55v24M561 55v24M572 55v24M584 55v24" stroke="#0a61d7" strokeWidth="3" />
            <circle cx="810" cy="75" r="28" fill="#dbeafe" />
            <path d="M810 58v34M793 75h34" stroke="#0a61d7" strokeWidth="2" />
          </g>
        ) : null}

        {variant === 'pricing' ? (
          <g stroke="#79a8e8" strokeWidth="2.2">
            {/* Pallets and cartons */}
            <path d="M500 346h420M530 354v17M600 354v17M670 354v17M740 354v17M810 354v17M880 354v17" stroke="#64748b" strokeWidth="5" />
            {[
              [535, 225], [620, 225], [705, 225], [790, 225],
              [575, 145], [660, 145], [745, 145],
            ].map(([x, y], i) => (
              <g key={i}>
                <rect x={x} y={y} width="72" height="76" rx="5" fill={i % 2 ? '#dbeafe' : '#eff6ff'} />
                <path d={`M${x + 8} ${y + 17}h56M${x + 36} ${y + 2}v72`} stroke="#0a61d7" strokeOpacity=".42" />
                <rect x={x + 45} y={y + 48} width="17" height="15" rx="2" fill="#fff" />
                <path d={`M${x + 49} ${y + 51}v9M${x + 53} ${y + 51}v9M${x + 57} ${y + 51}v9`} stroke="#0a61d7" />
              </g>
            ))}
            {/* Pallet wrap */}
            <path d="M525 135q180-35 365 0M520 132l22 220M890 132l-20 220M540 290q175 24 333 0" stroke="#60a5fa" strokeOpacity=".55" strokeDasharray="7 7" />
            {/* Forklift */}
            <path d="M160 310h150v74H160zM310 338h90v46h-90z" fill="#dbeafe" />
            <path d="M185 310v-90h120v90M305 220h12v164M317 384h72" stroke="#0a61d7" strokeWidth="8" />
            <path d="M190 230h105v80H190z" fill="#bfdbfe" />
            <circle cx="205" cy="391" r="17" fill="#334155" stroke="#fff" strokeWidth="5" />
            <circle cx="340" cy="391" r="17" fill="#334155" stroke="#fff" strokeWidth="5" />
            <path d="M320 338h80M400 338v45" stroke="#0a61d7" strokeWidth="5" />
            {/* operator */}
            <circle cx="248" cy="186" r="15" fill="#f5c9a8" stroke="#64748b" />
            <path d="M232 207q16-13 32 0l10 44h-52z" fill="#0a61d7" />
            <path d="M234 250l-9 39M262 250l10 39" stroke="#475569" strokeWidth="8" />
            <path d="M235 216l-25 30M264 217l24 22" stroke="#64748b" strokeWidth="8" />
            {/* floating cost / tracking card */}
            <rect x="90" y="90" width="182" height="76" rx="13" fill="#fff" />
            <circle cx="116" cy="116" r="9" fill="#dbeafe" stroke="none" />
            <path d="M112 116h8M116 112v8" stroke="#0a61d7" strokeWidth="2" />
            <path d="M137 112h104M137 132h76M137 146h54" stroke="#94a3b8" strokeWidth="4" />
            <path d="M840 80q35-26 70 0M850 95q25-18 50 0M860 110q15-10 30 0" stroke="#0a61d7" strokeWidth="2.5" />
          </g>
        ) : null}

        {variant === 'solutions' ? (
          <g stroke="#79a8e8" strokeWidth="2.2">
            {/* connected distribution route */}
            <path d="M110 335C245 210 350 400 495 270S760 180 895 285" stroke="#0a61d7" strokeWidth="6" strokeOpacity=".48" strokeDasharray="4 14" />
            <circle cx="110" cy="335" r="31" fill="#dbeafe" />
            <circle cx="495" cy="270" r="31" fill="#dbeafe" />
            <circle cx="895" cy="285" r="31" fill="#dbeafe" />
            {/* supplier warehouse */}
            <path d="M52 316l58-42 58 42v57H52z" fill="#eff6ff" />
            <path d="M74 338h70v35H74zM92 338v35M126 338v35" />
            {/* distributor truck */}
            <path d="M418 240h104v54H418zM522 256h42l30 27v11H522z" fill="url(#hero-scene-blue-solutions)" />
            <path d="M535 263h24l21 18h-45z" fill="#bfdbfe" />
            <circle cx="448" cy="299" r="11" fill="#334155" stroke="#fff" strokeWidth="4" />
            <circle cx="554" cy="299" r="11" fill="#334155" stroke="#fff" strokeWidth="4" />
            <path d="M400 307h182" stroke="#64748b" strokeWidth="3" />
            {/* retail storefront */}
            <path d="M830 278h130v100H830z" fill="#eff6ff" />
            <path d="M815 280l15-38h130l18 38z" fill="#dbeafe" />
            <path d="M815 280h163M848 305h25v40h-25zM890 305h49v25h-49z" />
            <path d="M844 261h98" stroke="#0a61d7" strokeWidth="5" />
            {/* last mile worker */}
            <circle cx="745" cy="250" r="14" fill="#f5c9a8" stroke="#64748b" />
            <path d="M730 270q15-12 30 0l8 49h-46z" fill="#0a61d7" />
            <path d="M738 317l-8 42M755 317l11 42" stroke="#475569" strokeWidth="8" />
            <path d="M733 282l-22 23M760 282l26 13" stroke="#64748b" strokeWidth="7" />
            <rect x="786" y="284" width="25" height="25" rx="4" fill="#fff" />
            <path d="M792 290v13M798 290v13M804 290v13" stroke="#0a61d7" strokeWidth="2" />
            {/* tracking beacons */}
            <path d="M110 270q30-30 60 0M495 205q30-30 60 0M895 220q30-30 60 0" stroke="#60a5fa" strokeWidth="2.5" />
          </g>
        ) : null}
      </svg>

      <div className="absolute bottom-0 left-0 h-40 w-full bg-gradient-to-t from-white/55 to-transparent" />
    </div>
  );
}
