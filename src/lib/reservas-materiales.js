import { consumoPedido } from './calc.js'
import { reservasProducto, stockVentaNormal } from './control-inventario.js'

export function reservasPedidos(pedidos = [], config = {}, excluirPedidoId = null) {
  const cantidades = new Map()
  for (const pedido of pedidos) {
    if (pedido.id === excluirPedidoId || pedido.inventarioDescontado ||
      !['aprobado', 'en_diseno'].includes(pedido.estado)) continue
    for (const { productoId, cantidad } of consumoPedido(pedido.items, config))
      cantidades.set(productoId, (cantidades.get(productoId) || 0) + cantidad)
  }
  return cantidades
}

export function disponibilidadMaterial(producto, pedidos = [], config = {}, excluirPedidoId = null) {
  const apartado = reservasProducto(config.apartadosReventa, producto.id, null, Number(producto.factor) || 1)
  const comprometido = reservasPedidos(pedidos, config, excluirPedidoId).get(producto.id) || 0
  return { apartado, comprometido, libre: Math.max(0, stockVentaNormal(producto) - apartado - comprometido) }
}

export function faltantesParaPedido(items = [], productos = [], pedidos = [], config = {}) {
  return consumoPedido(items, config).flatMap(({ productoId, cantidad }) => {
    const producto = productos.find(p => p.id === productoId)
    const libre = producto ? disponibilidadMaterial(producto, pedidos, config).libre : 0
    return cantidad > libre + 1e-9 ? [{ productoId, nombre:producto?.nombre || `Artículo #${productoId}`, requerido:cantidad, libre }] : []
  })
}
