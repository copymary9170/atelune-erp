// El saldo se reconstruye con las entradas y salidas del kardex; los movimientos
// antiguos sin lote se llevan aparte. Las salidas nuevas conservan la asignación.
export function saldosLotes(movimientos = []) {
  const lotes = new Map()
  let sinLote = 0
  for (const m of [...movimientos].sort((a,b) => a.id - b.id)) {
    if (m.tipo === 'entrada') {
      if (m.loteCodigo || m.venceEn) lotes.set(m.id, { id:m.id, codigo:m.loteCodigo || `Entrada #${m.id}`,
        venceEn:m.venceEn || null, cantidad:Number(m.cantidad), restante:Number(m.cantidad), fecha:m.fecha })
      else sinLote += Number(m.cantidad)
    } else if (m.tipo === 'salida' || m.tipo === 'merma') {
      const asignadas = Array.isArray(m.lotesConsumidos) ? m.lotesConsumidos : asignarSalida(lotes, sinLote, Number(m.cantidad), m.loteCompraId)
      for (const a of asignadas) {
        const lote = lotes.get(Number(a.id))
        if (lote) lote.restante = Math.max(0, lote.restante - Number(a.cantidad))
      }
      sinLote = Math.max(0, sinLote - (Number(m.cantidad) - asignadas.reduce((s,a) => s + Number(a.cantidad),0)))
    } else if (m.tipo === 'ajuste') {
      const total = sinLote + [...lotes.values()].reduce((s,l) => s + l.restante,0)
      const nuevo = Number(m.cantidad)
      if (nuevo > total) sinLote += nuevo - total
      else if (nuevo < total) {
        const quitar = total - nuevo
        const asignadas = asignarSalida(lotes,sinLote,quitar)
        for (const a of asignadas) lotes.get(a.id).restante -= a.cantidad
        sinLote = Math.max(0,sinLote - (quitar - asignadas.reduce((s,a) => s+a.cantidad,0)))
      }
    }
  }
  return { lotes:[...lotes.values()], sinLote }
}

function asignarSalida(lotes, sinLote, cantidad, loteId = null) {
  let pendiente = Math.max(0, cantidad), salida = []
  const candidatos = [...lotes.values()].filter(l => l.restante > 0)
    .sort((a,b) => (a.id === Number(loteId) ? -1 : b.id === Number(loteId) ? 1 :
      (a.venceEn || '9999').localeCompare(b.venceEn || '9999') || a.id - b.id))
  for (const lote of candidatos) {
    const tomar = Math.min(pendiente,lote.restante)
    if (tomar > 0) salida.push({ id:lote.id, cantidad:tomar })
    pendiente -= tomar
    if (pendiente <= 1e-9) break
  }
  // El stock heredado sin identificación se consume una vez agotados los lotes.
  if (pendiente > sinLote + 1e-9) return salida
  return salida
}

export function asignacionLotes(movimientos, cantidad, loteId = null) {
  const { lotes, sinLote } = saldosLotes(movimientos)
  const asignadas = asignarSalida(new Map(lotes.map(l => [l.id,l])),sinLote,cantidad,loteId)
  return { asignadas, sinLote:Math.max(0,cantidad - asignadas.reduce((s,a) => s+a.cantidad,0)) }
}

export function alertasVencimiento(movimientos, productos, hoy, dias = 30) {
  const limite = new Date(`${hoy}T12:00:00Z`)
  limite.setUTCDate(limite.getUTCDate() + dias)
  const hasta = limite.toISOString().slice(0,10)
  return productos.flatMap(p => saldosLotes(movimientos.filter(m => m.productoId === p.id)).lotes
    .filter(l => l.restante > 1e-9 && l.venceEn && l.venceEn <= hasta)
    .map(l => ({...l, producto:p, vencido:l.venceEn < hoy})))
    .sort((a,b) => a.venceEn.localeCompare(b.venceEn))
}
