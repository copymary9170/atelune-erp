import test from 'node:test'
import assert from 'node:assert/strict'
import { calcularCarritoReventa, precioMinimoReventa } from '../src/lib/carrito-reventa.js'

const productos = [
  { id: 1, nombre: 'Papel bond', stock: 1000, costoPromedio: 0.02, factor: 500, unidadUso: 'hoja', unidadCompra: 'resma' },
  { id: 2, nombre: 'Papel de regalo', stock: 80, costoPromedio: 0.275, factor: 1, unidadUso: 'pliego' },
]

test('suma artículos distintos, promoción por grupo y un solo total', () => {
  const carrito = calcularCarritoReventa([
    { productoId: 1, cantidad: 2, unidadVenta: 'uso' },
    { productoId: 2, cantidad: 4, unidadVenta: 'uso', promocion: true, cantidadPromo: 3, precioPromo: 1 },
  ], productos, 40)
  assert.equal(carrito.lineas[0].venta, 0.08)
  assert.equal(carrito.lineas[1].promocion.grupos, 1)
  assert.equal(carrito.lineas[1].precioMinimoUnitario, 0.28)
  assert.equal(carrito.lineas[1].promocion.precioMinimoGrupo, 0.83)
  assert.equal(precioMinimoReventa(0.275), 0.28)
  assert.equal(carrito.lineas[1].venta, 1.46) // 3 por $1 y el pliego restante a $0,46
  assert.equal(carrito.total, 1.54)
  assert.equal(carrito.costo, 1.14)
  assert.equal(carrito.ganancia, 0.4)
  assert.equal(carrito.pierdeDinero, false)
})

test('avisa si la promoción pierde dinero y rechaza duplicados y stock insuficiente', () => {
  const perdida = calcularCarritoReventa([
    { productoId: 2, cantidad: 3, unidadVenta: 'uso', promocion: true, cantidadPromo: 3, precioPromo: 0.5 },
  ], productos, 40)
  assert.equal(perdida.pierdeDinero, true)
  assert.throws(() => calcularCarritoReventa([
    { productoId: 1, cantidad: 1, unidadVenta: 'uso' }, { productoId: 1, cantidad: 2, unidadVenta: 'uso' },
  ], productos, 40), /Agrupa/)
  assert.throws(() => calcularCarritoReventa([
    { productoId: 1, cantidad: 3, unidadVenta: 'compra' },
  ], productos, 40), /stock/)
})

test('un producto archivado conserva su costo pero no puede venderse', () => {
  assert.throws(() => calcularCarritoReventa([{ productoId:1, cantidad:1, unidadVenta:'uso' }],
    [{ ...productos[0], archivado:true }], 40), /archivado/)
})
