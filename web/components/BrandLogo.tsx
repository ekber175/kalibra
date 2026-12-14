type BrandLogoProps = {
  /** Yalnızca SVG ikonu göstermek için `true` verin. */
  compact?: boolean;
  /** Kelime markasının yanında gösterilecek opsiyonel alt başlık (ör. "Klinik Altyapısı"). */
  subtitle?: string;
  size?: "sm" | "md";
  className?: string;
};

export default function BrandLogo({
  compact = false,
  subtitle,
  size = "md",
  className = "",
}: BrandLogoProps) {
  const iconDim = size === "sm" ? "h-5 w-5" : "h-7 w-7";
  const textSize = size === "sm" ? "text-sm" : "text-lg";

  return (
    <span
      className={`inline-flex items-center gap-2 select-none ${className}`.trim()}
    >
      <svg
        xmlns="http://www.w3.org/2000/svg"
        viewBox="0 0 32 32"
        fill="none"
        aria-hidden="true"
        className={`${iconDim} shrink-0`}
      >
        <rect width="32" height="32" rx="8" fill="#0F5132" />
        <rect
          x="8"
          y="9.5"
          width="16"
          height="2"
          rx="1"
          fill="#F7F5F0"
          fillOpacity="0.4"
        />
        <rect x="6" y="15" width="20" height="2" rx="1" fill="#F7F5F0" />
        <rect
          x="8"
          y="20.5"
          width="16"
          height="2"
          rx="1"
          fill="#F7F5F0"
          fillOpacity="0.4"
        />
        <circle
          cx="19"
          cy="16"
          r="3.2"
          fill="#0F5132"
          stroke="#F7F5F0"
          strokeWidth="2"
        />
      </svg>

      {!compact && (
        <span className="inline-flex items-baseline gap-1.5 leading-none">
          <span
            className={`font-display font-semibold tracking-tight text-[#18221D] ${textSize}`}
          >
            Kalibra
          </span>
          {subtitle && (
            <span className="text-[11px] font-medium text-[#5B6861]">
              · {subtitle}
            </span>
          )}
        </span>
      )}
    </span>
  );
}
