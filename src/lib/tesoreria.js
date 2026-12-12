import { monedaMetodoPago } from './pagos.js'

const red = x => Math.round((x + Number.EPSILON) * 100) / 100
const valido = x => typeof x === 'number' && Number.isFinite(x) && x >= 0

/** Libro en la moneda física de cada método; importes sin moneda inequívoca se señalan. */
export function libroTesoreria({ pedidos = [], gastos = [], movimientos = [], conversiones = [] }, metodo, desde = '') {
  const moneda = monedaMetodoPago(metodo)
  if (!moneda) throw new Error('Asigna un método que identifique claramente Bs o USD.')
  const eventos = [], pendientes = []
  function agregar(fecha, origen, id, delta, descripcion) {
    if (!Number.isFinite(delta)) pendientes.push(`${origen} ${id}: importe inválido`)
    else eventos.push({ fecha, origen, id, delta:red(delta), descripcion })
  }
  function monto(operacion, usd, origen, id) {
    if (!valido(usd) && !(operacion.reembolsoReventa && Number.isFinite(usd) && usd < 0)) {
      pendientes.push(`${origen} ${id}: importe USD inválido`); return null
    }
    if (moneda === 'USD') return usd
    if (valido(operacion.montoBs) || (operacion.reembolsoReventa && Number.isFinite(operacion.montoBs))) return operacion.montoBs
    pendientes.push(`${origen} ${id}: falta importe real en Bs`)
    return null
  }
  for (const p of pedidos) for (const [i,a] of (p.abonos || []).entries()) {
    if (a.anulado) continue
    if (a.metodo === metodo) {
      const recibido = a.efectivoRecibido ?? (moneda === 'Bs' ? a.montoBs : a.monto)
      const v = a.efectivoRecibido != null ? monto({ ...a, montoBs:moneda === 'Bs' ? recibido : a.montoBs },
        Number(recibido),'Cobro',`${p.numero || p.id}/${i}`)
        : monto(a, Number(a.monto), 'Cobro', `${p.numero || p.id}/${i}`)
      if (v != null) agregar(a.fecha, 'pedido', p.id, v, a.reembolsoReventa ? 'Reembolso' : 'Cobro')
    }
    if (a.metodoVuelto === metodo && Number(a.vuelto) > 0) agregar(a.fecha,'vuelto',p.id,-Number(a.vuelto),'Vuelto')
  }
  for (const g of gastos) {
    if (g.pagadoCon !== metodo) continue
    if (g.tipo === 'nota_credito_proveedor') continue
    const v = monto(g, Number(g.monto), 'Gasto', g.id)
    if (v != null) agregar(g.fecha, 'gasto', g.id, ['aporte','reintegro_proveedor'].includes(g.tipo) ? v : -v, g.descripcion || g.tipo)
  }
  for (const m of movimientos) {
    if (m.tipo !== 'entrada' || m.pagadoCon !== metodo) continue
    const usd = Number(m.cantidad) * Number(m.costoUnitario)
    const v = monto(m, usd, 'Compra', m.id)
    if (v != null) agregar(m.fecha, 'compra', m.id, -v, m.referencia || 'Compra')
  }
  for (const c of conversiones) {
    if (c.desde === metodo) agregar(c.fecha, 'conversion', c.id, -Number(c.entregado) - Number(c.comision || 0), `Salida hacia ${c.hacia}`)
    if (c.hacia === metodo) agregar(c.fecha, 'conversion', c.id, Number(c.recibido), `Entrada desde ${c.desde}`)
  }
  const vigentes = eventos.filter(e => !desde || e.fecha >= desde)
  vigentes.sort((a,b) => String(a.fecha).localeCompare(String(b.fecha)) || String(a.origen).localeCompare(String(b.origen)))
  return { moneda, eventos:vigentes, pendientes, neto:red(vigentes.reduce((s,e) => s + e.delta, 0)) }
}

export function calcularConversion({ desde, hacia, entregado, recibido, comision, fecha }) {
  const monedaDesde = monedaMetodoPago(desde), monedaHacia = monedaMetodoPago(hacia)
  if (!desde || !hacia || desde === hacia || !monedaDesde || !monedaHacia || monedaDesde === monedaHacia)
    throw new Error('Elige un método en Bs y otro en USD para registrar la conversión.')
  const a = Number(entregado), b = Number(recibido), fee = Number(comision || 0)
  if (![a,b,fee].every(Number.isFinite) || !(a > 0) || !(b > 0) || fee < 0 ||
      [a,b,fee].some(x => Math.abs(x * 100 - Math.round(x * 100)) > 1e-7))
    throw new Error('Indica importes positivos con hasta dos decimales y comisión no negativa.')
  const tasa = Math.round((monedaDesde === 'Bs' ? a / b : b / a) * 1e6) / 1e6
  return { desde, hacia, monedaDesde, monedaHacia, entregado:a, recibido:b, comision:fee, tasa, fecha }
}

export function resumenReposicion(productos, movimientos, cotizaciones = {}) {
  return productos.map(p => {
    const compras = movimientos.filter(m => m.productoId === p.id && m.tipo === 'entrada' && m.compra)
      .sort((a,b) => (b.registradoEn || b.fecha).localeCompare(a.registradoEn || a.fecha))
    const ultimo = compras[0], costo = Number(p.costoPromedio)
    const cotizacion = cotizaciones[p.id], actual = cotizacion ? Number(cotizacion.costoUnitario) : Number(ultimo?.costoUnitario)
    const cantidad = Math.max(0, Number(p.stock) || 0)
    return { producto:p, ultimo, cotizacion, costoHistorico:costo, costoReposicion:cotizacion || ultimo ? actual : null,
      valorHistorico:red(cantidad * costo), estimado:cotizacion || ultimo ? red(cantidad * actual) : null,
      brecha:cotizacion || ultimo ? red(cantidad * (actual - costo)) : null }
  })
}

/** Proyección de caja en USD; conserva compromisos y moneda del efectivo por separado. */
export function cajaComprometida({ saldos, deudaProveedores, reposicion, reserva = 0, tasa }) {
  const t = Number(tasa), r = Number(reserva)
  if (!(t > 0) || !Number.isFinite(t) || !Number.isFinite(r) || r < 0)
    throw new Error('Indica una tasa Bs/USD positiva y una reserva no negativa.')
  const totalUsd = saldos.filter(s => s.moneda === 'USD').reduce((a,s) => a + s.saldo, 0)
  const totalBs = saldos.filter(s => s.moneda === 'Bs').reduce((a,s) => a + s.saldo, 0)
  const disponible = Math.round((totalUsd + totalBs / t) * 100) / 100
  const comprometido = Math.round((Number(deudaProveedores) + Number(reposicion) + r) * 100) / 100
  return { totalUsd, totalBs, disponible, comprometido, libre:Math.round((disponible - comprometido) * 100) / 100 }
}
