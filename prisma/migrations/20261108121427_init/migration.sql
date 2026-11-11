-- CreateEnum
CREATE TYPE "ResourceCategory" AS ENUM ('MANO_DE_OBRA', 'MATERIAL', 'EQUIPO_HERRAMIENTA', 'SUBCONTRATO');

-- CreateEnum
CREATE TYPE "Discipline" AS ENUM ('CIVIL', 'MECANICA', 'ELECTRICA', 'INSTRUMENTACION', 'GENERAL');

-- CreateEnum
CREATE TYPE "Currency" AS ENUM ('PEN', 'USD');

-- CreateEnum
CREATE TYPE "PermissionAction" AS ENUM ('VIEW', 'CREATE', 'UPDATE', 'DELETE', 'APPROVE', 'EXPORT');

-- CreateEnum
CREATE TYPE "LaborCategory" AS ENUM ('OPERARIO', 'OFICIAL', 'AYUDANTE', 'TECNICO', 'SUPERVISOR', 'INGENIERO', 'ADMINISTRATIVO');

-- CreateEnum
CREATE TYPE "EquipmentOwnership" AS ENUM ('PROPIO', 'ALQUILADO', 'HERRAMIENTA_MENOR');

-- CreateEnum
CREATE TYPE "PriceSource" AS ENUM ('LISTA', 'COTIZACION_PROVEEDOR', 'ORDEN_COMPRA', 'MANUAL');

-- CreateEnum
CREATE TYPE "QuoteStatus" AS ENUM ('BORRADOR', 'EN_REVISION', 'APROBADA', 'ENVIADA', 'ADJUDICADA', 'NO_ADJUDICADA', 'RECHAZADA', 'EN_EJECUCION', 'CERRADA', 'SUPERADA');

-- CreateEnum
CREATE TYPE "WbsItemType" AS ENUM ('TITULO', 'PARTIDA');

-- CreateEnum
CREATE TYPE "ApuQuantityMode" AS ENUM ('CUADRILLA', 'CANTIDAD_FIJA', 'PORCENTAJE');

-- CreateEnum
CREATE TYPE "GgMode" AS ENUM ('PORCENTAJE', 'DESAGREGADO');

-- CreateEnum
CREATE TYPE "SupervisionAllocation" AS ENUM ('GASTOS_GENERALES', 'PRORRATEO_PARTIDAS');

-- CreateEnum
CREATE TYPE "OverheadGroup" AS ENUM ('PERSONAL_TECNICO', 'PERSONAL_ADMINISTRATIVO', 'SSOMA', 'EQUIPOS_Y_MOVILIDAD', 'OFICINA_Y_CAMPAMENTO', 'SEGUROS_Y_FIANZAS', 'FINANCIEROS', 'OTROS');

-- CreateEnum
CREATE TYPE "OverheadNature" AS ENUM ('FIJO', 'VARIABLE');

-- CreateEnum
CREATE TYPE "OverheadBasis" AS ENUM ('DIAS_HABILES', 'MESES', 'GLOBAL');

-- CreateEnum
CREATE TYPE "ApprovalStage" AS ENUM ('COMERCIAL', 'GERENCIA_TECNICA', 'FINANZAS');

-- CreateEnum
CREATE TYPE "ApprovalDecision" AS ENUM ('PENDIENTE', 'APROBADO', 'RECHAZADO');

-- CreateEnum
CREATE TYPE "RequisitionStatus" AS ENUM ('BORRADOR', 'PENDIENTE_APROBACION', 'APROBADA', 'EN_COTIZACION', 'ATENDIDA_PARCIAL', 'ATENDIDA', 'ANULADA');

-- CreateEnum
CREATE TYPE "SupplierQuoteReviewStatus" AS ENUM ('ABIERTA', 'EN_EVALUACION', 'ADJUDICADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('BORRADOR', 'EMITIDA', 'RECEPCION_PARCIAL', 'RECIBIDA', 'CERRADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "WarehouseType" AS ENUM ('CENTRAL', 'OBRA');

-- CreateEnum
CREATE TYPE "MovementType" AS ENUM ('INGRESO_COMPRA', 'SALIDA_CAMPO', 'TRANSFERENCIA_SALIDA', 'TRANSFERENCIA_INGRESO', 'DEVOLUCION_CAMPO', 'AJUSTE_POSITIVO', 'AJUSTE_NEGATIVO');

-- CreateEnum
CREATE TYPE "WorkOrderType" AS ENUM ('PROYECTO', 'MANTENIMIENTO_PREVENTIVO', 'MANTENIMIENTO_CORRECTIVO', 'SERVICIO');

-- CreateEnum
CREATE TYPE "WorkOrderStatus" AS ENUM ('PLANIFICADA', 'LIBERADA', 'EN_EJECUCION', 'SUSPENDIDA', 'TERMINADA', 'CERRADA', 'ANULADA');

-- CreateEnum
CREATE TYPE "DailyLogStatus" AS ENUM ('BORRADOR', 'ENVIADO', 'OBSERVADO', 'APROBADO');

-- CreateEnum
CREATE TYPE "Shift" AS ENUM ('DIA', 'NOCHE');

-- CreateEnum
CREATE TYPE "DocumentType" AS ENUM ('COTIZACION', 'FCC', 'PRESUPUESTO_EXCEL', 'SOLPED', 'ORDEN_COMPRA', 'PARTE_DIARIO');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "emailVerified" TIMESTAMP(3),
    "image" TEXT,
    "passwordHash" TEXT,
    "jobTitle" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT,
    "isSystem" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" TEXT NOT NULL,
    "resource" TEXT NOT NULL,
    "action" "PermissionAction" NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "roleId" TEXT NOT NULL,
    "permissionId" TEXT NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("roleId","permissionId")
);

-- CreateTable
CREATE TABLE "user_roles" (
    "userId" TEXT NOT NULL,
    "roleId" TEXT NOT NULL,
    "assignedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_roles_pkey" PRIMARY KEY ("userId","roleId")
);

-- CreateTable
CREATE TABLE "auth_accounts" (
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "providerAccountId" TEXT NOT NULL,
    "refresh_token" TEXT,
    "access_token" TEXT,
    "expires_at" INTEGER,
    "token_type" TEXT,
    "scope" TEXT,
    "id_token" TEXT,
    "session_state" TEXT,

    CONSTRAINT "auth_accounts_pkey" PRIMARY KEY ("provider","providerAccountId")
);

-- CreateTable
CREATE TABLE "auth_sessions" (
    "sessionToken" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL
);

-- CreateTable
CREATE TABLE "auth_verification_tokens" (
    "identifier" TEXT NOT NULL,
    "token" TEXT NOT NULL,
    "expires" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "auth_verification_tokens_pkey" PRIMARY KEY ("identifier","token")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" TEXT NOT NULL,
    "userId" TEXT,
    "action" TEXT NOT NULL,
    "entity" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "before" JSONB,
    "after" JSONB,
    "ip" TEXT,
    "userAgent" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "type" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "body" TEXT,
    "link" TEXT,
    "readAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_sequences" (
    "id" TEXT NOT NULL,
    "prefix" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "company_settings" (
    "key" TEXT NOT NULL,
    "value" JSONB NOT NULL,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "company_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "clients" (
    "id" TEXT NOT NULL,
    "ruc" VARCHAR(11) NOT NULL,
    "businessName" TEXT NOT NULL,
    "tradeName" TEXT,
    "address" TEXT,
    "sector" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "clients_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "client_contacts" (
    "id" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "position" TEXT,
    "email" TEXT,
    "phone" TEXT,

    CONSTRAINT "client_contacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "suppliers" (
    "id" TEXT NOT NULL,
    "ruc" VARCHAR(11) NOT NULL,
    "businessName" TEXT NOT NULL,
    "tradeName" TEXT,
    "address" TEXT,
    "contactName" TEXT,
    "email" TEXT,
    "phone" TEXT,
    "paymentTerms" TEXT,
    "rating" DECIMAL(3,2),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "suppliers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "units_of_measure" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,

    CONSTRAINT "units_of_measure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_calendars" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "weekendMask" CHAR(7) NOT NULL DEFAULT '0000001',
    "isDefault" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "work_calendars_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "holidays" (
    "id" TEXT NOT NULL,
    "calendarId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "name" TEXT NOT NULL,
    "isNational" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "holidays_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resources" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "category" "ResourceCategory" NOT NULL,
    "unitId" TEXT NOT NULL,
    "discipline" "Discipline" NOT NULL DEFAULT 'GENERAL',
    "currency" "Currency" NOT NULL DEFAULT 'PEN',
    "baseCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "unitPrice" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "resources_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "labor_rates" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "position" TEXT NOT NULL,
    "laborCategory" "LaborCategory" NOT NULL,
    "monthlySalary" DECIMAL(18,4) NOT NULL,
    "familyAllowance" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "dailyHours" DECIMAL(5,2) NOT NULL DEFAULT 8,
    "weeklyHours" DECIMAL(5,2) NOT NULL DEFAULT 48,
    "overtimeTier1Hours" DECIMAL(5,2) NOT NULL DEFAULT 2,
    "overtimeTier1Factor" DECIMAL(9,6) NOT NULL DEFAULT 0.25,
    "overtimeTier2Factor" DECIMAL(9,6) NOT NULL DEFAULT 0.35,
    "gratificationRate" DECIMAL(9,6) NOT NULL DEFAULT 0.166667,
    "gratificationBonusRate" DECIMAL(9,6) NOT NULL DEFAULT 0.09,
    "ctsRate" DECIMAL(9,6) NOT NULL DEFAULT 0.097222,
    "vacationRate" DECIMAL(9,6) NOT NULL DEFAULT 0.083333,
    "essaludRate" DECIMAL(9,6) NOT NULL DEFAULT 0.09,
    "sctrHealthRate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "sctrPensionRate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "lifeInsuranceRate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "otherChargesRate" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "monthlyFixedAllowances" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "cacheLegalHourlyWage" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheMonthlyCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheHourlyCost" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "labor_rates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "materials" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "sku" TEXT,
    "brand" TEXT,
    "model" TEXT,
    "specification" TEXT,
    "minStock" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "leadTimeDays" INTEGER NOT NULL DEFAULT 0,
    "suggestedSupplierId" TEXT,
    "marginFactorOverride" DECIMAL(9,6),

    CONSTRAINT "materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "ownership" "EquipmentOwnership" NOT NULL,
    "capacity" TEXT,
    "brand" TEXT,
    "model" TEXT,
    "acquisitionValue" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "residualValuePct" DECIMAL(9,6) NOT NULL DEFAULT 0.2,
    "usefulLifeYears" DECIMAL(6,2) NOT NULL DEFAULT 5,
    "annualHours" DECIMAL(10,2) NOT NULL DEFAULT 2000,
    "interestRate" DECIMAL(9,6) NOT NULL DEFAULT 0.12,
    "insuranceRate" DECIMAL(9,6) NOT NULL DEFAULT 0.03,
    "maintenanceFactor" DECIMAL(9,6) NOT NULL DEFAULT 0.8,
    "fuelGalPerHour" DECIMAL(10,4) NOT NULL DEFAULT 0,
    "fuelPricePerGal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "lubricantFactor" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "wearCostPerHour" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "rentalRatePerHour" DECIMAL(18,4),
    "cacheHourlyRate" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subcontracts" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "scope" TEXT NOT NULL,
    "supplierId" TEXT,
    "baseCost" DECIMAL(18,4) NOT NULL,
    "marginFactor" DECIMAL(9,6) NOT NULL DEFAULT 1,

    CONSTRAINT "subcontracts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "margin_tiers" (
    "id" TEXT NOT NULL,
    "category" "ResourceCategory" NOT NULL,
    "minCost" DECIMAL(18,4) NOT NULL,
    "maxCost" DECIMAL(18,4),
    "factor" DECIMAL(9,6) NOT NULL,
    "validFrom" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "margin_tiers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "resource_price_history" (
    "id" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "baseCost" DECIMAL(18,4) NOT NULL,
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "currency" "Currency" NOT NULL DEFAULT 'PEN',
    "source" "PriceSource" NOT NULL,
    "supplierId" TEXT,
    "reference" TEXT,
    "validFrom" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "resource_price_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apu_templates" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "unitId" TEXT NOT NULL,
    "discipline" "Discipline" NOT NULL DEFAULT 'GENERAL',
    "dailyOutput" DECIMAL(18,6) NOT NULL,
    "dailyHours" DECIMAL(5,2) NOT NULL DEFAULT 8,
    "notes" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "apu_templates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apu_template_details" (
    "id" TEXT NOT NULL,
    "templateId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "quantityMode" "ApuQuantityMode" NOT NULL,
    "crew" DECIMAL(10,4),
    "quantity" DECIMAL(18,6),
    "wastePct" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "percentBase" "ResourceCategory",
    "percent" DECIMAL(9,6),
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "apu_template_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "project_quotes" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "revision" TEXT NOT NULL DEFAULT 'A',
    "revisionNumber" INTEGER NOT NULL DEFAULT 0,
    "previousRevisionId" TEXT,
    "title" TEXT NOT NULL,
    "clientId" TEXT NOT NULL,
    "contactId" TEXT,
    "location" TEXT,
    "discipline" "Discipline" NOT NULL DEFAULT 'GENERAL',
    "quoteDate" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "validityDays" INTEGER NOT NULL DEFAULT 15,
    "currency" "Currency" NOT NULL DEFAULT 'PEN',
    "exchangeRate" DECIMAL(10,4),
    "dailyHours" DECIMAL(5,2) NOT NULL DEFAULT 8,
    "calendarId" TEXT,
    "startDate" DATE,
    "endDate" DATE,
    "supervisionAllocation" "SupervisionAllocation" NOT NULL DEFAULT 'GASTOS_GENERALES',
    "status" "QuoteStatus" NOT NULL DEFAULT 'BORRADOR',
    "isLocked" BOOLEAN NOT NULL DEFAULT false,
    "lockedAt" TIMESTAMP(3),
    "lockedSnapshot" JSONB,
    "sentAt" TIMESTAMP(3),
    "awardedAt" TIMESTAMP(3),
    "lostReason" TEXT,
    "scope" TEXT,
    "exclusions" TEXT,
    "paymentTerms" TEXT,
    "deliveryTerms" TEXT,
    "notes" TEXT,
    "ownerId" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "cacheWorkingDays" INTEGER,
    "cacheLaborCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheMaterialCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheEquipmentCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheSubcontractCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheDirectCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheOverhead" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheUtility" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheDiscount" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheSubtotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheTax" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheCalculatedAt" TIMESTAMP(3),

    CONSTRAINT "project_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_markups" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "ggMode" "GgMode" NOT NULL DEFAULT 'DESAGREGADO',
    "ggPercent" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "utilityPct" DECIMAL(9,6) NOT NULL DEFAULT 0.10,
    "discountPct" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "igvRate" DECIMAL(9,6) NOT NULL DEFAULT 0.18,
    "applyIgv" BOOLEAN NOT NULL DEFAULT true,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quote_markups_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "overhead_items" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "group" "OverheadGroup" NOT NULL,
    "nature" "OverheadNature" NOT NULL,
    "basis" "OverheadBasis" NOT NULL,
    "description" TEXT NOT NULL,
    "resourceId" TEXT,
    "unitId" TEXT,
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 1,
    "participation" DECIMAL(9,6) NOT NULL DEFAULT 1,
    "duration" DECIMAL(18,6),
    "unitCost" DECIMAL(18,4) NOT NULL,
    "isSupervision" BOOLEAN NOT NULL DEFAULT false,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "cachePartial" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "overhead_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "wbs_items" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "parentId" TEXT,
    "code" TEXT NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "level" INTEGER NOT NULL DEFAULT 0,
    "itemType" "WbsItemType" NOT NULL,
    "description" TEXT NOT NULL,
    "unitId" TEXT,
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "discipline" "Discipline",
    "crews" INTEGER NOT NULL DEFAULT 1,
    "plannedStart" DATE,
    "plannedEnd" DATE,
    "notes" TEXT,
    "cacheUnitCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheTotal" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "wbs_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apu_headers" (
    "id" TEXT NOT NULL,
    "wbsItemId" TEXT NOT NULL,
    "templateId" TEXT,
    "dailyOutput" DECIMAL(18,6) NOT NULL,
    "dailyHours" DECIMAL(5,2),
    "cacheLaborCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheMaterialCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheEquipmentCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheSubcontractCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheUnitCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "apu_headers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "apu_details" (
    "id" TEXT NOT NULL,
    "apuHeaderId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "category" "ResourceCategory" NOT NULL,
    "quantityMode" "ApuQuantityMode" NOT NULL,
    "crew" DECIMAL(10,4),
    "quantity" DECIMAL(18,6),
    "wastePct" DECIMAL(9,6) NOT NULL DEFAULT 0,
    "percentBase" "ResourceCategory",
    "percent" DECIMAL(9,6),
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "cacheQuantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "cachePartial" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "apu_details_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quote_approvals" (
    "id" TEXT NOT NULL,
    "quoteId" TEXT NOT NULL,
    "stage" "ApprovalStage" NOT NULL,
    "decision" "ApprovalDecision" NOT NULL DEFAULT 'PENDIENTE',
    "approverId" TEXT,
    "decidedAt" TIMESTAMP(3),
    "comments" TEXT,
    "signedTotal" DECIMAL(18,4),
    "signatureHash" CHAR(64),

    CONSTRAINT "quote_approvals_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "generated_documents" (
    "id" TEXT NOT NULL,
    "type" "DocumentType" NOT NULL,
    "quoteId" TEXT,
    "purchaseOrderId" TEXT,
    "requisitionId" TEXT,
    "fileName" TEXT NOT NULL,
    "storageKey" TEXT NOT NULL,
    "sha256" CHAR(64) NOT NULL,
    "showCostBreakdown" BOOLEAN NOT NULL DEFAULT false,
    "generatedById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "generated_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requisitions" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "quoteId" TEXT,
    "workOrderId" TEXT,
    "status" "RequisitionStatus" NOT NULL DEFAULT 'BORRADOR',
    "isAutoGenerated" BOOLEAN NOT NULL DEFAULT false,
    "requestedById" TEXT NOT NULL,
    "requiredDate" DATE,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_requisitions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requisition_lines" (
    "id" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "category" "ResourceCategory" NOT NULL,
    "requiredQty" DECIMAL(18,6) NOT NULL,
    "stockAvailable" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "onOrderQty" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "toPurchaseQty" DECIMAL(18,6) NOT NULL,
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "estimatedTotal" DECIMAL(18,4) NOT NULL,
    "sourceBreakdown" JSONB,
    "cacheOrderedQty" DECIMAL(18,6) NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_requisition_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_quote_reviews" (
    "id" TEXT NOT NULL,
    "requisitionId" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "SupplierQuoteReviewStatus" NOT NULL DEFAULT 'ABIERTA',
    "criteria" TEXT,
    "decidedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_quote_reviews_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_quotes" (
    "id" TEXT NOT NULL,
    "reviewId" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "reference" TEXT,
    "quoteDate" DATE NOT NULL,
    "validUntil" DATE,
    "currency" "Currency" NOT NULL DEFAULT 'PEN',
    "paymentTerms" TEXT,
    "deliveryDays" INTEGER,
    "subtotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "isAwarded" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "supplier_quotes_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_quote_lines" (
    "id" TEXT NOT NULL,
    "supplierQuoteId" TEXT NOT NULL,
    "requisitionLineId" TEXT NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "brandOffered" TEXT,
    "notes" TEXT,

    CONSTRAINT "supplier_quote_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "supplierId" TEXT NOT NULL,
    "requisitionId" TEXT,
    "supplierQuoteId" TEXT,
    "workOrderId" TEXT,
    "warehouseId" TEXT NOT NULL,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'BORRADOR',
    "currency" "Currency" NOT NULL DEFAULT 'PEN',
    "exchangeRate" DECIMAL(10,4),
    "issueDate" DATE NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "deliveryDate" DATE,
    "paymentTerms" TEXT,
    "subtotal" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "tax" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "total" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "notes" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" TEXT NOT NULL,
    "purchaseOrderId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "requisitionLineId" TEXT,
    "quantity" DECIMAL(18,6) NOT NULL,
    "unitPrice" DECIMAL(18,4) NOT NULL,
    "lineTotal" DECIMAL(18,4) NOT NULL,
    "receivedQty" DECIMAL(18,6) NOT NULL DEFAULT 0,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "warehouses" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "type" "WarehouseType" NOT NULL,
    "workOrderId" TEXT,
    "address" TEXT,
    "isActive" BOOLEAN NOT NULL DEFAULT true,

    CONSTRAINT "warehouses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_balances" (
    "warehouseId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "avgCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "inventory_balances_pkey" PRIMARY KEY ("warehouseId","resourceId")
);

-- CreateTable
CREATE TABLE "inventory_movements" (
    "id" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "type" "MovementType" NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "unitCost" DECIMAL(18,4) NOT NULL,
    "totalCost" DECIMAL(18,4) NOT NULL,
    "balanceQty" DECIMAL(18,6) NOT NULL,
    "balanceAvgCost" DECIMAL(18,4) NOT NULL,
    "purchaseOrderLineId" TEXT,
    "workOrderId" TEXT,
    "wbsItemId" TEXT,
    "transferGroupId" TEXT,
    "documentRef" TEXT,
    "notes" TEXT,
    "movedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "createdById" TEXT NOT NULL,

    CONSTRAINT "inventory_movements_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_orders" (
    "id" TEXT NOT NULL,
    "number" TEXT NOT NULL,
    "quoteId" TEXT,
    "type" "WorkOrderType" NOT NULL,
    "status" "WorkOrderStatus" NOT NULL DEFAULT 'PLANIFICADA',
    "title" TEXT NOT NULL,
    "description" TEXT,
    "functionalLocation" TEXT,
    "equipmentTag" TEXT,
    "priority" INTEGER NOT NULL DEFAULT 3,
    "plannedStart" DATE,
    "plannedEnd" DATE,
    "actualStart" DATE,
    "actualEnd" DATE,
    "residentId" TEXT,
    "budgetDirectCost" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "budgetLaborHours" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "work_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "work_order_tasks" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "wbsItemId" TEXT NOT NULL,
    "plannedQty" DECIMAL(18,6) NOT NULL,
    "plannedLaborHours" DECIMAL(18,4) NOT NULL,
    "plannedCost" DECIMAL(18,4) NOT NULL,
    "plannedStart" DATE,
    "plannedEnd" DATE,
    "cacheExecutedQty" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "cacheActualHours" DECIMAL(18,4) NOT NULL DEFAULT 0,
    "cacheActualCost" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "work_order_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_work_logs" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "logDate" DATE NOT NULL,
    "shift" "Shift" NOT NULL DEFAULT 'DIA',
    "status" "DailyLogStatus" NOT NULL DEFAULT 'BORRADOR',
    "reportedById" TEXT NOT NULL,
    "approvedById" TEXT,
    "approvedAt" TIMESTAMP(3),
    "weather" TEXT,
    "safetyNotes" TEXT,
    "notes" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "daily_work_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_log_progress" (
    "id" TEXT NOT NULL,
    "dailyLogId" TEXT NOT NULL,
    "wbsItemId" TEXT NOT NULL,
    "executedQty" DECIMAL(18,6) NOT NULL,
    "notes" TEXT,

    CONSTRAINT "daily_log_progress_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_log_labor" (
    "id" TEXT NOT NULL,
    "dailyLogId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "wbsItemId" TEXT,
    "workerName" TEXT,
    "headcount" INTEGER NOT NULL DEFAULT 1,
    "normalHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "overtime25Hours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "overtime35Hours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "cacheCost" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "daily_log_labor_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_log_equipment" (
    "id" TEXT NOT NULL,
    "dailyLogId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "wbsItemId" TEXT,
    "operatingHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "standbyHours" DECIMAL(6,2) NOT NULL DEFAULT 0,
    "cacheCost" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "daily_log_equipment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "daily_log_materials" (
    "id" TEXT NOT NULL,
    "dailyLogId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "wbsItemId" TEXT,
    "quantity" DECIMAL(18,6) NOT NULL,
    "inventoryMovementId" TEXT,
    "cacheCost" DECIMAL(18,4) NOT NULL DEFAULT 0,

    CONSTRAINT "daily_log_materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "s_curve_snapshots" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "periodDate" DATE NOT NULL,
    "plannedValue" DECIMAL(18,4) NOT NULL,
    "earnedValue" DECIMAL(18,4) NOT NULL,
    "actualCost" DECIMAL(18,4) NOT NULL,
    "plannedPct" DECIMAL(9,6) NOT NULL,
    "actualPct" DECIMAL(9,6) NOT NULL,

    CONSTRAINT "s_curve_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_resource_action_key" ON "permissions"("resource", "action");

-- CreateIndex
CREATE UNIQUE INDEX "auth_sessions_sessionToken_key" ON "auth_sessions"("sessionToken");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entityId_idx" ON "audit_logs"("entity", "entityId");

-- CreateIndex
CREATE INDEX "audit_logs_userId_createdAt_idx" ON "audit_logs"("userId", "createdAt");

-- CreateIndex
CREATE INDEX "notifications_userId_readAt_idx" ON "notifications"("userId", "readAt");

-- CreateIndex
CREATE UNIQUE INDEX "document_sequences_prefix_year_key" ON "document_sequences"("prefix", "year");

-- CreateIndex
CREATE UNIQUE INDEX "clients_ruc_key" ON "clients"("ruc");

-- CreateIndex
CREATE INDEX "client_contacts_clientId_idx" ON "client_contacts"("clientId");

-- CreateIndex
CREATE UNIQUE INDEX "suppliers_ruc_key" ON "suppliers"("ruc");

-- CreateIndex
CREATE UNIQUE INDEX "units_of_measure_code_key" ON "units_of_measure"("code");

-- CreateIndex
CREATE UNIQUE INDEX "work_calendars_name_key" ON "work_calendars"("name");

-- CreateIndex
CREATE UNIQUE INDEX "holidays_calendarId_date_key" ON "holidays"("calendarId", "date");

-- CreateIndex
CREATE UNIQUE INDEX "resources_code_key" ON "resources"("code");

-- CreateIndex
CREATE INDEX "resources_category_isActive_idx" ON "resources"("category", "isActive");

-- CreateIndex
CREATE INDEX "resources_name_idx" ON "resources"("name");

-- CreateIndex
CREATE UNIQUE INDEX "labor_rates_resourceId_key" ON "labor_rates"("resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "materials_resourceId_key" ON "materials"("resourceId");

-- CreateIndex
CREATE INDEX "materials_sku_idx" ON "materials"("sku");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_resourceId_key" ON "equipment"("resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "subcontracts_resourceId_key" ON "subcontracts"("resourceId");

-- CreateIndex
CREATE INDEX "margin_tiers_category_minCost_idx" ON "margin_tiers"("category", "minCost");

-- CreateIndex
CREATE INDEX "resource_price_history_resourceId_validFrom_idx" ON "resource_price_history"("resourceId", "validFrom" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "apu_templates_code_key" ON "apu_templates"("code");

-- CreateIndex
CREATE INDEX "apu_templates_discipline_isActive_idx" ON "apu_templates"("discipline", "isActive");

-- CreateIndex
CREATE INDEX "apu_template_details_templateId_idx" ON "apu_template_details"("templateId");

-- CreateIndex
CREATE INDEX "project_quotes_status_idx" ON "project_quotes"("status");

-- CreateIndex
CREATE INDEX "project_quotes_clientId_quoteDate_idx" ON "project_quotes"("clientId", "quoteDate");

-- CreateIndex
CREATE UNIQUE INDEX "project_quotes_code_revision_key" ON "project_quotes"("code", "revision");

-- CreateIndex
CREATE UNIQUE INDEX "quote_markups_quoteId_key" ON "quote_markups"("quoteId");

-- CreateIndex
CREATE INDEX "overhead_items_quoteId_sortOrder_idx" ON "overhead_items"("quoteId", "sortOrder");

-- CreateIndex
CREATE INDEX "wbs_items_quoteId_parentId_sortOrder_idx" ON "wbs_items"("quoteId", "parentId", "sortOrder");

-- CreateIndex
CREATE UNIQUE INDEX "wbs_items_quoteId_code_key" ON "wbs_items"("quoteId", "code");

-- CreateIndex
CREATE UNIQUE INDEX "apu_headers_wbsItemId_key" ON "apu_headers"("wbsItemId");

-- CreateIndex
CREATE INDEX "apu_details_apuHeaderId_sortOrder_idx" ON "apu_details"("apuHeaderId", "sortOrder");

-- CreateIndex
CREATE INDEX "apu_details_resourceId_idx" ON "apu_details"("resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "quote_approvals_quoteId_stage_key" ON "quote_approvals"("quoteId", "stage");

-- CreateIndex
CREATE INDEX "generated_documents_quoteId_idx" ON "generated_documents"("quoteId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requisitions_number_key" ON "purchase_requisitions"("number");

-- CreateIndex
CREATE INDEX "purchase_requisitions_status_idx" ON "purchase_requisitions"("status");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requisition_lines_requisitionId_resourceId_key" ON "purchase_requisition_lines"("requisitionId", "resourceId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_quotes_reviewId_supplierId_key" ON "supplier_quotes"("reviewId", "supplierId");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_quote_lines_supplierQuoteId_requisitionLineId_key" ON "supplier_quote_lines"("supplierQuoteId", "requisitionLineId");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_number_key" ON "purchase_orders"("number");

-- CreateIndex
CREATE INDEX "purchase_orders_status_idx" ON "purchase_orders"("status");

-- CreateIndex
CREATE INDEX "purchase_orders_supplierId_issueDate_idx" ON "purchase_orders"("supplierId", "issueDate");

-- CreateIndex
CREATE INDEX "purchase_order_lines_purchaseOrderId_idx" ON "purchase_order_lines"("purchaseOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_code_key" ON "warehouses"("code");

-- CreateIndex
CREATE UNIQUE INDEX "warehouses_workOrderId_key" ON "warehouses"("workOrderId");

-- CreateIndex
CREATE INDEX "inventory_movements_warehouseId_resourceId_movedAt_idx" ON "inventory_movements"("warehouseId", "resourceId", "movedAt");

-- CreateIndex
CREATE INDEX "inventory_movements_workOrderId_idx" ON "inventory_movements"("workOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_number_key" ON "work_orders"("number");

-- CreateIndex
CREATE UNIQUE INDEX "work_orders_quoteId_key" ON "work_orders"("quoteId");

-- CreateIndex
CREATE INDEX "work_orders_status_idx" ON "work_orders"("status");

-- CreateIndex
CREATE UNIQUE INDEX "work_order_tasks_workOrderId_wbsItemId_key" ON "work_order_tasks"("workOrderId", "wbsItemId");

-- CreateIndex
CREATE UNIQUE INDEX "daily_work_logs_workOrderId_logDate_shift_key" ON "daily_work_logs"("workOrderId", "logDate", "shift");

-- CreateIndex
CREATE UNIQUE INDEX "daily_log_progress_dailyLogId_wbsItemId_key" ON "daily_log_progress"("dailyLogId", "wbsItemId");

-- CreateIndex
CREATE INDEX "daily_log_labor_dailyLogId_idx" ON "daily_log_labor"("dailyLogId");

-- CreateIndex
CREATE INDEX "daily_log_equipment_dailyLogId_idx" ON "daily_log_equipment"("dailyLogId");

-- CreateIndex
CREATE UNIQUE INDEX "daily_log_materials_inventoryMovementId_key" ON "daily_log_materials"("inventoryMovementId");

-- CreateIndex
CREATE INDEX "daily_log_materials_dailyLogId_idx" ON "daily_log_materials"("dailyLogId");

-- CreateIndex
CREATE UNIQUE INDEX "s_curve_snapshots_workOrderId_periodDate_key" ON "s_curve_snapshots"("workOrderId", "periodDate");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permissionId_fkey" FOREIGN KEY ("permissionId") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_roles" ADD CONSTRAINT "user_roles_roleId_fkey" FOREIGN KEY ("roleId") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_accounts" ADD CONSTRAINT "auth_accounts_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "auth_sessions" ADD CONSTRAINT "auth_sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "client_contacts" ADD CONSTRAINT "client_contacts_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "holidays" ADD CONSTRAINT "holidays_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "work_calendars"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resources" ADD CONSTRAINT "resources_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units_of_measure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "labor_rates" ADD CONSTRAINT "labor_rates_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_suggestedSupplierId_fkey" FOREIGN KEY ("suggestedSupplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment" ADD CONSTRAINT "equipment_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subcontracts" ADD CONSTRAINT "subcontracts_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subcontracts" ADD CONSTRAINT "subcontracts_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_price_history" ADD CONSTRAINT "resource_price_history_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "resource_price_history" ADD CONSTRAINT "resource_price_history_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_templates" ADD CONSTRAINT "apu_templates_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units_of_measure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_template_details" ADD CONSTRAINT "apu_template_details_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "apu_templates"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_template_details" ADD CONSTRAINT "apu_template_details_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_quotes" ADD CONSTRAINT "project_quotes_clientId_fkey" FOREIGN KEY ("clientId") REFERENCES "clients"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_quotes" ADD CONSTRAINT "project_quotes_contactId_fkey" FOREIGN KEY ("contactId") REFERENCES "client_contacts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_quotes" ADD CONSTRAINT "project_quotes_calendarId_fkey" FOREIGN KEY ("calendarId") REFERENCES "work_calendars"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_quotes" ADD CONSTRAINT "project_quotes_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_quotes" ADD CONSTRAINT "project_quotes_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "project_quotes" ADD CONSTRAINT "project_quotes_previousRevisionId_fkey" FOREIGN KEY ("previousRevisionId") REFERENCES "project_quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_markups" ADD CONSTRAINT "quote_markups_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overhead_items" ADD CONSTRAINT "overhead_items_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overhead_items" ADD CONSTRAINT "overhead_items_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "overhead_items" ADD CONSTRAINT "overhead_items_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units_of_measure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wbs_items" ADD CONSTRAINT "wbs_items_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wbs_items" ADD CONSTRAINT "wbs_items_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "wbs_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "wbs_items" ADD CONSTRAINT "wbs_items_unitId_fkey" FOREIGN KEY ("unitId") REFERENCES "units_of_measure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_headers" ADD CONSTRAINT "apu_headers_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_headers" ADD CONSTRAINT "apu_headers_templateId_fkey" FOREIGN KEY ("templateId") REFERENCES "apu_templates"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_details" ADD CONSTRAINT "apu_details_apuHeaderId_fkey" FOREIGN KEY ("apuHeaderId") REFERENCES "apu_headers"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "apu_details" ADD CONSTRAINT "apu_details_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_approvals" ADD CONSTRAINT "quote_approvals_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quote_approvals" ADD CONSTRAINT "quote_approvals_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generated_documents" ADD CONSTRAINT "generated_documents_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generated_documents" ADD CONSTRAINT "generated_documents_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generated_documents" ADD CONSTRAINT "generated_documents_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "purchase_requisitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "generated_documents" ADD CONSTRAINT "generated_documents_generatedById_fkey" FOREIGN KEY ("generatedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisitions" ADD CONSTRAINT "purchase_requisitions_requestedById_fkey" FOREIGN KEY ("requestedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisition_lines" ADD CONSTRAINT "purchase_requisition_lines_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "purchase_requisitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requisition_lines" ADD CONSTRAINT "purchase_requisition_lines_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quote_reviews" ADD CONSTRAINT "supplier_quote_reviews_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "purchase_requisitions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quotes" ADD CONSTRAINT "supplier_quotes_reviewId_fkey" FOREIGN KEY ("reviewId") REFERENCES "supplier_quote_reviews"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quotes" ADD CONSTRAINT "supplier_quotes_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quote_lines" ADD CONSTRAINT "supplier_quote_lines_supplierQuoteId_fkey" FOREIGN KEY ("supplierQuoteId") REFERENCES "supplier_quotes"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_quote_lines" ADD CONSTRAINT "supplier_quote_lines_requisitionLineId_fkey" FOREIGN KEY ("requisitionLineId") REFERENCES "purchase_requisition_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplierId_fkey" FOREIGN KEY ("supplierId") REFERENCES "suppliers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_requisitionId_fkey" FOREIGN KEY ("requisitionId") REFERENCES "purchase_requisitions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_supplierQuoteId_fkey" FOREIGN KEY ("supplierQuoteId") REFERENCES "supplier_quotes"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_purchaseOrderId_fkey" FOREIGN KEY ("purchaseOrderId") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_requisitionLineId_fkey" FOREIGN KEY ("requisitionLineId") REFERENCES "purchase_requisition_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "warehouses" ADD CONSTRAINT "warehouses_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_balances" ADD CONSTRAINT "inventory_balances_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_purchaseOrderLineId_fkey" FOREIGN KEY ("purchaseOrderLineId") REFERENCES "purchase_order_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_quoteId_fkey" FOREIGN KEY ("quoteId") REFERENCES "project_quotes"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_orders" ADD CONSTRAINT "work_orders_residentId_fkey" FOREIGN KEY ("residentId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_tasks" ADD CONSTRAINT "work_order_tasks_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "work_order_tasks" ADD CONSTRAINT "work_order_tasks_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_logs" ADD CONSTRAINT "daily_work_logs_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_logs" ADD CONSTRAINT "daily_work_logs_reportedById_fkey" FOREIGN KEY ("reportedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_work_logs" ADD CONSTRAINT "daily_work_logs_approvedById_fkey" FOREIGN KEY ("approvedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_progress" ADD CONSTRAINT "daily_log_progress_dailyLogId_fkey" FOREIGN KEY ("dailyLogId") REFERENCES "daily_work_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_progress" ADD CONSTRAINT "daily_log_progress_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_labor" ADD CONSTRAINT "daily_log_labor_dailyLogId_fkey" FOREIGN KEY ("dailyLogId") REFERENCES "daily_work_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_labor" ADD CONSTRAINT "daily_log_labor_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_labor" ADD CONSTRAINT "daily_log_labor_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_equipment" ADD CONSTRAINT "daily_log_equipment_dailyLogId_fkey" FOREIGN KEY ("dailyLogId") REFERENCES "daily_work_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_equipment" ADD CONSTRAINT "daily_log_equipment_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_equipment" ADD CONSTRAINT "daily_log_equipment_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_materials" ADD CONSTRAINT "daily_log_materials_dailyLogId_fkey" FOREIGN KEY ("dailyLogId") REFERENCES "daily_work_logs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_materials" ADD CONSTRAINT "daily_log_materials_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_materials" ADD CONSTRAINT "daily_log_materials_wbsItemId_fkey" FOREIGN KEY ("wbsItemId") REFERENCES "wbs_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "daily_log_materials" ADD CONSTRAINT "daily_log_materials_inventoryMovementId_fkey" FOREIGN KEY ("inventoryMovementId") REFERENCES "inventory_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "s_curve_snapshots" ADD CONSTRAINT "s_curve_snapshots_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;
