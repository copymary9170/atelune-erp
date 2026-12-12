const red = x => Math.round((x + Number.EPSILON) * 100) / 100

export function ivaRenglon(item, tasaGeneral) {
  const tipo = item.ivaTipo || 'legado'
  if (tipo === 'pendiente') throw new Error('Clasifica el IVA de cada renglón antes de aplicarlo.')
  if (['exento', 'exonerado', 'no_sujeto'].includes(tipo)) return { tipo, tasa:0 }
  if (tipo === 'gravado') {
    const tasa = Number(item.ivaPct)
    if (item.ivaPct == null || item.ivaPct === '' || !Number.isFinite(tasa) || tasa < 0 || tasa > 100)
      throw new Error('Indica una alícuota válida para cada renglón gravado.')
    return { tipo, tasa }
  }
  const tasa = Number(tasaGeneral)
  if (tasaGeneral == null || tasaGeneral === '' || !Number.isFinite(tasa) || tasa < 0 || tasa > 100)
    throw new Error('Configura la alícuota general para este renglón anterior.')
  return { tipo:'gravado', tasa }
}

export function desgloseIva(items, importes, compartidos, tasaGeneral) {
  const subtotal = importes.reduce((s,v) => s + v,0)
  const grupos = new Map()
  let acumulado = 0
  const renglones = items.map((item,i) => {
    const { tipo, tasa } = ivaRenglon(item, tasaGeneral)
    // Reparte envío y comisión de forma proporcional, cerrando centavos en la última línea.
    const parte = i === items.length - 1 ? red(compartidos - acumulado)
      : red(subtotal > 0 ? compartidos * importes[i] / subtotal : compartidos / items.length)
    acumulado += parte
    const base = red(importes[i] + parte)
    const impuesto = red(base * tasa / 100)
    const clave = `${tipo}:${tasa}`
    const anterior = grupos.get(clave) || { tipo, tasa, base:0, iva:0 }
    grupos.set(clave, { ...anterior, base:red(anterior.base + base), iva:red(anterior.iva + impuesto) })
    return { tipo, tasa, base, iva:impuesto }
  })
  return { renglones, grupos:[...grupos.values()], total:red(renglones.reduce((s,r) => s + r.iva,0)) }
}
