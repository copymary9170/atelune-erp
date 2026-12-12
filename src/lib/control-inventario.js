export const UBICACION_BASE = 'Sin asignar'
export const CALIDAD_REVISAR = 'Por revisar · deteriorado'
export const CALIDAD_REBAJA = 'Recuperable · venta con descuento'
export const UBICACIONES_CALIDAD = [CALIDAD_REVISAR, CALIDAD_REBAJA]

export function stockVentaNormal(producto) {
  const lugares = existenciasUbicadas(producto)
  return Math.max(0, Number(producto.stock || 0) - UBICACIONES_CALIDAD.reduce((s,k) => s + Number(lugares[k] || 0),0))
}

export function reservasProducto(apartados, productoId, excluirId = null, factor = 1) {
  return (apartados || []).filter(a => a.estado === 'activo' && a.id !== excluirId)
    .flatMap(a => a.items || []).filter(it => Number(it.productoId) === Number(productoId))
    .reduce((s, it) => s + Number(it.cantidad) * (it.unidadVenta === 'compra' ? factor : 1), 0)
}

export function existenciasUbicadas(producto) {
  const previo = producto.existenciasPorUbicacion
  if (previo && typeof previo === 'object' && !Array.isArray(previo)) return { ...previo }
  return { [UBICACION_BASE]: Number(producto.stock) || 0 }
}

export function proyectarUbicaciones(producto, movimiento) {
  const lugares = existenciasUbicadas(producto)
  const cantidad = Number(movimiento.cantidad)
  const origen = movimiento.ubicacionOrigen || UBICACION_BASE
  const destino = movimiento.ubicacionDestino || UBICACION_BASE
  if (movimiento.tipo === 'entrada') lugares[destino] = (lugares[destino] || 0) + cantidad
  else if (movimiento.tipo === 'salida' || movimiento.tipo === 'merma') {
    // Las operaciones automáticas consumen primero donde existe stock.
    let pendiente = cantidad
    const orden = movimiento.ubicacionOrigen ? [origen] : [UBICACION_BASE, ...Object.keys(lugares).filter(k => k !== UBICACION_BASE && !UBICACIONES_CALIDAD.includes(k))]
    for (const lugar of orden) {
      const tomar = Math.min(Math.max(0, lugares[lugar] || 0), pendiente)
      if (tomar > 0 || Object.hasOwn(lugares, lugar)) lugares[lugar] = (lugares[lugar] || 0) - tomar
      pendiente -= tomar
      if (pendiente <= 1e-9) break
    }
    if (pendiente > 1e-9) throw new Error('No hay existencias suficientes en la ubicación elegida.')
  } else if (movimiento.tipo === 'ajuste') {
    const actual = Object.values(lugares).reduce((s, n) => s + Number(n), 0)
    if (cantidad < actual) {
      return proyectarUbicaciones(producto, { tipo:'salida', cantidad:actual - cantidad, ubicacionOrigen:movimiento.ubicacionOrigen })
    }
    lugares[destino] = (lugares[destino] || 0) + cantidad - actual
  }
  return lugares
}

export function diagnosticarInventario(productos, movimientos, apartados = []) {
  const avisos = [], codigos = new Map()
  for (const p of productos) {
    const codigo = String(p.codigo || '').trim().toLowerCase()
    if (codigo) {
      if (codigos.has(codigo)) avisos.push({ productoId:p.id, texto:`Código duplicado con «${codigos.get(codigo)}»: ${p.codigo}` })
      else codigos.set(codigo, p.nombre)
    }
    if (!Number.isFinite(Number(p.stock)) || Number(p.stock) < 0) avisos.push({ productoId:p.id, texto:'Stock inválido o negativo' })
    if (Number(p.stock) > 0 && !(Number(p.costoPromedio) > 0)) avisos.push({ productoId:p.id, texto:'Tiene stock sin costo promedio' })
    const ubicadas = Object.values(existenciasUbicadas(p)).reduce((s, n) => s + Number(n), 0)
    if (Math.abs(ubicadas - Number(p.stock)) > 1e-6) avisos.push({ productoId:p.id, texto:'Las ubicaciones no concilian con el stock' })
    const reservado = reservasProducto(apartados, p.id, null, Number(p.factor) || 1)
    if (reservado > Number(p.stock)) avisos.push({ productoId:p.id, texto:'Apartados superiores al stock físico' })
    const lista = movimientos.filter(m => m.productoId === p.id).sort((a,b) => a.id - b.id)
    for (const [i,m] of lista.entries()) {
      if (m.tipo === 'entrada' && (!(Number(m.costoUnitario) >= 0) || !Number.isFinite(Number(m.costoUnitario))))
        avisos.push({ productoId:p.id, texto:`Entrada #${m.id} sin costo válido` })
      if (i > 0 && ['entrada','salida','merma'].includes(m.tipo)) {
        const previo = Number(lista[i - 1].stockResultante)
        const esperado = previo + (m.tipo === 'entrada' ? 1 : -1) * Number(m.cantidad)
        if (Number.isFinite(esperado) && Math.abs(esperado - Number(m.stockResultante)) > 1e-6)
          avisos.push({ productoId:p.id, texto:`Movimiento #${m.id} no concilia con el anterior` })
      }
    }
    if (lista.length && Math.abs(Number(lista.at(-1).stockResultante) - Number(p.stock)) > 1e-6)
      avisos.push({ productoId:p.id, texto:'Último saldo del Kardex distinto al stock' })
  }
  return avisos
}
