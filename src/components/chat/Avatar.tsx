import { useEffect, useState } from 'react';
import { Users, Radio } from 'lucide-react';
import { cn } from '@/lib/utils';
import { usePresence } from '@/hooks/usePresence';

interface AvatarProps {
  src?: string | null;
  name: string;
  size?: 'sm' | 'md' | 'lg' | 'xl';
  isOnline?: boolean;
  userId?: string;
  className?: string;
  type?: 'user' | 'group' | 'channel';
}

const sizeClasses = {
  sm: 'w-10 h-10 text-sm',
  md: 'w-12 h-12 text-base',
  lg: 'w-16 h-16 text-xl',
  xl: 'w-24 h-24 text-3xl'
};

const iconSizes = {
  sm: 'w-5 h-5',
  md: 'w-6 h-6',
  lg: 'w-8 h-8',
  xl: 'w-12 h-12'
};

const colors = [
  'bg-indigo-600', 'bg-rose-600', 'bg-teal-700', 'bg-blue-600',
  'bg-purple-600', 'bg-orange-700', 'bg-cyan-700', 'bg-pink-700',
];

export function Avatar({ src, name, size = 'md', isOnline, userId, className, type = 'user' }: AvatarProps) {
  const online = usePresence();
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!failedUrl) return;
    const retry = () => setFailedUrl(null);
    if (failedUrl !== src) { retry(); return; }
    window.addEventListener('online', retry);
    return () => window.removeEventListener('online', retry);
  }, [failedUrl, src]);
  const showOnline = type === 'user' && (userId ? online.has(userId) : isOnline);
  const label = name?.trim() || (type === 'user' ? 'Contact' : type === 'group' ? 'Group' : 'Channel');
  const words = label.split(/\s+/);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : '']
    .map(word => Array.from(word)[0]).join('').toLocaleUpperCase();
  const identity = userId || label;
  const hue = Array.from(identity).reduce((sum, char) => (sum * 31 + char.charCodeAt(0)) % colors.length, 0);
  const fallback = type === 'group' ? 'bg-teal-700' : type === 'channel' ? 'bg-violet-700' : colors[hue];

  return (
    <span className={cn('relative flex shrink-0', sizeClasses[size], className)}>
      {src && failedUrl !== src ? (
        <img
          key={src}
          src={src}
          alt={label}
          loading="lazy"
          decoding="async"
          draggable={false}
          onError={() => setFailedUrl(src)}
          className="size-full rounded-full bg-secondary object-cover"
        />
      ) : (
        <span
          aria-label={label}
          role="img"
          className={cn('flex size-full items-center justify-center rounded-full font-semibold text-white', fallback)}
        >
          {type === 'group' ? <Users aria-hidden className={iconSizes[size]} /> :
            type === 'channel' ? <Radio aria-hidden className={iconSizes[size]} /> : initials}
        </span>
      )}
      {showOnline && (
        <span role="img" aria-label="Online" className="absolute bottom-0 right-0 size-3 rounded-full border-2 border-card bg-online" />
      )}
    </span>
  );
}
