/** Inspección previa a restaurar; no escribe ni abre otra base de datos. */
export function revisarRespaldo(datos, tablas) {
  if (!datos || datos.app !== 'atelune-erp' || datos.version !== 1 || !Array.isArray(datos.config) ||
      !datos.config.some(c => c?.id === 'general')) throw new Error('El archivo no es un respaldo válido de Atelune.')
  const cantidades = {}, avisos = []
  for (const tabla of tablas) {
    const filas = datos[tabla]
    if (filas === undefined) { avisos.push(`El respaldo antiguo no contiene ${tabla}.`); continue }
    if (!Array.isArray(filas) || filas.length > 100000 || filas.some(f => !f || typeof f !== 'object' || Array.isArray(f)))
      throw new Error(`Tabla dañada: ${tabla}.`)
    cantidades[tabla] = filas.length
    const ids = filas.map(f => f.id).filter(id => id !== undefined)
    if (new Set(ids).size !== ids.length) throw new Error(`Identificadores repetidos en ${tabla}.`)
  }
  const productos = new Set((datos.productos || []).map(p => p.id))
  const pedidos = new Set((datos.pedidos || []).map(p => p.id))
  const movimientosHuerfanos = (datos.movimientos || []).filter(m => !productos.has(m.productoId)).length
  const cobrosHuerfanos = (datos.cobrosPendientes || []).filter(c => !pedidos.has(c.pedidoId)).length
  if (movimientosHuerfanos) avisos.push(`${movimientosHuerfanos} movimiento(s) refieren a productos ausentes.`)
  if (cobrosHuerfanos) avisos.push(`${cobrosHuerfanos} cobro(s) pendiente(s) refieren a pedidos ausentes.`)
  return { fecha:datos.fecha || null, cantidades, avisos, apto:!avisos.some(a => a.includes('ausentes')) }
}
