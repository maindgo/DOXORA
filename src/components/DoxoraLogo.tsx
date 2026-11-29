import React from 'react';

export function DoxoraLogo({ size = 28 }: { size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 32 32"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      aria-hidden="true"
      className="shrink-0"
    >
      <rect width="32" height="32" rx="8" fill="#111827" className="dark:fill-[#2563EB]" />
      <path
        d="M9.5 7.5H18.5L23 12V24.5H9.5V7.5Z"
        stroke="#FFFFFF"
        strokeWidth="1.75"
        strokeLinejoin="round"
      />
      <path
        d="M18.5 7.5V12H23"
        fill="#60A5FA"
        stroke="#FFFFFF"
        strokeWidth="1.5"
        strokeLinejoin="round"
      />
      <path d="M12.5 16H19.5M12.5 19.5H17" stroke="#60A5FA" strokeWidth="1.75" strokeLinecap="round" />
    </svg>
  );
}
