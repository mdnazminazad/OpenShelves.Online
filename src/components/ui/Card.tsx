import React from 'react';

interface CardProps {
  children: React.ReactNode;
  className?: string;
  highlighted?: boolean;
  onClick?: () => void;
}

export const Card: React.FC<CardProps> = ({
  children,
  className = '',
  highlighted = false,
  onClick,
}) => {
  return (
    <div
      onClick={onClick}
      className={`bg-white rounded-[20px] p-6 transition-all duration-300 border ${
        highlighted
          ? 'border-[#1d1d1f] shadow-[0_8px_24px_rgba(29,29,31,0.08)]'
          : 'border-[#1d1d1f]/10 hover:border-[#1d1d1f]/30'
      } ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </div>
  );
};
