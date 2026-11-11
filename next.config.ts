import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  reactStrictMode: true,
  // Generadores de Office y lector de PDF (TDR): se cargan desde node_modules en el servidor (no se empaquetan)
  serverExternalPackages: ["exceljs", "jszip", "pdfjs-dist", "@napi-rs/canvas"],
  experimental: {
    // 6 fotos del parte diario, un documento de la biblioteca (máx. 10 MB) o el Excel de inventario con fotos (máx. 30 MB)
    serverActions: { bodySizeLimit: "32mb" },
  },
};

export default nextConfig;
