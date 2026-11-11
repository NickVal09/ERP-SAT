-- =============================================================================
--  Almacén (MM) y seguimiento de OT (PM/SD)
--  · Reservas de stock por OT (stock_reservations)
--  · Facturación de la OT (invoicedAt / invoiceRef)
--  · Reglas de integridad del inventario a nivel de base de datos
--  El modelo Prisma `StockItem` es la tabla existente inventory_balances.
-- =============================================================================

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVA', 'ATENDIDA', 'LIBERADA');

-- AlterTable
ALTER TABLE "work_orders" ADD COLUMN     "invoiceRef" TEXT,
ADD COLUMN     "invoicedAt" DATE;

-- CreateTable
CREATE TABLE "stock_reservations" (
    "id" TEXT NOT NULL,
    "workOrderId" TEXT NOT NULL,
    "warehouseId" TEXT NOT NULL,
    "resourceId" TEXT NOT NULL,
    "quantity" DECIMAL(18,6) NOT NULL,
    "issuedQty" DECIMAL(18,6) NOT NULL DEFAULT 0,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVA',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "stock_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "stock_reservations_warehouseId_resourceId_status_idx" ON "stock_reservations"("warehouseId", "resourceId", "status");

-- CreateIndex
CREATE UNIQUE INDEX "stock_reservations_workOrderId_warehouseId_resourceId_key" ON "stock_reservations"("workOrderId", "warehouseId", "resourceId");

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_workOrderId_fkey" FOREIGN KEY ("workOrderId") REFERENCES "work_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_warehouseId_fkey" FOREIGN KEY ("warehouseId") REFERENCES "warehouses"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_resourceId_fkey" FOREIGN KEY ("resourceId") REFERENCES "resources"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_reservations" ADD CONSTRAINT "stock_reservations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- --- Integridad del inventario (Prisma no modela CHECK ni triggers) -----------

-- El stock físico nunca queda negativo, aunque dos despachos compitan
ALTER TABLE "inventory_balances"
  ADD CONSTRAINT "inventory_balances_quantity_nonneg" CHECK ("quantity" >= 0),
  ADD CONSTRAINT "inventory_balances_avgcost_nonneg" CHECK ("avgCost" >= 0);

-- Los movimientos llevan cantidad positiva: el signo lo da el tipo
ALTER TABLE "inventory_movements"
  ADD CONSTRAINT "inventory_movements_quantity_pos" CHECK ("quantity" > 0),
  ADD CONSTRAINT "inventory_movements_unitcost_nonneg" CHECK ("unitCost" >= 0);

-- Lo despachado contra una reserva no supera lo reservado
ALTER TABLE "stock_reservations"
  ADD CONSTRAINT "stock_reservations_quantity_pos" CHECK ("quantity" > 0),
  ADD CONSTRAINT "stock_reservations_issued_range" CHECK ("issuedQty" >= 0 AND "issuedQty" <= "quantity");

-- No se recibe más de lo pedido en la orden de compra
ALTER TABLE "purchase_order_lines"
  ADD CONSTRAINT "purchase_order_lines_received_range" CHECK ("receivedQty" >= 0 AND "receivedQty" <= "quantity");

-- Kardex de solo inserción: las correcciones se registran como ajustes
CREATE OR REPLACE FUNCTION erp_guard_inventory_movement()
RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'El kardex es de solo inserción: registre un ajuste de inventario en lugar de modificar o eliminar movimientos.'
    USING ERRCODE = 'P0001';
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_inventory_movements_immutable BEFORE UPDATE OR DELETE ON inventory_movements
  FOR EACH ROW EXECUTE FUNCTION erp_guard_inventory_movement();
