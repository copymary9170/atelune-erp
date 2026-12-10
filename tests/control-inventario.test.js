import test from 'node:test'
import assert from 'node:assert/strict'
import { reservasProducto, proyectarUbicaciones, diagnosticarInventario } from '../src/lib/control-inventario.js'
import { codigo39 } from '../src/lib/codigo-barras.js'

test('los apartados bloquean otras salidas y la venta propia excluye su reserva', () => {
  const apartados = [{ id:'a', estado:'activo', items:[{ productoId:1, cantidad:2, unidadVenta:'compra' }] },
    { id:'b', estado:'activo', items:[{ productoId:1, cantidad:3, unidadVenta:'uso' }] }]
  assert.equal(reservasProducto(apartados, 1, null, 5), 13)
  assert.equal(reservasProducto(apartados, 1, 'a', 5), 3)
})

test('traslados y salidas por ubicación mantienen el stock físico', () => {
  const p = { stock:10, existenciasPorUbicacion:{ Casa:6, Caja:4 } }
  assert.deepEqual(proyectarUbicaciones(p, { tipo:'salida', cantidad:3, ubicacionOrigen:'Caja' }), { Casa:6, Caja:1 })
  assert.throws(() => proyectarUbicaciones(p, { tipo:'salida', cantidad:5, ubicacionOrigen:'Caja' }), /ubicación/)
  assert.deepEqual(proyectarUbicaciones(p, { tipo:'ajuste', cantidad:8 }), { Casa:4, Caja:4 })
})

test('revisión señala códigos duplicados, apartados imposibles y saldo discordante', () => {
  const productos = [{ id:1, nombre:'A', codigo:'P1', stock:2, costoPromedio:0 },
    { id:2, nombre:'B', codigo:'p1', stock:1, costoPromedio:1 }]
  const avisos = diagnosticarInventario(productos, [{ id:1, productoId:1, stockResultante:3 }],
    [{ estado:'activo', items:[{ productoId:1, cantidad:3, unidadVenta:'uso' }] }])
  assert.ok(avisos.some(a => /duplicado/.test(a.texto)))
  assert.ok(avisos.some(a => /Apartados/.test(a.texto)))
  assert.ok(avisos.some(a => /Kardex/.test(a.texto)))
})

test('etiqueta Code 39 incluye inicio, código y fin, y rechaza símbolos incompatibles', () => {
  const codigo = codigo39('p1')
  assert.equal(codigo.texto, 'P1')
  assert.equal(codigo.barras.length, 20) // 5 barras × 4 símbolos
  assert.ok(codigo.ancho > 60)
  assert.equal(codigo39('papel_1'), null)
})
