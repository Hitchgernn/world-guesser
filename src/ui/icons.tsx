import type { ReactNode } from "react";

function Icon({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      className="icon" width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"
    >
      {children}
    </svg>
  );
}
type Props = { size?: number };

export const CloseIcon = (p: Props) => <Icon {...p}><path d="M6 6l12 12M18 6L6 18" /></Icon>;
export const BackIcon = (p: Props) => <Icon {...p}><path d="M20 12H5M11 5l-7 7 7 7" /></Icon>;
export const NextIcon = (p: Props) => <Icon {...p}><path d="M4 12h15M13 5l7 7-7 7" /></Icon>;
export const CheckIcon = (p: Props) => <Icon {...p}><path d="M4.5 12.5l5 5 10-11" /></Icon>;
export const ClockIcon = (p: Props) => <Icon {...p}><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></Icon>;
export const PinIcon = (p: Props) => (
  <Icon {...p}><path d="M12 21.5c4-4.6 7-8.2 7-11.8a7 7 0 0 0-14 0c0 3.6 3 7.2 7 11.8z" /><circle cx="12" cy="9.7" r="2.3" /></Icon>
);
export const KeyboardIcon = (p: Props) => (
  <Icon {...p}><rect x="2" y="5.5" width="20" height="13" rx="2.5" /><path d="M6 10h.01M10 10h.01M14 10h.01M18 10h.01M8 14.5h8" /></Icon>
);
export const LetterIcon = (p: Props) => (
  <Icon {...p}><path d="M3 18L8 6l5 12M4.8 14h6.4M17 7h4M17 12h4M17 17h4" /></Icon>
);
export const MusicIcon = (p: Props) => (
  <Icon {...p}><circle cx="7" cy="17.5" r="2.7" /><circle cx="17" cy="15.5" r="2.7" /><path d="M9.7 17.5V6l10-2v11.5" /></Icon>
);
const SPEAKER = "M4 9.5v5h3.5L12 18.5v-13L7.5 9.5z";
export const SoundIcon = (p: Props) => <Icon {...p}><path d={SPEAKER} /><path d="M15.5 9a4 4 0 0 1 0 6M18 6.5a8 8 0 0 1 0 11" /></Icon>;
export const SoundOffIcon = (p: Props) => <Icon {...p}><path d={SPEAKER} /><path d="M16 9.5l5 5M21 9.5l-5 5" /></Icon>;
export const LinkIcon = (p: Props) => (
  <Icon {...p}><path d="M10 14a4 4 0 0 0 5.7 0l3.6-3.6a4 4 0 0 0-5.7-5.7L12.5 5.8M14 10a4 4 0 0 0-5.7 0l-3.6 3.6a4 4 0 0 0 5.7 5.7l1.1-1.1" /></Icon>
);
export const OfflineIcon = (p: Props) => (
  <Icon {...p}><path d="M3 3l18 18M5 12.5a10 10 0 0 1 4-2.3M8.5 16a5 5 0 0 1 6.5-.5M2 8.8a15 15 0 0 1 4.3-2.7M11 5a15 15 0 0 1 11 3.8M12 19.5h.01" /></Icon>
);
export const EyeIcon = (p: Props) => (
  <Icon {...p}><path d="M2 12s3.6-6.5 10-6.5S22 12 22 12s-3.6 6.5-10 6.5S2 12 2 12z" /><circle cx="12" cy="12" r="2.8" /></Icon>
);
export const TrophyIcon = ({ size = 96 }: Props) => (
  <svg className="trophy" width={size} height={size} viewBox="0 0 96 96" aria-hidden="true">
    <path d="M24 20H10c0 17 6 26 19 28M72 20h14c0 17-6 26-19 28" fill="none" stroke="#0b2530" strokeWidth="12" strokeLinecap="round" />
    <path d="M24 20H10c0 17 6 26 19 28M72 20h14c0 17-6 26-19 28" fill="none" stroke="#ffb400" strokeWidth="5" strokeLinecap="round" />
    <path d="M22 9h52v23c0 17-10 29-26 29S22 49 22 32z" fill="#ffb400" stroke="#0b2530" strokeWidth="4" strokeLinejoin="round" />
    <path d="M43 61h10v13H43z" fill="#cc6600" stroke="#0b2530" strokeWidth="4" />
    <path d="M28 74h40v13H28z" fill="#0b2530" stroke="#0b2530" strokeWidth="4" strokeLinejoin="round" />
    <path d="M32 17v15c0 7 2 12 5 16" fill="none" stroke="#fff" strokeWidth="5" strokeLinecap="round" />
  </svg>
);
