import test from 'node:test'
import assert from 'node:assert/strict'
import { calcularCompra } from '../src/lib/compras.js'
import { sugerirPrecioDetal } from '../src/lib/precio-detal.js'

test('el precio al detal incluye el delivery y deja el margen configurado', () => {
  const compra = calcularCompra({ importes: [17], delivery: 5, reparto: 'costo', monedaFactura: 'USD' })
  const precio = sugerirPrecioDetal(compra.lineas[0].costoTotalUsd, 100, 40)
  assert.equal(precio.costoUnitario, 0.22)
  assert.equal(precio.precioUnitario, 0.37)
  assert.equal(precio.ventaTotal, 37)
  assert.equal(precio.gananciaTotal, 15)
})

test('sin margen definido no inventa un precio', () => {
  assert.equal(sugerirPrecioDetal(10, 20, null), null)
  assert.equal(sugerirPrecioDetal(10, 20, 100), null)
})
