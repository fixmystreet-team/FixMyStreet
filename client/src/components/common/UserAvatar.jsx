import React, { useState, useEffect } from 'react';

const SIZE_CLASSES = {
  sm: 'w-7 h-7 text-xs',
  md: 'w-10 h-10 text-sm',
  lg: 'w-14 h-14 text-lg',
  xl: 'w-24 h-24 text-2xl'
};

function getInitials(name) {
  if (!name || typeof name !== 'string') return 'U';
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return `${parts[0][0]}${parts[parts.length - 1][0]}`.toUpperCase();
}

export default function UserAvatar({ user, srcOverride = null, size = 'md', className = '' }) {
  const [imgError, setImgError] = useState(false);
  const imageSrc = srcOverride || user?.avatarUrl;

  useEffect(() => {
    setImgError(false);
  }, [imageSrc]);

  const sizeClass = SIZE_CLASSES[size] || SIZE_CLASSES.md;

  if (imageSrc && !imgError) {
    return (
      <img
        src={imageSrc}
        alt={`${user?.name || 'User'} avatar`}
        onError={() => setImgError(true)}
        className={`${sizeClass} rounded-full object-cover border border-slate-200 bg-slate-100 flex-shrink-0 ${className}`}
      />
    );
  }

  return (
    <div
      aria-label={`${user?.name || 'User'} default avatar`}
      className={`${sizeClass} rounded-full bg-emerald-600/90 text-white font-bold flex items-center justify-center border border-emerald-500/40 flex-shrink-0 select-none ${className}`}
    >
      {getInitials(user?.name)}
    </div>
  );
}
