import { calcularCarritoReventa } from './carrito-reventa.js'
import { calcularCotizacionRapida } from './cotizaciones.js'
import { desgloseIva } from './iva-renglones.js'

const red = x => Math.round((x + Number.EPSILON) * 100) / 100

/** Una sola propuesta desde inventario y plantillas; no modifica existencias. */
export function calcularMostrador(items, { productos, plantillas, activos, config }, aplicarIva = false) {
  if (!Array.isArray(items) || !items.length) throw new Error('Agrega un artículo o servicio.')
  const articulos = items.filter(x => x.tipo === 'producto')
  const servicios = items.filter(x => x.tipo === 'servicio')
  if (articulos.length + servicios.length !== items.length) throw new Error('Hay renglones desconocidos.')
  const ventaArticulos = articulos.length ? calcularCarritoReventa(articulos, productos, config.margenReventaPct ?? 40) : null
  const lineas = (ventaArticulos?.lineas || []).map(l => ({ tipo:'producto', id:l.productoId, descripcion:`${l.nombre} (${l.unidad})`,
    cantidad:l.cantidad, unidadesUso:l.unidadesUso, base:l.venta, costo:l.costo,
    ivaTipo:productos.find(p => p.id === l.productoId)?.ivaTipo || 'pendiente',
    ivaPct:productos.find(p => p.id === l.productoId)?.ivaPct }))
  for (const s of servicios) {
    const plantilla = plantillas.find(p => p.id === Number(s.plantillaId))
    if (!plantilla) throw new Error('Selecciona un servicio existente.')
    const r = calcularCotizacionRapida(plantilla, Number(s.cantidad), { productos, activos, config })
    if (!r.cotizacion) throw new Error(r.avisos.join(' '))
    lineas.push({ tipo:'servicio', id:plantilla.id, descripcion:plantilla.descripcion || plantilla.nombre,
      cantidad:Number(s.cantidad), unidad:plantilla.unidadTarifa || 'unidad',
      base:red(r.cotizacion.calculo.total), costo:red(r.cotizacion.calculo.costoTotal),
      item:r.cotizacion.items[0], ivaTipo:plantilla.ivaTipo || 'pendiente', ivaPct:plantilla.ivaPct })
  }
  const subtotal = red(lineas.reduce((s,l) => s + l.base,0))
  const detalle = aplicarIva ? desgloseIva(lineas, lineas.map(l => l.base),0,null) : null
  const costo = red(lineas.reduce((s,l) => s + l.costo,0))
  return { lineas:lineas.map((l,i) => ({...l, iva:detalle?.renglones[i]?.iva || 0})),
    subtotal, iva:detalle?.total || 0, ivaDesglose:detalle?.grupos || [],
    total:red(subtotal + (detalle?.total || 0)), costo, ganancia:red(subtotal - costo),
    pierdeDinero:lineas.some(l => l.base < l.costo) }
}
