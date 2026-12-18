import Dexie from 'dexie'
import { aplicarMovimiento, calcularCotizacion, consumoPedido, faltantesDeCosto, personas, redondear, saldoPedido, tarifaInvalida } from './lib/calc.js'
import { prepararDuplicadoCotizacion } from './lib/escalas-cotizaciones.js'
import { calcularArqueo, resumenMovimientosCaja } from './lib/caja.js'
import { seleccionarTasa } from './lib/tasas-multiples.js'
import { congelarConversion, detalleTasaOperacion, validarFechaOperacion, monedaMetodoPago, equivalenteBs } from './lib/pagos.js'
import { calcularCobro, calcularVuelto } from './lib/cobros.js'
import { resumenSaldoPedido } from './lib/cuentas-cobrar.js'
import { borradorCotizacion, calcularCotizacionRapida } from './lib/cotizaciones.js'
import { calcularCompra } from './lib/compras.js'
import { sugerirPrecioDetal } from './lib/precio-detal.js'
import { calcularCarritoReventa } from './lib/carrito-reventa.js'
import { calcularMostrador } from './lib/mostrador.js'
import { reservasProducto, proyectarUbicaciones, existenciasUbicadas, stockVentaNormal, UBICACIONES_CALIDAD } from './lib/control-inventario.js'
import { reservasPedidos, faltantesParaPedido } from './lib/reservas-materiales.js'
import { asignacionLotes } from './lib/lotes-inventario.js'
import { calcularConversion, libroTesoreria } from './lib/tesoreria.js'
import { facturasPorPagar } from './lib/proveedores-facturas.js'
import { revisarRespaldo } from './lib/revisar-respaldo.js'
import { fechaContable, hoy } from './lib/format.js'

// Base de datos local (IndexedDB, dentro del navegador).
// Toda la lógica de datos pasa por este archivo para poder migrar
// a una base en la nube (p. ej. Supabase) más adelante sin reescribir pantallas.
export const NOMBRE_BASE_LEGADA = 'atelune-erp'

// Una base independiente por usuario autenticado; los nombres antiguos nunca se borran.
// El UID proviene exclusivamente de la sesión verificada por Supabase.
export function nombreBaseCuenta(uid) {
  if (typeof uid !== 'string' || !/^[a-f0-9-]{36}$/i.test(uid)) throw new Error('Identificador de cuenta inválido.')
  return 'atelune-erp-cuenta-' + uid.toLowerCase()
}

function crearBase(nombre) {
  const instancia = new Dexie(nombre)
  instancia.version(1).stores({
  config: 'id',
  productos: '++id, codigo, nombre, tipo, lineaId',
  movimientos: '++id, productoId, fecha, tipo',
  activos: '++id, nombre',
  tasas: '++id, fecha',
  plantillas: '++id, nombre, lineaId',
  cotizaciones: '++id, numero, fecha, estado',
})

// Etapa 2: clientes, proveedores y pedidos.
instancia.version(2).stores({
  clientes: '++id, nombre',
  proveedores: '++id, nombre',
  pedidos: '++id, numero, fecha, estado, clienteId, cotizacionId',
  movimientos: '++id, productoId, fecha, tipo, pedidoId, proveedorId',
})

// Etapa 3: gastos y contabilidad.
instancia.version(3).stores({
  gastos: '++id, fecha, tipo, categoria, proveedorId',
  asientosManuales: '++id, fecha',
})
// Etapa 11: cierres de caja por fecha y método, sin tocar la contabilidad.
instancia.version(4).stores({
  cajaArqueos: '++id, fecha, metodo, [fecha+metodo]',
})
instancia.version(5).stores({ cobrosPendientes: 'pedidoId' })
instancia.version(6).stores({ cobrosRevisados: 'operacion' })
instancia.version(7).stores({ auditoria:'++id, registradoEn, tipo, referencia' })
  return instancia
}

// El binding ES mutable: cada consulta usa la base asignada a la sesión actual.
// La interfaz siempre se desmonta antes de cambiarla.
export let db = crearBase(NOMBRE_BASE_LEGADA)

export async function anotarAuditoria({ tipo, referencia, anterior = null, nuevo = null, motivo = '' }) {
  return db.auditoria.add({ tipo, referencia:String(referencia), anterior, nuevo,
    motivo:String(motivo || '').trim(), actor:db.name.startsWith('atelune-erp-cuenta-') ? db.name.slice(19) : 'base-local',
    registradoEn:new Date().toISOString() })
}

export const TIPOS_PRODUCTO = {
  reventa: 'Producto de reventa',
  materia_prima: 'Materia prima',
  insumo: 'Insumo / consumible',
  terminado: 'Producto terminado',
}

export const UNIDADES = [
  'unidad', 'hoja', 'pliego', 'paquete', 'resma', 'caja', 'rollo', 'metro', 'cm', 'cm²', 'm²',
  'gramo', 'kg', 'ml', 'litro', 'bobina',
]

export const LINEAS_INICIALES = [
  'Venta de papelería',
  'Impresión',
  'Impresión 3D',
  'Impresión comestible',
  'Sublimación',
  'Sublimación neón',
  'Grabado láser',
  'Personalización en vinil',
  'Manualidades',
  'Diseño',
  'Plastificado',
  'Encuadernación',
  'Anillado',
  'Escaneo',
  'Fotocopia',
]

// Valores iniciales: todo lo que es un dato del negocio queda en blanco (null)
// para que la app avise que está pendiente en lugar de inventarlo.
export const CONFIG_INICIAL = {
  id: 'general',
  nombreNegocio: 'Atelune',
  tarifaHora: null, // $ por hora de trabajo (diseño y producción)
  mermaPorDefecto: null, // %
  costoKwh: null, // $ por kWh
  pedidosEstimadosMes: null, // para repartir los costos fijos
  costosFijos: [], // [{ nombre, monto }] mensuales en $
  ivaPct: null,
  vigenciaDias: null,
  condiciones: '',
  contacto: '',
  lema: 'Papelería creativa · Impresión · Personalización',
  metodosPago: [
    { nombre: 'Efectivo $', comisionPct: null },
    { nombre: 'Efectivo Bs', comisionPct: null },
    { nombre: 'Pago móvil', comisionPct: null },
    { nombre: 'Transferencia', comisionPct: null },
  ],
  lineas: LINEAS_INICIALES.map((nombre, i) => ({ id: i + 1, nombre, margenPct: null })),
  margenReventaPct: 40,
  promocionesReventa: [],
  apartadosReventa: [],
  conteosInventario: [],
  conversionesDinero: [], conciliacionesDinero: [], saldosInicialesDinero: {},
  cotizacionesReposicion: {},
  cortesGestion: {},
  ultimoRespaldo: null,
}

export async function inicializar() {
  const c = await db.config.get('general')
  if (!c) await db.config.put(CONFIG_INICIAL)
}

export async function getConfig() {
  return (await db.config.get('general')) ?? CONFIG_INICIAL
}

export async function guardarSaldoInicialDinero({ metodo, moneda, fecha, monto }) {
  validarFechaOperacion(fecha)
  if (!metodo || monedaMetodoPago(metodo) !== moneda || !Number.isFinite(Number(monto)) || Number(monto) < 0)
    throw new Error('Indica método, moneda y saldo inicial válidos.')
  return db.transaction('rw', db.config, async () => {
    const c = await getConfig()
    if (!(c.metodosPago || []).some(x => x.nombre === metodo)) throw new Error('Método no configurado.')
    if (c.saldosInicialesDinero?.[metodo]) throw new Error('El saldo inicial ya existe. Usa la conciliación para detectar diferencias.')
    await db.config.update('general', { saldosInicialesDinero: { ...c.saldosInicialesDinero,
      [metodo]: { fecha, monto:Number(monto), moneda, registradoEn:new Date().toISOString() } } })
  })
}

export async function registrarConversionDinero(datos) {
  validarFechaOperacion(datos.fecha)
  const conversion = calcularConversion(datos)
  return db.transaction('rw', db.config, db.pedidos, db.gastos, db.movimientos, async () => {
    const c = await getConfig()
    if (![conversion.desde, conversion.hacia].every(m => (c.metodosPago || []).some(x => x.nombre === m)))
      throw new Error('Los métodos deben estar configurados.')
    const apertura = c.saldosInicialesDinero?.[conversion.desde]
    if (!apertura || conversion.fecha < apertura.fecha) throw new Error('Configura el saldo inicial del método de origen antes de convertir.')
    const destino = c.saldosInicialesDinero?.[conversion.hacia]
    if (!destino || conversion.fecha < destino.fecha) throw new Error('Configura el saldo inicial del destino antes de convertir.')
    if ((c.conciliacionesDinero || []).some(x => (x.metodo === conversion.desde || x.metodo === conversion.hacia) && x.fecha >= conversion.fecha))
      throw new Error('Ya se concilió ese día o uno posterior. La conversión debe registrarse antes del cierre del banco.')
    const ledger = libroTesoreria({ pedidos:await db.pedidos.toArray(), gastos:await db.gastos.toArray(),
      movimientos:await db.movimientos.toArray(), conversiones:c.conversionesDinero }, conversion.desde, apertura.fecha)
    if (ledger.pendientes.length) throw new Error('Hay importes sin moneda verificable en el método de origen.')
    if (apertura.monto + ledger.eventos.filter(e => e.fecha <= conversion.fecha).reduce((s,e) => s + e.delta, 0) + 1e-7 < conversion.entregado + conversion.comision)
      throw new Error('El saldo disponible no cubre la conversión y su comisión.')
    const registro = { ...conversion, id:crypto.randomUUID(), registradoEn:new Date().toISOString(),
      referencia:String(datos.referencia || '').trim().slice(0,120) }
    await db.config.update('general', { conversionesDinero:[...(c.conversionesDinero || []), registro] })
    return registro
  })
}

export async function registrarConciliacionDinero({ metodo, fecha, saldoReal, nota }) {
  validarFechaOperacion(fecha)
  if (!Number.isFinite(Number(saldoReal)) || saldoReal === '' || Number(saldoReal) < 0)
    throw new Error('Indica el saldo real no negativo.')
  return db.transaction('rw', db.config, db.pedidos, db.gastos, db.movimientos, async () => {
    const c = await getConfig(), apertura = c.saldosInicialesDinero?.[metodo]
    if (!apertura || fecha < apertura.fecha) throw new Error('Configura la apertura del método antes de conciliar.')
    if ((c.conciliacionesDinero || []).some(x => x.metodo === metodo && x.fecha === fecha))
      throw new Error('Este método ya se concilió en esa fecha.')
    const libro = libroTesoreria({ pedidos:await db.pedidos.toArray(), gastos:await db.gastos.toArray(),
      movimientos:await db.movimientos.toArray(), conversiones:c.conversionesDinero }, metodo, apertura.fecha)
    if (libro.pendientes.length) throw new Error('Hay importes sin moneda verificable; revisa el historial antes de conciliar.')
    const esperado = redondear(apertura.monto + libro.eventos.filter(e => e.fecha <= fecha).reduce((s,e) => s + e.delta, 0))
    const registro = { id:crypto.randomUUID(), metodo, moneda:libro.moneda, fecha, esperado,
      saldoReal:Number(saldoReal), diferencia:redondear(Number(saldoReal) - esperado),
      nota:String(nota || '').trim().slice(0,500), registradoEn:new Date().toISOString() }
    await db.config.update('general', { conciliacionesDinero:[...(c.conciliacionesDinero || []), registro] })
    return registro
  })
}

export async function resolverConciliacionDinero({ id, motivo, referenciaCorreccion }) {
  if (!String(motivo || '').trim()) throw new Error('Explica la causa o investigación de la diferencia.')
  return db.transaction('rw', db.config, async () => {
    const c = await getConfig()
    const actual = (c.conciliacionesDinero || []).find(x => x.id === id)
    if (!actual || actual.resolucion) throw new Error('La diferencia ya fue revisada o no existe.')
    const resolucion = { motivo:String(motivo).trim().slice(0,500),
      referenciaCorreccion:String(referenciaCorreccion || '').trim().slice(0,120),
      registradoEn:new Date().toISOString() }
    await db.config.update('general', { conciliacionesDinero:c.conciliacionesDinero.map(x => x.id === id ? { ...x, resolucion } : x) })
  })
}

export async function guardarCotizacionReposicion({ productoId, costoUnitario, fecha, proveedor }) {
  validarFechaOperacion(fecha)
  if (!Number.isFinite(Number(costoUnitario)) || !(Number(costoUnitario) > 0)) throw new Error('Indica costo unitario positivo con delivery incluido.')
  return db.transaction('rw', db.config, db.productos, async () => {
    if (!await db.productos.get(Number(productoId))) throw new Error('Producto no encontrado.')
    const c = await getConfig()
    await db.config.update('general', { cotizacionesReposicion: { ...c.cotizacionesReposicion,
      [productoId]: { costoUnitario:Number(costoUnitario), fecha, proveedor:String(proveedor || '').trim(), registradoEn:new Date().toISOString() } } })
  })
}

export async function tasaVigente(tipo = 'bcv_usd', fechaMax = '9999-12-31') {
  return seleccionarTasa(await db.tasas.toArray(), tipo, fechaMax)
}

// ---------- Inventario ----------

export async function cambiarArchivoProducto(productoId, archivar) {
  return db.transaction('rw', db.productos, db.config, db.auditoria, async () => {
    const producto = await db.productos.get(Number(productoId))
    if (!producto) throw new Error('Producto no encontrado.')
    if (archivar) {
      const apartados = (await getConfig()).apartadosReventa || []
      if (apartados.some(a => a.estado === 'activo' && a.items?.some(it => Number(it.productoId) === producto.id)))
        throw new Error('Libera o vende los apartados activos antes de archivar este artículo.')
    }
    if (!!producto.archivado === !!archivar) return
    await db.productos.update(producto.id, { archivado:!!archivar, archivadoEn:archivar ? new Date().toISOString() : null })
    await anotarAuditoria({ tipo:archivar ? 'producto_archivado' : 'producto_reactivado', referencia:producto.id,
      anterior:{ archivado:!!producto.archivado }, nuevo:{ archivado:!!archivar } })
  })
}

export async function registrarMovimiento({ productoId, tipo, cantidad, costoUnitario, fecha, referencia, nota, pedidoId, proveedorId, pagadoCon, origen, tasa, tasaDetalle, compra, apartadoId, ubicacionOrigen, ubicacionDestino, conteoId, correccionDe, loteCompraId, causaMerma, reclamoEstado, loteCodigo, venceEn, presentacion, registradoEn = new Date().toISOString() }) {
  if (fecha != null) validarFechaOperacion(fecha)
  if (tipo === 'entrada' && venceEn) validarFechaOperacion(venceEn)
  if (String(loteCodigo || '').length > 80) throw new Error('El código de lote no puede superar 80 caracteres.')
  return db.transaction('rw', db.productos, db.movimientos, db.config, db.pedidos, db.auditoria, async () => {
    const p = await db.productos.get(productoId)
    if (!p) throw new Error('Producto no encontrado')
    if (p.archivado && tipo === 'entrada' && !['reversion_consumo', 'devolucion_reventa'].includes(origen))
      throw new Error(`«${p.nombre}» está archivado. Reactívalo para registrar una compra.`)
    let costoLoteUnitario = null
    if (tipo === 'merma' && loteCompraId) {
      const entradas = await db.movimientos.where('productoId').equals(productoId).toArray()
      const lote = entradas.find(m => m.id === Number(loteCompraId) && m.tipo === 'entrada')
      if (!lote) throw new Error('El lote de compra no corresponde al artículo.')
      costoLoteUnitario = Number(lote.costoUnitario)
      const acumulada = entradas.filter(m => m.tipo === 'merma' && m.loteCompraId === lote.id)
        .reduce((s,m) => s + Number(m.cantidad), 0)
      if (acumulada + Number(cantidad) > Number(lote.cantidad) + 1e-9)
        throw new Error('La merma asociada supera las unidades del lote comprado.')
    }
    const r = aplicarMovimiento(p, { tipo, cantidad, costoUnitario })
    const c = await getConfig()
    const reservadas = reservasProducto(c.apartadosReventa, productoId, apartadoId, Number(p.factor) || 1)
    const existenciasPorUbicacion = proyectarUbicaciones(p, { tipo, cantidad, ubicacionOrigen, ubicacionDestino })
    const comprometidas = reservasPedidos(await db.pedidos.toArray(), c,
      origen === 'consumo_produccion' ? pedidoId : null).get(productoId) || 0
    if (stockVentaNormal({ ...p, stock:r.stock, existenciasPorUbicacion }) + 1e-9 < reservadas + comprometidas)
      throw new Error(`Este movimiento usaría unidades apartadas o comprometidas para pedidos de «${p.nombre}».`)
    const montoBs = compra ? compra.equivalenteBs : tipo === 'entrada'
      ? congelarConversion(Number(cantidad) * Number(costoUnitario), tasa, pagadoCon) : null
    const lotesConsumidos = ['salida','merma'].includes(tipo)
      ? asignacionLotes(await db.movimientos.where('productoId').equals(productoId).toArray(), Number(cantidad), loteCompraId).asignadas : null
    await db.productos.update(productoId, { stock: r.stock, costoPromedio: r.costoPromedio, existenciasPorUbicacion })
    return db.movimientos.add({
      productoId,
      tipo,
      cantidad: Number(cantidad),
      costoUnitario: tipo === 'entrada' ? Number(costoUnitario) : p.costoPromedio,
      fecha: fecha || fechaContable(registradoEn),
      registradoEn,
      referencia: referencia || '',
      nota: nota || '',
      pedidoId: pedidoId ?? null,
      proveedorId: proveedorId ?? null,
      pagadoCon: pagadoCon ?? null,
      tasa: tasa == null ? null : Number(tasa),
      tasaDetalle: tasaDetalle ? structuredClone(tasaDetalle) : null,
      montoBs,
      ...(compra ? { compra } : {}),
      ...(tipo === 'entrada' && (loteCodigo || venceEn || presentacion) ? { loteCodigo:loteCodigo || '', venceEn:venceEn || null,
        presentacion:presentacion || null } : {}),
      ...(lotesConsumidos ? { lotesConsumidos } : {}),
      origen: origen ?? null,
      ubicacionOrigen: ubicacionOrigen || null, ubicacionDestino: ubicacionDestino || null,
      conteoId: conteoId || null, correccionDe: correccionDe || null,
      ...(tipo === 'merma' ? { loteCompraId:Number(loteCompraId) || null,
        costoLoteUnitario, causaMerma:String(causaMerma || '').trim(), reclamoEstado:reclamoEstado || 'sin_reclamo' } : {}),
      stockResultante: r.stock,
      costoPromedioResultante: r.costoPromedio,
    })
  })
}

/** Una sola resolución por merma, con contrapartida física o financiera verificable. */
export async function resolverReclamoMerma({ movimientoId, resultado, cantidad, monto, metodo, montoBs, fecha, referencia }) {
  validarFechaOperacion(fecha)
  return db.transaction('rw', db.productos, db.movimientos, db.gastos, db.config, db.pedidos, db.auditoria, async () => {
    const m = await db.movimientos.get(Number(movimientoId))
    if (!m || m.tipo !== 'merma' || !['pendiente','aceptado'].includes(m.reclamoEstado) || m.reclamoResolucion)
      throw new Error('Selecciona una merma con reclamo abierto.')
    if (fecha < m.fecha) throw new Error('La resolución no puede preceder a la merma.')
    const maximo = Number(m.cantidad) * Number(m.costoUnitario)
    if (!(maximo > 0)) throw new Error('La merma no conserva un costo verificable.')
    if (resultado === 'reposicion') {
      const q = Number(cantidad)
      if (!(q > 0) || q > Number(m.cantidad) || !Number.isFinite(q)) throw new Error('La reposición debe ser positiva y no superar la merma.')
      await registrarMovimiento({ productoId:m.productoId, tipo:'entrada', cantidad:q,
        costoUnitario:Number(m.costoUnitario), fecha, referencia, nota:`Reposición del reclamo #${m.id}`,
        origen:'reposicion_merma' })
    } else if (resultado === 'reintegro' || resultado === 'descuento') {
      const v = Number(monto)
      if (!(v > 0) || v > maximo + .005 || !Number.isFinite(v) || Math.abs(v*100-Math.round(v*100)) > 1e-7)
        throw new Error('El monto debe tener hasta dos decimales y no superar el costo de la merma.')
      let pago = null, bolivares = null
      if (resultado === 'reintegro') {
        const c = await getConfig()
        if (!(c.metodosPago || []).some(x => x.nombre === metodo) || !monedaMetodoPago(metodo))
          throw new Error('Elige un método que indique Bs o USD.')
        pago = metodo
        bolivares = monedaMetodoPago(metodo) === 'Bs' ? Number(montoBs) : null
        if (bolivares !== null && (!(bolivares > 0) || !Number.isFinite(bolivares) || Math.abs(bolivares*100-Math.round(bolivares*100)) > 1e-7))
          throw new Error('Indica los bolívares realmente recibidos.')
      } else {
        const compra = m.loteCompraId && await db.movimientos.get(m.loteCompraId)
        if (compra?.pagadoCon !== 'credito' || !compra.compra?.facturaId)
          throw new Error('El descuento requiere una factura a crédito vinculada al lote.')
        const facturas = facturasPorPagar(await db.movimientos.toArray(), await db.gastos.toArray())
        const f = facturas.find(x => x.id === compra.compra.facturaId)
        if (!f || v > f.saldo + .005) throw new Error('El descuento supera el saldo por pagar de la factura.')
        pago = null
      }
      const compra = m.loteCompraId && await db.movimientos.get(m.loteCompraId)
      await db.gastos.add({ tipo:resultado === 'reintegro' ? 'reintegro_proveedor' : 'nota_credito_proveedor',
        fecha, monto:v, montoBs:bolivares, pagadoCon:pago, proveedorId:compra?.proveedorId || null,
        facturaId:resultado === 'descuento' ? compra.compra.facturaId : null,
        descripcion:`Reclamo por merma #${m.id} · ${String(referencia || '').trim()}` })
    } else throw new Error('Elige reposición, reintegro o descuento sobre deuda.')
    const resolucion = { resultado, cantidad:resultado === 'reposicion' ? Number(cantidad) : null,
      monto:resultado !== 'reposicion' ? Number(monto) : null, fecha, referencia:String(referencia || '').trim(),
      registradoEn:new Date().toISOString() }
    await db.movimientos.update(m.id, { reclamoEstado:'resuelto', reclamoResolucion:resolucion })
    await anotarAuditoria({tipo:'resolver_reclamo',referencia:m.id,anterior:{estado:m.reclamoEstado},nuevo:resolucion})
    return resolucion
  })
}

export async function registrarTrasladoInventario({ productoId, origen, destino, cantidad, fecha, motivo }) {
  validarFechaOperacion(fecha)
  const q = Number(cantidad), desde = String(origen || '').trim(), hacia = String(destino || '').trim()
  if (!(q > 0) || !Number.isFinite(q) || !desde || !hacia || desde === hacia || !String(motivo || '').trim())
    throw new Error('Indica cantidad, ubicaciones distintas y motivo del traslado.')
  return db.transaction('rw', db.productos, db.movimientos, async () => {
    const p = await db.productos.get(Number(productoId))
    if (!p) throw new Error('Producto no encontrado.')
    const lugares = existenciasUbicadas(p)
    if ((lugares[desde] || 0) + 1e-9 < q) throw new Error('No hay unidades suficientes en la ubicación de origen.')
    lugares[desde] -= q
    lugares[hacia] = (lugares[hacia] || 0) + q
    await db.productos.update(p.id, { existenciasPorUbicacion: lugares })
    return db.movimientos.add({ productoId:p.id, tipo:'traslado', cantidad:q, fecha,
      registradoEn:new Date().toISOString(), ubicacionOrigen:desde, ubicacionDestino:hacia,
      referencia:'Traslado', nota:motivo.trim(), stockResultante:p.stock,
      costoUnitario:p.costoPromedio, costoPromedioResultante:p.costoPromedio })
  })
}

export async function clasificarDeterioro({ productoId, origen, destino, cantidad, fecha, motivo, valorRecuperable }) {
  validarFechaOperacion(fecha)
  if (!UBICACIONES_CALIDAD.includes(destino)) throw new Error('Selecciona una clasificación de producto deteriorado.')
  const v = Number(valorRecuperable)
  if (valorRecuperable !== '' && valorRecuperable != null && (!Number.isFinite(v) || v < 0))
    throw new Error('El valor recuperable debe ser no negativo.')
  return db.transaction('rw', db.productos, db.movimientos, db.config, db.pedidos, db.auditoria, async () => {
    const producto = await db.productos.get(Number(productoId))
    if (!producto) throw new Error('Producto no encontrado.')
    const c = await getConfig()
    const reservadas = reservasProducto(c.apartadosReventa, producto.id, null, Number(producto.factor) || 1)
    if (stockVentaNormal(producto) - Number(cantidad) + 1e-9 < reservadas && !UBICACIONES_CALIDAD.includes(origen))
      throw new Error('Estas unidades están apartadas para una venta. Libera el apartado antes de clasificarlas.')
    const id = await registrarTrasladoInventario({ productoId, origen, destino, cantidad, fecha, motivo })
    await db.config.update('general', { clasificacionesDeterioro:[...(c.clasificacionesDeterioro || []), {
      id:crypto.randomUUID(), movimientoId:id, productoId:Number(productoId), origen, destino,
      cantidad:Number(cantidad), fecha, motivo:String(motivo).trim(),
      valorRecuperable:valorRecuperable === '' || valorRecuperable == null ? null : v,
      registradoEn:new Date().toISOString() }] })
    await anotarAuditoria({tipo:'clasificar_deterioro',referencia:productoId,
      nuevo:{cantidad:Number(cantidad),origen,destino,valorRecuperable:v},motivo})
    return id
  })
}

export async function registrarConteoInventario({ lineas, fecha, motivo }) {
  validarFechaOperacion(fecha)
  if (!String(motivo || '').trim() || !Array.isArray(lineas) || !lineas.length ||
      new Set(lineas.map(l => Number(l.productoId))).size !== lineas.length)
    throw new Error('Indica motivo y artículos distintos para el conteo.')
  const conteoId = crypto.randomUUID()
  return db.transaction('rw', db.productos, db.movimientos, db.config, db.pedidos, db.auditoria, async () => {
    // Validar el lote entero antes de escribir cualquier diferencia.
    for (const l of lineas) {
      if (!Number.isFinite(Number(l.contado)) || l.contado === '' || Number(l.contado) < 0)
        throw new Error('Revisa todas las cantidades contadas.')
      const p = await db.productos.get(Number(l.productoId))
      if (!p) throw new Error('Hay un producto que ya no existe.')
      if (Math.abs(Number(p.stock) - Number(l.esperado)) > 1e-9)
        throw new Error(`El stock de «${p.nombre}» cambió durante el conteo. Revísalo antes de aprobar.`)
    }
    for (const l of lineas) {
      const p = await db.productos.get(Number(l.productoId))
      if (Math.abs(Number(p.stock) - Number(l.contado)) > 1e-9)
        await registrarMovimiento({ productoId:p.id, tipo:'ajuste', cantidad:Number(l.contado),
          fecha, referencia:`Conteo ${conteoId.slice(0, 8)}`, nota:motivo.trim(), conteoId })
    }
    const c = await getConfig()
    await db.config.update('general', { conteosInventario:[...(c.conteosInventario || []),
      { id:conteoId, fecha, motivo:motivo.trim(), registradoEn:new Date().toISOString(),
        lineas:lineas.map(l => ({ productoId:Number(l.productoId), esperado:Number(l.esperado), contado:Number(l.contado) })) }] })
    return conteoId
  })
}

export async function corregirMovimientoInventario({ movimientoId, referencia, nota, motivo }) {
  if (!String(motivo || '').trim()) throw new Error('Indica por qué corriges el movimiento.')
  return db.transaction('rw', db.movimientos, async () => {
    const m = await db.movimientos.get(Number(movimientoId))
    if (!m) throw new Error('Movimiento no encontrado.')
    const historial = [...(m.correcciones || []), { registradoEn:new Date().toISOString(),
      motivo:motivo.trim(), anterior:{ referencia:m.referencia, nota:m.nota },
      nuevo:{ referencia:String(referencia || '').trim(), nota:String(nota || '').trim() } }]
    await db.movimientos.update(m.id, { referencia:String(referencia || '').trim(), nota:String(nota || '').trim(), correcciones:historial })
  })
}

export async function corregirCantidadMovimiento({ movimientoId, cantidadCorrecta, motivo, fecha }) {
  validarFechaOperacion(fecha)
  const nueva = Number(cantidadCorrecta)
  if (!Number.isFinite(nueva) || nueva < 0 || cantidadCorrecta === '' || !String(motivo || '').trim())
    throw new Error('Indica la cantidad correcta y el motivo.')
  return db.transaction('rw', db.productos, db.movimientos, db.config, db.pedidos, db.auditoria, async () => {
    const m = await db.movimientos.get(Number(movimientoId))
    if (!m || !['entrada', 'salida', 'merma'].includes(m.tipo) || m.pedidoId || m.correccionCantidad)
      throw new Error('Este movimiento ya se corrigió o pertenece a un pedido. Revisa el pedido antes de ajustar.')
    const delta = nueva - Number(m.cantidad)
    const efecto = m.tipo === 'entrada' ? delta : -delta
    const p = await db.productos.get(m.productoId)
    if (!p || p.stock + efecto < 0) throw new Error('La corrección dejaría stock negativo.')
    if (efecto !== 0) await registrarMovimiento({ productoId:m.productoId, tipo:'ajuste', cantidad:p.stock + efecto,
      fecha, referencia:`Corrección #${m.id}`, nota:motivo.trim(), correccionDe:m.id })
    await db.movimientos.update(m.id, { correccionCantidad:{ anterior:m.cantidad, nueva, motivo:motivo.trim(), fecha,
      registradoEn:new Date().toISOString() } })
  })
}

// ---------- Respaldo ----------
const TABLAS = ['config', 'productos', 'movimientos', 'activos', 'tasas', 'plantillas', 'cotizaciones', 'clientes', 'proveedores', 'pedidos', 'gastos', 'asientosManuales', 'cajaArqueos', 'auditoria']

export async function exportarDatos({ origen = db } = {}) {
  const datos = { app: 'atelune-erp', version: 1, fecha: new Date().toISOString() }
  await origen.transaction('r', TABLAS.map((t) => origen[t]), async () => {
    for (const t of TABLAS) datos[t] = await origen[t].toArray()
  })
  return datos
}

export async function exportarRespaldo() {
  const datos = await exportarDatos()
  await db.config.update('general', { ultimoRespaldo: datos.fecha })
  return datos
}

export async function tieneDatos({ origen = db } = {}) {
  for (const t of ['productos', 'pedidos', 'cotizaciones', 'activos', 'gastos', 'clientes', 'proveedores', 'movimientos', 'plantillas', 'asientosManuales', 'cajaArqueos', 'auditoria'])
    if ((await origen[t].count()) > 0) return true
  return false
}

export { TABLAS }

// Una instalación antigua guarda todos los datos en la base compartida. Solo la
// cuenta propietaria puede migrarla. La copia se hace en una transacción atómica,
// sin borrar ni modificar la base antigua. Así puede recuperarse manualmente.
let cambioBasePendiente = Promise.resolve()

export function prepararBaseCuenta(uid, { confirmarLegado = false } = {}) {
  const trabajo = cambioBasePendiente.then(() => prepararBaseCuentaInterna(uid, confirmarLegado))
  cambioBasePendiente = trabajo.catch(() => {})
  return trabajo
}

async function prepararBaseCuentaInterna(uid, confirmarLegado) {
  const nombre = nombreBaseCuenta(uid)
  if (db.name === nombre) return { estado: 'lista', migrada: false, nueva: false }

  const { leerPropietarioLocal, vincularPropietarioLocal } = await import('./lib/cuenta-local.js')
  const propietario = leerPropietarioLocal() // un error de almacenamiento detiene el acceso

  // Si existe la base individual, nunca se vuelve a migrar desde la base antigua.
  // Esto preserva todos los cambios hechos después de la primera apertura.
  let yaExiste = await Dexie.exists(nombre)
  if (yaExiste) {
    // Si una pestaña se cerró durante una migración, la base pudo quedar creada
    // pero sin registros. En ese caso es seguro reintentar la copia del legado.
    const inspeccion = crearBase(nombre)
    try {
      const vacia = await inspeccion.transaction('r', TABLAS.map(t => inspeccion[t]), async () =>
        (await Promise.all(TABLAS.map(t => inspeccion[t].count()))).every(n => n === 0)
      )
      if (vacia) yaExiste = false
    } finally {
      inspeccion.close()
    }
  }
  if (!yaExiste) {
    const legada = db.name === NOMBRE_BASE_LEGADA ? db : crearBase(NOMBRE_BASE_LEGADA)
    try {
      const conDatos = await legada.transaction('r', TABLAS.map((t) => legada[t]), async () => {
        const filas = await Promise.all(TABLAS.filter(t => t !== 'config').map(t => legada[t].count()))
        if (filas.some(n => n > 0)) return true
        const configLegada = await legada.config.get('general')
        return !!configLegada && Object.entries(configLegada).some(([k, v]) =>
          k !== 'ultimoRespaldo' && JSON.stringify(v) !== JSON.stringify(CONFIG_INICIAL[k]))
      })
      if (conDatos && !propietario && !confirmarLegado) {
        return { estado: 'confirmar', migrada: false, nueva: false }
      }
      const migrar = conDatos && (propietario === uid || (!propietario && confirmarLegado))
      // Conservar propietario histórico de otra cuenta: no transferir datos ajenos.
      if (migrar && !propietario) vincularPropietarioLocal(uid)
      // Al crear una base vacía, descartar versiones de sincronización heredadas.
      // Si se migra el legado, marcarlo como pendiente para reconciliarlo con
      // Supabase antes de considerar que la nueva copia está sincronizada.
      const claveSync = 'atelune-nube-' + uid
      if (migrar) {
        const meta = JSON.parse(localStorage.getItem(claveSync) || '{}')
        localStorage.setItem(claveSync, JSON.stringify({ ...meta, sucio: true }))
      } else {
        localStorage.removeItem(claveSync)
      }
      const destino = crearBase(nombre)
      try {
        if (migrar) {
          const datos = {}
          await legada.transaction('r', TABLAS.map(t => legada[t]), async () => {
            for (const t of TABLAS) datos[t] = await legada[t].toArray()
          })
          await destino.transaction('rw', TABLAS.map(t => destino[t]), async () => {
            for (const t of TABLAS) await destino[t].bulkPut(datos[t])
          })
        }
        // Solo marcamos el destino como listo tras una transferencia completa.
        await destino.open()
        db.close()
        db = destino
        await inicializar()
        return { estado: 'lista', migrada: migrar, nueva: true }
      } catch (err) {
        destino.close()
        throw err
      }
    } finally {
      if (legada !== db) legada.close()
    }
  }

  const destino = crearBase(nombre)
  await destino.open()
  db.close()
  db = destino
  await inicializar()
  return { estado: 'lista', migrada: false, nueva: false }
}

// Validación previa a la restauración; compatible con tablas ausentes en respaldos antiguos.
export function validarRespaldo(datos) {
  if (!datos || datos.app !== 'atelune-erp' || datos.version !== 1) throw new Error('Respaldo incompatible.')
  if (!Array.isArray(datos.config) || !datos.config.some(c => c?.id === 'general')) throw new Error('Falta configuración general.')
  for (const t of TABLAS) if (Object.hasOwn(datos,t) &&
    (!Array.isArray(datos[t]) || datos[t].length > 100000 || datos[t].some(x => !x || typeof x !== 'object' || Array.isArray(x))))
    throw new Error('Tabla inválida: ' + t)
  return true
}
export async function importarRespaldo(datos, { destino = db } = {}) {
  validarRespaldo(datos)
  await destino.transaction('rw', TABLAS.map((t) => destino[t]), async () => {
    // Un archivo antiguo puede omitir tablas nuevas, pero nunca debe borrar datos actuales sin aviso.
    for (const t of TABLAS) {
      if (!Array.isArray(datos[t]) && (await destino[t].count()) > 0) throw new Error('El respaldo omite una tabla que contiene datos: ' + t)
    }
    for (const t of TABLAS) {
      await destino[t].clear()
      if (Array.isArray(datos[t])) await destino[t].bulkPut(datos[t]) // tablas que no existan en respaldos viejos quedan vacías
    }
  })
}

/** Ensayo aislado de importación; jamás toca la base activa. */
export async function probarRestauracionRespaldo(datos) {
  const informe = revisarRespaldo(datos, TABLAS)
  if (!informe.apto) throw new Error('El respaldo tiene referencias ausentes. Revisa los avisos antes de usarlo.')
  const nombre = `atelune-prueba-respaldo-${crypto.randomUUID()}`
  const temporal = crearBase(nombre)
  try {
    await temporal.open()
    await importarRespaldo(datos, { destino:temporal })
    for (const tabla of TABLAS) if (Array.isArray(datos[tabla]) && await temporal[tabla].count() !== datos[tabla].length)
      throw new Error(`La restauración de prueba no concilió la tabla ${tabla}.`)
    return { ...informe, restauracionProbada:true }
  } finally {
    temporal.close()
    await Dexie.delete(nombre)
  }
}

async function siguienteNumeroCotizacion() {
  const ultima = await db.cotizaciones.orderBy('numero').last()
  return Math.max(0, Number(ultima?.numero) || 0) + 1
}

export async function nuevaCotizacion() {
  return db.transaction('rw', db.cotizaciones, async () =>
    db.cotizaciones.add({ ...borradorCotizacion(), numero: await siguienteNumeroCotizacion() }))
}

export async function datosCotizacion() {
  const [productos, activos, config] = await Promise.all([db.productos.toArray(), db.activos.toArray(), getConfig()])
  return { productos, activos, config }
}

export async function guardarCotizacionRapida(plantillaId, cantidad, precioVisto) {
  return db.transaction('rw', [db.cotizaciones, db.plantillas, db.productos, db.activos, db.config], async () => {
    const plantilla = await db.plantillas.get(plantillaId)
    if (!plantilla) throw new Error('La plantilla ya no está disponible.')
    const { cotizacion, avisos } = calcularCotizacionRapida(plantilla, cantidad, await datosCotizacion())
    if (!cotizacion) throw new Error(avisos.join(' '))
    if (cotizacion.calculo.total !== precioVisto)
      throw new Error('El precio cambió. Revisa el nuevo total antes de guardar.')
    return db.cotizaciones.add({ ...cotizacion, numero: await siguienteNumeroCotizacion() })
  })
}

// Crea una nueva cotización sin alterar el original ni su pedido asociado.
export async function duplicarCotizacion(id) {
  return db.transaction('rw', db.cotizaciones, async () => {
    const origen = await db.cotizaciones.get(Number(id))
    if (!origen) throw new Error('Cotización original no encontrada.')
    const numero = await siguienteNumeroCotizacion()
    const fecha = hoy()
    return db.cotizaciones.add(prepararDuplicadoCotizacion(origen, numero, fecha))
  })
}

// Cierres informativos por método y día: nunca modifican documentos originales.
export async function guardarArqueoCaja(entrada) {
  return db.transaction('rw', db.cajaArqueos, db.pedidos, db.gastos, db.movimientos, async () => {
    const { fecha, metodo } = entrada
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fecha)) throw new Error('Fecha inválida.')
    const existente = await db.cajaArqueos.where('[fecha+metodo]').equals([fecha, metodo]).first()
    if (existente) throw new Error('Ya existe un arqueo para esta fecha y método.')
    if (!String(entrada.responsable || '').trim()) throw new Error('Indica quién realizó el cierre.')
    const previos = await db.cajaArqueos.where('metodo').equals(metodo).toArray()
    if (previos.some(c => c.fecha > fecha)) throw new Error('Existe un cierre posterior. Registra los días en orden cronológico.')
    const previo = previos.filter(c => c.fecha < fecha).sort((a,b) => b.fecha.localeCompare(a.fecha))[0]
    if (previo && Math.abs(Number(entrada.inicial) - Number(previo.contado)) > .005 && !String(entrada.nota || '').trim())
      throw new Error('Explica en la nota por qué la apertura difiere del último cierre.')
    const [pedidos, gastos, movimientos] = await Promise.all([
      db.pedidos.toArray(), db.gastos.toArray(), db.movimientos.toArray(),
    ])
    const resumen = resumenMovimientosCaja({ pedidos, gastos, movimientos }, { fecha, metodo, desde:previo?.fecha })
    const montos = calcularArqueo({ inicial: entrada.inicial, contado: entrada.contado, resumen })
    return db.cajaArqueos.add({
      fecha, metodo, moneda: resumen.moneda,
      inicial: Number(entrada.inicial), contado: montos.contado,
      esperado: montos.esperado, diferencia: montos.diferencia,
      entradas: resumen.entradas, salidas: resumen.salidas,
      registros: structuredClone(resumen.registros),
      nota: String(entrada.nota || '').trim().slice(0, 500),
      responsable: String(entrada.responsable).trim().slice(0, 100),
      aperturaOrigen: previo && Math.abs(Number(entrada.inicial) - Number(previo.contado)) <= .005
        ? { id:previo.id, fecha:previo.fecha } : null,
      cerradoEn: new Date().toISOString(),
    })
  })
}

// Venta de mostrador de una plantilla existente. El cobro se registra después
// mediante el flujo común de pedidos, con su tasa y medio de pago congelados.
export async function crearVentaRapidaServicio({ plantillaId, cantidad, precioVisto, cliente = '' }) {
  return db.transaction('rw', db.plantillas, db.productos, db.movimientos, db.activos, db.config, db.pedidos, db.auditoria, async () => {
    const plantilla = await db.plantillas.get(Number(plantillaId))
    if (!plantilla) throw new Error('El servicio ya no está disponible.')
    const datos = { productos: await db.productos.toArray(), activos: await db.activos.toArray(), config: await getConfig() }
    const calculado = calcularCotizacionRapida(plantilla, Number(cantidad), datos)
    if (!calculado.cotizacion) throw new Error(calculado.avisos.join(' '))
    const cot = calculado.cotizacion
    if (Math.abs(cot.calculo.total - Number(precioVisto)) > .005) throw new Error('El precio cambió. Revisa el nuevo total.')
    const consumo = consumoPedido(cot.items, datos.config)
    const ultimo = await db.pedidos.orderBy('numero').last()
    const registradoEn = new Date().toISOString()
    const fecha = fechaContable(registradoEn)
    const resultado = calcularCotizacion(cot, datos)
    if (resultado.ivaError) throw new Error(resultado.ivaError)
    const id = await db.pedidos.add({
      numero:(ultimo?.numero ?? 0) + 1, fecha, fechaEntrega:fecha, estado:'entregado',
      origen:'venta_rapida_servicio', cliente:String(cliente).trim(), contactoCliente:'', clienteId:null,
      items:structuredClone(cot.items), precios:resultado.renglones.map(r => ({ precio:r.precio, precioUnitario:r.precioUnitario,
        costo:r.costo, manoObra:r.manoObra, personaId:r.personaId })),
      reparto:structuredClone(reglaGeneral(datos.config)), costoIncompleto:[],
      costosUnitariosPresupuesto:Object.fromEntries(consumo.map(c => [c.productoId, datos.productos.find(p => p.id === c.productoId)?.costoPromedio ?? null])),
      total:resultado.total, subtotal:resultado.subtotal, envio:resultado.envio, comision:resultado.comision,
      iva:resultado.iva, costoTotal:resultado.costoTotal, ganancia:resultado.ganancia,
      tasa:null, tasaDetalle:null, metodoPagoIdx:0, abonos:[], inventarioDescontado:true,
      historial:[{ fecha:registradoEn, fechaContable:fecha, estado:'entregado' }], notas:'Venta rápida de servicio',
    })
    for (const c of consumo) await registrarMovimiento({ productoId:c.productoId, tipo:'salida', cantidad:c.cantidad,
      fecha, registradoEn, referencia:codigoPedido((ultimo?.numero ?? 0) + 1), nota:'Consumo de venta rápida', pedidoId:id,
      origen:'consumo_produccion' })
    await anotarAuditoria({ tipo:'venta_rapida_servicio', referencia:id, nuevo:{ total:resultado.total, plantillaId, cantidad } })
    return id
  })
}

/** Carrito de productos y servicios en un pedido; el cobro se registra por cada medio real. */
export async function crearVentaMostrador({ items, aplicarIva = false, cliente = '', fecha, tasa, tasaDetalle, totalEsperado, costoEsperado }) {
  validarFechaOperacion(fecha)
  if (!Number.isFinite(Number(tasa)) || Number(tasa) <= 0) throw new Error('Elige la tasa para mostrar el total en bolívares.')
  return db.transaction('rw', db.plantillas, db.productos, db.movimientos, db.activos, db.config, db.pedidos, db.auditoria, async () => {
    const config = await getConfig()
    const productos = await db.productos.toArray()
    const propuesta = calcularMostrador(items, { productos, plantillas:await db.plantillas.toArray(),
      activos:await db.activos.toArray(), config }, aplicarIva)
    if (Math.abs(propuesta.total - Number(totalEsperado)) > .005 || Math.abs(propuesta.costo - Number(costoEsperado)) > .005)
      throw new Error('El precio o el costo cambió. Revisa el carrito antes de confirmar.')
    const totalBs = equivalenteBs(propuesta.total,tasa)
    if (totalBs == null) throw new Error('La conversión en bolívares excede el importe permitido.')
    const numero = ((await db.pedidos.orderBy('numero').last())?.numero ?? 0) + 1
    const registradoEn = new Date().toISOString()
    const id = await db.pedidos.add({
      numero, fecha, fechaEntrega:fecha, estado:'entregado', origen:'mostrador_mixto',
      cliente:String(cliente).trim(), clienteId:null, contactoCliente:'',
      items:propuesta.lineas.map(l => l.tipo === 'servicio' ? l.item : {
        descripcion:l.descripcion, cantidad:l.cantidad, productoId:l.id, unidadVenta:items.find(x => x.tipo === 'producto' && Number(x.productoId) === l.id)?.unidadVenta || 'uso', materiales:[] }),
      precios:propuesta.lineas.map(l => ({ precio:l.base, precioUnitario:l.base/l.cantidad, costo:l.costo,
        iva:l.iva, tipo:l.tipo })),
      reparto:structuredClone(reglaGeneral(config)), costoIncompleto:[],
      costosUnitariosPresupuesto:{}, subtotal:propuesta.subtotal, total:propuesta.total, iva:propuesta.iva,
      ivaDesglose:structuredClone(propuesta.ivaDesglose), costoTotal:propuesta.costo, ganancia:propuesta.ganancia,
      tasa:Number(tasa), tasaDetalle:detalleTasaOperacion(tasa,fecha,tasaDetalle),
      totalBs, abonos:[], inventarioDescontado:true,
      historial:[{fecha:registradoEn,fechaContable:fecha,estado:'entregado'}], notas:'Venta de mostrador',
    })
    for (const l of propuesta.lineas) {
      if (l.tipo === 'producto') await registrarMovimiento({productoId:l.id,tipo:'salida',cantidad:l.unidadesUso,
        fecha,registradoEn,referencia:codigoPedido(numero),nota:'Venta de mostrador',pedidoId:id,origen:'venta_reventa'})
      else for (const c of consumoPedido([l.item],config)) await registrarMovimiento({productoId:c.productoId,
        tipo:'salida',cantidad:c.cantidad,fecha,registradoEn,referencia:codigoPedido(numero),
        nota:'Consumo de servicio en mostrador',pedidoId:id,origen:'consumo_produccion'})
    }
    await anotarAuditoria({tipo:'venta_mostrador',referencia:id,nuevo:{total:propuesta.total,items:propuesta.lineas.length}})
    return id
  })
}

// ---------- Pedidos ----------
export function prepararAbono(pedido, datos) {
  const { fecha, metodo, tasa, tipoTasa, tasaDetalle, nota, banco, idOperacion, saldoEsperado, modo } = datos
  validarFechaOperacion(fecha)
  if (!metodo?.trim()) throw new Error('Selecciona el método de pago.')
  if (!pedido || pedido.estado === 'cancelado') throw new Error('El pedido no está disponible para recibir pagos.')
  const resumen = resumenSaldoPedido(pedido)
  if (!resumen && modo) throw new Error('El pedido tiene importes inválidos. Revisa sus abonos antes de cobrar.')
  const pendiente = resumen?.pendiente ?? redondear(saldoPedido(pedido))
  if (modo && pendiente !== saldoEsperado)
    throw new Error('El saldo cambió mientras registrabas el pago. Revisa el saldo actualizado antes de confirmar.')
  const montos = modo ? calcularCobro(datos, pendiente) : {
    monto: Number(datos.monto), montoBs: congelarConversion(datos.monto, tasa, metodo),
  }
  if (!Number.isFinite(montos.monto) || !(montos.monto > 0)) throw new Error('Indica un monto válido.')
  const vuelto = calcularVuelto(datos, montos.importePago ?? montos.monto)
  return {
    ...montos, fecha, metodo, tasa, tipoTasa, tasaDetalle: detalleTasaOperacion(tasa, fecha, tasaDetalle), nota,
    ...(vuelto || {}),
    ...(idOperacion ? { idOperacion } : {}),
    ...(banco?.trim() ? { banco: banco.trim() } : {}),
    saldoAntes: pendiente, saldoDespues: redondear(pendiente - montos.monto),
    registradoEn: new Date().toISOString(),
  }
}

export async function registrarAbono(pedidoId, datos) {
  return db.transaction('rw', db.pedidos, db.auditoria, async () => {
    const pedido = await db.pedidos.get(pedidoId)
    const abonos = pedido?.abonos || []
    if (datos.idOperacion && abonos.some(a => a.idOperacion === datos.idOperacion)) return
    const abono = prepararAbono(pedido, datos)
    await db.pedidos.update(pedidoId, { abonos: [...abonos, abono] })
    await anotarAuditoria({tipo:'cobro',referencia:pedidoId,nuevo:{monto:abono.monto,metodo:abono.metodo,fecha:abono.fecha}})
  })
}

export async function anularAbonoLocal(pedidoId, indice, anterior, motivo) {
  return db.transaction('rw', db.pedidos, db.auditoria, async () => {
    const pedido = await db.pedidos.get(pedidoId)
    const abonos = [...(pedido?.abonos || [])]
    if (!abonos[indice] || abonos[indice].anulado ||
        JSON.stringify(abonos[indice]) !== JSON.stringify(anterior)) throw new Error('El abono cambió.')
    abonos[indice] = { ...abonos[indice], anulado: true, motivoAnulacion: motivo.trim().slice(0,300),
      fechaAnulacion: new Date().toISOString() }
    await db.pedidos.update(pedidoId, { abonos })
    await anotarAuditoria({tipo:'anulacion_cobro',referencia:pedidoId,anterior:{monto:anterior.monto,metodo:anterior.metodo},motivo})
  })
}

export const ESTADOS_PEDIDO = {
  aprobado: 'Aprobado',
  en_diseno: 'En diseño',
  en_produccion: 'En producción',
  listo: 'Listo para entregar',
  entregado: 'Entregado',
  cancelado: 'Cancelado',
}
// A partir de estos estados los materiales ya se usaron.
/** Regla general de reparto (los % quedan pendientes hasta que la usuaria los defina). */
export function reglaGeneral(config) {
  if (config.reparto?.destinos?.length) return config.reparto
  return { destinos: [{ tipo: 'reinversion', pct: null }, ...personas(config).map((p) => ({ tipo: 'persona', personaId: p.id, pct: null }))] }
}

export const ESTADOS_CON_CONSUMO = ['en_produccion', 'listo', 'entregado']

export const codigoPedido = (num) => 'PED-' + String(num).padStart(4, '0')

/** Crea un pedido a partir de una cotización y la marca como aprobada. */
export async function crearPedidoDesdeCotizacion(cotId) {
  return db.transaction('rw', db.cotizaciones, db.pedidos, db.productos, db.activos, db.config, async () => {
    const cot = await db.cotizaciones.get(cotId)
    if (!cot) throw new Error('Cotización no encontrada')
    if (cot.items?.some(tarifaInvalida)) throw new Error('Corrige la tarifa por unidad antes de crear el pedido.')
    const existente = await db.pedidos.where('cotizacionId').equals(cotId).first()
    if (existente) return existente.id
    const config = await getConfig()
    const datosCalc = { productos: await db.productos.toArray(), activos: await db.activos.toArray(), config }
    const faltan = faltantesParaPedido(cot.items, datosCalc.productos, await db.pedidos.toArray(), config)
    if (faltan.length) throw new Error(`Falta stock libre para aprobar: ${faltan.map(f => `${f.nombre} (${f.requerido} requeridas, ${f.libre} libres)`).join('; ')}.`)
    const calc = calcularCotizacion(cot, datosCalc)
    if (calc.ivaError) throw new Error(calc.ivaError)
    const ultimo = await db.pedidos.orderBy('numero').last()
    const registradoEn = new Date().toISOString()
    const hoyIso = fechaContable(registradoEn)
    const id = await db.pedidos.add({
      numero: (ultimo?.numero ?? 0) + 1,
      fecha: hoyIso,
      fechaEntrega: '',
      estado: 'aprobado',
      cotizacionId: cot.id,
      clienteId: cot.clienteId ?? null,
      cliente: cot.cliente,
      contactoCliente: cot.contactoCliente,
      items: structuredClone(cot.items),
      precios: calc.renglones.map((r) => ({ precio: r.precio, precioUnitario: r.precioUnitario, costo: r.costo, manoObra: r.manoObra, personaId: r.personaId })),
      // Regla de reparto congelada al crear el pedido: cambiar la regla general no altera pedidos anteriores.
      reparto: structuredClone(reglaGeneral(config)),
      costoIncompleto: faltantesDeCosto(cot, datosCalc),
      costosUnitariosPresupuesto: Object.fromEntries(consumoPedido(cot.items, config).map(({ productoId }) =>
        [productoId, datosCalc.productos.find(p => p.id === productoId)?.costoPromedio ?? null])),
      total: calc.total,
      subtotal: calc.subtotal,
      envio: calc.envio,
      comision: calc.comision,
      iva: calc.iva, ivaDesglose:structuredClone(calc.ivaDesglose),
      costoTotal: calc.costoTotal,
      ganancia: calc.ganancia,
      tasa: cot.tasa,
      tasaDetalle: cot.tasaDetalle ? structuredClone(cot.tasaDetalle) : null,
      metodoPagoIdx: cot.metodoPagoIdx,
      abonos: [],
      inventarioDescontado: false,
      historial: [{ fecha: registradoEn, fechaContable: hoyIso, estado: 'aprobado' }],
      notas: cot.notas || '',
    })
    await db.cotizaciones.update(cot.id, { estado: 'aprobada' })
    return id
  })
}

/** Cambia el estado de un pedido y mueve el inventario cuando corresponde. */
export async function cambiarEstadoPedido(id, estado, { devolverInventario = false } = {}) {
  return db.transaction('rw', db.pedidos, db.productos, db.movimientos, db.config, db.auditoria, async () => {
    const p = await db.pedidos.get(id)
    if (!p) throw new Error('Pedido no encontrado')
    if (!Object.hasOwn(ESTADOS_PEDIDO, estado)) throw new Error('Estado de pedido inválido')
    if (p.estado === 'cancelado' && estado !== 'cancelado') throw new Error('Un pedido cancelado no puede reactivarse automáticamente.')
    const config = await getConfig()
    const ref = codigoPedido(p.numero)
    const registradoEn = new Date().toISOString()
    const dia = fechaContable(registradoEn)
    let descontado = !!p.inventarioDescontado
    if (ESTADOS_CON_CONSUMO.includes(estado) && !descontado) {
      for (const c of consumoPedido(p.items, config)) {
        if (await db.productos.get(c.productoId))
          await registrarMovimiento({ productoId: c.productoId, tipo: 'salida', cantidad: c.cantidad, fecha: dia, registradoEn, referencia: ref, nota: 'Consumo de producción', pedidoId: id, origen: 'consumo_produccion' })
      }
      descontado = true
    }
    if (estado === 'cancelado' && descontado && devolverInventario) {
      // Solo devuelve el material recuperado físicamente y confirmado por la usuaria.
      const salidas = await db.movimientos.where('pedidoId').equals(id).filter((m) => m.tipo === 'salida' && !m.devuelto && (m.origen === 'consumo_produccion' || m.origen === 'venta_reventa' || (!m.origen && m.nota === 'Consumo de producción' && m.referencia === ref))).toArray()
      for (const m of salidas) {
        const restante = Math.max(0, m.cantidad - (m.cantidadDevuelta || 0))
        if (restante && await db.productos.get(m.productoId))
          await registrarMovimiento({ productoId: m.productoId, tipo: 'entrada', cantidad: restante, costoUnitario: m.costoUnitario, fecha: dia, registradoEn, referencia: ref, nota: 'Devolución por cancelación', pedidoId: id, origen: 'reversion_consumo' })
        await db.movimientos.update(m.id, { devuelto: true })
      }
      descontado = false
    }
    await db.pedidos.update(id, {
      estado,
      inventarioDescontado: descontado,
      historial: [...(p.historial || []), { fecha: registradoEn, fechaContable: dia, estado, ...(estado === 'cancelado' ? { devolucionInventario: devolverInventario && !descontado ? 'devueltos' : descontado ? 'no_devueltos' : 'sin_consumo' } : {}) }],
    })
  })
}

// ---------- Contabilidad ----------
export async function datosContables() {
  const [pedidos, movimientos, gastos, activos, manuales, productos, config] = await Promise.all([
    db.pedidos.toArray(), db.movimientos.toArray(), db.gastos.toArray(), db.activos.toArray(),
    db.asientosManuales.toArray(), db.productos.toArray(), getConfig(),
  ])
  return { pedidos, movimientos, gastos, activos, manuales, productos, config }
}

export async function guardarCorteGestion(corte) {
  return db.transaction('rw', db.config, async () => {
    const c = await getConfig()
    if (c.cortesGestion?.[corte.mes]) throw new Error('Este mes ya tiene un corte guardado.')
    await db.config.update('general', { cortesGestion:{ ...c.cortesGestion, [corte.mes]:{
      ...corte, registradoEn:new Date().toISOString() } } })
  })
}

// ---------- Agregar datos sin borrar ----------
// Agrega productos y activos de un archivo de carga. No toca lo existente:
// si ya hay uno con el mismo nombre, se omite. No crea movimientos de inventario
// (las existencias se registran después con compras reales).
export async function agregarDatos(datos) {
  if (datos?.app !== 'atelune-erp' || datos?.tipo !== 'carga') throw new Error('El archivo no es una carga de datos de Atelune.')
  const r = { productos: 0, activos: 0, omitidos: [] }
  await db.transaction('rw', db.productos, db.activos, async () => {
    const nombresP = new Set((await db.productos.toArray()).map((p) => p.nombre.trim().toLowerCase()))
    const nombresA = new Set((await db.activos.toArray()).map((a) => a.nombre.trim().toLowerCase()))
    for (const p of datos.productos || []) {
      const k = p.nombre.trim().toLowerCase()
      if (nombresP.has(k)) { r.omitidos.push(p.nombre); continue }
      const { id, ...resto } = p
      await db.productos.add({ ...resto, stock: 0, costoPromedio: 0 })
      nombresP.add(k); r.productos++
    }
    for (const a of datos.activos || []) {
      const k = a.nombre.trim().toLowerCase()
      if (nombresA.has(k)) { r.omitidos.push(a.nombre); continue }
      const { id, ...resto } = a
      await db.activos.add(resto)
      nombresA.add(k); r.activos++
    }
  })
  return r
}

// ---------- Compra de varios materiales ----------
/** Cada importe de material llega en la moneda de la factura, antes del delivery. */
export async function registrarCompra({ lineas, fecha, proveedorId, pagadoCon, referencia, nota, tasa, tasaDetalle,
  monedaFactura = 'USD', monedaPago, delivery, reparto, margenesDetal = {}, vencimiento = null,
  documentoExterno = null }) {
  validarFechaOperacion(fecha)
  if (vencimiento) validarFechaOperacion(vencimiento)
  if (documentoExterno?.tipo === 'factura') {
    if (!String(referencia || '').trim() || !String(documentoExterno.fecha || '').trim())
      throw new Error('Indica número y fecha de la factura externa.')
    if (!proveedorId) throw new Error('Selecciona el proveedor de la factura externa.')
    validarFechaOperacion(documentoExterno.fecha)
  }
  for (const campo of ['base','iva']) if (documentoExterno?.[campo] !== '' && documentoExterno?.[campo] != null &&
    (!Number.isFinite(Number(documentoExterno[campo])) || Number(documentoExterno[campo]) < 0))
    throw new Error('La base y el IVA del documento deben ser importes no negativos.')
  if (pagadoCon === 'credito' && !proveedorId) throw new Error('Una compra a crédito necesita proveedor.')
  const calculo = calcularCompra({ importes: lineas.map(l => l.importeFactura ?? l.costoTotal),
    delivery, reparto, monedaFactura, pagadoCon, monedaPago, tasa })
  const detalle = detalleTasaOperacion(tasa, fecha, tasaDetalle)
  const facturaId = crypto.randomUUID()
  return db.transaction('rw', db.productos, db.movimientos, db.proveedores, db.config, db.pedidos, db.auditoria, async () => {
    const proveedorDocumento = proveedorId ? await db.proveedores.get(Number(proveedorId)) : null
    if (documentoExterno?.tipo === 'factura' && !proveedorDocumento) throw new Error('El proveedor ya no existe.')
    for (const [i, l] of lineas.entries()) {
      if (!Number.isFinite(Number(l.cantidadUso)) || !(Number(l.cantidadUso) > 0)) throw new Error('Revisa la cantidad de cada presentación.')
      if (l.venceEn) validarFechaOperacion(l.venceEn)
      if (String(l.loteCodigo || '').length > 80) throw new Error('El código de lote no puede superar 80 caracteres.')
      const compra = { ...calculo.lineas[i], facturaId, vencimiento:vencimiento || null,
        documentoExterno: documentoExterno?.tipo ? { tipo:documentoExterno.tipo,
          fecha:documentoExterno.fecha || fecha, numero:String(referencia || '').trim(),
          numeroControl:String(documentoExterno.numeroControl || '').trim(),
          base:documentoExterno.base === '' || documentoExterno.base == null ? null : Number(documentoExterno.base),
          iva:documentoExterno.iva === '' || documentoExterno.iva == null ? null : Number(documentoExterno.iva),
          moneda:monedaFactura, proveedor:proveedorDocumento?.nombre || '', rifProveedor:proveedorDocumento?.rif || '' } : null }
      await registrarMovimiento({
        productoId: l.productoId, tipo: 'entrada', cantidad: l.cantidadUso,
        costoUnitario: compra.costoTotalUsd / l.cantidadUso,
        fecha, proveedorId, pagadoCon, referencia, nota, tasa, tasaDetalle: detalle,
        compra, loteCodigo:String(l.loteCodigo || '').trim(), venceEn:l.venceEn || null,
        presentacion:String(l.presentacion || '').trim(),
      })
      const producto = await db.productos.get(l.productoId)
      if (producto?.tipo === 'reventa' && Object.hasOwn(margenesDetal, l.productoId)) {
        const propuesta = sugerirPrecioDetal(producto.costoPromedio, 1, margenesDetal[l.productoId])
        if (propuesta) {
          await db.productos.update(l.productoId, {
            precioVenta: propuesta.precioUnitario,
            margenDetalPct: Number(margenesDetal[l.productoId]),
          })
          if (producto.precioVenta !== propuesta.precioUnitario)
            await anotarAuditoria({tipo:'precio_por_compra',referencia:l.productoId,
              anterior:producto.precioVenta,nuevo:propuesta.precioUnitario})
        }
      }
    }
  })
}

/** Vincula un pago con una factura de compra, sin exceder su saldo. */
export async function guardarPagoFactura(datos) {
  return db.transaction('rw', db.movimientos, db.gastos, db.auditoria, async () => {
    const movimientos = await db.movimientos.toArray()
    const gastos = await db.gastos.toArray()
    const factura = facturasPorPagar(movimientos, gastos.filter(g => g.id !== datos.id))
      .find(f => f.id === datos.facturaId)
    if (!factura || Number(factura.proveedorId) !== Number(datos.proveedorId))
      throw new Error('La factura no corresponde a este proveedor.')
    if (!(Number(datos.monto) > 0) || Number(datos.monto) > factura.saldo + 0.005)
      throw new Error(`El pago excede el saldo de la factura ($${factura.saldo.toFixed(2)}).`)
    await db.gastos.put(datos)
    await anotarAuditoria({tipo:'pago_factura',referencia:datos.facturaId,nuevo:{monto:datos.monto,metodo:datos.pagadoCon}})
  })
}

/** Venta de mostrador: reutiliza pedidos, cartera, contabilidad y kardex. */
export async function registrarVentaReventa({ items, productoId, cantidad, unidadVenta = 'uso', fecha, cliente = '', tasa, tasaDetalle, totalEsperado, costoEsperado, apartadoId = null, aplicarIva = false }) {
  validarFechaOperacion(fecha)
  if (!Number.isFinite(Number(tasa)) || !(Number(tasa) > 0))
    throw new Error('Selecciona una tasa válida para mostrar el precio en bolívares.')
  return db.transaction('rw', db.pedidos, db.productos, db.movimientos, db.config, db.auditoria, async () => {
    const config = await getConfig()
    const articulos = items?.length ? items : [{ productoId, cantidad, unidadVenta }]
    const productos = await db.productos.toArray()
    const carrito = calcularCarritoReventa(articulos, productos, config.margenReventaPct ?? 40, aplicarIva)
    const apartados = config.apartadosReventa || []
    const apartado = apartadoId ? apartados.find(a => a.id === apartadoId && a.estado === 'activo') : null
    if (apartadoId && (!apartado || apartado.cliente !== cliente.trim() ||
        JSON.stringify(apartado.items) !== JSON.stringify(articulos)))
      throw new Error('El apartado cambió. Revísalo antes de vender.')
    for (const l of carrito.lineas) {
      const reservado = apartados.filter(a => a.estado === 'activo' && a.id !== apartadoId)
        .flatMap(a => a.items).filter(it => Number(it.productoId) === l.productoId)
        .reduce((s, it) => s + Number(it.cantidad) * (it.unidadVenta === 'compra' ? Number(productos.find(p => p.id === l.productoId)?.factor) : 1), 0)
      if (l.unidadesUso + reservado > stockVentaNormal(productos.find(p => p.id === l.productoId)))
        throw new Error(`Existencias aptas para venta insuficientes o apartadas: «${l.nombre}».`)
    }
    if ((totalEsperado != null && carrito.total !== Number(totalEsperado)) ||
        (costoEsperado != null && carrito.costo !== Number(costoEsperado)))
      throw new Error('El precio o el costo cambió. Revisa la venta antes de confirmarla.')
    const ultimo = await db.pedidos.orderBy('numero').last()
    const numero = (ultimo?.numero ?? 0) + 1
    const registradoEn = new Date().toISOString()
    const total = carrito.total
    const costo = carrito.costo
    const totalBs = equivalenteBs(total, tasa)
    if (totalBs == null) throw new Error('La conversión a bolívares excede el importe permitido.')
    const id = await db.pedidos.add({ numero, fecha, fechaEntrega: fecha, estado: 'entregado',
      cotizacionId: null, cliente: cliente.trim(), clienteId: null, origen: 'reventa_directa',
      items: carrito.lineas.map(l => ({ descripcion: l.nombre + ' (' + l.unidad + ')', cantidad: l.cantidad,
        lineaId: productos.find(p => p.id === l.productoId)?.lineaId || 1, productoId: l.productoId,
        promocion: l.promocion, materiales: [] })),
      precios: carrito.lineas.map(l => ({ precio: redondear(l.venta + l.iva), ventaSinIva:l.venta, iva:l.iva,
        ivaTipo:l.ivaTipo, ivaPct:l.ivaPct, precioUnitario: l.precioListaUnitario,
        costo: l.costo, promocion: l.promocion })),
      total, subtotal: carrito.subtotal, envio: 0, comision: 0, iva: carrito.iva,
      ivaDesglose:structuredClone(carrito.ivaDesglose), costoTotal: costo,
      totalBs, precioUnitarioBs: carrito.lineas.length === 1 ? equivalenteBs(carrito.lineas[0].precioListaUnitario, tasa) : null,
      tasa: Number(tasa), tasaDetalle: detalleTasaOperacion(tasa, fecha, tasaDetalle),
      ganancia: redondear(total - costo), abonos: [], inventarioDescontado: true,
      historial: [{ fecha: registradoEn, fechaContable: fecha, estado: 'entregado' }] })
    for (const l of carrito.lineas) {
      await registrarMovimiento({ productoId: l.productoId, tipo: 'salida', cantidad: l.unidadesUso,
        fecha, registradoEn, referencia: codigoPedido(numero), nota: 'Venta directa de reventa', pedidoId: id,
        origen: 'venta_reventa', apartadoId })
    }
    if (apartado) await db.config.update('general', { apartadosReventa: apartados.map(a => a.id === apartadoId
      ? { ...a, estado: 'vendido', pedidoId: id, cerradoEn: registradoEn } : a) })
    return { id, numero }
  })
}

export async function guardarPromocionReventa({ id, productoId, unidadVenta, cantidad, precio }) {
  const n = Number(cantidad), c = Number(precio)
  if (!Number.isSafeInteger(n) || n < 2 || !Number.isSafeInteger(Math.round(c * 100)) || c <= 0 || Math.abs(c * 100 - Math.round(c * 100)) > 1e-7)
    throw new Error('Indica al menos dos unidades y un precio positivo en centavos.')
  return db.transaction('rw', db.config, db.productos, async () => {
    const p = await db.productos.get(Number(productoId))
    if (!p || !['uso', 'compra'].includes(unidadVenta)) throw new Error('Selecciona un artículo y su unidad.')
    const config = await getConfig(), anteriores = config.promocionesReventa || []
    const nueva = { id: id || crypto.randomUUID(), productoId: p.id, unidadVenta, cantidad: n, precio: c }
    await db.config.update('general', { promocionesReventa: [...anteriores.filter(x => x.id !== nueva.id), nueva] })
    return nueva
  })
}

export async function borrarPromocionReventa(id) {
  return db.transaction('rw', db.config, async () => {
    const config = await getConfig()
    await db.config.update('general', { promocionesReventa: (config.promocionesReventa || []).filter(x => x.id !== id) })
  })
}

export async function crearApartadoReventa({ cliente, items, fecha }) {
  validarFechaOperacion(fecha)
  if (!String(cliente || '').trim()) throw new Error('Indica a quién apartas los artículos.')
  return db.transaction('rw', db.config, db.productos, async () => {
    const config = await getConfig(), productos = await db.productos.toArray()
    const carrito = calcularCarritoReventa(items, productos, config.margenReventaPct ?? 40)
    const anteriores = config.apartadosReventa || []
    for (const l of carrito.lineas) {
      const reservadas = anteriores.filter(a => a.estado === 'activo').flatMap(a => a.items)
        .filter(it => Number(it.productoId) === l.productoId)
        .reduce((s, it) => s + Number(it.cantidad) * (it.unidadVenta === 'compra' ? Number(productos.find(p => p.id === l.productoId)?.factor) : 1), 0)
      if (reservadas + l.unidadesUso > Number(productos.find(p => p.id === l.productoId)?.stock))
        throw new Error(`No hay unidades libres para apartar «${l.nombre}».`)
    }
    const apartado = { id: crypto.randomUUID(), cliente: cliente.trim(), items: structuredClone(items), fecha,
      estado: 'activo', creadoEn: new Date().toISOString() }
    await db.config.update('general', { apartadosReventa: [...anteriores, apartado] })
    return apartado
  })
}

export async function liberarApartadoReventa(id) {
  return db.transaction('rw', db.config, async () => {
    const config = await getConfig(), apartados = config.apartadosReventa || []
    if (!apartados.some(a => a.id === id && a.estado === 'activo')) throw new Error('El apartado ya no está activo.')
    await db.config.update('general', { apartadosReventa: apartados.map(a => a.id === id
      ? { ...a, estado: 'liberado', cerradoEn: new Date().toISOString() } : a) })
  })
}

/** Devuelve una cantidad de una línea; el reembolso de pagos cobrados se registra en la misma operación. */
export async function registrarDevolucionReventa({ pedidoId, indice, cantidad, recuperable, fecha, metodo, importeReembolsoBs }) {
  validarFechaOperacion(fecha)
  return db.transaction('rw', db.pedidos, db.productos, db.movimientos, db.cobrosPendientes, db.config, db.auditoria, async () => {
    const p = await db.pedidos.get(Number(pedidoId))
    if (!p || p.origen !== 'reventa_directa' || p.estado !== 'entregado') throw new Error('Selecciona una venta al detal entregada.')
    if (await db.cobrosPendientes.get(p.id)) throw new Error('Hay un cobro en revisión. Resuélvelo antes de devolver.')
    const it = p.items?.[indice], precio = p.precios?.[indice], q = Number(cantidad)
    if (!it || !precio || !Number.isSafeInteger(q) || q <= 0 || q > Number(it.cantidad))
      throw new Error('La cantidad a devolver debe ser entera y no superar lo vendido.')
    const previo = Number(it.cantidad), ultima = q === previo
    const importe = ultima ? Number(precio.precio) : redondear(Number(precio.precio) * q / previo)
    const costo = ultima ? Number(precio.costo) : redondear(Number(precio.costo) * q / previo)
    const nuevoTotal = redondear(Number(p.total) - importe)
    const cobrado = redondear((p.abonos || []).filter(a => !a.anulado).reduce((s, a) => s + Number(a.monto), 0))
    const reintegrar = Math.max(0, redondear(cobrado - nuevoTotal))
    if (reintegrar > 0 && !String(metodo || '').trim()) throw new Error('Indica el método usado para devolver el dinero cobrado.')
    if (reintegrar > 0 && !(await getConfig()).metodosPago?.some(m => m.nombre === metodo.trim()))
      throw new Error('Selecciona un método de reembolso configurado.')
    const monedaReembolso = monedaMetodoPago(metodo)
    if (reintegrar && !monedaReembolso) throw new Error('Identifica la moneda del método de reembolso (Bs o USD).')
    const reembolsoBs = reintegrar && monedaReembolso === 'Bs' ? Number(importeReembolsoBs) : 0
    if (reintegrar && monedaReembolso === 'Bs' && (!Number.isFinite(reembolsoBs) || reembolsoBs <= 0 ||
        Math.abs(reembolsoBs * 100 - Math.round(reembolsoBs * 100)) > 1e-7))
      throw new Error('Indica los bolívares realmente entregados en el reembolso.')
    const tasaReembolso = reintegrar && monedaReembolso === 'Bs' ? reembolsoBs / reintegrar : null
    const producto = await db.productos.get(it.productoId)
    if (!producto) throw new Error('El artículo ya no existe en Inventario.')
    const factor = it.descripcion?.endsWith(`(${producto.unidadCompra})`) ? Number(producto.factor) || 1 : 1
    const registradoEn = new Date().toISOString()
    const salida = (await db.movimientos.where('pedidoId').equals(p.id).toArray())
      .find(m => m.origen === 'venta_reventa' && m.productoId === producto.id)
    if (salida && (salida.cantidadDevuelta || 0) + q * factor > salida.cantidad)
      throw new Error('La cantidad devuelta supera la salida original.')
    if (recuperable) {
      await registrarMovimiento({ productoId: producto.id, tipo: 'entrada', cantidad: q * factor,
      costoUnitario: costo / (q * factor), fecha, registradoEn, referencia: codigoPedido(p.numero),
      nota: 'Devolución de venta al detal; artículo recuperable', pedidoId: p.id, origen: 'devolucion_reventa' })
    }
    if (salida) await db.movimientos.update(salida.id, { cantidadDevuelta: (salida.cantidadDevuelta || 0) + q * factor })
    const items = structuredClone(p.items), precios = structuredClone(p.precios)
    items[indice].cantidad -= q
    precios[indice].precio = redondear(Number(precio.precio) - importe)
    if (Array.isArray(p.ivaDesglose)) {
      const ivaDevuelta = ultima ? Number(precio.iva || 0) : redondear(Number(precio.iva || 0) * q / previo)
      precios[indice].iva = redondear(Number(precio.iva || 0) - ivaDevuelta)
      precios[indice].ventaSinIva = redondear(Number(precio.ventaSinIva || precio.precio) - (importe - ivaDevuelta))
    }
    if (recuperable) precios[indice].costo = redondear(Number(precio.costo) - costo)
    const subtotalNuevo = Array.isArray(p.ivaDesglose)
      ? redondear(precios.reduce((s,l) => s + Number(l.ventaSinIva || 0),0)) : nuevoTotal
    const ivaNuevo = Array.isArray(p.ivaDesglose)
      ? redondear(precios.reduce((s,l) => s + Number(l.iva || 0),0)) : 0
    const gruposIva = Array.isArray(p.ivaDesglose) ? [...precios.reduce((grupos,l) => {
      const clave = `${l.ivaTipo}:${l.ivaPct}`
      const anterior = grupos.get(clave) || { tipo:l.ivaTipo, tasa:l.ivaPct, base:0, iva:0 }
      grupos.set(clave, { ...anterior, base:redondear(anterior.base + Number(l.ventaSinIva || 0)),
        iva:redondear(anterior.iva + Number(l.iva || 0)) })
      return grupos
    },new Map()).values()] : undefined
    const abonos = [...(p.abonos || [])]
    if (reintegrar > 0) abonos.push({ monto: -reintegrar, montoBs: monedaReembolso === 'Bs' ? -reembolsoBs : null,
      metodo: metodo.trim(), tasa: tasaReembolso, tasaDetalle: tasaReembolso ? { tipo:'reembolso_real', fecha } : null, fecha,
      reembolsoReventa: true, registradoEn })
    const devolucionesReventa = [...(p.devolucionesReventa || []), { indice, cantidad: q,
      productoId: producto.id, importe, costo, recuperable: !!recuperable, reintegrar,
      metodo: reintegrar ? metodo.trim() : null, reembolsoBs: monedaReembolso === 'Bs' ? reembolsoBs : null,
      tasaReembolso, fecha, registradoEn }]
    await db.pedidos.update(p.id, { items, precios, total: nuevoTotal, subtotal: subtotalNuevo,
      iva:ivaNuevo, ...(gruposIva ? {ivaDesglose:gruposIva} : {}),
      totalBs: equivalenteBs(nuevoTotal, p.tasa), costoTotal: recuperable ? redondear(p.costoTotal - costo) : p.costoTotal,
      ganancia: redondear(subtotalNuevo - (recuperable ? p.costoTotal - costo : p.costoTotal)),
      abonos, devolucionesReventa, ...(!p.devolucionesReventa?.length ? {
        ventaOriginalReventa: { total:p.total, items:structuredClone(p.items), precios:structuredClone(p.precios) },
      } : {}), historial: [...(p.historial || []), { fecha:registradoEn, fechaContable:fecha, estado:'devolucion_reventa' }] })
    return { importe, reintegrar }
  })
}
