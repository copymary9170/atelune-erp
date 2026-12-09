/** Precio sugerido por unidad vendible a partir del costo completo de la factura. */
export function sugerirPrecioDetal(costoTotalUsd, cantidad, margenPct) {
  const costo = Number(costoTotalUsd)
  const unidades = Number(cantidad)
  const margen = Number(margenPct)
  if (!Number.isFinite(costo) || costo < 0 || !Number.isFinite(unidades) || unidades <= 0 ||
      margenPct == null || margenPct === '' || !Number.isFinite(margen) || margen <= 0 || margen >= 100) return null
  const costoUnitario = costo / unidades
  // Redondear hacia arriba evita que los centavos reduzcan el margen elegido.
  const precioUnitario = Math.ceil((costoUnitario / (1 - margen / 100)) * 100 - 1e-9) / 100
  const ventaTotal = Math.round(precioUnitario * unidades * 100) / 100
  const gananciaTotal = Math.round((ventaTotal - costo) * 100) / 100
  return { costoUnitario, precioUnitario, ventaTotal, gananciaTotal,
    gananciaUnitario: precioUnitario - costoUnitario,
    margenRealPct: ventaTotal ? gananciaTotal / ventaTotal * 100 : 0 }
}
