"use client";
// FB-346: campo de contraseña con botón para verla mientras se escribe.
import { useState } from "react";

export function CampoClave({ className = "input", ...props }: Omit<React.InputHTMLAttributes<HTMLInputElement>, "type">) {
  const [ver, setVer] = useState(false);
  return (
    <span className="relative block">
      <input {...props} type={ver ? "text" : "password"} className={`${className} pr-16`} />
      <button type="button" onClick={(e) => { e.preventDefault(); setVer(!ver); }} aria-label={ver ? "Ocultar contraseña" : "Ver contraseña"} aria-pressed={ver}
        className="absolute inset-y-0 right-0 flex items-center gap-1 px-3 text-xs font-medium text-gray-500 hover:text-marca-700">
        <svg aria-hidden="true" viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
          <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" /><circle cx="12" cy="12" r="3" />{ver && <path d="M3 3l18 18" />}
        </svg>
        {ver ? "Ocultar" : "Ver"}
      </button>
    </span>
  );
}
