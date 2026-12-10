import test from 'node:test'
import assert from 'node:assert/strict'
import { resumenProductosReventa, textoComprobanteReventa } from '../src/lib/resumen-reventa.js'
import { resumenSaldoPedido } from '../src/lib/cuentas-cobrar.js'
import { resumenMovimientosCaja } from '../src/lib/caja.js'
import { generarAsientos } from '../src/lib/contabilidad.js'

test('historial considera unidades apartadas, ventas netas y última compra con delivery', () => {
  const producto = { id:1, nombre:'Papel', stock:10, stockMinimo:8, costoPromedio:.25, unidadUso:'pliego' }
  const pedido = { id:4, origen:'reventa_directa', estado:'entregado', numero:2, fecha:'2026-12-10', total:1,
    items:[{ productoId:1, cantidad:2, descripcion:'Papel (pliego)' }], precios:[{ precio:1, costo:.5 }], abonos:[] }
  const [r] = resumenProductosReventa([producto], [pedido], [
    { productoId:1, tipo:'entrada', compra:{}, costoUnitario:.24, fecha:'2026-12-08' },
    { productoId:1, tipo:'entrada', compra:{}, costoUnitario:.30, fecha:'2026-12-09' },
  ], [{ estado:'activo', items:[{ productoId:1, cantidad:2, unidadVenta:'uso' }] }])
  assert.equal(r.unidades, 2)
  assert.equal(r.ganancia, .5)
  assert.equal(r.disponible, 8)
  assert.equal(r.alerta, true)
  assert.equal(r.reposicionCantidad, 1)
  assert.equal(r.costoReposicion, .30)
  assert.match(textoComprobanteReventa(pedido), /Venta #2/)
})

test('el reembolso resta del saldo cobrado y sale de caja', () => {
  const pedido = { id:4, total:.5, abonos:[
    { monto:1, fecha:'2026-12-10', metodo:'Efectivo $' },
    { monto:-.5, fecha:'2026-12-10', metodo:'Efectivo $', reembolsoReventa:true },
  ] }
  assert.deepEqual(resumenSaldoPedido(pedido), { total:.5, cobrado:.5, pendiente:0 })
  const caja = resumenMovimientosCaja({ pedidos:[pedido] }, { fecha:'2026-12-10', metodo:'Efectivo $' })
  assert.equal(caja.entradas, 1)
  assert.equal(caja.salidas, .5)
})

test('una devolución conserva venta original y registra nota de crédito y reembolso en sus fechas', () => {
  const p = { id:7, numero:7, origen:'reventa_directa', estado:'entregado', fecha:'2026-12-08',
    historial:[{ estado:'entregado', fecha:'2026-12-08T15:00:00Z', fechaContable:'2026-12-08' }],
    items:[{ productoId:1, lineaId:1, cantidad:1, descripcion:'Papel' }],
    precios:[{ precio:.5, costo:.25 }], total:.5, subtotal:.5, costoTotal:.25, iva:0,
    ventaOriginalReventa:{ total:1, items:[{ productoId:1, lineaId:1, cantidad:2, descripcion:'Papel' }],
      precios:[{ precio:1, costo:.5 }] },
    devolucionesReventa:[{ indice:0, importe:.5, fecha:'2026-12-10' }],
    abonos:[{ monto:1, fecha:'2026-12-08', metodo:'Efectivo $' },
      { monto:-.5, fecha:'2026-12-10', metodo:'Efectivo $', reembolsoReventa:true }],
  }
  const asientos = generarAsientos({ pedidos:[p] })
  assert.ok(asientos.some(a => a.fecha === '2026-12-10' && /Devolución/.test(a.concepto)))
  assert.ok(asientos.some(a => a.fecha === '2026-12-10' && /Reembolso/.test(a.concepto)))
})
