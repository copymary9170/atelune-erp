import test from 'node:test'
import assert from 'node:assert/strict'
import { generarAsientos } from '../src/lib/contabilidad.js'
import { reporteRentabilidad } from '../src/lib/reporte-rentabilidad.js'

test('una venta directa entregada entra en ventas, costo de ventas y rentabilidad una sola vez', () => {
  const pedido = { id: 1, numero: 1, estado: 'entregado', fecha: '2026-12-09',
    historial: [{ estado: 'entregado', fecha: '2026-12-09T12:00:00Z', fechaContable: '2026-12-09' }],
    items: [{ descripcion: 'Papel de regalo', lineaId: 1, cantidad: 2 }],
    precios: [{ precio: 20, costo: 12 }], total: 20, subtotal: 20, costoTotal: 12, iva: 0, abonos: [] }
  const movimiento = { id: 1, productoId: 1, pedidoId: 1, tipo: 'salida', cantidad: 2,
    costoUnitario: 6, stockResultante: 3, fecha: '2026-12-09' }
  const asientos = generarAsientos({ pedidos: [pedido], movimientos: [movimiento],
    productos: [{ id: 1, nombre: 'Papel de regalo' }] })
  assert.equal(asientos.flatMap(a => a.lineas).filter(l => l.cuenta === '4.1.01:1').reduce((s, l) => s + l.haber, 0), 20)
  assert.equal(asientos.flatMap(a => a.lineas).filter(l => l.cuenta === '5.1.01').reduce((s, l) => s + l.debe, 0), 12)
  const reporte = reporteRentabilidad([pedido])
  assert.equal(reporte.ventasEvaluadas, 20)
  assert.equal(reporte.costosEvaluados, 12)
})
