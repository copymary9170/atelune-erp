import test from 'node:test'
import assert from 'node:assert/strict'
import { prepararVentaInventario } from '../src/lib/venta-inventario.js'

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
