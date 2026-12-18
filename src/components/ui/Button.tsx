import React from 'react';

interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: 'primary' | 'secondary' | 'outline' | 'ghost' | 'inverse';
  size?: 'sm' | 'md' | 'lg';
  children: React.ReactNode;
  icon?: React.ReactNode;
  fullWidth?: boolean;
}

export const Button: React.FC<ButtonProps> = ({
  variant = 'primary',
  size = 'md',
  children,
  icon,
  fullWidth = false,
  className = '',
  disabled,
  ...props
}) => {
  const baseStyles =
    'group relative inline-flex items-center justify-center font-heading font-medium tracking-tight rounded-full transition-all duration-300 active:scale-[0.98] disabled:opacity-45 disabled:cursor-not-allowed overflow-hidden cursor-pointer';

  const sizeStyles = {
    sm: 'h-9 px-4 text-[13px] gap-1.5',
    md: 'h-10 px-5 text-[15px] gap-2',
    lg: 'h-[52px] px-7 text-[15px] gap-2.5',
  };

  const variantStyles = {
    primary: 'bg-[#1c4238] text-white hover:bg-[#12302a] shadow-[0_2px_8px_rgba(0,0,0,0.08)]',
    secondary: 'bg-white text-[#1c4238] border border-[#1c4238]/12 hover:border-[#1c4238]/35 shadow-[0_2px_6px_rgba(0,0,0,0.04)]',
    outline: 'bg-transparent text-[#1c4238] border border-[#1c4238]/20 hover:border-[#1c4238] hover:bg-white/60',
    ghost: 'bg-transparent text-[#1c4238]/80 hover:text-[#1c4238] hover:bg-[#f0f0f2]',
    inverse: 'bg-white text-[#1c4238] hover:bg-[#f5f5f7] shadow-[0_4px_14px_rgba(255,255,255,0.2)]',
  };

  return (
    <button
      className={`${baseStyles} ${sizeStyles[size]} ${variantStyles[variant]} ${fullWidth ? 'w-full' : ''} ${className}`}
      disabled={disabled}
      {...props}
    >
      {icon && (
        <span className="inline-flex items-center justify-center w-0 opacity-0 -translate-x-2 transition-all duration-300 group-hover:w-4 group-hover:opacity-100 group-hover:translate-x-0">
          {icon}
        </span>
      )}
      <span className="transition-transform duration-300">{children}</span>
      {icon && (
        <span className="inline-flex items-center justify-center transition-all duration-300 group-hover:w-0 group-hover:opacity-0 group-hover:translate-x-2">
          {icon}
        </span>
      )}
    </button>
  );
};
