import test from 'node:test'
import assert from 'node:assert/strict'
import { calcularVuelto } from '../src/lib/cobros.js'
import { resumenMovimientosCaja } from '../src/lib/caja.js'
import { libroTesoreria } from '../src/lib/tesoreria.js'
import { prepararAbono } from '../src/db.js'

test('vuelto en otra moneda queda separado de la venta y de cada caja', () => {
  const cambio = calcularVuelto({metodo:'Efectivo $',monedaPago:'USD',efectivoRecibido:'20',
    metodoVuelto:'Efectivo Bs',tasa:250},10)
  assert.deepEqual(cambio,{efectivoRecibido:20,vuelto:2500,metodoVuelto:'Efectivo Bs',monedaVuelto:'Bs'})
  const abono = {fecha:'2026-12-12',metodo:'Efectivo $',monto:10,montoBs:2500,
    tasa:250,...cambio}
  const datos = {pedidos:[{id:1,numero:1,abonos:[abono]}]}
  assert.equal(resumenMovimientosCaja(datos,{fecha:'2026-12-12',metodo:'Efectivo $'}).entradas,20)
  assert.equal(resumenMovimientosCaja(datos,{fecha:'2026-12-12',metodo:'Efectivo Bs'}).salidas,2500)
  assert.equal(libroTesoreria(datos,'Efectivo $').neto,20)
  assert.equal(libroTesoreria(datos,'Efectivo Bs').neto,-2500)
})

test('vuelto en la misma moneda conserva el neto aplicado al pedido', () => {
  const cambio = calcularVuelto({metodo:'Efectivo $',monedaPago:'USD',efectivoRecibido:'20',
    metodoVuelto:'Efectivo $',tasa:null},10)
  const datos = {pedidos:[{id:1,abonos:[{fecha:'2026-12-12',metodo:'Efectivo $',monto:10,...cambio}]}]}
  const caja = resumenMovimientosCaja(datos,{fecha:'2026-12-12',metodo:'Efectivo $'})
  assert.equal(caja.entradas,20)
  assert.equal(caja.salidas,10)
  assert.equal(libroTesoreria(datos,'Efectivo $').neto,10)
  assert.throws(() => calcularVuelto({metodo:'Efectivo $',monedaPago:'USD',efectivoRecibido:'5',
    metodoVuelto:'Efectivo $'},10),/menor/)
})

test('el abono aplica solo el saldo y congela recibido y vuelto en dos cajas', () => {
  const a = prepararAbono({total:10,estado:'entregado',abonos:[]},{
    modo:'completo',saldoEsperado:10,fecha:'2026-12-12',metodo:'Efectivo $',monedaPago:'USD',
    tasa:250,efectivoRecibido:'20',metodoVuelto:'Efectivo Bs',
  })
  assert.equal(a.monto,10)
  assert.equal(a.saldoDespues,0)
  assert.equal(a.efectivoRecibido,20)
  assert.equal(a.vuelto,2500)
  assert.equal(a.metodoVuelto,'Efectivo Bs')
})
