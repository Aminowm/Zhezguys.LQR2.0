const Z = ["11111", "00010", "00100", "01000", "11111"];

/** "Z" as it lights up on the SPIKE hub. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden>
      <rect width="40" height="40" rx="10" fill="#b4531f" />
      {Z.flatMap((row, y) => [...row].map((on, x) => <rect key={`${x}${y}`} x={6.2 + x * 5.7} y={6.2 + y * 5.7} width="4.8" height="4.8" rx="1.2" fill="#fff" opacity={on === "1" ? 1 : 0.22} />))}
    </svg>
  );
}
