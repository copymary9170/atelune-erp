import test from 'node:test'
import assert from 'node:assert/strict'
import { libroTesoreria, calcularConversion, resumenReposicion } from '../src/lib/tesoreria.js'
import { generarAsientos, cuentaDisponible } from '../src/lib/contabilidad.js'

test('conversión usa importes reales y comisión aparte', () => {
  const c = calcularConversion({ desde:'Pago móvil', hacia:'Efectivo $', entregado:1200,
    recibido:1, comision:12, fecha:'2026-12-10' })
  assert.equal(c.tasa, 1200)
  const datos = { pedidos:[], gastos:[], movimientos:[], conversiones:[{ ...c, id:'x' }] }
  assert.equal(libroTesoreria(datos, 'Pago móvil').neto, -1212)
  assert.equal(libroTesoreria(datos, 'Efectivo $').neto, 1)
  const asiento = generarAsientos({ config:{ conversionesDinero:datos.conversiones } })
    .find(a => a.concepto.startsWith('Conversión'))
  assert.equal(asiento.lineas.find(l => l.cuenta === cuentaDisponible('Efectivo $')).debe, 1)
  assert.equal(asiento.lineas.filter(l => l.cuenta === cuentaDisponible('Pago móvil')).reduce((s,l) => s + l.haber, 0), 1.01)
  assert.throws(() => calcularConversion({ desde:'Efectivo $', hacia:'Banco USD', entregado:1,
    recibido:1, fecha:'2026-12-10' }), /Bs y otro en USD/)
})

test('libro conserva importes Bs originales y denuncia importes faltantes', () => {
  const datos = { pedidos:[{ numero:1, abonos:[{ metodo:'Pago móvil', monto:1, montoBs:250, fecha:'2026-12-09' }] }],
    gastos:[{ id:1, pagadoCon:'Pago móvil', monto:1, montoBs:180, tipo:'gasto', fecha:'2026-12-10' }] }
  const libro = libroTesoreria(datos, 'Pago móvil', '2026-12-09')
  assert.equal(libro.neto, 70)
  assert.equal(libroTesoreria(datos, 'Pago móvil', '2026-12-10').neto, -180)
  assert.equal(libroTesoreria({ pedidos:[{ abonos:[{ metodo:'Pago móvil', monto:1 }] }] }, 'Pago móvil').pendientes.length, 1)
})

test('reposición distingue costo histórico, última compra y cotización nueva', () => {
  const p = { id:1, nombre:'Papel', stock:80, costoPromedio:.275 }
  const m = [{ id:1, productoId:1, tipo:'entrada', compra:{}, costoUnitario:.30, fecha:'2026-12-08' }]
  const [historico] = resumenReposicion([p],m)
  assert.equal(historico.brecha, 2)
  const [nuevo] = resumenReposicion([p],m,{ 1:{ costoUnitario:.35, fecha:'2026-12-10' } })
  assert.equal(nuevo.brecha, 6)
})
