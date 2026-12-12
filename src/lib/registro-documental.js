const red = x => Math.round((Number(x) + Number.EPSILON) * 100) / 100
const presente = x => x !== '' && x != null && Number.isFinite(Number(x))

export function registroDocumental({ pedidos = [], movimientos = [], proveedores = [] }, mes) {
  const ventas = [], compras = [], pendientes = []
  for (const p of pedidos) {
    if (p.estado === 'cancelado') continue
    const d = p.documentoExterno
    if (!d?.tipo || !d.numero || !d.fecha) {
      if (p.estado === 'entregado' && p.fecha?.startsWith(mes)) pendientes.push({ origen:'venta', referencia:p.numero, motivo:'Sin documento externo identificado' })
      continue
    }
    if (!d.fecha.startsWith(mes)) continue
    if (d.tipo !== 'factura') { pendientes.push({ origen:'venta', referencia:p.numero, motivo:`Documento ${d.tipo}; no es factura` }); continue }
    const alertas = []
    if (!d.numeroControl) alertas.push('Sin número de control')
    if (!d.rif && !d.cedula) alertas.push('Sin identificación del receptor')
    if (!presente(d.importe)) alertas.push('Importe externo no registrado')
    if (!Array.isArray(p.ivaDesglose)) alertas.push('Sin desglose histórico de IVA')
    if (d.moneda && d.moneda !== 'USD') alertas.push('Base e IVA internos en USD; cotejar con el documento en su moneda')
    if (p.devolucionesReventa?.length) alertas.push('Hubo devolución: cotejar nota de crédito externa')
    ventas.push({ id:p.id, fecha:d.fecha, numero:d.numero, control:d.numeroControl || '',
      tercero:d.razonSocial || p.cliente || '', identificacion:d.rif || d.cedula || '',
      moneda:d.moneda || 'USD', importe:presente(d.importe) ? Number(d.importe) : null,
      base:Array.isArray(p.ivaDesglose) && (!d.moneda || d.moneda === 'USD') ? Number(p.subtotal) : null,
      bases:(!d.moneda || d.moneda === 'USD') ? p.ivaDesglose || [] : [],
      iva:(!d.moneda || d.moneda === 'USD') && presente(p.iva) ? Number(p.iva) : null,
      alertas, referencia:`PED-${p.numero}` })
  }
  const grupos = new Map()
  for (const m of movimientos) {
    if (m.tipo !== 'entrada' || !m.compra?.facturaId) continue
    const id = m.compra.facturaId, d = m.compra.documentoExterno
    if (!grupos.has(id)) grupos.set(id, { id, fecha:m.fecha, referencia:m.referencia,
      proveedorId:m.proveedorId, moneda:m.compra.monedaFactura || 'USD', documento:d,
      total:0, totalUsd:0, tasa:m.tasa })
    const g = grupos.get(id)
    g.total = red(g.total + Number(m.compra.totalFactura || 0))
    g.totalUsd = red(g.totalUsd + Number(m.compra.costoTotalUsd || 0))
  }
  for (const g of grupos.values()) {
    const d = g.documento
    if (!d?.tipo || !d.numero || !d.fecha) {
      if (g.fecha?.startsWith(mes)) pendientes.push({ origen:'compra', referencia:g.referencia || g.id, motivo:'Sin documento externo identificado' })
      continue
    }
    if (!d.fecha.startsWith(mes)) continue
    if (d.tipo !== 'factura') { pendientes.push({ origen:'compra', referencia:d.numero, motivo:`Documento ${d.tipo}; no es factura` }); continue }
    const proveedor = proveedores.find(p => p.id === g.proveedorId)
    const alertas = []
    if (!d.numeroControl) alertas.push('Sin número de control')
    if (!(d.rifProveedor || proveedor?.rif)) alertas.push('Sin RIF del proveedor')
    if (!presente(d.base) || !presente(d.iva)) alertas.push('Base o IVA de la factura no registrado')
    if (presente(d.base) && presente(d.iva) && Math.abs(Number(d.base) + Number(d.iva) - g.total) > .01)
      alertas.push('Base + IVA difiere del costo registrado; cotejar documento y delivery')
    compras.push({ id:g.id, fecha:d.fecha, numero:d.numero, control:d.numeroControl || '',
      tercero:d.proveedor || proveedor?.nombre || '', identificacion:d.rifProveedor || proveedor?.rif || '', moneda:g.moneda,
      importe:g.total, base:presente(d.base) ? Number(d.base) : null,
      iva:presente(d.iva) ? Number(d.iva) : null, alertas })
  }
  return { ventas:ventas.sort((a,b) => a.fecha.localeCompare(b.fecha)),
    compras:compras.sort((a,b) => a.fecha.localeCompare(b.fecha)), pendientes }
}

export function csvDocumental(filas, tipo) {
  const columnas = ['Tipo','Fecha','Número','Número de control','Tercero','RIF/Cédula','Moneda','Importe documento',
    'Base registrada','IVA registrado','Bases por alícuota','Observaciones']
  const celda = valor => {
    let s = String(valor ?? '')
    if (/^[\s]*[=+@-]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"','""') + '"'
  }
  const filasCsv = filas.map(f => [tipo,f.fecha,f.numero,f.control,f.tercero,f.identificacion,f.moneda,
    f.importe,f.base ?? '',f.iva ?? '',f.bases?.map(b => `${b.tipo} ${b.tasa}%: ${b.base} / IVA ${b.iva}`).join(' | ') || '',
    f.alertas.join(' | ')])
  return '\uFEFF' + [columnas,...filasCsv].map(row => row.map(celda).join(';')).join('\r\n')
}
