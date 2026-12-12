import { useState } from 'react';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  ring?: boolean;
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<AvatarProps['size']>, string> = {
  xs: 'w-7 h-7 text-[11px]',
  sm: 'w-9 h-9 text-xs',
  md: 'w-11 h-11 text-sm',
  lg: 'w-14 h-14 text-base',
  xl: 'w-20 h-20 text-xl',
};

const PALETTES = [
  'bg-[#2A1D19] text-[#FF8C61]',
  'bg-[#1D2430] text-[#7FB3FF]',
  'bg-[#1C2A24] text-[#5EEAD4]',
  'bg-[#2A221B] text-[#FBBF24]',
  'bg-[#261E2B] text-[#E879F9]',
];

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return 'C';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[1][0]).toUpperCase();
}

function pickPalette(name: string): string {
  let hash = 0;
  for (let i = 0; i < name.length; i += 1) {
    hash = (hash * 31 + name.charCodeAt(i)) % PALETTES.length;
  }
  return PALETTES[Math.abs(hash) % PALETTES.length];
}

export function Avatar({
  src,
  name,
  size = 'md',
  isOnline,
  ring = false,
  className = '',
}: AvatarProps) {
  const [imgFailed, setImgFailed] = useState(false);
  const showImage = Boolean(src && !imgFailed);

  return (
    <div
      className={`relative shrink-0 inline-flex items-center justify-center rounded-full ${
        ring ? 'p-[2px] bg-gradient-to-tr from-[#FF6B35] to-[#F59E0B]' : ''
      } ${className}`}
    >
      <div
        className={`${SIZE_CLASSES[size]} rounded-full overflow-hidden flex items-center justify-center font-semibold select-none ${
          ring ? 'ring-2 ring-[#0B0C0E]' : 'border border-white/10'
        } ${showImage ? 'bg-[#1A1D24]' : pickPalette(name)}`}
      >
        {showImage ? (
          <img
            src={src || ''}
            alt={`${name} avatar`}
            referrerPolicy="no-referrer"
            onError={() => setImgFailed(true)}
            className="w-full h-full object-cover"
          />
        ) : (
          <span>{getInitials(name)}</span>
        )}
      </div>
      {isOnline === true && (
        <span
          aria-label="Online"
          className="absolute bottom-0 right-0 w-3 h-3 rounded-full bg-[#22C55E] ring-2 ring-[#0B0C0E]"
        />
      )}
    </div>
  );
}
