import { describe, expect, it } from "vitest";
import { clientInputSchema, contactInputSchema, supplierInputSchema } from "../parties";
import { describeIssue } from "../resources";

const client = { id: null, ruc: "20131312955", businessName: "Cliente S.A.C.", tradeName: "", address: "", sector: "", expectedUpdatedAt: null };
const supplier = {
  id: null,
  ruc: "20100047218",
  businessName: "Proveedor S.A.",
  tradeName: "",
  address: "",
  contactName: "",
  email: "",
  phone: "",
  paymentTerms: "",
  rating: null,
  expectedUpdatedAt: null,
};

const firstError = (r: { success: boolean; error?: { issues: Parameters<typeof describeIssue>[0][] } }) =>
  r.success ? null : describeIssue(r.error!.issues[0]!);

describe("clientInputSchema", () => {
  it("normaliza el RUC y convierte vacíos en null", () => {
    const r = clientInputSchema.parse({ ...client, ruc: "20-13131295-5", businessName: "  Cliente S.A.C. ", sector: " Minería " });
    expect(r).toMatchObject({ ruc: "20131312955", businessName: "Cliente S.A.C.", tradeName: null, address: null, sector: "Minería" });
  });

  it("explica en español qué falta", () => {
    expect(firstError(clientInputSchema.safeParse({ ...client, ruc: "2013" }))).toBe("El RUC tiene 11 dígitos.");
    expect(firstError(clientInputSchema.safeParse({ ...client, businessName: " " }))).toBe("Ingrese la razón social.");
    expect(firstError(clientInputSchema.safeParse({ ...client, sector: "x".repeat(61) }))).toBe("Sector: Máximo 60 caracteres.");
  });
});

describe("contactInputSchema", () => {
  const contact = { id: null, clientId: "c1", name: "Ana Pérez", position: "", email: "", phone: "" };

  it("acepta correo vacío y lo guarda en minúsculas si lo hay", () => {
    expect(contactInputSchema.parse(contact).email).toBeNull();
    expect(contactInputSchema.parse({ ...contact, email: " Ana.Perez@Cliente.PE " }).email).toBe("ana.perez@cliente.pe");
  });

  it("rechaza correos mal escritos y nombres vacíos", () => {
    expect(firstError(contactInputSchema.safeParse({ ...contact, email: "ana@" }))).toBe("Correo no válido.");
    expect(firstError(contactInputSchema.safeParse({ ...contact, name: "" }))).toBe("Ingrese el nombre del contacto.");
  });
});

describe("supplierInputSchema", () => {
  it("acepta calificación en pasos de 0.5 o sin calificar", () => {
    expect(supplierInputSchema.parse({ ...supplier, rating: 4.5 }).rating).toBe(4.5);
    expect(supplierInputSchema.parse(supplier).rating).toBeNull();
  });

  it("rechaza calificaciones fuera de 0–5 o con otros pasos", () => {
    expect(firstError(supplierInputSchema.safeParse({ ...supplier, rating: 6 }))).toBe("La calificación va de 0 a 5.");
    expect(firstError(supplierInputSchema.safeParse({ ...supplier, rating: 3.3 }))).toBe("Calificación: Use pasos de 0.5.");
  });
});
