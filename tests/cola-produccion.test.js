import { test } from 'node:test'
import { strict as assert } from 'node:assert'
import { colaProduccion, aprobacionActual } from '../src/lib/cola-produccion.js'

test('prioriza trabajo vencido, excluye pedidos cerrados y conserva equipo y aprobación más reciente', () => {
  const pedidos = [
    { id: 1, numero: 1, estado: 'en_proceso', fechaEntrega: '2026-12-15', items: [{ descripcion: 'Nuevo', maquinas: [{ activoId: 4 }] }], aprobacionesArte: { '0': [{ estado: 'aprobado' }, { estado: 'revision' }] } },
    { id: 2, numero: 2, estado: 'en_proceso', fechaEntrega: '2026-12-10', items: [{ descripcion: 'Urgente' }] },
    { id: 3, estado: 'entregado', items: [{ descripcion: 'Cerrado' }] },
  ]
  const trabajos = colaProduccion(pedidos, [{ id: 4, nombre: 'Láser' }], '2026-12-12')
  assert.deepEqual(trabajos.map(t => t.descripcion), ['Urgente', 'Nuevo'])
  assert.equal(trabajos[1].maquinas[0].nombre, 'Láser')
  assert.equal(aprobacionActual(pedidos[0], 0).estado, 'revision')
})
