import { redondear } from './calc.js'
import { centavosMoneda, congelarConversion, monedaMetodoPago } from './pagos.js'

export function calcularCobro({ modo, metodo, monedaPago, importePago, tasa }, saldo) {
  if (!['completo', 'parcial', 'libre'].includes(modo))
    throw new Error('Selecciona el tipo de cobro.')
  if (!metodo?.trim()) throw new Error('Selecciona el método de pago.')
  const monedaFija = monedaMetodoPago(metodo)
  if (!['USD', 'Bs'].includes(monedaPago) || (monedaFija && monedaFija !== monedaPago))
    throw new Error('Indica una moneda compatible con el método de pago.')
  if (modo !== 'libre' && !(saldo > 0)) throw new Error('Este pedido ya no tiene saldo pendiente.')
  if (monedaPago === 'Bs' && (!Number.isFinite(Number(tasa)) || !(tasa > 0)))
    throw new Error('Indica una tasa válida para el cobro en bolívares.')

  const completo = modo === 'completo'
  const centavos = completo ? null : centavosMoneda(importePago)
  if (!completo && !(centavos > 0)) throw new Error('Ingresa un importe mayor que cero con hasta dos decimales.')

  const pago = completo ? saldo : centavos / 100
  const monto = !completo && monedaPago === 'Bs' ? redondear(pago / Number(tasa)) : pago
  if (!(monto > 0) || !Number.isSafeInteger(Math.round(monto * 100)))
    throw new Error('El equivalente en USD debe ser válido y mayor que cero.')
  const montoBs = !completo && monedaPago === 'Bs' ? pago : congelarConversion(monto, tasa, metodo)
  if (monedaPago === 'Bs' && !(montoBs > 0)) throw new Error('El equivalente en Bs debe ser mayor que cero.')
  if (modo === 'parcial' && monto >= saldo)
    throw new Error('El abono parcial debe ser menor al saldo. Para liquidarlo, elige «Cobrar saldo completo».')

  return { monto, montoBs, monedaPago, importePago: monedaPago === 'Bs' ? montoBs : monto }
}

/** Efectivo recibido y vuelto físico; el abono conserva solo el importe aplicado al pedido. */
export function calcularVuelto({ metodo, monedaPago, efectivoRecibido, metodoVuelto, tasa }, importeAplicado) {
  if (efectivoRecibido === '' || efectivoRecibido == null) return null
  if (!/efectivo/i.test(metodo) || monedaMetodoPago(metodo) !== monedaPago)
    throw new Error('El vuelto solo se registra para efectivo con moneda identificada.')
  const centavos = centavosMoneda(efectivoRecibido)
  if (centavos == null) throw new Error('Indica el efectivo recibido con hasta dos decimales.')
  const recibido = centavos / 100
  if (recibido + .001 < importeAplicado) throw new Error('El efectivo recibido es menor que el cobro.')
  if (!metodoVuelto || !/efectivo/i.test(metodoVuelto)) throw new Error('Elige la caja de donde sale el vuelto.')
  const monedaVuelto = monedaMetodoPago(metodoVuelto)
  if (!monedaVuelto) throw new Error('La caja del vuelto debe identificar Bs o USD.')
  const diferencia = Math.round((recibido - importeAplicado + Number.EPSILON) * 100) / 100
  if (diferencia > 0 && monedaVuelto !== monedaPago && (!Number.isFinite(Number(tasa)) || Number(tasa) <= 0))
    throw new Error('El vuelto en otra moneda necesita una tasa Bs/USD válida.')
  const vuelto = monedaVuelto === monedaPago ? diferencia : monedaPago === 'USD'
    ? redondear(diferencia * Number(tasa)) : redondear(diferencia / Number(tasa))
  if (diferencia > 0 && !(vuelto > 0)) throw new Error('El vuelto convertido es menor que la unidad mínima de la moneda elegida.')
  return { efectivoRecibido:recibido, vuelto, metodoVuelto, monedaVuelto }
}
