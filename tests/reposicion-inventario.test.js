import test from 'node:test'
import assert from 'node:assert/strict'
import { sugerenciasReposicion } from '../src/lib/reposicion-inventario.js'

test('propone compra según stock libre, deterioro, compromisos, cobertura y última factura', () => {
  const productos = [{ id:1, nombre:'Papel bond', stock:20, unidadUso:'hojas', factor:1,
    puntoReorden:5, existenciasPorUbicacion:{ 'Sin asignar':18, 'Por revisar · deteriorado':2 } }]
  const movimientos = [
    { productoId:1, tipo:'salida', fecha:'2026-12-01', cantidad:30 },
    { productoId:1, tipo:'salida', fecha:'2026-11-01', cantidad:900 },
    { productoId:1, tipo:'entrada', fecha:'2026-12-05', proveedorId:3, costoUnitario:0.04, compra:{ facturaId:'a' } },
  ]
  const pedidos = [{ id:9, estado:'aprobado', items:[{ cantidad:1, materiales:[{ productoId:1, cantidad:12 }] }] }]
  const config = { apartadosReventa:[{ id:'a', estado:'activo', items:[{ productoId:1, cantidad:2 }] }] }
  const r = sugerenciasReposicion(productos, movimientos, pedidos, config, [{ id:3, nombre:'Distribuidora' }], '2026-12-18')
  assert.equal(r.length, 1)
  assert.equal(r[0].libre, 4)
  assert.equal(r[0].cobertura, 4)
  assert.equal(r[0].cantidad, 10)
  assert.equal(r[0].proveedor, 'Distribuidora')
  assert.equal(r[0].costo, 0.04)
})

test('alerta por cobertura sin mínimo y omite productos archivados', () => {
  const p = { id:1, nombre:'Vinil', stock:3, unidadUso:'cm' }
  const movimientos = [{ productoId:1, tipo:'salida', fecha:'2026-12-10', cantidad:30 }]
  assert.equal(sugerenciasReposicion([p], movimientos, [], {}, [], '2026-12-18')[0].cantidad, 11)
  assert.deepEqual(sugerenciasReposicion([{ ...p, archivado:true }], movimientos, [], {}, [], '2026-12-18'), [])
})
