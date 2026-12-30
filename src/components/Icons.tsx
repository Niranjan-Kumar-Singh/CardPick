import type { JSX } from 'preact';

interface IconProps {
  size?: number;
  class?: string;
}

function Svg({
  size = 18,
  class: className,
  children,
}: IconProps & { children: JSX.Element | JSX.Element[] }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      stroke-width="1.85"
      stroke-linecap="round"
      stroke-linejoin="round"
      class={className}
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

export function BrandLogo({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <rect x="2" y="5" width="28" height="22" rx="6" fill="url(#cpGrad)" />
      <rect x="2" y="5" width="28" height="22" rx="6" stroke="rgba(255,255,255,0.28)" stroke-width="1.2" />
      <path d="M10.5 16.5L14.2 20.2L22 12" stroke="#5df2b0" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round" />
      <defs>
        <linearGradient id="cpGrad" x1="2" y1="5" x2="30" y2="27" gradientUnits="userSpaceOnUse">
          <stop stop-color="#0B241C" />
          <stop offset="1" stop-color="#137352" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function EmvChip() {
  return (
    <svg width="34" height="24" viewBox="0 0 34 24" fill="none" aria-hidden="true" class="card-chip-svg">
      <rect width="34" height="24" rx="5" fill="url(#chipGold)" />
      <rect x="0.6" y="0.6" width="32.8" height="22.8" rx="4.4" stroke="rgba(85,55,0,0.35)" stroke-width="1.2" />
      <path d="M11 0.5V23.5M23 0.5V23.5M0.5 9H11M23 9H33.5M0.5 15H11M23 15H33.5M11 12H23" stroke="rgba(75,48,0,0.38)" stroke-width="1.1" />
      <defs>
        <linearGradient id="chipGold" x1="0" y1="0" x2="34" y2="24" gradientUnits="userSpaceOnUse">
          <stop stop-color="#F7E29B" />
          <stop offset="0.5" stop-color="#DFB852" />
          <stop offset="1" stop-color="#B98B28" />
        </linearGradient>
      </defs>
    </svg>
  );
}

export function ContactlessIcon({ size = 18 }: IconProps) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="M6.5 15.5a6.5 6.5 0 0 0 0-7" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <path d="M10.5 17.5a10 10 0 0 0 0-11" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
      <path d="M14.5 19.5a13.5 13.5 0 0 0 0-15" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" />
    </svg>
  );
}

export function QrMatrixIcon({ size = 20 }: IconProps) {
  return (
    <Svg size={size}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <path d="M14 14h3v3h-3zM19 14h2v2M14 19h2v2M19 19h2v2" />
    </Svg>
  );
}

export function NetworkMark({ network }: { network: string }) {
  const n = network.toLowerCase();
  if (n.includes('visa')) {
    return (
      <span class="network-badge network-badge--visa" aria-label="Visa">
        VISA
      </span>
    );
  }
  if (n.includes('rupay')) {
    return (
      <span class="network-badge network-badge--rupay" aria-label="RuPay">
        RuPay
      </span>
    );
  }
  if (n.includes('american') || n.includes('amex')) {
    return (
      <span class="network-badge network-badge--amex" aria-label="American Express">
        AMEX
      </span>
    );
  }
  return <span class="network-badge">{network}</span>;
}

export function SearchIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="11" cy="11" r="7" />
      <path d="m20 20-3.5-3.5" />
    </Svg>
  );
}

export function MicIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="9" y="3" width="6" height="11" rx="3" />
      <path d="M5 11a7 7 0 0 0 14 0M12 18v3" />
    </Svg>
  );
}

export function ClearIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M18 6 6 18M6 6l12 12" />
    </Svg>
  );
}

export function ArrowLeftIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M19 12H5M11 6l-6 6 6 6" />
    </Svg>
  );
}

export function ChevronRightIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="m9 6 6 6-6 6" />
    </Svg>
  );
}

export function PinIcon({ filled, size = 18 }: IconProps & { filled?: boolean }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill={filled ? 'currentColor' : 'none'}
      stroke="currentColor"
      stroke-width="1.85"
      stroke-linecap="round"
      stroke-linejoin="round"
      aria-hidden="true"
    >
      <path d="M12 17v5M9 3h6l-1 6 3 3v2H7v-2l3-3-1-6z" />
    </svg>
  );
}

export function CheckIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M5 12.5 9.5 17 19 7.5" />
    </Svg>
  );
}

export function CheckCircleIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="m8.5 12.5 2.5 2.5 4.5-5" />
    </Svg>
  );
}

export function AlertIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 9v4M12 17h.01" />
      <path d="M10.3 3.9 2.4 17.5A2 2 0 0 0 4.1 20.5h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
    </Svg>
  );
}

export function SparkleIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="m12 3 1.8 4.8L18.5 9.5l-4.7 1.7L12 16l-1.8-4.8-4.7-1.7 4.7-1.7L12 3z" />
    </Svg>
  );
}

export function HomeIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 10.5 12 3l9 7.5V20a1 1 0 0 1-1 1h-5v-6h-6v6H4a1 1 0 0 1-1-1z" />
    </Svg>
  );
}

export function GridIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="3" width="7" height="7" rx="1.5" />
      <rect x="14" y="3" width="7" height="7" rx="1.5" />
      <rect x="3" y="14" width="7" height="7" rx="1.5" />
      <rect x="14" y="14" width="7" height="7" rx="1.5" />
    </Svg>
  );
}

export function CardsIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
      <path d="M2.5 10h19M6.5 14.5h4" />
    </Svg>
  );
}

export function SettingsIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 7h10M18 7h2M4 17h2M10 17h10M14 5v4M6 15v4" />
      <circle cx="16" cy="7" r="2" />
      <circle cx="8" cy="17" r="2" />
    </Svg>
  );
}

export function SunIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </Svg>
  );
}

export function MoonIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M20.5 14.5A8.5 8.5 0 0 1 9.5 3.5a8.5 8.5 0 1 0 11 11z" />
    </Svg>
  );
}

export function MonitorIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="4" width="18" height="12" rx="2" />
      <path d="M8 20h8M12 16v4" />
    </Svg>
  );
}

export function DownloadIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 3v12m0 0-4-4m4 4 4-4M4 18v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </Svg>
  );
}

export function UploadIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 15V3m0 0-4 4m4-4 4 4M4 18v2a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1v-2" />
    </Svg>
  );
}

export function InfoIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <circle cx="12" cy="12" r="9" />
      <path d="M12 11v5M12 8h.01" />
    </Svg>
  );
}

export function CopyIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="9" y="9" width="11" height="11" rx="2" />
      <path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1" />
    </Svg>
  );
}

export function UndoIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M9 14 4 9l5-5" />
      <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11" />
    </Svg>
  );
}

export function ListIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />
    </Svg>
  );
}

export function WifiOffIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M2 2l20 20M8.5 16.5a5 5 0 0 1 7 0M5 12.8a10 10 0 0 1 5.2-2.6M15.6 10.6A10 10 0 0 1 19 12.8M2 8.8a15 15 0 0 1 4.2-2.5M10.7 5.1A15 15 0 0 1 22 8.8" />
      <path d="M12 20h.01" />
    </Svg>
  );
}

export function PlusIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M12 5v14M5 12h14" />
    </Svg>
  );
}

export function CalendarIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="3" y="4" width="18" height="17" rx="2.5" />
      <path d="M8 2.5v3M16 2.5v3M3 9.5h18" />
    </Svg>
  );
}

export function ChartIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M4 20V10M10 20V4M16 20v-7M21 20H3" />
    </Svg>
  );
}

export function ReceiptIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M6 3h12v18l-3-2-3 2-3-2-3 2V3z" />
      <path d="M9 8h6M9 12h6M9 16h4" />
    </Svg>
  );
}

export function LockIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <rect x="4" y="11" width="16" height="10" rx="2.5" />
      <path d="M8 11V7a4 4 0 0 1 8 0v4" />
    </Svg>
  );
}

export function EyeOffIcon(p: IconProps) {
  return (
    <Svg {...p}>
      <path d="M3 3l18 18M10.6 10.6a2 2 0 0 0 2.8 2.8" />
      <path d="M9.9 5.2A10.4 10.4 0 0 1 12 5c5 0 9.3 3 11 7a11.7 11.7 0 0 1-3 4.2M6.6 6.6C4.2 8 2.5 10 1 12c1.7 4 6 7 11 7 1.7 0 3.3-.3 4.7-.9" />
    </Svg>
  );
}

export function CategoryIcon({ icon, size = 18 }: { icon: string; size?: number }) {
  switch (icon) {
    case 'basket':
      return (
        <Svg size={size}>
          <path d="M5 10h14l-1.5 9h-11L5 10zM9 10l2-5M15 10l-2-5" />
        </Svg>
      );
    case 'bag':
      return (
        <Svg size={size}>
          <path d="M6 8h12l1 12H5L6 8zM9 8V6a3 3 0 0 1 6 0v2" />
        </Svg>
      );
    case 'fork':
      return (
        <Svg size={size}>
          <path d="M7 3v7a2 2 0 0 0 4 0V3M9 12v9M16 3v18M16 3c2 2 2 6 0 8" />
        </Svg>
      );
    case 'shirt':
      return (
        <Svg size={size}>
          <path d="M8 4 4 7l2 3 2-1v11h8V9l2 1 2-3-4-3a4 4 0 0 1-8 0z" />
        </Svg>
      );
    case 'cart':
      return (
        <Svg size={size}>
          <path d="M3 4h2l2.5 11h10L20 7H6.5" />
          <circle cx="9.5" cy="19" r="1.5" />
          <circle cx="16.5" cy="19" r="1.5" />
        </Svg>
      );
    case 'store':
      return (
        <Svg size={size}>
          <path d="M4 9V5h16v4l-1.5 2a2.5 2.5 0 0 1-4 0 2.5 2.5 0 0 1-5 0 2.5 2.5 0 0 1-4 0L4 9zM5 12v8h14v-8" />
        </Svg>
      );
    case 'pill':
      return (
        <Svg size={size}>
          <path d="m10.5 20.5 10-10a4.95 4.95 0 1 0-7-7l-10 10a4.95 4.95 0 1 0 7 7zM8.5 8.5l7 7" />
        </Svg>
      );
    case 'play':
      return (
        <Svg size={size}>
          <rect x="3" y="5" width="18" height="14" rx="3" />
          <path d="m10 9 5 3-5 3V9z" />
        </Svg>
      );
    case 'ticket':
      return (
        <Svg size={size}>
          <path d="M3 8a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v2.5a1.5 1.5 0 0 0 0 3V16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-2.5a1.5 1.5 0 0 0 0-3V8z" />
        </Svg>
      );
    case 'plane':
      return (
        <Svg size={size}>
          <path d="M21 16v-2l-8-5V3.5a1.5 1.5 0 0 0-3 0V9l-8 5v2l8-2.5V19l-2 1.5V22l3.5-1 3.5 1v-1.5L13 19v-5.5l8 2.5z" />
        </Svg>
      );
    case 'train':
      return (
        <Svg size={size}>
          <rect x="5" y="3" width="14" height="14" rx="3" />
          <path d="M5 11h14M8 21l2-4M16 21l-2-4M8.5 14h.01M15.5 14h.01" />
        </Svg>
      );
    case 'car':
      return (
        <Svg size={size}>
          <path d="M5 12l2-5h10l2 5M3 12h18v5H3v-5zM6 17v2M18 17v2" />
        </Svg>
      );
    case 'globe':
      return (
        <Svg size={size}>
          <circle cx="12" cy="12" r="9" />
          <path d="M3.5 9h17M3.5 15h17M12 3a13 13 0 0 1 0 18M12 3a13 13 0 0 0 0 18" />
        </Svg>
      );
    case 'bolt':
      return (
        <Svg size={size}>
          <path d="M13 2 4 14h7l-1 8 9-12h-7l1-8z" />
        </Svg>
      );
    case 'phone':
      return (
        <Svg size={size}>
          <rect x="7" y="2.5" width="10" height="19" rx="2" />
          <path d="M11 18h2" />
        </Svg>
      );
    case 'shield':
      return (
        <Svg size={size}>
          <path d="M12 3 4.5 6v6c0 5 3.3 8.5 7.5 10 4.2-1.5 7.5-5 7.5-10V6L12 3z" />
        </Svg>
      );
    case 'fuel':
      return (
        <Svg size={size}>
          <path d="M4 20V5a2 2 0 0 1 2-2h7a2 2 0 0 1 2 2v15M3 20h13M15 9h2a2 2 0 0 1 2 2v5a1.5 1.5 0 0 0 3 0v-5l-3-3M7 7h5v4H7z" />
        </Svg>
      );
    case 'road':
      return (
        <Svg size={size}>
          <path d="M6 20 9 4M18 20 15 4M12 6v2M12 11v2M12 16v2" />
        </Svg>
      );
    case 'gift':
      return (
        <Svg size={size}>
          <rect x="3" y="8" width="18" height="4" rx="1" />
          <path d="M5 12v8h14v-8M12 8v12M12 8H8.5a2 2 0 1 1 0-4C11 4 12 8 12 8zM12 8h3.5a2 2 0 1 0 0-4C13 4 12 8 12 8z" />
        </Svg>
      );
    case 'stop':
      return (
        <Svg size={size}>
          <circle cx="12" cy="12" r="9" />
          <path d="m6.5 6.5 11 11" />
        </Svg>
      );
    default:
      return (
        <Svg size={size}>
          <rect x="2.5" y="5.5" width="19" height="13" rx="2.5" />
          <path d="M2.5 10h19" />
        </Svg>
      );
  }
}

export function RefreshIcon({ size = 16, class: className }: IconProps) {
  return (
    <Svg size={size} class={className}>
      <path d="M21 12a9 9 0 0 0-9-9 9.75 9.75 0 0 0-6.74 2.74L3 8" />
      <path d="M3 3v5h5" />
      <path d="M3 12a9 9 0 0 0 9 9 9.75 9.75 0 0 0 6.74-2.74L21 16" />
      <path d="M21 21v-5h-5" />
    </Svg>
  );
}

export function CloudIcon({ size = 17, class: className }: IconProps) {
  return (
    <Svg size={size} class={className}>
      <path d="M17.5 19H7a4.5 4.5 0 0 1-.4-8.98A6 6 0 0 1 18.2 9a4 4 0 0 1-.7 10Z" />
    </Svg>
  );
}

export function TrashIcon({ size = 16, class: className }: IconProps) {
  return (
    <Svg size={size} class={className}>
      <path d="M3 6h18" />
      <path d="M8 6V4a1 1 0 0 1 1-1h6a1 1 0 0 1 1 1v2" />
      <path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6" />
    </Svg>
  );
}

export function BellIcon({ size = 18, class: className }: IconProps) {
  return (
    <Svg size={size} class={className}>
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9" />
      <path d="M13.73 21a2 2 0 0 1-3.46 0" />
    </Svg>
  );
}

export function GoogleGLogo({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        fill="#4285F4"
        d="M23.49 12.27c0-.79-.07-1.54-.19-2.27H12v4.51h6.47a5.54 5.54 0 0 1-2.4 3.63v3.01h3.88c2.27-2.09 3.54-5.17 3.54-8.88z"
      />
      <path
        fill="#34A853"
        d="M12 24c3.24 0 5.95-1.08 7.94-2.91l-3.88-3.01c-1.07.72-2.44 1.15-4.06 1.15-3.12 0-5.77-2.11-6.72-4.96H1.28v3.11A12 12 0 0 0 12 24z"
      />
      <path
        fill="#FBBC05"
        d="M5.28 14.27A7.2 7.2 0 0 1 4.9 12c0-.79.14-1.56.38-2.27V6.62H1.28A12 12 0 0 0 0 12c0 1.94.46 3.77 1.28 5.38l4-3.11z"
      />
      <path
        fill="#EA4335"
        d="M12 4.77c1.76 0 3.34.61 4.59 1.8l3.44-3.44C17.94 1.19 15.23 0 12 0A12 12 0 0 0 1.28 6.62l4 3.11C6.23 6.88 8.88 4.77 12 4.77z"
      />
    </svg>
  );
}
