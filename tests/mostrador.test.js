import test from 'node:test'
import assert from 'node:assert/strict'
import { calcularMostrador } from '../src/lib/mostrador.js'

const datos = {
  productos:[{id:1,nombre:'Papel bond',stock:10,costoPromedio:0.06,factor:1,unidadUso:'hoja',ivaTipo:'exento'}],
  plantillas:[{id:2,nombre:'Copia B/N',descripcion:'Copia B/N',lineaId:1,
    materiales:[{productoId:1,cantidad:1}],maquinas:[],minutosDiseno:0,tarifaUnidad:0.25,unidadTarifa:'hoja',ivaTipo:'gravado',ivaPct:16}],
  activos:[], config:{mermaPorDefecto:0,margenReventaPct:40,lineas:[{id:1,margenPct:null}],
    metodosPago:[{nombre:'Efectivo $',comisionPct:0}],costosFijos:[]},
}

test('mostrador mezcla papel de reventa y copias sin cobrar dos veces el material', () => {
  const r = calcularMostrador([{tipo:'producto',productoId:1,cantidad:2,unidadVenta:'uso'},
    {tipo:'servicio',plantillaId:2,cantidad:3}], datos, true)
  assert.equal(r.lineas.length,2)
  assert.equal(r.lineas[0].base,0.2)
  assert.equal(r.lineas[1].base,0.75)
  assert.equal(r.subtotal,0.95)
  assert.equal(r.iva,0.12)
  assert.equal(r.total,1.07)
  assert.equal(r.ivaDesglose.length,2)
})

test('mostrador rechaza servicios sin tarifa válida e IVA pendiente', () => {
  const items = [{tipo:'servicio',plantillaId:2,cantidad:1}]
  assert.throws(() => calcularMostrador(items,{...datos,plantillas:[{...datos.plantillas[0],ivaTipo:'pendiente'}]},true),/Clasifica/)
  assert.throws(() => calcularMostrador(items,{...datos,plantillas:[{...datos.plantillas[0],tarifaUnidad:-1}]}),/tarifa/)
})
