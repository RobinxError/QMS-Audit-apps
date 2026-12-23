import React from 'react';

interface QmsLogoMarkProps {
  className?: string;
  size?: number;
}

/**
 * Official Gold Laurel Shield emblem for Total QMS Audit Management.
 */
export const QmsLogoMark: React.FC<QmsLogoMarkProps> = ({ className = '', size = 56 }) => {
  const uid = React.useId().replace(/:/g, '');
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 120 120"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-label="Total QMS Audit Management Official Emblem"
      role="img"
    >
      <defs>
        <linearGradient id={`gold-${uid}`} x1="16" y1="10" x2="104" y2="112" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#FFE58F" />
          <stop offset="45%" stopColor="#F5B82E" />
          <stop offset="100%" stopColor="#C4830A" />
        </linearGradient>
        <linearGradient id={`navy-${uid}`} x1="28" y1="16" x2="92" y2="102" gradientUnits="userSpaceOnUse">
          <stop offset="0%" stopColor="#1D63FF" />
          <stop offset="42%" stopColor="#0D358A" />
          <stop offset="100%" stopColor="#051436" />
        </linearGradient>
      </defs>

      {/* Left Laurel Leaves */}
      <g fill={`url(#gold-${uid})`}>
        <path d="M25 94C18 89 15 80 18 72C23 76 26 84 25 94Z" />
        <path d="M18 78C11 72 9 63 13 55C18 60 20 69 18 78Z" />
        <path d="M15 61C9 54 9 44 14 37C18 43 19 52 15 61Z" />
        <path d="M19 44C15 37 16 27 22 22C25 29 24 37 19 44Z" />
        <path d="M35 103C27 101 21 94 21 86C28 89 33 95 35 103Z" />
        <path d="M48 109C40 109 33 105 31 98C38 98 44 102 48 109Z" />
      </g>

      {/* Right Laurel Leaves */}
      <g fill={`url(#gold-${uid})`}>
        <path d="M95 94C102 89 105 80 102 72C97 76 94 84 95 94Z" />
        <path d="M102 78C109 72 111 63 107 55C102 60 100 69 102 78Z" />
        <path d="M105 61C111 54 111 44 106 37C102 43 101 52 105 61Z" />
        <path d="M101 44C105 37 104 27 98 22C95 29 96 37 101 44Z" />
        <path d="M85 103C93 101 99 94 99 86C92 89 87 95 85 103Z" />
        <path d="M72 109C80 109 87 105 89 98C82 98 76 102 72 109Z" />
      </g>

      {/* Outer Gold Shield */}
      <path
        d="M60 10L93 23V54C93 76 79 93 60 102C41 93 27 76 27 54V23L60 10Z"
        fill={`url(#gold-${uid})`}
      />

      {/* Inner Deep Navy Shield */}
      <path
        d="M60 15.5L87.5 26.5V54C87.5 72.5 75.5 87.5 60 95.5C44.5 87.5 32.5 72.5 32.5 54V26.5L60 15.5Z"
        fill={`url(#navy-${uid})`}
        stroke="#0A1F4D"
        strokeWidth="1"
      />

      {/* Subtle top sheen */}
      <path
        d="M60 17.5L85 27.5V41C73 45 47 45 35 41V27.5L60 17.5Z"
        fill="#FFFFFF"
        fillOpacity="0.14"
      />

      {/* Mini Clipboard Icon */}
      <rect x="49" y="29" width="22" height="22" rx="3" stroke="#FFFFFF" strokeWidth="2.6" fill="none" />
      <rect x="55" y="25.5" width="10" height="5" rx="1.5" fill="#F5B82E" />
      <path d="M54 37.5L57 40.5L62 35" stroke="#FFE58F" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      <line x1="64" y1="38" x2="67" y2="38" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />
      <line x1="54" y1="45" x2="66" y2="45" stroke="#FFFFFF" strokeWidth="2" strokeLinecap="round" />

      {/* QMS Wordmark */}
      <text
        x="60"
        y="72"
        textAnchor="middle"
        fill="#FFE58F"
        fontFamily="Plus Jakarta Sans, system-ui, sans-serif"
        fontWeight="800"
        fontSize="19"
        letterSpacing="1"
      >
        QMS
      </text>

      {/* Bottom Gold Checkmark */}
      <path
        d="M52 80.5L58 86.5L69 75.5"
        stroke={`url(#gold-${uid})`}
        strokeWidth="3.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
};
