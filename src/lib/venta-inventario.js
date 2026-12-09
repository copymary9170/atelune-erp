import { sugerirPrecioDetal } from './precio-detal.js'

/** Inventario mantiene stock y costo en unidad de uso, aun si se vende una unidad de compra. */
export function prepararVentaInventario(producto, cantidad, unidadVenta = 'uso', margenPct = 40) {
  if (!producto || !(Number(producto.costoPromedio) > 0)) return null
  const q = Number(cantidad)
  if (!Number.isSafeInteger(q) || q <= 0) return null
  const factor = Number(producto.factor)
  if (unidadVenta !== 'uso' && unidadVenta !== 'compra') return null
  if (unidadVenta === 'compra' && !(factor > 0)) return null
  const unidadesUso = q * (unidadVenta === 'compra' ? factor : 1)
  if (!Number.isFinite(unidadesUso) || unidadesUso <= 0) return null
  const costoUnitario = Number(producto.costoPromedio) * (unidadVenta === 'compra' ? factor : 1)
  const precio = sugerirPrecioDetal(costoUnitario, 1, margenPct)
  if (!precio) return null
  return { ...precio, cantidad: q, unidadesUso, costoTotal: costoUnitario * q,
    total: Math.round(precio.precioUnitario * q * 100) / 100,
    unidad: unidadVenta === 'compra' ? producto.unidadCompra : producto.unidadUso }
}
