import { fichaRentabilidad } from './rentabilidad.js'
import { utilidadContablePedido } from './contabilidad.js'
import { saldoPedido } from './calc.js'
import { resumenReposicion } from './tesoreria.js'
import { facturasPorPagar } from './proveedores-facturas.js'
import { prepararVentaInventario } from './venta-inventario.js'

const red = n => Math.round((n + Number.EPSILON) * 100) / 100

/** Resultado observado; gastos generales y sesiones faltantes quedan fuera expresamente. */
export function resultadoObservadoPedido(pedido, movimientos, gastos = []) {
  const contable = utilidadContablePedido(pedido, movimientos)
  if (!contable) return null
  const trabajo = fichaRentabilidad(pedido)
  const gastosVinculados = gastos.filter(g => g.tipo === 'gasto' && Number(g.pedidoId) === pedido.id)
    .reduce((s,g) => s + Number(g.monto || 0), 0)
  const manoObra = trabajo.manoObraRegistrada
  const costoConocido = red(contable.costo + manoObra + gastosVinculados)
  return { ingresos:contable.ingresos, materiales:contable.costo, manoObra,
    gastosVinculados:red(gastosVinculados), costoConocido,
    utilidadObservada:red(contable.ingresos - costoConocido),
    completa:trabajo.lineas.length > 0 && trabajo.lineas.every(l => l.sesiones > 0 && !l.sinTarifa),
    avisos:[...(contable.sinConsumo ? ['No hay salidas de inventario vinculadas.'] : []),
      ...(!trabajo.aptoProyeccion ? ['Faltan sesiones o tarifas; la utilidad observada puede estar sobreestimada.'] : []),
      'Los costos fijos generales y comisiones sin gasto vinculado no se incluyen.'] }
}

export function alertasMargenReposicion(productos, movimientos, cotizaciones = {}, margenDefecto = 40) {
  return resumenReposicion(productos, movimientos, cotizaciones).filter(r => r.producto.tipo === 'reventa')
    .map(r => {
      const margenObjetivo = Number(r.producto.margenDetalPct ?? margenDefecto)
      const precio = prepararVentaInventario(r.producto,1,'uso',margenObjetivo)?.precioUnitario
      const costo = r.costoReposicion
      if (!(precio > 0) || !(costo >= 0) || !(margenObjetivo > 0 && margenObjetivo < 100)) return null
      const margenReal = red((precio - costo) / precio * 100)
      if (margenReal + .005 >= margenObjetivo) return null
      return { producto:r.producto, costo, precio, margenReal, margenObjetivo,
        minimo:red(Math.ceil(costo / (1 - margenObjetivo / 100) * 100) / 100),
        fecha:r.cotizacion?.fecha || r.ultimo?.fecha || null }
    }).filter(Boolean).sort((a,b) => a.margenReal - b.margenReal)
}

/** Agenda por vencimiento; cobros sin vencimiento quedan explícitamente sin fecha. */
export function agendaDinero(pedidos, movimientos, gastos) {
  const eventos = []
  for (const p of pedidos) {
    if (p.estado === 'cancelado') continue
    const saldo = saldoPedido(p)
    if (saldo > .004) eventos.push({ tipo:'cobro', fecha:p.fechaVencimientoCobro || null,
      importe:red(saldo), descripcion:`Pedido #${p.numero || p.id} · ${p.cliente || 'sin cliente'}`, id:p.id })
  }
  for (const f of facturasPorPagar(movimientos, gastos)) if (f.saldo > .004)
    eventos.push({ tipo:'pago', fecha:f.vencimiento || null, importe:f.saldo,
      descripcion:`Proveedor #${f.proveedorId || '?'} · ${f.referencia || 'sin número'}`, id:f.id })
  return eventos.sort((a,b) => (a.fecha || '9999').localeCompare(b.fecha || '9999') || a.tipo.localeCompare(b.tipo))
}
