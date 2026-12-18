import test from 'node:test'
import assert from 'node:assert/strict'
import { opcionesPresentacion, cantidadUso, validarPresentaciones } from '../src/lib/presentaciones.js'
import { saldosLotes, asignacionLotes, alertasVencimiento } from '../src/lib/lotes-inventario.js'

test('convierte cajas, resmas y hojas a una misma unidad de costo', () => {
  const papel = { unidadUso:'hoja', unidadCompra:'resma', factor:500,
    presentacionesCompra:[{nombre:'caja de diez resmas',factor:5000}] }
  assert.deepEqual(opcionesPresentacion(papel).map(p => p.factor), [1,500,5000])
  assert.equal(cantidadUso(papel,2,'extra:0'),10000)
  assert.equal(cantidadUso(papel,1.5,'compra'),750)
  assert.throws(() => validarPresentaciones([{nombre:'Caja',factor:5000},{nombre:'caja',factor:1000}]))
})

test('conserva lotes y descuenta primero el próximo a vencer', () => {
  const entradas = [
    {id:1,productoId:7,tipo:'entrada',cantidad:10,loteCodigo:'A',venceEn:'2027-01-01'},
    {id:2,productoId:7,tipo:'entrada',cantidad:10,loteCodigo:'B',venceEn:'2026-12-25'},
  ]
  assert.deepEqual(asignacionLotes(entradas,12).asignadas,[{id:2,cantidad:10},{id:1,cantidad:2}])
  const movimientos = [...entradas,{id:3,productoId:7,tipo:'salida',cantidad:12,lotesConsumidos:[{id:2,cantidad:10},{id:1,cantidad:2}]}]
  assert.deepEqual(saldosLotes(movimientos).lotes.map(l => l.restante),[8,0])
  assert.deepEqual(alertasVencimiento(movimientos,[{id:7,nombre:'Papel'}],'2026-12-18',30).map(l => l.codigo),['A'])
})
