import type { Metadata, Viewport } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "ERP Agro-Transporte", template: "%s · ERP" },
  description: "Gestión integral: campos, campañas, transporte, flota y administración",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#2f7536" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es">
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
