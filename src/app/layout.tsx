import type { Metadata, Viewport } from "next";
// FB-166: Inter en toda la aplicación (servida desde la propia app, sin depender de Internet)
import "@fontsource/inter/400.css";
import "@fontsource/inter/500.css";
import "@fontsource/inter/600.css";
import "@fontsource/inter/700.css";
import "./variables.css";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "Campo Fértil · ERP", template: "%s · Campo Fértil" },
  description: "Gestión integral: campos, campañas, transporte, flota y administración",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#2d4505" };

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="es" suppressHydrationWarning>
      {/* FB-166: tamaño de letra elegido por cada usuario (A− / A / A+), aplicado antes de dibujar para que no salte */}
      <head><script dangerouslySetInnerHTML={{ __html: "try{var t=localStorage.getItem('tamano-letra');if(t)document.documentElement.dataset.letra=t}catch(e){}" }} /></head>
      <body className="min-h-screen antialiased">{children}</body>
    </html>
  );
}
