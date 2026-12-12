import test from 'node:test'
import assert from 'node:assert/strict'
import { desgloseIva } from '../src/lib/iva-renglones.js'
import { calcularCarritoReventa } from '../src/lib/carrito-reventa.js'
import { calcularCotizacion } from '../src/lib/calc.js'

test('desglosa bases gravadas y exentas con envío compartido y centavos cerrados', () => {
  const d = desgloseIva([{ivaTipo:'gravado',ivaPct:16},{ivaTipo:'exento'}], [10,5], 3, null)
  assert.deepEqual(d.grupos, [{tipo:'gravado',tasa:16,base:12,iva:1.92},
    {tipo:'exento',tasa:0,base:6,iva:0}])
  assert.equal(d.total,1.92)
  assert.throws(() => desgloseIva([{ivaTipo:'pendiente'}],[10],0,null), /Clasifica/)
})

test('reventa separa el impuesto de la ganancia y conserva el total del cobro', () => {
  const productos = [{id:1,nombre:'Papel',stock:10,costoPromedio:6,factor:1,unidadUso:'hoja',ivaTipo:'gravado',ivaPct:16}]
  const r = calcularCarritoReventa([{productoId:1,cantidad:1,unidadVenta:'uso'}],productos,40,true)
  assert.equal(r.subtotal,10)
  assert.equal(r.iva,1.6)
  assert.equal(r.total,11.6)
  assert.equal(r.ganancia,4)
  assert.equal(r.lineas[0].iva,1.6)
})

test('cotización mixta bloquea clasificación pendiente y guarda bases por alícuota', () => {
  const datos = {productos:[],activos:[],config:{lineas:[{id:1,margenPct:0}],metodosPago:[{nombre:'Efectivo $'}]}}
  const item = {lineaId:1,cantidad:1,extras:[{concepto:'Servicio',monto:10}],materiales:[],maquinas:[],ivaTipo:'gravado',ivaPct:8}
  const cot = {items:[item,{...item,ivaTipo:'exento'}],aplicarIva:true,metodoPagoIdx:0}
  const r = calcularCotizacion(cot, datos)
  assert.equal(r.iva,0.8)
  assert.equal(r.total,20.8)
  assert.equal(r.ivaDesglose.length,2)
  assert.match(calcularCotizacion({...cot,items:[{...item,ivaTipo:'pendiente'}]},datos).ivaError,/Clasifica/)
})
