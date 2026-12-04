// Small line icons (24px grid, 1.8 stroke), drawn for Bindr.
const P = ({ d, size = 18 }: { d: string; size?: number }) => (
  <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <path d={d} />
  </svg>
);
export const IconRooms = () => <P d="M4 4h7v7H4zM13 4h7v7h-7zM4 13h7v7H4zM13 13h7v7h-7z" />;
export const IconAgents = () => <P d="M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM2 21a7 7 0 0 1 14 0M17 3.5a4 4 0 0 1 0 7.5M22 21a7 7 0 0 0-4-6.3" />;
export const IconShield = () => <P d="M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6zM9 12l2 2 4-4" />;
export const IconFlag = () => <P d="M5 21V4M5 4h11l-2 4 2 4H5" />;
export const IconPanel = () => <P d="M4 4h16v16H4zM9 4v16" />;
export const IconMenu = () => <P d="M4 7h16M4 12h16M4 17h16" />;
export const IconClose = () => <P d="M6 6l12 12M18 6L6 18" />;
export const IconExt = () => <P size={13} d="M14 4h6v6M20 4l-9 9M18 14v6H4V6h6" />;
export const IconPlus = () => <P d="M12 5v14M5 12h14" />;
export const IconCompass = () => <P d="M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18zM15.5 8.5l-2 5-5 2 2-5z" />;
export const IconBot = () => <P d="M7 8h10a3 3 0 0 1 3 3v6a3 3 0 0 1-3 3H7a3 3 0 0 1-3-3v-6a3 3 0 0 1 3-3zM12 8V4M12 4h.01M9 13.5v1M15 13.5v1M2 13v2M22 13v2" />;
