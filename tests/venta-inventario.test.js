import test from 'node:test'
import assert from 'node:assert/strict'
import { prepararVentaInventario } from '../src/lib/venta-inventario.js'
import { equivalenteBs, detalleTasaOperacion } from '../src/lib/pagos.js'
import { prepararAbono } from '../src/db.js'

test('papel bond puede venderse por hoja o por resma sin duplicar producto', () => {
  const bond = { tipo: 'insumo', nombre: 'Papel bond', unidadUso: 'hoja', unidadCompra: 'resma',
    factor: 500, stock: 1000, costoPromedio: 0.02 }
  const hojas = prepararVentaInventario(bond, 10, 'uso', 40)
  assert.equal(hojas.unidadesUso, 10)
  assert.equal(hojas.total, 0.4)
  const resma = prepararVentaInventario(bond, 1, 'compra', 40)
  assert.equal(resma.unidadesUso, 500)
  assert.equal(resma.precioUnitario, 16.67)
  assert.equal(resma.total, 16.67)
})

test('no propone venta si falta costo o la cantidad no es entera', () => {
  assert.equal(prepararVentaInventario({ costoPromedio: 0 }, 1), null)
  assert.equal(prepararVentaInventario({ costoPromedio: 2 }, 1.5), null)
})

test('la tasa elegida convierte precio unitario y total sin cambiar el costo USD', () => {
  const hoja = { costoPromedio: 0.02, unidadUso: 'hoja', factor: 500 }
  const venta = prepararVentaInventario(hoja, 3, 'uso', 40)
  const tasa = 950
  assert.equal(venta.precioUnitario, 0.04)
  assert.equal(venta.total, 0.12)
  assert.equal(equivalenteBs(venta.precioUnitario, tasa), 38)
  assert.equal(equivalenteBs(venta.total, tasa), 114)
  const detalle = detalleTasaOperacion(tasa, '2026-12-09', { tipo: 'bcv_usd', fuente: 'BCV' })
  assert.equal(detalle.efectivaBsPorUsd, tasa)
  assert.equal(detalle.fecha, '2026-12-09')
})

test('la venta de mostrador puede liquidarse en Bs con un solo cobro y saldo cero', () => {
  const pedido = { id: 3, estado: 'entregado', total: 0.12, abonos: [] }
  const abono = prepararAbono(pedido, { fecha: '2026-12-10', metodo: 'Pago móvil',
    monedaPago: 'Bs', tasa: 950, tipoTasa: 'bcv_usd',
    tasaDetalle: { tipo: 'bcv_usd', fuente: 'BCV' }, modo: 'completo',
    saldoEsperado: 0.12, idOperacion: 'test-venta-3' })
  assert.equal(abono.monto, 0.12)
  assert.equal(abono.montoBs, 114)
  assert.equal(abono.saldoDespues, 0)
  assert.equal(abono.idOperacion, 'test-venta-3')
})
