import type { NextConfig } from "next";
import pkg from "./package.json";

// Política de contenido: todo se sirve desde el propio ERP (sin CDNs ni scripts de terceros).
// Next necesita scripts/estilos en línea; en desarrollo además "unsafe-eval" para la recarga en caliente.
const CSP = [
  "default-src 'self'",
  `script-src 'self' 'unsafe-inline'${process.env.NODE_ENV === "development" ? " 'unsafe-eval'" : ""}`,
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data: blob:",
  "font-src 'self' data:",
  "connect-src 'self'",
  "frame-src 'self' blob:",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'self'",
  "frame-ancestors 'none'",
].join("; ");

// Netlify solo entrega las variables de netlify.toml al COMPILAR, no a las funciones que atienden las pantallas:
// en ese caso se fijan al compilar las de entorno (etiqueta, almacenamiento, cookies, conexiones). Nunca secretos.
// En Docker/VPS se siguen leyendo al ejecutar, como siempre.
const DE_NETLIFY = ["APP_ENV", "STORAGE_DRIVER", "COOKIE_SECURE", "DB_POOL_MAX"] as const;
const envNetlify = process.env.NETLIFY === "true" ? Object.fromEntries(DE_NETLIFY.filter((k) => process.env[k]).map((k) => [k, process.env[k]!])) : {};

const nextConfig: NextConfig = {
  env: { NEXT_PUBLIC_APP_VERSION: pkg.version, NEXT_PUBLIC_APP_ETAPA: String(pkg.erp.etapa), ...envNetlify },
  serverExternalPackages: ["pg", "@prisma/adapter-pg", "pdfkit", "read-excel-file"],
  // Importación de planillas: archivos de hasta 5 MB por acción de servidor.
  experimental: { serverActions: { bodySizeLimit: "6mb" } },
  poweredByHeader: false,
  // En entornos serverless (pruebas online) las funciones solo llevan los archivos que usan: se incluyen el logo de
  // los PDF y los datos de fuentes de pdfkit. En Docker/VPS no cambia nada.
  outputFileTracingIncludes: { "/**": ["./public/marca/logo.png", "./node_modules/pdfkit/js/data/**"] },
  async headers() {
    return [
      {
        source: "/(.*)",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          { key: "Content-Security-Policy", value: CSP },
          { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=(), payment=(), usb=()" },
          { key: "Cross-Origin-Opener-Policy", value: "same-origin" },
          // Un ERP nunca debe aparecer en buscadores (en ningún entorno)
          { key: "X-Robots-Tag", value: "noindex, nofollow" },
        ],
      },
    ];
  },
};
export default nextConfig;
