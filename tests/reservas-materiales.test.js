import test from 'node:test'
import assert from 'node:assert/strict'
import { disponibilidadMaterial, faltantesParaPedido, reservasPedidos } from '../src/lib/reservas-materiales.js'

const papel = { id:1, nombre:'Papel bond', stock:10, factor:1, existenciasPorUbicacion:{ 'Sin asignar':8, 'Por revisar · deteriorado':2 } }
const items = [{ cantidad:2, materiales:[{ productoId:1, cantidad:2 }] }]
const pedidos = [
  { id:1, estado:'aprobado', inventarioDescontado:false, items },
  { id:2, estado:'cancelado', inventarioDescontado:false, items },
  { id:3, estado:'en_produccion', inventarioDescontado:true, items },
]
const config = { apartadosReventa:[{ id:'a', estado:'activo', items:[{ productoId:1, cantidad:1, unidadVenta:'uso' }] }] }

test('reserva solo pedidos aprobados sin consumo y apartados; excluye deteriorados', () => {
  assert.equal(reservasPedidos(pedidos, config).get(1), 4)
  assert.deepEqual(disponibilidadMaterial(papel, pedidos, config), { apartado:1, comprometido:4, libre:3 })
  assert.equal(disponibilidadMaterial(papel, pedidos, config, 1).libre, 7)
})

test('una cotización informa el faltante frente a otros pedidos sin alterar stock', () => {
  const propuesta = [{ cantidad:1, materiales:[{ productoId:1, cantidad:4 }] }]
  assert.deepEqual(faltantesParaPedido(propuesta, [papel], pedidos, config),
    [{ productoId:1, nombre:'Papel bond', requerido:4, libre:3 }])
  assert.equal(papel.stock, 10)
})
