import { prepararVentaInventario } from './venta-inventario.js'
import { centavosMoneda } from './pagos.js'
import { stockVentaNormal } from './control-inventario.js'
import { desgloseIva } from './iva-renglones.js'

const red = x => Math.round((x + Number.EPSILON) * 100) / 100
// Redondear hacia arriba al centavo: el precio mínimo nunca queda bajo el costo.
export const precioMinimoReventa = costo => Math.ceil(Number(costo) * 100 - 1e-9) / 100

/** Calcula toda la venta desde el inventario; nunca confía en precios enviados por la pantalla. */
export function calcularCarritoReventa(items, productos, margenPct, aplicarIva = false) {
  if (!Array.isArray(items) || !items.length) throw new Error('Agrega al menos un artículo.')
  const vistos = new Set()
  const lineas = items.map(item => {
    const id = Number(item.productoId)
    const producto = productos.find(p => p.id === id)
    if (!producto) throw new Error('Selecciona un artículo de Inventario en cada renglón.')
    if (producto.archivado) throw new Error(`«${producto.nombre}» está archivado. Reactívalo en Inventario para venderlo.`)
    if (vistos.has(id)) throw new Error('Agrupa cada artículo en un solo renglón.')
    vistos.add(id)
    const base = prepararVentaInventario(producto, item.cantidad, item.unidadVenta, margenPct)
    if (!base) throw new Error(`Revisa la cantidad, unidad, costo y margen de «${producto.nombre}».`)
    if (base.unidadesUso > stockVentaNormal(producto)) throw new Error(`No hay stock apto para venta suficiente de «${producto.nombre}».`)
    let venta = base.total
    let promocion = null
    if (item.promocion) {
      const cantidadPromo = Number(item.cantidadPromo)
      const centavos = centavosMoneda(item.precioPromo)
      if (!Number.isSafeInteger(cantidadPromo) || cantidadPromo < 2 || centavos == null || centavos <= 0)
        throw new Error(`Completa la promoción de «${producto.nombre}»: cantidad entera desde 2 y precio positivo.`)
      const grupos = Math.floor(base.cantidad / cantidadPromo)
      // Si aún no alcanza el grupo, el precio normal permanece vigente.
      venta = red(grupos * centavos / 100 + (base.cantidad % cantidadPromo) * base.precioUnitario)
      promocion = { cantidad: cantidadPromo, precio: centavos / 100, grupos,
        precioMinimoGrupo: precioMinimoReventa(base.costoUnitario * cantidadPromo) }
    }
    const costo = red(base.costoTotal)
    return { productoId: id, nombre: producto.nombre, unidadVenta: item.unidadVenta || 'uso',
      unidad: base.unidad, cantidad: base.cantidad, unidadesUso: base.unidadesUso,
      precioListaUnitario: base.precioUnitario, precioMinimoUnitario: precioMinimoReventa(base.costoUnitario), venta, costo,
      ganancia: red(venta - costo), promocion }
  })
  const subtotal = red(lineas.reduce((s, l) => s + l.venta, 0))
  const ivaDetalle = aplicarIva ? desgloseIva(lineas.map(l => {
    const p = productos.find(x => x.id === l.productoId)
    return { ...p, ivaTipo:p.ivaTipo || 'pendiente' }
  }),
    lineas.map(l => l.venta), 0, null) : null
  const iva = ivaDetalle?.total || 0
  const total = red(subtotal + iva)
  const costo = red(lineas.reduce((s, l) => s + l.costo, 0))
  return { lineas:lineas.map((l,i) => ({ ...l, iva:ivaDetalle?.renglones[i]?.iva || 0,
    ivaTipo:ivaDetalle?.renglones[i]?.tipo || null, ivaPct:ivaDetalle?.renglones[i]?.tasa || 0 })),
    subtotal, iva, ivaDesglose:ivaDetalle?.grupos || [], total, costo, ganancia: red(subtotal - costo),
    pierdeDinero: lineas.some(l => l.venta < l.costo) }
}
