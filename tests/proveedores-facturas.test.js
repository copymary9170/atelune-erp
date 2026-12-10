import test from 'node:test'
import assert from 'node:assert/strict'
import { facturasPorPagar } from '../src/lib/proveedores-facturas.js'

test('agrupa varios renglones de una factura y descuenta sus pagos parciales', () => {
  const movimientos = [
    { tipo:'entrada', pagadoCon:'credito', proveedorId:1, cantidad:2, costoUnitario:3, compra:{ facturaId:'f1', vencimiento:'2026-12-20' } },
    { tipo:'entrada', pagadoCon:'credito', proveedorId:1, cantidad:1, costoUnitario:4, compra:{ facturaId:'f1' } },
  ]
  const [factura] = facturasPorPagar(movimientos, [{ tipo:'pago_proveedor', facturaId:'f1', monto:3 }])
  assert.equal(factura.total, 10)
  assert.equal(factura.pagado, 3)
  assert.equal(factura.saldo, 7)
  assert.equal(factura.vencimiento, '2026-12-20')
})

test('pagos históricos sin factura no se asignan por suposición', () => {
  const [factura] = facturasPorPagar([
    { id:12, tipo:'entrada', pagadoCon:'credito', proveedorId:2, cantidad:1, costoUnitario:5 },
  ], [{ tipo:'pago_proveedor', proveedorId:2, monto:2 }])
  assert.equal(factura.id, 'legado:12')
  assert.equal(factura.saldo, 5)
})
