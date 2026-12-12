import test from 'node:test'
import assert from 'node:assert/strict'
import { crearRuta, marcarEtapa, progresoRuta, resumenProduccion, obtenerRuta, sugerirRuta, agregarLineasComplementarias } from '../src/lib/produccion.js'

test('rutas para impresión, topper, sublimación y reventa', () => {
  for (const id of ['impresion', 'topper', 'sublimacion', 'personalizado', 'reventa']) {
    const ruta = crearRuta(id, '2026-11-17T00:00:00.000Z')
    assert.ok(ruta.etapas.length > 0)
    assert.equal(progresoRuta(ruta).porcentaje, 0)
  }
})
test('no permite saltar etapas, y registra el avance', () => {
  let ruta = crearRuta('impresion')
  assert.throws(() => marcarEtapa(ruta, 'calidad', true), /anteriores/)
  ruta = marcarEtapa(ruta, 'archivo', true, '2026-11-17T12:00:00.000Z')
  assert.equal(progresoRuta(ruta).hechas, 1)
  assert.equal(ruta.etapas[0].fecha, '2026-11-17T12:00:00.000Z')
  ruta = marcarEtapa(ruta, 'impresion', true)
  ruta = marcarEtapa(ruta, 'calidad', true)
  assert.equal(progresoRuta(ruta).completa, true)
  ruta = marcarEtapa(ruta, 'archivo', false)
  assert.equal(progresoRuta(ruta).hechas, 0)
})
test('cada renglón mantiene una ruta independiente y los cerrados no cuentan', () => {
  const ruta = crearRuta('reventa')
  const completa = marcarEtapa(ruta, 'calidad', true)
  const pedidos = [{ estado:'aprobado', items:[{}, {}, {}], produccionEtapas:{ 0:ruta, 1:completa } }, { estado:'entregado',items:[{}] }]
  assert.deepEqual(resumenProduccion(pedidos), { sinRuta:1, enProceso:1, terminados:1 })
  assert.equal(obtenerRuta(pedidos[0].produccionEtapas, 2), null)
})
test('no muta la ruta original', () => {
  const ruta = crearRuta('reventa'); const otra = marcarEtapa(ruta, 'calidad', true)
  assert.equal(ruta.etapas[0].completada, false)
  assert.equal(otra.etapas[0].completada, true)
})

test('3D, láser y acabados tienen etapas independientes y ordenadas', () => {
  for (const id of ['impresion3d','grabadoLaser','plastificado','anillado','escaneo','fotocopia']) {
    let ruta = crearRuta(id)
    assert.ok(ruta.etapas.length >= 3)
    assert.throws(() => marcarEtapa(ruta,ruta.etapas.at(-1).id,true),/anteriores/)
    for (const etapa of ruta.etapas) ruta = marcarEtapa(ruta,etapa.id,true)
    assert.equal(progresoRuta(ruta).completa,true)
  }
  assert.equal(sugerirRuta('Impresión 3D'),'impresion3d')
  assert.equal(sugerirRuta('Grabado láser'),'grabadoLaser')
  assert.equal(sugerirRuta('Fotocopia'),'fotocopia')
})

test('agrega líneas ausentes sin alterar IDs, nombres o márgenes existentes', () => {
  const originales = [{id:3,nombre:'Impresión',margenPct:40},{id:9,nombre:'Plastificado',margenPct:25}]
  const resultado = agregarLineasComplementarias(originales)
  assert.deepEqual(resultado.slice(0,2),originales)
  assert.equal(resultado.filter(l => l.nombre === 'Plastificado').length,1)
  assert.equal(resultado.length,6)
  assert.deepEqual(agregarLineasComplementarias(resultado),resultado)
})
