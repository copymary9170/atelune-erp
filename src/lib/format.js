export const usd = (v) =>
  v == null || !Number.isFinite(Number(v))
    ? '—'
    : '$' + Number(v).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const bs = (v) =>
  v == null || !Number.isFinite(Number(v))
    ? '—'
    : 'Bs ' + Number(v).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })

export const num = (v, d = 2) =>
  v == null || !Number.isFinite(Number(v)) ? '—' : Number(v).toLocaleString('es-VE', { maximumFractionDigits: d })

export const pct = (v) => (v == null || !Number.isFinite(Number(v)) ? '—' : num(Number(v) * 100, 1) + ' %')

const calendarioCaracas = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Caracas', year: 'numeric', month: '2-digit', day: '2-digit',
})
const fechaHoraSinZona = /^(\d{4}-\d{2}-\d{2})[T ]\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?$/i

export function fechaContable(instante = new Date()) {
  if (typeof instante === 'string') {
    if (/^\d{4}-\d{2}-\d{2}$/.test(instante)) return instante
    const sinZona = fechaHoraSinZona.exec(instante)
    if (sinZona) {
      // Los registros antiguos sin zona expresan una fecha y hora de Caracas.
      // UTC se usa aquí únicamente para validar el calendario y la hora.
      const fechaValidada = new Date(instante + 'Z')
      return Number.isFinite(fechaValidada.getTime()) &&
        fechaValidada.toISOString().slice(0, 10) === sinZona[1] ? sinZona[1] : null
    }
  }
  if (instante == null) return null
  const fecha = new Date(instante)
  if (!Number.isFinite(fecha.getTime())) return null
  const partes = Object.fromEntries(calendarioCaracas.formatToParts(fecha).map(p => [p.type, p.value]))
  return [partes.year, partes.month, partes.day].join('-')
}
export const hoy = () => fechaContable()

export const fecha = (iso) => {
  const dia = iso ? fechaContable(iso) : null
  return dia ? new Date(dia + 'T12:00:00Z').toLocaleDateString('es-VE', { timeZone: 'America/Caracas' }) : '—'
}

export const Pendiente = 'DATO PENDIENTE'
