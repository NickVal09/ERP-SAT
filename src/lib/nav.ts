/**
 * Módulos de la barra lateral. Sin íconos ni React: el layout (servidor) decide
 * cuáles ve el usuario y pasa sus claves a la navegación (cliente).
 */
export const NAV_ITEMS = [
  { key: "dashboard", href: "/dashboard", match: "/dashboard", label: "Dashboard" },
  { key: "cotizaciones", href: "/cotizaciones", match: "/cotizaciones", label: "Cotizaciones" },
  { key: "ssoma", href: "/ssoma", match: "/ssoma", label: "Seguridad (SSOMA)" },
  { key: "biblioteca", href: "/biblioteca", match: "/biblioteca", label: "Biblioteca y PETS" },
  { key: "operaciones", href: "/operaciones", match: "/operaciones", label: "Operaciones" },
  { key: "logistica", href: "/logistica", match: "/logistica", label: "Logística" },
  { key: "almacen", href: "/almacen", match: "/almacen", label: "Almacén" },
  { key: "rrhh", href: "/rrhh/personal", match: "/rrhh", label: "RR. HH." },
  { key: "maestros", href: "/maestros", match: "/maestros", label: "Maestros" },
  { key: "administracion", href: "/administracion/usuarios", match: "/administracion", label: "Usuarios" },
  { key: "ayuda", href: "/ayuda", match: "/ayuda", label: "Ayuda" },
] as const;

export type NavKey = (typeof NAV_ITEMS)[number]["key"];
