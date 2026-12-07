import React from "react";
/** Original small vector ornaments: no filters, external images or animation. */
export function Mascot({ theme }: { theme: string }) {
  const fox = theme === "paper",
    dog = theme === "violet" || theme === "night";
  return (
    <svg className="iw-mascot" viewBox="0 0 120 100" aria-hidden="true">
      <g fill="none" stroke="#9aaf8a" strokeWidth="2" strokeLinecap="round">
        <path d="M13 76q3-12 12-12M17 76q-3-9-8-9" />
        <path d="m99 23 2-5 2 5 5 2-5 2-2 5-2-5-5-2Z" />
      </g>
      <ellipse cx="61" cy="91" rx="32" ry="4" fill="#a4b8a4" opacity=".16" />
      <g stroke="#726658" strokeWidth="1.5" strokeLinejoin="round">
        <ellipse
          cx="61"
          cy="76"
          rx="22"
          ry="16"
          fill={fox ? "#efd2aa" : dog ? "#f1e5ce" : "#fffaf0"}
        />
        <ellipse cx="48" cy="87" rx="8" ry="5" fill="#fff6e7" />
        <ellipse cx="75" cy="87" rx="8" ry="5" fill="#fff6e7" />
        {fox ? (
          <>
            <path
              d="M33 45 31 12q20 1 25 23M69 35q7-22 24-23l-3 34"
              fill="#e8b783"
            />
            <path d="m36 32-1-13 13 14M78 33l11-13-2 16" fill="#f0c5ba" />
          </>
        ) : dog ? (
          <>
            <path
              d="M37 34Q12 24 24 66q12 6 18-17M82 34q27-9 14 33-15 3-17-18"
              fill="#cbaa82"
            />
          </>
        ) : (
          <>
            <ellipse
              cx="31"
              cy="49"
              rx="13"
              ry="8"
              transform="rotate(25 31 49)"
              fill="#ddcdb1"
            />
            <ellipse
              cx="90"
              cy="49"
              rx="13"
              ry="8"
              transform="rotate(-25 90 49)"
              fill="#ddcdb1"
            />
          </>
        )}
        <path
          d="M31 46Q27 25 59 25q34-1 34 23 1 26-32 27Q29 74 31 46Z"
          fill={fox ? "#ecc291" : dog ? "#f5e6cc" : "#f3e5cf"}
        />
        {fox && (
          <path
            d="M32 48q12 2 26 13 13-12 33-13-1 25-30 27Q35 72 32 48Z"
            fill="#fff8ed"
            stroke="none"
          />
        )}
        {!fox && !dog && (
          <path
            d="M30 44q-10-9 1-15-1-13 13-11 9-12 20-3 14-7 20 5 15 0 13 13 7 12-6 15-10 2-14-8-9 7-17 0-13 9-20 1-5 6-10 3Z"
            fill="#fffdf5"
          />
        )}
        <path
          d="M46 49v4M75 49v4"
          fill="none"
          strokeWidth="3"
          strokeLinecap="round"
        />
        <path d="m58 57 4 0-2 3Z" fill="#726658" />
        <path
          d="M60 60q-4 7-8 2m8-2q3 7 7 2"
          fill="none"
          strokeLinecap="round"
        />
      </g>
      <g fill="#eab7ac" opacity=".65">
        <ellipse cx="40" cy="59" rx="6" ry="3" />
        <ellipse cx="81" cy="59" rx="6" ry="3" />
      </g>
      <g fill={fox ? "#e4c381" : dog ? "#adc9df" : "#aac591"}>
        <path d="m105 69 2-5 2 5 5 2-5 2-2 5-2-5-5-2Z" />
        <circle cx="17" cy="37" r="3" />
      </g>
    </svg>
  );
}
