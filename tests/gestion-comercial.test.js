import test from 'node:test'
import assert from 'node:assert/strict'
import { alertasMargenReposicion, agendaDinero, resultadoObservadoPedido } from '../src/lib/gestion-comercial.js'
import { stockVentaNormal, proyectarUbicaciones, CALIDAD_REVISAR } from '../src/lib/control-inventario.js'
import { facturasPorPagar } from '../src/lib/proveedores-facturas.js'
import { revisarRespaldo } from '../src/lib/revisar-respaldo.js'

test('el precio obsoleto se compara con reposición incluida y propone el mínimo del margen', () => {
  const productos = [{id:1,tipo:'reventa',nombre:'Papel',stock:10,costoPromedio:.30,precioVenta:.50,margenDetalPct:40}]
  const compras = [{productoId:1,tipo:'entrada',compra:{},costoUnitario:.35,fecha:'2026-12-10'}]
  const [alerta] = alertasMargenReposicion(productos,compras)
  assert.equal(alerta.margenReal,30)
  assert.equal(alerta.minimo,.59)
  assert.equal(alertasMargenReposicion(productos,compras,{1:{costoUnitario:.25}}).length,0)
})

test('agenda separa cobros de facturas, sin inventar vencimientos', () => {
  const eventos = agendaDinero([{id:1,numero:15,estado:'entregado',total:10,abonos:[],fechaVencimientoCobro:'2026-12-15'}],
    [{id:3,tipo:'entrada',pagadoCon:'credito',proveedorId:2,cantidad:1,costoUnitario:8,compra:{facturaId:'f1',vencimiento:'2026-12-14'}}],[])
  assert.deepEqual(eventos.map(e => [e.tipo,e.fecha,e.importe]),[['pago','2026-12-14',8],['cobro','2026-12-15',10]])
})

test('calidad aparta unidades de venta normal sin cambiar el stock físico', () => {
  const p = {stock:10,existenciasPorUbicacion:{'Sin asignar':7,[CALIDAD_REVISAR]:3}}
  assert.equal(stockVentaNormal(p),7)
  assert.throws(() => proyectarUbicaciones(p,{tipo:'salida',cantidad:8}),/existencias suficientes/)
  assert.equal(proyectarUbicaciones(p,{tipo:'salida',cantidad:2})[CALIDAD_REVISAR],3)
})

test('nota de crédito disminuye solamente su factura vinculada', () => {
  const [f] = facturasPorPagar([{id:1,tipo:'entrada',pagadoCon:'credito',cantidad:2,costoUnitario:5,compra:{facturaId:'x'}}],
    [{tipo:'nota_credito_proveedor',facturaId:'x',monto:3}])
  assert.equal(f.saldo,7)
})

test('revisar respaldo identifica duplicados y movimientos huérfanos sin restaurar', () => {
  const datos = {app:'atelune-erp',version:1,fecha:'2026-12-11',config:[{id:'general'}],productos:[{id:1}],movimientos:[{id:2,productoId:9}]}
  assert.equal(revisarRespaldo(datos,['config','productos','movimientos']).apto,false)
  assert.throws(() => revisarRespaldo({...datos,productos:[{id:1},{id:1}]},['config','productos']),/repetidos/)
})

test('resultado observado no atribuye ingresos a un pedido sin entrega', () => {
  assert.equal(resultadoObservadoPedido({estado:'aprobado'},[],[]),null)
})

test('resultado observado usa salida registrada y gasto vinculado sin sumarlo como efectivo cobrado', () => {
  const p = {id:4,numero:4,estado:'entregado',fecha:'2026-12-10',subtotal:10,total:10,costoTotal:2,
    items:[{descripcion:'Trabajo',cantidad:1}],precios:[{precio:10,costo:2,manoObra:0}],abonos:[],
    historial:[{estado:'entregado',fecha:'2026-12-10'}]}
  const m = [{id:2,pedidoId:4,productoId:1,tipo:'salida',cantidad:1,costoUnitario:3,fecha:'2026-12-10',stockResultante:0}]
  const r = resultadoObservadoPedido(p,m,[{tipo:'gasto',pedidoId:4,monto:1}])
  assert.equal(r.ingresos,10)
  assert.equal(r.materiales,3)
  assert.equal(r.gastosVinculados,1)
  assert.equal(r.utilidadObservada,6)
  assert.equal(r.completa,false)
})
