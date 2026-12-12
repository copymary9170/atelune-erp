const red = n => Math.round((n + Number.EPSILON) * 100) / 100

export function facturasPorPagar(movimientos, gastos) {
  const mapa = new Map()
  for (const m of movimientos) {
    if (m.tipo !== 'entrada' || m.pagadoCon !== 'credito') continue
    const id = m.compra?.facturaId || `legado:${m.id}`
    if (!mapa.has(id)) mapa.set(id, { id, proveedorId:m.proveedorId, referencia:m.referencia,
      fecha:m.fecha, vencimiento:m.compra?.vencimiento || null, total:0, pagado:0, legado:!m.compra?.facturaId })
    mapa.get(id).total += Number(m.cantidad) * Number(m.costoUnitario)
  }
  for (const g of gastos) if (['pago_proveedor','nota_credito_proveedor'].includes(g.tipo) && g.facturaId && mapa.has(g.facturaId))
    mapa.get(g.facturaId).pagado += Number(g.monto)
  return [...mapa.values()].map(f => ({ ...f, total:red(f.total), pagado:red(f.pagado), saldo:red(f.total - f.pagado) }))
}
