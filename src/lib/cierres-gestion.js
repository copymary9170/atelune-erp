/** Huella reproducible del diario del mes para detectar cambios posteriores al corte. */
export function resumenCorte(asientos, mes) {
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(mes)) throw new Error('Mes inválido.')
  const lista = asientos.filter(a => a.fecha?.startsWith(mes)).map(a => ({
    fecha:a.fecha, concepto:a.concepto, origen:a.origen,
    lineas:a.lineas.map(l => ({ cuenta:l.cuenta, debe:l.debe || 0, haber:l.haber || 0 })),
  }))
  const detalles = lista.map(a => JSON.stringify(a)).sort()
  return { mes, cantidad:lista.length, detalle:detalles,
    debe:Math.round(lista.reduce((s,a) => s + a.lineas.reduce((t,l) => t + l.debe,0),0)*100)/100 }
}

export function cambioTrasCorte(guardado, actual) {
  return JSON.stringify(guardado?.detalle) !== JSON.stringify(actual.detalle)
}
