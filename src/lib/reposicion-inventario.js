import { disponibilidadMaterial } from './reservas-materiales.js'

const diasAtras = (fecha, dias) => {
  const d = new Date(`${fecha}T12:00:00Z`)
  d.setUTCDate(d.getUTCDate() - dias)
  return d.toISOString().slice(0, 10)
}

export function sugerenciasReposicion(productos = [], movimientos = [], pedidos = [], config = {}, proveedores = [], hoy) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(hoy || '')) return []
  const desde = diasAtras(hoy, 29)
  const consumos = new Map(), ultimas = new Map()
  for (const m of movimientos) {
    const id = Number(m.productoId)
    if (m.tipo === 'salida' && m.fecha >= desde && m.fecha <= hoy && Number(m.cantidad) > 0)
      consumos.set(id, (consumos.get(id) || 0) + Number(m.cantidad))
    if (m.tipo === 'entrada' && m.compra && (!ultimas.has(id) ||
      String(m.registradoEn || m.fecha) > String(ultimas.get(id).registradoEn || ultimas.get(id).fecha)))
      ultimas.set(id, m)
  }
  return productos.filter(p => !p.archivado).flatMap(p => {
    const { libre, comprometido, apartado } = disponibilidadMaterial(p, pedidos, config)
    const diario = (consumos.get(p.id) || 0) / 30
    const cobertura = diario > 0 ? libre / diario : null
    const umbral = Number(p.puntoReorden ?? p.stockMinimo)
    const configurado = p.puntoReorden != null && p.puntoReorden !== '' || p.stockMinimo != null && p.stockMinimo !== ''
    const alerta = configurado && Number.isFinite(umbral) && libre <= umbral || cobertura !== null && cobertura <= 7
    if (!alerta) return []
    const objetivo = Math.max(configurado ? umbral + 1 : 0, diario * Math.max(14, Number(p.diasObjetivo) || 14))
    const cantidad = Math.max(0, Math.ceil((objetivo - libre) * 100) / 100)
    const ultima = ultimas.get(p.id)
    const proveedor = proveedores.find(x => x.id === Number(ultima?.proveedorId))
    const costo = ultima && Number.isFinite(Number(ultima.costoUnitario)) ? Number(ultima.costoUnitario) : null
    return [{ producto:p, libre, comprometido, apartado, diario, cobertura, umbral:configurado ? umbral : null,
      cantidad, costo, proveedor:proveedor?.nombre || 'Proveedor sin registrar', fechaCosto:ultima?.fecha || null }]
  }).sort((a,b) => a.proveedor.localeCompare(b.proveedor) || a.producto.nombre.localeCompare(b.producto.nombre))
}
