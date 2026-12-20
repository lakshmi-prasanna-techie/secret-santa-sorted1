import type { CSSProperties } from 'react';

type FlakeVariant = 'small' | 'glow' | 'crystal';

interface SnowflakeSpec {
  id: number;
  variant: FlakeVariant;
  left: string;
  size: number;
  duration: string;
  delay: string;
  sway: string;
  opacity: number;
  animationName: 'snowfall-drift-right' | 'snowfall-drift-left' | 'snowfall-crystal-spin';
}

function pseudoRandom(seed: number): number {
  const x = Math.sin(seed * 127.1 + 311.7) * 43758.5453123;
  return x - Math.floor(x);
}

const FLAKES: SnowflakeSpec[] = Array.from({ length: 68 }, (_, i) => {
  const r1 = pseudoRandom(i + 1);
  const r2 = pseudoRandom(i + 101);
  const r3 = pseudoRandom(i + 201);
  const r4 = pseudoRandom(i + 301);

  let variant: FlakeVariant = 'small';
  if (i % 6 === 0) {
    variant = 'crystal';
  } else if (i % 3 === 1) {
    variant = 'glow';
  }

  const size =
    variant === 'crystal'
      ? 14 + r2 * 9
      : variant === 'glow'
        ? 6 + r2 * 4
        : 3 + r2 * 2.4;

  const durationSeconds =
    variant === 'crystal'
      ? 11 + r3 * 9
      : variant === 'glow'
        ? 9.5 + r3 * 9.5
        : 12 + r3 * 12;

  const swayMag = 18 + r4 * 34;
  const sway = `${i % 2 === 0 ? swayMag.toFixed(0) : (-swayMag).toFixed(0)}px`;

  const animationName =
    variant === 'crystal'
      ? 'snowfall-crystal-spin'
      : i % 2 === 0
        ? 'snowfall-drift-right'
        : 'snowfall-drift-left';

  const opacity =
    variant === 'crystal'
      ? 0.72 + r4 * 0.22
      : variant === 'glow'
        ? 0.68 + r4 * 0.24
        : 0.58 + r4 * 0.28;

  return {
    id: i,
    variant,
    left: `${(r1 * 98).toFixed(2)}%`,
    size,
    duration: `${durationSeconds.toFixed(2)}s`,
    delay: `-${(r3 * durationSeconds).toFixed(2)}s`,
    sway,
    opacity,
    animationName,
  };
});

function CrystalSvg({ size }: { size: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className="block"
    >
      <g stroke="#FFFFFF" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round">
        <path d="M12 2V22" />
        <path d="M3.34 7L20.66 17" />
        <path d="M20.66 7L3.34 17" />
        <path d="M9.5 4.5L12 7L14.5 4.5" />
        <path d="M9.5 19.5L12 17L14.5 19.5" />
        <path d="M4.2 10.2L7.3 9.3L6.4 6.2" />
        <path d="M17.6 17.8L16.7 14.7L19.8 13.8" />
        <path d="M19.8 10.2L16.7 9.3L17.6 6.2" />
        <path d="M6.4 17.8L7.3 14.7L4.2 13.8" />
      </g>
      <circle cx="12" cy="12" r="1.5" fill="#FFFFFF" />
    </svg>
  );
}

interface SnowfallProps {
  zIndexClass?: string;
}

export function Snowfall({ zIndexClass = 'z-[45]' }: SnowfallProps) {
  return (
    <div
      aria-hidden="true"
      className={`fixed inset-0 overflow-hidden pointer-events-none ${zIndexClass}`}
    >
      {FLAKES.map((flake) => {
        const baseStyle: CSSProperties & { '--snow-sway'?: string } = {
          left: flake.left,
          animationName: flake.animationName,
          animationDuration: flake.duration,
          animationDelay: flake.delay,
          opacity: flake.opacity,
          '--snow-sway': flake.sway,
        };

        if (flake.variant === 'crystal') {
          return (
            <span
              key={flake.id}
              className="snowflake snowflake-crystal"
              style={{
                ...baseStyle,
                width: `${flake.size}px`,
                height: `${flake.size}px`,
              }}
            >
              <CrystalSvg size={flake.size} />
            </span>
          );
        }

        if (flake.variant === 'glow') {
          return (
            <span
              key={flake.id}
              className="snowflake snowflake-glow"
              style={{
                ...baseStyle,
                width: `${flake.size}px`,
                height: `${flake.size}px`,
              }}
            />
          );
        }

        return (
          <span
            key={flake.id}
            className="snowflake snowflake-dot"
            style={{
              ...baseStyle,
              width: `${flake.size}px`,
              height: `${flake.size}px`,
            }}
          />
        );
      })}
    </div>
  );
}
