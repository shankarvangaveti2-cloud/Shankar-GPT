import React from 'react';

export function LogoMark({ size = 32, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      aria-hidden="true"
    >
      <rect width="64" height="64" rx="16" fill="#14141A" />
      <rect
        x="1.25"
        y="1.25"
        width="61.5"
        height="61.5"
        rx="14.75"
        stroke="rgba(255, 255, 255, 0.12)"
        strokeWidth="2.5"
      />
      <path
        d="M32 13L47.5 22V40L32 49L16.5 40V22L32 13Z"
        stroke="#10A37F"
        strokeWidth="2.75"
        strokeLinejoin="round"
      />
      <path
        d="M32 19.5L42 25.25V36.75L32 42.5L22 36.75V25.25L32 19.5Z"
        fill="rgba(16, 163, 127, 0.16)"
        stroke="#F4F4F5"
        strokeWidth="2"
        strokeLinejoin="round"
      />
      <circle cx="32" cy="31" r="4" fill="#19C37D" />
    </svg>
  );
}

export function LogoBrand({ size = 32, showTagline = false }) {
  return (
    <div className="brand-lockup">
      <LogoMark size={size} className="brand-mark" />
      <div className="brand-text">
        <span className="brand-name">SHANKARGPT</span>
        {showTagline && <span className="brand-tagline">Think clearly. Build anything.</span>}
      </div>
    </div>
  );
}
