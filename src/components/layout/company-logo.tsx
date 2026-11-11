import Image from "next/image";
import { COMPANY_LOGO, COMPANY_NAME, COMPANY_TAGLINE } from "@/lib/brand";
import { cn } from "@/lib/utils";

/** Logo de SAT (usable en componentes de servidor y de cliente). Sobre fondos oscuros va en una tarjeta blanca. */
export function CompanyLogo({ className, priority }: { className?: string; priority?: boolean }) {
  return (
    <Image
      src={COMPANY_LOGO.src}
      alt={`${COMPANY_NAME} — ${COMPANY_TAGLINE}`}
      width={COMPANY_LOGO.width}
      height={COMPANY_LOGO.height}
      priority={priority}
      className={cn("h-auto w-full", className)}
    />
  );
}
