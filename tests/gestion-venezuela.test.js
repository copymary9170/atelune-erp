import test from 'node:test'
import assert from 'node:assert/strict'
import { cajaComprometida } from '../src/lib/tesoreria.js'
import { resumenCorte, cambioTrasCorte } from '../src/lib/cierres-gestion.js'

test('la caja libre resta proveedores, reposición y reserva, sin cobrar deudas de clientes por anticipado', () => {
  const r = cajaComprometida({ saldos:[{ moneda:'USD', saldo:20 },{ moneda:'Bs', saldo:1000 }],
    tasa:250, deudaProveedores:8, reposicion:10, reserva:3 })
  assert.deepEqual(r, { totalUsd:20, totalBs:1000, disponible:24, comprometido:21, libre:3 })
  assert.throws(() => cajaComprometida({ saldos:[], tasa:0, deudaProveedores:0, reposicion:0 }), /tasa/)
})

test('el corte detecta cambios retroactivos aunque los importes totales coincidan', () => {
  const original = resumenCorte([{ fecha:'2026-11-15', concepto:'Venta', origen:{tipo:'pedido',id:1},
    lineas:[{ cuenta:'1', debe:10 },{ cuenta:'2', haber:10 }] }], '2026-11')
  const corregido = resumenCorte([{ fecha:'2026-11-15', concepto:'Venta corregida', origen:{tipo:'pedido',id:1},
    lineas:[{ cuenta:'1', debe:10 },{ cuenta:'2', haber:10 }] }], '2026-11')
  assert.equal(original.debe, corregido.debe)
  assert.equal(cambioTrasCorte(original, corregido), true)
  assert.equal(cambioTrasCorte(original, original), false)
})
