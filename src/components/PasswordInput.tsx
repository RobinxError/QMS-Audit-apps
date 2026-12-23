import React, { useState } from 'react';
import { Eye, EyeOff } from 'lucide-react';

interface PasswordInputProps extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'type'> {
  dark?: boolean;
}

export const PasswordInput: React.FC<PasswordInputProps> = ({
  dark = false,
  className = '',
  autoComplete = 'current-password',
  ...props
}) => {
  const [visible, setVisible] = useState(false);

  return (
    <div className="relative">
      <input
        {...props}
        type={visible ? 'text' : 'password'}
        autoComplete={autoComplete}
        className={`w-full pr-10 ${className}`}
      />
      <button
        type="button"
        onClick={() => setVisible((prev) => !prev)}
        className={`p-1.5 absolute right-2 top-1/2 -translate-y-1/2 rounded-lg transition-colors focus:outline-none focus:ring-2 focus:ring-blue-500 ${
          dark
            ? 'text-slate-400 hover:text-white'
            : 'text-slate-400 hover:text-slate-700'
        }`}
        aria-label={visible ? 'Hide password' : 'Show password'}
        title={visible ? 'Hide password' : 'Show password'}
        tabIndex={0}
      >
        {visible ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
      </button>
    </div>
  );
};
