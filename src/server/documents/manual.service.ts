import "server-only";
import { Prisma } from "@prisma/client";
import { prisma } from "@/server/db";
import { buildManualDocx, manualFileName } from "@/lib/export/manual-generator";
import { adminManual, RESOURCE_LABEL, type ModelSummary, type RoleMatrixRow } from "@/lib/manuals/admin-manual";
import { userManual } from "@/lib/manuals/user-manual";
import { todayInLima } from "@/lib/quotes/new-quote";
import { loadCompanyProfile } from "./fcc.data";
import { docxLogo } from "./word.service";

export const MANUAL_VERSION = "3.4";
export type ManualSlug = "usuario" | "tecnico";

const ACTIONS = ["VIEW", "CREATE", "UPDATE", "DELETE", "APPROVE", "EXPORT"] as const;
const ACTION_LABEL: Record<string, string> = { VIEW: "ver", CREATE: "crear", UPDATE: "modificar", DELETE: "eliminar", APPROVE: "aprobar", EXPORT: "exportar" };

const MODULE_OF: Record<string, string> = {};
for (const [module, models] of Object.entries({
  "Seguridad y configuración": ["User", "Role", "Permission", "RolePermission", "UserRole", "Account", "Session", "VerificationToken", "AuditLog", "Notification", "DocumentSequence", "CompanySetting"],
  "Terceros, unidades y calendario": ["Client", "ClientContact", "Supplier", "UnitOfMeasure", "WorkCalendar", "Holiday"],
  "Maestros de recursos": ["Resource", "LaborRate", "Material", "Equipment", "Subcontract", "MarginTier", "ResourcePriceHistory", "ApuTemplate", "ApuTemplateDetail"],
  "Ventas: cotizaciones y APU": ["ProjectQuote", "QuoteMarkup", "OverheadItem", "WbsItem", "ApuHeader", "ApuDetail", "QuoteApproval", "GeneratedDocument"],
  Compras: ["PurchaseRequisition", "PurchaseRequisitionLine", "SupplierQuoteReview", "SupplierQuote", "SupplierQuoteLine", "PurchaseOrder", "PurchaseOrderLine"],
  Almacén: ["Warehouse", "StockItem", "Reservation", "InventoryMovement", "InventoryImport"],
  Operaciones: ["WorkOrder", "WorkOrderTask", "TaskDependency", "ScheduleBaseline", "ScheduleBaselineTask", "DailyWorkLog", "DailyLogPhoto", "DailyLogProgress", "DailyLogLabor", "DailyLogEquipment", "DailyLogMaterial", "SCurveSnapshot"],
  "Recursos humanos": ["JobTitle", "Employee", "EmployeeTraining", "Assignment", "AttendanceRecord"],
  "Biblioteca y PETS": ["LibraryDocument"],
  "Seguridad (SSOMA)": ["SafetyFile", "IpercRow", "WbsItemProcedure", "ApuTemplateProcedure", "WorkPermit", "SafetyAnalysis", "SafetyTalk", "ToolInspection", "PpeDelivery", "ProcedureAck", "SafetySignature"],
})) {
  for (const m of models) MODULE_OF[m] = module;
}

/** Tablas del esquema vigente (Prisma DMMF), agrupadas por módulo y en orden del esquema. */
function dataModel(): ModelSummary[] {
  const order = Object.values(MODULE_OF).filter((v, i, a) => a.indexOf(v) === i);
  return Prisma.dmmf.datamodel.models
    .map((m) => ({
      module: MODULE_OF[m.name] ?? "Otros",
      model: m.name,
      table: m.dbName ?? m.name,
      // El DMMF trae los saltos de línea del /// como «\n» literal
      description: (m.documentation ?? "").replace(/\\n|\s+/g, " ").trim().split(/(?<=\.)\s/)[0] ?? "",
      fields: m.fields.filter((f) => f.kind !== "object").length,
    }))
    .sort((a, b) => order.indexOf(a.module) - order.indexOf(b.module));
}

async function roleMatrix() {
  const roles = await prisma.role.findMany({ orderBy: { code: "asc" }, include: { permissions: { include: { permission: true } } } });
  const resources = [...new Set((await prisma.permission.findMany({ select: { resource: true } })).map((p) => p.resource))].sort(
    (a, b) => Object.keys(RESOURCE_LABEL).indexOf(a) - Object.keys(RESOURCE_LABEL).indexOf(b),
  );
  const rows: RoleMatrixRow[] = roles.map((r) => {
    const byRes = new Map<string, Set<string>>();
    for (const rp of r.permissions) byRes.set(rp.permission.resource, (byRes.get(rp.permission.resource) ?? new Set()).add(rp.permission.action));
    const isAdmin = r.code === "ADMIN";
    const grants: Record<string, string> = {};
    for (const res of resources) {
      const acts = isAdmin ? new Set<string>(ACTIONS) : (byRes.get(res) ?? new Set<string>());
      if (acts.size === ACTIONS.length) grants[res] = "todo";
      else if (acts.size) grants[res] = ACTIONS.filter((a) => acts.has(a)).map((a) => ACTION_LABEL[a]).join(", ");
    }
    return { code: r.code, name: r.name, grants };
  });
  return { rows, resources };
}

/** Manual en Word, generado con el contenido vigente (roles, tablas) y la identidad de la empresa. */
export async function renderManual(slug: ManualSlug) {
  const [company, logo, matrix] = await Promise.all([loadCompanyProfile(prisma), docxLogo(), roleMatrix()]);
  const date = todayInLima();
  const ctx = { logo, company: { legalName: company.legalName, ruc: company.ruc } };
  const doc =
    slug === "usuario"
      ? userManual({
          date,
          version: MANUAL_VERSION,
          roles: matrix.rows.map((r) => ({
            name: r.name,
            access:
              r.code === "ADMIN"
                ? "Todos los módulos y acciones."
                : Object.entries(r.grants)
                    .map(([res, acts]) => `${RESOURCE_LABEL[res] ?? res}: ${acts}`)
                    .join("; ") || "Sin permisos asignados.",
          })),
        })
      : adminManual({ date, version: MANUAL_VERSION, models: dataModel(), roles: matrix.rows, resources: matrix.resources });
  return { bytes: await buildManualDocx(doc, ctx), fileName: manualFileName(slug) };
}
