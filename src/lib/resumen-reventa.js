const red = n => Math.round((n + Number.EPSILON) * 100) / 100

export function resumenProductosReventa(productos, pedidos, movimientos, apartados = []) {
  return productos.map(p => {
    const ventas = pedidos.filter(v => v.origen === 'reventa_directa' && v.estado !== 'cancelado')
      .flatMap(v => (v.items || []).map((it, i) => ({ v, it, precio: v.precios?.[i] })))
      .filter(x => x.it.productoId === p.id)
    const unidades = ventas.reduce((s, x) => s + Number(x.it.cantidad) *
      (x.it.descripcion?.endsWith(`(${p.unidadCompra})`) ? Number(p.factor) || 1 : 1), 0)
    const ingresos = red(ventas.reduce((s, x) => s + Number(x.precio?.ventaSinIva ?? x.precio?.precio ?? 0), 0))
    const costo = red(ventas.reduce((s, x) => s + Number(x.precio?.costo || 0), 0))
    const reservado = apartados.filter(a => a.estado === 'activo').flatMap(a => a.items)
      .filter(it => Number(it.productoId) === p.id).reduce((s, it) => s + Number(it.cantidad) *
        (it.unidadVenta === 'compra' ? Number(p.factor) || 1 : 1), 0)
    const ultimaCompra = movimientos.filter(m => m.productoId === p.id && m.tipo === 'entrada' && m.compra)
      .sort((a, b) => String(b.registradoEn || b.fecha).localeCompare(String(a.registradoEn || a.fecha)))[0]
    const disponible = Number(p.stock || 0) - reservado
    const minimo = p.stockMinimo === '' || p.stockMinimo == null ? null : Number(p.stockMinimo)
    return { producto: p, unidades, ingresos, costo, ganancia: red(ingresos - costo), ventas: ventas.length,
      reservado, disponible, alerta: minimo != null && disponible <= minimo,
      reposicionCantidad: minimo == null ? null : Math.max(0, minimo + 1 - disponible),
      costoReposicion: ultimaCompra ? Number(ultimaCompra.costoUnitario) : null,
      fechaUltimaCompra: ultimaCompra?.fecha || null }
  })
}

export function textoComprobanteReventa(pedido, negocio = 'Atelune') {
  if (!pedido || pedido.origen !== 'reventa_directa') throw new Error('Venta al detal no encontrada.')
  const detalle = (pedido.items || []).map((it, i) =>
    `${it.cantidad} × ${it.descripcion}: $${Number(pedido.precios?.[i]?.precio || 0).toFixed(2)}`)
  return [negocio, `Venta #${pedido.numero} · ${pedido.fecha}`,
    pedido.cliente && `Cliente: ${pedido.cliente}`, ...detalle,
    Array.isArray(pedido.ivaDesglose) && `Base sin IVA: $${Number(pedido.subtotal).toFixed(2)} · IVA: $${Number(pedido.iva).toFixed(2)}`,
    `Total: $${Number(pedido.total).toFixed(2)}`,
    pedido.totalBs != null && `Equivalente: Bs ${Number(pedido.totalBs).toFixed(2)}`,
    pedido.tasa && `Tasa aplicada: ${Number(pedido.tasa).toFixed(4)} Bs/USD`,
    `Pagado: $${(pedido.abonos || []).filter(a => !a.anulado).reduce((s, a) => s + Number(a.monto || 0), 0).toFixed(2)}`,
    'Comprobante interno; no sustituye una factura fiscal.',
  ].filter(Boolean).join('\n')
}
