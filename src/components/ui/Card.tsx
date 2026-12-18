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
          ? 'border-[#1c4238] shadow-[0_8px_24px_rgba(28,66,56,0.08)]'
          : 'border-[#1c4238]/10 hover:border-[#1c4238]/30'
      } ${onClick ? 'cursor-pointer' : ''} ${className}`}
    >
      {children}
    </div>
  );
};
