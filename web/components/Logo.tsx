/**
 * Bindr mark: a padlock whose left shackle leg rises into the stem of a lowercase "b",
 * with a keyhole in the lock body. The money in a Room stays locked until the rules release it.
 */
const BODY = "M8 4h10v22h28a10 10 0 0 1 10 10v18a10 10 0 0 1-10 10H8Z";
const KEYHOLE = "M35 46.2V54h-6v-7.8a6 6 0 1 1 6 0Z";
const SHACKLE = "M18 14h14a10 10 0 0 1 10 10v2";

export function Logo({ size = 28, color = "currentColor", title = "Bindr" }: { size?: number; color?: string; title?: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" role="img" aria-label={title}>
      <path d={BODY + KEYHOLE} fill={color} fillRule="evenodd" />
      <path d={SHACKLE} fill="none" stroke={color} strokeWidth={8} />
    </svg>
  );
}

export const LOGO_SVG = (fg: string, bg?: string) =>
  `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64">${bg ? `<rect width="64" height="64" rx="12" fill="${bg}"/><g transform="translate(9 9) scale(.72)">` : "<g>"}<path d="${BODY + KEYHOLE}" fill="${fg}" fill-rule="evenodd"/><path d="${SHACKLE}" fill="none" stroke="${fg}" stroke-width="8"/></g></svg>`;
