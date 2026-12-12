import test from 'node:test'
import assert from 'node:assert/strict'
import { registroDocumental, csvDocumental } from '../src/lib/registro-documental.js'

test('una compra con dos materiales produce una fila sin duplicar delivery', () => {
  const documento = { tipo:'factura', fecha:'2026-12-10', numero:'F-12', numeroControl:'C-12', base:20, iva:3.2 }
  const movimientos = [
    {tipo:'entrada',compra:{facturaId:'lote-1',totalFactura:11.6,costoTotalUsd:11.6,monedaFactura:'USD',documentoExterno:documento},fecha:'2026-12-10',proveedorId:1},
    {tipo:'entrada',compra:{facturaId:'lote-1',totalFactura:11.6,costoTotalUsd:11.6,monedaFactura:'USD',documentoExterno:documento},fecha:'2026-12-10',proveedorId:1},
  ]
  const r = registroDocumental({movimientos,proveedores:[{id:1,nombre:'Distribuidor',rif:'J-12345678-9'}]},'2026-12')
  assert.equal(r.compras.length,1)
  assert.equal(r.compras[0].importe,23.2)
  assert.equal(r.compras[0].alertas.length,0)
})

test('separa documentos externos de operaciones sin factura y no mezcla moneda', () => {
  const pedidos = [
    {id:1,numero:1,estado:'entregado',fecha:'2026-12-10',total:10,subtotal:9,iva:1,ivaDesglose:[{tipo:'gravado',tasa:10,base:9,iva:1}],
      documentoExterno:{tipo:'factura',fecha:'2026-12-10',numero:'V-1',numeroControl:'C-1',rif:'V123456789',moneda:'Bs',importe:1000}},
    {id:2,numero:2,estado:'entregado',fecha:'2026-12-10',total:3},
  ]
  const r = registroDocumental({pedidos},'2026-12')
  assert.equal(r.ventas.length,1)
  assert.equal(r.ventas[0].base,null)
  assert.equal(r.ventas[0].iva,null)
  assert.equal(r.pendientes.length,1)
  assert.match(r.ventas[0].alertas.join(' '),/moneda/)
})

test('CSV neutraliza fórmulas suministradas en nombres y referencias', () => {
  const csv = csvDocumental([{fecha:'2026-12-10',numero:'=1+1',control:'',tercero:'@evil',identificacion:'',moneda:'USD',importe:2,base:2,iva:0,alertas:[]}],'Ventas')
  assert.match(csv, /"'=1\+1"/)
  assert.match(csv, /"'@evil"/)
})
