"use client";

import { Button } from "@/components/ui/button";

/** Imprime la página (el navegador permite "Guardar como PDF"). */
export function PrintButton({ children }: { children: React.ReactNode }) {
  return (
    <Button type="button" size="sm" variant="outline" className="print:hidden" onClick={() => window.print()}>
      {children}
    </Button>
  );
}
