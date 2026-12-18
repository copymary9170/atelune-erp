export function opcionesPresentacion(producto) {
  if (!producto) return []
  const opciones = [{ value:'uso', label:producto.unidadUso || 'unidad', factor:1 }]
  const factor = Number(producto.factor)
  if (factor > 0)
    opciones.push({ value:'compra', label:producto.unidadCompra || 'paquete', factor })
  for (const [i, p] of (producto.presentacionesCompra || []).entries())
    if (p.nombre?.trim() && Number(p.factor) > 0)
      opciones.push({ value:`extra:${i}`, label:p.nombre.trim(), factor:Number(p.factor) })
  return opciones
}

export function cantidadUso(producto, cantidad, presentacion) {
  const q = Number(cantidad)
  const opcion = opcionesPresentacion(producto).find(x => x.value === presentacion)
  if (!opcion || !Number.isFinite(q) || q <= 0 || !Number.isFinite(q * opcion.factor) || q * opcion.factor <= 0)
    throw new Error('Revisa la cantidad y la presentación de compra.')
  return q * opcion.factor
}

export function validarPresentaciones(lista = []) {
  const nombres = new Set()
  for (const p of lista) {
    const nombre = String(p.nombre || '').trim().toLocaleLowerCase('es-VE')
    const factor = Number(p.factor)
    if (!nombre || nombres.has(nombre) || !Number.isFinite(factor) || factor <= 0)
      throw new Error('Cada presentación adicional necesita un nombre único y unidades de uso mayores que cero.')
    nombres.add(nombre)
  }
}
