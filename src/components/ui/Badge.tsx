import React from 'react';

interface BadgeProps {
  children: React.ReactNode;
  variant?: 'dark' | 'light' | 'muted' | 'coral' | 'sage' | 'indigo' | 'cream';
  className?: string;
}

export const Badge: React.FC<BadgeProps> = ({
  children,
  variant = 'light',
  className = '',
}) => {
  const variantStyles: Record<NonNullable<BadgeProps['variant']>, string> = {
    dark: 'bg-[#1d1d1f] text-white border-[#1d1d1f]',
    light: 'bg-white/90 text-[#1d1d1f] border-[#1d1d1f]/12 backdrop-blur-md',
    muted: 'bg-[#f0f0f2] text-[#6e6e73] border-[#1d1d1f]/8',
    coral: 'bg-[#1d1d1f] text-white border-[#1d1d1f]',
    sage: 'bg-[#f0f0f2] text-[#1d1d1f] border-[#1d1d1f]/12',
    indigo: 'bg-[#1d1d1f] text-[#f5f5f7] border-[#2c2c2e]',
    cream: 'bg-white text-[#1d1d1f] border-[#1d1d1f]/12',
  };

  return (
    <span
      className={`inline-flex items-center px-3 py-1 rounded-full text-[11px] font-medium border tracking-tight font-heading ${variantStyles[variant]} ${className}`}
    >
      {children}
    </span>
  );
};
