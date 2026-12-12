import { useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, guardarSaldoInicialDinero, registrarConversionDinero, registrarConciliacionDinero, resolverConciliacionDinero, guardarCotizacionReposicion } from '../db.js'
import { Campo, Selector, useConfig } from '../components/ui.jsx'
import { libroTesoreria, calcularConversion, resumenReposicion, cajaComprometida } from '../lib/tesoreria.js'
import { facturasPorPagar } from '../lib/proveedores-facturas.js'
import { monedaMetodoPago } from '../lib/pagos.js'
import { hoy, usd, bs, num } from '../lib/format.js'
import { alertasMargenReposicion, agendaDinero } from '../lib/gestion-comercial.js'

const mostrar = (valor, moneda) => moneda === 'Bs' ? bs(valor) : usd(valor)

export default function Tesoreria() {
  const config = useConfig()
  const pedidos = useLiveQuery(() => db.pedidos.toArray(), [], [])
  const gastos = useLiveQuery(() => db.gastos.toArray(), [], [])
  const movimientos = useLiveQuery(() => db.movimientos.toArray(), [], [])
  const productos = useLiveQuery(() => db.productos.orderBy('nombre').toArray(), [], [])
  const metodos = (config.metodosPago || []).map(x => x.nombre).filter(monedaMetodoPago)
  const opciones = metodos.map(m => ({ value:m, label:`${m} (${monedaMetodoPago(m)})` }))
  const [apertura, setApertura] = useState({ metodo:'', monto:null, fecha:hoy() })
  const [conversion, setConversion] = useState({ desde:'', hacia:'', entregado:null, recibido:null, comision:0, fecha:hoy(), referencia:'' })
  const [conciliacion, setConciliacion] = useState({ metodo:'', saldoReal:null, fecha:hoy(), nota:'' })
  const [cotizacion, setCotizacion] = useState({ productoId:'', costoUnitario:null, fecha:hoy(), proveedor:'' })
  const [mensaje, setMensaje] = useState('')
  const [tasaEscenario, setTasaEscenario] = useState('')
  const [reserva, setReserva] = useState('0')
  const [resolviendo, setResolviendo] = useState(null)
  const [ocupado, setOcupado] = useState(false)
  const datos = { pedidos, gastos, movimientos, conversiones:config.conversionesDinero || [] }
  const listos = !!(pedidos && gastos && movimientos && productos)
  const reposicion = resumenReposicion(productos, movimientos, config.cotizacionesReposicion)
  const reponerMinimos = reposicion.reduce((s,r) => s + (r.producto.stockMinimo == null ? 0 : (r.costoReposicion || 0) *
    Math.max(0, Number(r.producto.stockMinimo) + 1 - Number(r.producto.stock || 0))), 0)
  const sinPrecio = reposicion.filter(r => r.producto.stockMinimo != null &&
    Number(r.producto.stock) <= Number(r.producto.stockMinimo) && r.costoReposicion == null)
  const alertasPrecio = alertasMargenReposicion(productos, movimientos, config.cotizacionesReposicion, config.margenReventaPct)
  const agenda = agendaDinero(pedidos, movimientos, gastos)
  const deudaCompra = facturasPorPagar(movimientos, gastos).reduce((s,f) => s + Math.max(0,f.saldo), 0)
  const deudaGeneral = movimientos.filter(m => m.tipo === 'entrada' && m.pagadoCon === 'credito')
    .reduce((s,m) => s + Number(m.cantidad) * Number(m.costoUnitario), 0) -
    gastos.filter(g => ['pago_proveedor','nota_credito_proveedor'].includes(g.tipo)).reduce((s,g) => s + Number(g.monto), 0)
  const deudaGasto = gastos.filter(g => g.tipo === 'gasto' && g.pagadoCon === 'credito').reduce((s,g) => s + Number(g.monto), 0)
  const deudaTotal = Math.max(0, deudaGeneral + deudaGasto)
  const saldos = listos ? metodos.filter(m => config.saldosInicialesDinero?.[m]).map(m => {
    const a = config.saldosInicialesDinero[m]
    return { moneda:monedaMetodoPago(m), saldo:Number(a.monto) + libroTesoreria(datos,m,a.fecha).neto }
  }) : []
  let caja = null
  try { if (tasaEscenario && listos && !sinPrecio.length)
    caja = cajaComprometida({ saldos, deudaProveedores:deudaTotal, reposicion:reponerMinimos, reserva:Number(reserva), tasa:Number(tasaEscenario) }) }
  catch { /* La vista espera importes válidos. */ }
  let propuesta = null
  try { if (conversion.desde && conversion.hacia && conversion.entregado && conversion.recibido)
    propuesta = calcularConversion(conversion) } catch { /* La validación se muestra al guardar. */ }

  async function ejecutar(accion, exito) {
    if (ocupado) return
    setOcupado(true); setMensaje('')
    try { await accion(); setMensaje(exito) }
    catch (e) { setMensaje(e.message) }
    finally { setOcupado(false) }
  }

  return <>
    <div className="encabezado"><div><h1>Tesorería y reposición</h1>
      <p>Control por método y moneda real. Los saldos empiezan en la fecha de apertura que indiques; no se inventa efectivo anterior.</p></div></div>
    <div className="tarjeta"><h2>Saldos y conciliación</h2>
      <p className="ayuda">Configura métodos como «Mercantil Bs», «BDV Bs» o «Efectivo $». Un método llamado solo «Transferencia» no permite conocer la moneda y se excluye hasta que lo identifiques.</p>
      <div className="tabla-scroll"><table><thead><tr><th>Método</th><th>Apertura</th><th className="num">Movimientos</th><th className="num">Saldo calculado</th><th>Observaciones</th></tr></thead><tbody>
        {listos && metodos.map(m => { const a = config.saldosInicialesDinero?.[m], libro = libroTesoreria(datos, m, a?.fecha)
          return <tr key={m}><td>{m}</td><td>{a ? `${mostrar(a.monto, a.moneda)} · ${a.fecha}` : 'Pendiente'}</td>
            <td className="num">{a ? mostrar(libro.neto, libro.moneda) : '—'}</td>
            <td className="num">{a ? <strong>{mostrar(a.monto + libro.neto, libro.moneda)}</strong> : 'Configura apertura'}</td>
            <td>{libro.pendientes.length ? `${libro.pendientes.length} importes sin moneda verificable` : '—'}</td></tr> })}
        {!metodos.length && <tr><td colSpan={5}>Configura métodos con Bs o USD en el nombre.</td></tr>}
      </tbody></table></div>
      <div className="subtabla"><h3>Saldo inicial de un método</h3><p className="ayuda">Escribe lo que tenías al inicio de esa fecha, antes de los movimientos del día. Los movimientos anteriores no se suman.</p>
        <div className="fila"><Selector label="Método" valor={apertura.metodo} vacio="Elegir" onCambio={metodo => setApertura(x => ({ ...x, metodo }))} opciones={opciones.filter(o => !config.saldosInicialesDinero?.[o.value])} />
          <Campo label="Fecha de apertura" tipo="date" valor={apertura.fecha} onCambio={fecha => setApertura(x => ({ ...x, fecha }))} />
          <Campo label={`Saldo real (${monedaMetodoPago(apertura.metodo) || 'moneda'})`} tipo="number" valor={apertura.monto} onCambio={monto => setApertura(x => ({ ...x, monto }))} /></div>
        <button disabled={ocupado} onClick={() => ejecutar(() => guardarSaldoInicialDinero({ ...apertura, moneda:monedaMetodoPago(apertura.metodo) }), 'Apertura guardada.')}>Guardar apertura</button>
      </div>
      <div className="subtabla"><h3>Comparar con el saldo real</h3>
        <div className="fila"><Selector label="Método" valor={conciliacion.metodo} vacio="Elegir" onCambio={metodo => setConciliacion(x => ({ ...x, metodo }))} opciones={opciones.filter(o => config.saldosInicialesDinero?.[o.value])} />
          <Campo label="Fecha del saldo bancario o efectivo" tipo="date" valor={conciliacion.fecha} onCambio={fecha => setConciliacion(x => ({ ...x, fecha }))} />
          <Campo label={`Saldo real (${monedaMetodoPago(conciliacion.metodo) || 'moneda'})`} tipo="number" valor={conciliacion.saldoReal} onCambio={saldoReal => setConciliacion(x => ({ ...x, saldoReal }))} />
          <Campo label="Nota o referencia" valor={conciliacion.nota} onCambio={nota => setConciliacion(x => ({ ...x, nota }))} /></div>
        <button disabled={ocupado} onClick={() => ejecutar(() => registrarConciliacionDinero(conciliacion), 'Conciliación registrada. La diferencia no crea dinero ni modifica el saldo.')}>Guardar conciliación</button>
        {[...(config.conciliacionesDinero || [])].reverse().map(c => {
          const a = config.saldosInicialesDinero?.[c.metodo]
          const libro = listos && a ? libroTesoreria(datos,c.metodo,a.fecha) : null
          const actual = libro && a.monto + libro.eventos.filter(e => e.fecha <= c.fecha).reduce((s,e) => s + e.delta,0)
          return <p key={c.id}>{c.fecha} · {c.metodo}: sistema {mostrar(c.esperado,c.moneda)}, real {mostrar(c.saldoReal,c.moneda)}, diferencia <strong className={c.diferencia ? 'pendiente' : ''}>{mostrar(c.diferencia,c.moneda)}</strong>
            {actual != null && Math.abs(actual - c.esperado) > .005 && <strong className="pendiente"> · El historial cambió después de conciliar; revisa este cierre</strong>}
            {c.nota && ` · ${c.nota}`}{c.resolucion ? <span> · Revisada: {c.resolucion.motivo}{c.resolucion.referenciaCorreccion && ` · ${c.resolucion.referenciaCorreccion}`}</span> :
              Math.abs(c.diferencia) > .005 && <button className="sec mini" onClick={() => setResolviendo({ id:c.id, motivo:'', referenciaCorreccion:'' })}>Investigar diferencia</button>}</p> })}
        {resolviendo && <div className="subtabla"><h4>Documentar diferencia</h4>
          <Campo label="Causa encontrada o investigación" valor={resolviendo.motivo} onCambio={motivo => setResolviendo(x => ({ ...x, motivo }))} />
          <Campo label="Referencia del ajuste registrado, si corresponde" valor={resolviendo.referenciaCorreccion} onCambio={referenciaCorreccion => setResolviendo(x => ({ ...x, referenciaCorreccion }))} />
          <button disabled={ocupado} onClick={() => ejecutar(async () => { await resolverConciliacionDinero(resolviendo); setResolviendo(null) }, 'Investigación documentada; el saldo no se ajustó automáticamente.')}>Guardar investigación</button>
        </div>}
      </div>
    </div>
    <div className="tarjeta"><h2>Dinero libre después de compromisos</h2>
      <p className="ayuda">Proyección para decidir compras. Solo suma métodos con saldo inicial y moneda identificada. La deuda general descuenta pagos históricos sin asignar; la lista por factura puede ser mayor ({usd(deudaCompra)}) hasta conciliarlos. No suma cuentas por cobrar como efectivo.</p>
      <div className="fila"><Campo label="Tasa de escenario (Bs/USD)" tipo="number" valor={tasaEscenario} onCambio={setTasaEscenario} />
        <Campo label="Otra reserva (USD)" tipo="number" valor={reserva} onCambio={setReserva} /></div>
      <p>Deuda total con proveedores: <strong>{usd(deudaTotal)}</strong> · Reposición de mínimos con precios conocidos: <strong>{usd(reponerMinimos)}</strong>.</p>
      {caja && <p>En cuentas configuradas: {usd(caja.totalUsd)} y {bs(caja.totalBs)}. Equivalente: <strong>{usd(caja.disponible)}</strong>.
        Comprometido: {usd(caja.comprometido)}. Libre estimado: <strong className={caja.libre < 0 ? 'pendiente' : ''}>{usd(caja.libre)}</strong>.</p>}
      {(sinPrecio.length > 0 || metodos.some(m => !config.saldosInicialesDinero?.[m])) && <p className="pendiente">Proyección incompleta: faltan {sinPrecio.length} costos de reposición y {metodos.filter(m => !config.saldosInicialesDinero?.[m]).length} aperturas de saldo.</p>}
    </div>
    <div className="tarjeta"><h2>Convertir entre Bs y USD</h2>
      <p className="ayuda">Registra lo que salió y lo que entró realmente. La tasa efectiva se calcula con esos dos importes; la comisión sale del método de origen y no se registra como venta.</p>
      <div className="fila"><Selector label="Desde" valor={conversion.desde} vacio="Elegir" onCambio={desde => setConversion(x => ({ ...x, desde }))} opciones={opciones} />
        <Selector label="Hacia" valor={conversion.hacia} vacio="Elegir" onCambio={hacia => setConversion(x => ({ ...x, hacia }))} opciones={opciones} />
        <Campo label="Fecha" tipo="date" valor={conversion.fecha} onCambio={fecha => setConversion(x => ({ ...x, fecha }))} /></div>
      <div className="fila"><Campo label={`Entregado (${monedaMetodoPago(conversion.desde) || 'origen'})`} tipo="number" valor={conversion.entregado} onCambio={entregado => setConversion(x => ({ ...x, entregado }))} />
        <Campo label={`Recibido (${monedaMetodoPago(conversion.hacia) || 'destino'})`} tipo="number" valor={conversion.recibido} onCambio={recibido => setConversion(x => ({ ...x, recibido }))} />
        <Campo label={`Comisión (${monedaMetodoPago(conversion.desde) || 'origen'})`} tipo="number" valor={conversion.comision} onCambio={comision => setConversion(x => ({ ...x, comision }))} />
        <Campo label="Referencia" valor={conversion.referencia} onCambio={referencia => setConversion(x => ({ ...x, referencia }))} /></div>
      {propuesta && <p>Tasa efectiva: <strong>{num(propuesta.tasa, 6)} Bs/USD</strong>. Sale {mostrar(propuesta.entregado + propuesta.comision, propuesta.monedaDesde)}; entra {mostrar(propuesta.recibido, propuesta.monedaHacia)}.</p>}
      <button disabled={ocupado} onClick={() => ejecutar(() => registrarConversionDinero(conversion), 'Conversión registrada en ambos métodos.')}>Registrar conversión</button>
      {[...(config.conversionesDinero || [])].reverse().map(c => <p key={c.id}>{c.fecha} · {c.desde} → {c.hacia}: {mostrar(c.entregado,c.monedaDesde)} → {mostrar(c.recibido,c.monedaHacia)} · tasa {num(c.tasa,6)}{c.comision > 0 && ` · comisión ${mostrar(c.comision,c.monedaDesde)}`}</p>)}
    </div>
    <div className="tarjeta"><h2>Costo para reponer</h2>
      <p className="ayuda">La última compra es una referencia histórica. Si recibiste una cotización actual, registra su costo por unidad con delivery incluido. La cotización no cambia el costo contable ni el stock.</p>
      <p>Para superar los mínimos de stock configurados: <strong>{usd(reponerMinimos)}</strong> con las referencias disponibles.
        {sinPrecio.length > 0 && <span className="pendiente"> Falta precio para {sinPrecio.length} artículo(s) bajos de stock; este total está incompleto.</span>}</p>
      <div className="fila"><Selector label="Producto" valor={cotizacion.productoId} vacio="Elegir" onCambio={productoId => setCotizacion(x => ({ ...x, productoId }))} opciones={productos.map(p => ({ value:p.id, label:p.nombre }))} />
        <Campo label="Costo actual por unidad con delivery (USD)" tipo="number" valor={cotizacion.costoUnitario} onCambio={costoUnitario => setCotizacion(x => ({ ...x, costoUnitario }))} />
        <Campo label="Fecha de cotización" tipo="date" valor={cotizacion.fecha} onCambio={fecha => setCotizacion(x => ({ ...x, fecha }))} />
        <Campo label="Proveedor" valor={cotizacion.proveedor} onCambio={proveedor => setCotizacion(x => ({ ...x, proveedor }))} /></div>
      <button disabled={ocupado} onClick={() => ejecutar(() => guardarCotizacionReposicion(cotizacion), 'Cotización de reposición guardada.')}>Guardar costo de reposición</button>
      <div className="tabla-scroll"><table><thead><tr><th>Producto</th><th className="num">Stock</th><th className="num">Costo promedio</th><th className="num">Reponer unidad</th><th className="num">Brecha del stock</th><th className="num">Margen al precio actual</th><th>Fuente</th></tr></thead><tbody>
        {reposicion.map(r => <tr key={r.producto.id}><td>{r.producto.nombre}</td><td className="num">{num(r.producto.stock)} {r.producto.unidadUso}</td>
          <td className="num">{usd(r.costoHistorico)}</td><td className="num">{r.costoReposicion == null ? 'Sin referencia' : usd(r.costoReposicion)}</td>
          <td className="num">{r.brecha == null ? '—' : usd(r.brecha)}</td>
          <td className="num">{r.costoReposicion != null && Number(r.producto.precioVenta) > 0 ?
            `${num((Number(r.producto.precioVenta) - r.costoReposicion) / Number(r.producto.precioVenta) * 100, 1)} %` : '—'}</td>
          <td>{r.cotizacion ? `Cotización ${r.cotizacion.fecha} · ${r.cotizacion.proveedor || 'sin proveedor'}` : r.ultimo ? `Última compra ${r.ultimo.fecha}` : 'Pendiente'}</td></tr>)}
      </tbody></table></div>
    </div>
    <div className="tarjeta tabla-scroll"><h2>Precios por revisar</h2>
      <p className="ayuda">Compara el precio automático por unidad de la venta al detal con el costo de reposición conocido. Una cotización reciente tiene prioridad sobre la última compra. Las promociones se revisan aparte.</p>
      <table><thead><tr><th>Artículo</th><th className="num">Costo de reposición</th><th className="num">Precio automático</th><th className="num">Margen al reponer</th><th className="num">Precio para el margen</th></tr></thead><tbody>
        {alertasPrecio.map(a => <tr key={a.producto.id}><td>{a.producto.nombre}</td><td className="num">{usd(a.costo)}</td><td className="num">{usd(a.precio)}</td><td className="num pendiente">{num(a.margenReal,1)} %</td><td className="num">{usd(a.minimo)} ({num(a.margenObjetivo,1)} %)</td></tr>)}
        {!alertasPrecio.length && <tr><td colSpan={5}>Sin precios bajo el margen con las referencias disponibles.</td></tr>}
      </tbody></table>
    </div>
    <div className="tarjeta tabla-scroll"><h2>Agenda de dinero</h2><table><thead><tr><th>Fecha prevista</th><th>Movimiento</th><th>Referencia</th><th className="num">USD pendientes</th></tr></thead><tbody>
      {agenda.map(e => <tr key={`${e.tipo}-${e.id}`}><td>{e.fecha || 'Sin fecha'}</td><td>{e.tipo === 'cobro' ? 'Cobrar' : 'Pagar'}</td><td>{e.descripcion}</td><td className="num">{usd(e.importe)}</td></tr>)}
      {!agenda.length && <tr><td colSpan={4}>Sin cobros ni pagos pendientes.</td></tr>}
    </tbody></table></div>
    {mensaje && <p role="status" className="tarjeta">{mensaje}</p>}
  </>
}
