import { obtenerRuta, progresoRuta, ETAPAS } from './produccion.js'
import { diasEntre } from './agenda.js'

export function aprobacionActual(pedido, indice) {
  const eventos = pedido.aprobacionesArte?.[String(indice)] || []
  return eventos.at(-1) || null
}

export function colaProduccion(pedidos = [], activos = [], fechaHoy) {
  const nombres = new Map(activos.map(a => [Number(a.id), a.nombre]))
  const trabajos = []
  for (const pedido of pedidos) {
    if (['cancelado', 'entregado'].includes(pedido.estado)) continue
    for (const [indice, item] of (pedido.items || []).entries()) {
      const ruta = obtenerRuta(pedido.produccionEtapas, indice)
      if (ruta && progresoRuta(ruta).completa) continue
      const pendiente = ruta?.etapas?.find(e => !e.completada)
      const maquinas = [...new Set((item.maquinas || []).map(m => Number(m.activoId)).filter(Boolean))]
      trabajos.push({ pedidoId: pedido.id, numero: pedido.numero, cliente: pedido.cliente,
        indice, descripcion: item.descripcion, entrega: pedido.fechaEntrega,
        dias: diasEntre(pedido.fechaEntrega, fechaHoy), etapa: pendiente ? ETAPAS[pendiente.id] || pendiente.id : 'Sin ruta',
        maquinas: maquinas.map(id => ({ id, nombre: nombres.get(id) || `Equipo #${id}` })),
        aprobacion: aprobacionActual(pedido, indice) })
    }
  }
  return trabajos.sort((a, b) => (a.dias ?? Infinity) - (b.dias ?? Infinity) || (a.numero || 0) - (b.numero || 0))
}
