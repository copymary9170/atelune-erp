import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, registrarVentaReventa, registrarDevolucionReventa, guardarPromocionReventa, borrarPromocionReventa, crearApartadoReventa, liberarApartadoReventa } from '../db.js'
import { Campo, Selector, useConfig } from '../components/ui.jsx'
import { prepararVentaInventario } from '../lib/venta-inventario.js'
import { calcularCarritoReventa, precioMinimoReventa } from '../lib/carrito-reventa.js'
import { equivalenteBs } from '../lib/pagos.js'
import { monedaMetodoPago } from '../lib/pagos.js'
import { calcularCobro } from '../lib/cobros.js'
import { guardarCobro, mensajeOperacion } from '../nube.js'
import { hoy, usd, bs, num } from '../lib/format.js'
import TasaOperacion from '../components/TasaOperacion.jsx'
import { TIPOS_TASA } from '../lib/tasas-multiples.js'
import { resumenProductosReventa, textoComprobanteReventa } from '../lib/resumen-reventa.js'
import { stockVentaNormal } from '../lib/control-inventario.js'

export default function Reventa() {
  const config = useConfig()
  const productos = useLiveQuery(() => db.productos.orderBy('nombre').toArray(), [], [])
  const ventas = useLiveQuery(() => db.pedidos.filter(p => p.origen === 'reventa_directa').toArray(), [], [])
  const movimientos = useLiveQuery(() => db.movimientos.toArray(), [], [])
  const [margen, setMargen] = useState(null)
  const nuevaLinea = () => ({ productoId: '', unidadVenta: 'uso', cantidad: null,
    promocion: false, cantidadPromo: 3, precioPromo: 1 })
  const [items, setItems] = useState([nuevaLinea()])
  const [aplicarIva, setAplicarIva] = useState(false)
  const [venta, setVenta] = useState({ cliente: '', fecha: hoy(), tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [ventaPorRevisar, setVentaPorRevisar] = useState(null)
  const [vistaPrevia, setVistaPrevia] = useState(null)
  const [apartadoId, setApartadoId] = useState(null)
  const [devolucion, setDevolucion] = useState({ pedidoId:'', indice:'0', cantidad:'', recuperable:true, metodo:'', importeReembolsoBs:'' })
  const enviando = useRef(false)
  const [cobro, setCobro] = useState({ opcion: 'ahora', metodo: '', moneda: '' })
  const margenActual = margen ?? config.margenReventaPct ?? 40
  const margenGuardado = config.margenReventaPct ?? 40
  const promociones = config.promocionesReventa || []
  const apartados = config.apartadosReventa || []
  const resumen = resumenProductosReventa(productos, ventas, movimientos, apartados)
  const cambioPendiente = Number(margenActual) !== Number(margenGuardado)
  const propuesta = p => prepararVentaInventario(p, 1, 'uso', margenGuardado)
  let carrito = null, errorCarrito = ''
  try { carrito = calcularCarritoReventa(items, productos, margenGuardado, aplicarIva) }
  catch (error) { errorCarrito = error.message }
  const cambiarItem = (i, cambios) => setItems(actual => actual.map((item, j) => j === i ? { ...item, ...cambios } : item))
  const monedaPago = monedaMetodoPago(cobro.metodo) || cobro.moneda
  let cobroValido = null, errorCobro = ''
  if (cobro.opcion === 'ahora' && carrito) {
    try {
      cobroValido = calcularCobro({ modo: 'completo', metodo: cobro.metodo, monedaPago,
        tasa: venta.tasa }, carrito.total)
    } catch (error) { errorCobro = error.message }
  }
  // Cualquier cambio en artículos, precios, tasa o forma de cobro invalida la revisión.
  const firma = JSON.stringify({ items, venta, cobro, margenGuardado, carrito, monedaPago, apartadoId, apartados, aplicarIva })
  const vistaVigente = vistaPrevia === firma
  const ventaValida = !!carrito && Number(venta.tasa) > 0 && (cobro.opcion !== 'ahora' || !!cobroValido)

  async function guardarMargen() {
    if (!(Number(margenActual) > 0 && Number(margenActual) < 100)) return setMensaje('El margen debe estar entre 0 y 100 %.')
    try {
      await db.config.update('general', { margenReventaPct: Number(margenActual) })
      setMensaje('Margen guardado. Los precios se calcularon nuevamente desde Inventario.')
    } catch (error) { setMensaje(error.message) }
  }

  async function guardarVenta() {
    if (enviando.current || ventaPorRevisar || !ventaValida || !vistaVigente) return
    if (carrito.pierdeDinero && !confirm('Esta promoción deja uno o más artículos por debajo de su costo. ¿Registrar la venta con pérdida?')) return
    enviando.current = true
    setMensaje('')
    setOcupado(true)
    let creada = null
    try {
      creada = await registrarVentaReventa({ ...venta, items, apartadoId, aplicarIva, totalEsperado: carrito.total, costoEsperado: carrito.costo })
      let estadoCobro = null
      if (cobro.opcion === 'ahora') {
        estadoCobro = await guardarCobro(creada.id, {
          fecha: venta.fecha, metodo: cobro.metodo, monedaPago, tasa: venta.tasa,
          tipoTasa: venta.tipoTasa, tasaDetalle: venta.tasaDetalle,
          modo: 'completo', saldoEsperado: carrito.total, idOperacion: crypto.randomUUID(),
        })
      }
      setItems([nuevaLinea()])
      setAplicarIva(false)
      setVistaPrevia(null)
      setApartadoId(null)
      setVenta({ cliente: '', fecha: hoy(), tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
      setCobro({ opcion: 'ahora', metodo: '', moneda: '' })
      setMensaje(<>Venta registrada como <Link to={'/pedidos/' + creada.id}>pedido #{creada.numero}</Link>.{' '}
        {estadoCobro ? mensajeOperacion[estadoCobro] || 'Revisa el estado del cobro en el pedido.' : 'Queda por cobrar.'}</>)
    } catch (error) {
      if (creada) setVentaPorRevisar(creada)
      setMensaje(creada
        ? <>Venta registrada como <Link to={'/pedidos/' + creada.id}>pedido #{creada.numero}</Link>, pero el cobro no se confirmó: {error.message}. Revisa el pedido antes de volver a vender.</>
        : error.message)
    } finally { enviando.current = false; setOcupado(false) }
  }

  async function ejecutar(accion, exito) {
    try { await accion(); setMensaje(exito) }
    catch (error) { setMensaje(error.message) }
  }

  async function apartar() {
    if (apartadoId || !carrito) return
    await ejecutar(async () => {
      const a = await crearApartadoReventa({ cliente: venta.cliente, items, fecha: venta.fecha })
      setApartadoId(a.id)
    }, 'Artículos apartados. Se descontarán del inventario cuando confirmes la venta.')
  }

  async function copiarComprobante(v) {
    try { await navigator.clipboard.writeText(textoComprobanteReventa(v, config.nombreNegocio)); setMensaje('Comprobante copiado. Puedes pegarlo en WhatsApp.') }
    catch { setMensaje('No se pudo copiar el comprobante. Abre la página con HTTPS y vuelve a intentar.') }
  }

  async function devolver() {
    if (!devolucion.pedidoId || enviando.current) return
    if (!confirm('¿Confirmas la devolución y, si corresponde, la entrega del reembolso indicado?')) return
    enviando.current = true
    setOcupado(true)
    try { await ejecutar(async () => {
      await registrarDevolucionReventa({ ...devolucion, indice:Number(devolucion.indice), fecha:hoy() })
      setDevolucion({ pedidoId:'', indice:'0', cantidad:'', recuperable:true, metodo:'', importeReembolsoBs:'' })
    }, 'Devolución registrada. Revisa el pedido para verificar el saldo y el reembolso.') }
    finally { enviando.current = false; setOcupado(false) }
  }

  return <>
    <div className="encabezado"><div><h1>Venta al detal</h1>
      <p>Las compras, proveedores, delivery y existencias se registran en <Link to="/inventario">Inventario</Link>. Puedes vender cualquiera de sus artículos, incluso papel bond usado también para impresión.</p></div></div>
    <div className="tarjeta"><h2>Margen de reventa</h2>
      <div className="fila"><Campo label="Margen sobre el precio de venta (%)" tipo="number" valor={margenActual} onCambio={setMargen} />
        <div className="campo auto"><label>&nbsp;</label><button className="sec" onClick={guardarMargen}>Guardar margen</button></div></div>
      {cambioPendiente && <p className="pendiente">Guarda el margen nuevo antes de usarlo en las ventas.</p>}
      <p className="ayuda">El 40 % que elegiste se aplica al costo promedio de Inventario, incluido el delivery de las compras. Por cada $6 de costo, el precio es $10 y la ganancia $4.</p>
    </div>
    <div className="tarjeta"><h2>Artículos disponibles</h2><div className="tabla-scroll"><table>
      <thead><tr><th>Artículo</th><th className="num">Stock</th><th className="num">Costo por unidad</th><th className="num">Mínimo para cubrir costo</th><th className="num">Precio al detal</th><th className="num">Ganancia por unidad</th></tr></thead>
      <tbody>{productos.map(p => { const s = propuesta(p); return <tr key={p.id}>
        <td>{p.nombre}</td><td className="num">{num(stockVentaNormal(p))} {p.unidadUso} aptas{Number(p.stock) > stockVentaNormal(p) && ` · ${num(Number(p.stock)-stockVentaNormal(p))} en revisión`}</td>
        <td className="num">{Number(p.costoPromedio) > 0 ? usd(p.costoPromedio) : 'Sin costo registrado'}</td>
        <td className="num">{Number(p.costoPromedio) > 0 ? usd(precioMinimoReventa(p.costoPromedio)) : '—'}</td>
        <td className="num">{s ? usd(s.precioUnitario) : 'Pendiente'}</td>
        <td className="num">{s ? usd(s.gananciaUnitario) : '—'}</td></tr> })}
        {!productos.length && <tr><td colSpan={6}>Todavía no hay artículos. Registra la compra en Inventario.</td></tr>}</tbody></table></div>
      <p className="ayuda">El mínimo cubre el costo promedio registrado en Inventario, incluido el delivery distribuido en la compra. Se redondea hacia arriba al centavo; vender al mínimo deja ganancia cercana a cero.</p>
    </div>
    <div className="tarjeta"><h2>Promociones guardadas</h2>
      {promociones.map(p => <div className="fila" key={p.id}><p>{productos.find(x => x.id === p.productoId)?.nombre || 'Artículo eliminado'} · {p.cantidad} por {usd(p.precio)} ({p.unidadVenta === 'compra' ? 'paquete' : 'unidad'})</p>
        <button className="peligro mini" onClick={() => ejecutar(() => borrarPromocionReventa(p.id), 'Promoción eliminada.')}>Eliminar</button></div>)}
      {!promociones.length && <p>No hay promociones guardadas.</p>}
    </div>
    <div className="tarjeta"><h2>Apartados activos</h2>
      <p className="ayuda">Las unidades apartadas siguen en Inventario y se descuentan al confirmar la venta.</p>
      {apartados.filter(a => a.estado === 'activo').map(a => <div className="fila" key={a.id}>
        <p>{a.cliente} · {a.fecha} · {a.items.map(it => `${it.cantidad} × ${productos.find(p => p.id === Number(it.productoId))?.nombre || 'Artículo'}`).join(', ')}</p>
        <button className="sec mini" onClick={() => { setItems(a.items); setVenta(x => ({ ...x, cliente:a.cliente })); setApartadoId(a.id); setVistaPrevia(null) }}>Cargar para vender</button>
        <button className="peligro mini" onClick={() => ejecutar(async () => { await liberarApartadoReventa(a.id); if (apartadoId === a.id) setApartadoId(null) }, 'Apartado liberado.')}>Liberar</button>
      </div>)}
      {!apartados.some(a => a.estado === 'activo') && <p>No hay apartados activos.</p>}
    </div>
    <div className="tarjeta"><h2>Registrar venta</h2>
      <label className="campo"><span>Calcular IVA según cada artículo</span><input type="checkbox" checked={aplicarIva} onChange={e => setAplicarIva(e.target.checked)} /></label>
      {aplicarIva && <p className="ayuda">Clasifica cada artículo y su alícuota en Inventario antes de vender. El IVA se agrega al precio de venta.</p>}
      {items.map((item, i) => {
        const p = productos.find(x => x.id === Number(item.productoId))
        const normal = prepararVentaInventario(p, item.cantidad, item.unidadVenta, margenGuardado)
        const linea = carrito?.lineas[i]
        return <div className="subtabla" key={i}>
          <div className="fila">
            <Selector label="Artículo de Inventario" valor={item.productoId} vacio="Elegir artículo"
              onCambio={v => cambiarItem(i, { productoId: v, unidadVenta: 'uso' })}
              opciones={productos.map(x => ({ value:x.id, label:`${x.nombre} · ${num(x.stock)} ${x.unidadUso} disponibles` }))} />
            {p && <Selector label="Vender por" valor={item.unidadVenta} onCambio={v => cambiarItem(i, { unidadVenta: v })}
              opciones={[{ value:'uso', label:p.unidadUso || 'unidad' },
                ...(Number(p.factor) > 1 ? [{ value:'compra', label:p.unidadCompra || 'paquete' }] : [])]} />}
            <Campo label={`Cantidad (${item.unidadVenta === 'compra' ? p?.unidadCompra || 'paquetes' : p?.unidadUso || 'unidades'})`}
              tipo="number" valor={item.cantidad} onCambio={v => cambiarItem(i, { cantidad:v })} />
            <div className="campo auto"><label>&nbsp;</label><button className="peligro mini" disabled={items.length === 1}
              onClick={() => setItems(actual => actual.filter((_, j) => j !== i))}>Quitar</button></div>
          </div>
          <div className="fila">
            <label className="campo"><span>Promoción por cantidad</span><input type="checkbox" checked={!!item.promocion}
              onChange={e => cambiarItem(i, { promocion:e.target.checked })} /></label>
            {item.promocion && <>
              <Selector label="Promoción guardada" valor="" vacio="Elegir promoción" onCambio={id => {
                const promo = promociones.find(x => x.id === id)
                if (promo) cambiarItem(i, { cantidadPromo:promo.cantidad, precioPromo:promo.precio })
              }} opciones={promociones.filter(x => x.productoId === Number(item.productoId) && x.unidadVenta === item.unidadVenta)
                .map(x => ({ value:x.id, label:`${x.cantidad} por ${usd(x.precio)}` }))} />
              <Campo label="Unidades por promoción" tipo="number" valor={item.cantidadPromo} onCambio={v => cambiarItem(i, { cantidadPromo:v })} />
              <Campo label="Precio del grupo (USD)" tipo="number" valor={item.precioPromo} onCambio={v => cambiarItem(i, { precioPromo:v })} />
              <button className="sec mini" disabled={!p} onClick={() => ejecutar(() => guardarPromocionReventa({ productoId:p.id, unidadVenta:item.unidadVenta,
                cantidad:item.cantidadPromo, precio:item.precioPromo }), 'Promoción guardada para futuras ventas.')}>Guardar promoción</button>
            </>}
          </div>
          {normal && <p className="ayuda">Precio normal: {usd(normal.precioUnitario)} por {normal.unidad}
            {linea && <> · Mínimo para cubrir costo: <strong>{usd(linea.precioMinimoUnitario)}</strong> por {linea.unidad}</>}
            {linea?.promocion && <> · Mínimo del grupo de {linea.promocion.cantidad}: <strong>{usd(linea.promocion.precioMinimoGrupo)}</strong></>}
            {linea && <> · Importe: <strong>{usd(linea.venta)}</strong> · Costo: {usd(linea.costo)} · Ganancia: {usd(linea.ganancia)}
              {linea.promocion?.grupos > 0 && ` · ${linea.promocion.grupos} grupo(s) de ${linea.promocion.cantidad} por ${usd(linea.promocion.precio)}`}
              {linea.venta < linea.costo && <strong className="pendiente"> · Por debajo del costo</strong>}</>}</p>}
        </div>
      })}
      <button className="sec mini" onClick={() => setItems(actual => [...actual, nuevaLinea()])}>+ Otro artículo</button>
      <button className="sec mini" disabled={!carrito || !venta.cliente.trim() || !!apartadoId} onClick={apartar}>Apartar para este cliente</button>
      {apartadoId && <p className="ayuda">Apartado cargado. Confirma la venta para descontar el inventario; si editas los artículos, libera el apartado primero.</p>}
      {errorCarrito && <p className="pendiente" role="alert">{errorCarrito}</p>}
      <div className="fila">
      <Campo label="Cliente (opcional)" valor={venta.cliente} onCambio={v => setVenta(x => ({...x,cliente:v}))} />
      <Campo label="Fecha" tipo="date" valor={venta.fecha} onCambio={v => setVenta(x => ({...x,fecha:v,tasa:null,tasaDetalle:null,tasaBorrador:{}}))} />
      </div>
      <TasaOperacion valor={venta} fecha={venta.fecha} montoUsd={carrito?.total} opcional={false}
        onCambio={cambios => setVenta(x => ({...x,...cambios}))} />
      <div className="fila">
        <Selector label="Cobro" valor={cobro.opcion} onCambio={v => setCobro(x => ({...x,opcion:v}))}
          opciones={[{value:'ahora',label:'Cobrar ahora'}, {value:'pendiente',label:'Dejar por cobrar'}]} />
        {cobro.opcion === 'ahora' && <>
          <Selector label="Método de pago" valor={cobro.metodo} vacio="Elegir método" onCambio={v => setCobro(x => ({...x,metodo:v,moneda:''}))}
            opciones={(config.metodosPago || []).map(m => ({value:m.nombre,label:m.nombre}))} />
          {cobro.metodo && !monedaMetodoPago(cobro.metodo) && <Selector label="Moneda recibida" valor={cobro.moneda} vacio="Elegir moneda"
            onCambio={v => setCobro(x => ({...x,moneda:v}))} opciones={[{value:'USD',label:'USD'},{value:'Bs',label:'Bs'}]} />}
        </>}
      </div>
      {carrito && <p>Venta total: <strong>{usd(carrito.total)}</strong>
        {equivalenteBs(carrito.total, venta.tasa) != null && <> / <strong>{bs(equivalenteBs(carrito.total, venta.tasa))}</strong></>}
        {' · '}IVA: {usd(carrito.iva)} · Costo: {usd(carrito.costo)} · Ganancia estimada antes de IVA: {usd(carrito.ganancia)}
        {carrito.pierdeDinero && <strong className="pendiente"> · Hay artículos por debajo del costo</strong>}</p>}
      {cobro.opcion === 'ahora' && carrito && <p className={errorCobro ? 'pendiente' : 'ayuda'}>
        {errorCobro || `Se registrará el cobro completo de ${monedaPago === 'Bs' ? bs(cobroValido.importePago) : usd(cobroValido.importePago)} con ${cobro.metodo}.`}</p>}
      {!vistaVigente && <button onClick={() => setVistaPrevia(firma)} disabled={ocupado || !!ventaPorRevisar || !ventaValida}>
        Revisar venta antes de registrar</button>}
      {vistaVigente && carrito && <section className="subtabla" aria-label="Vista previa de la venta">
        <h3>Vista previa · aún no se ha registrado</h3>
        <p>Fecha: {venta.fecha} · Cliente: {venta.cliente.trim() || 'Sin nombre'}</p>
        <div className="tabla-scroll"><table><thead><tr><th>Artículo</th><th className="num">Cantidad</th><th>Promoción</th>
          <th className="num">Costo USD</th><th className="num">Mínimo por unidad</th><th className="num">Venta USD</th><th className="num">Ganancia USD</th></tr></thead>
          <tbody>{carrito.lineas.map(l => <tr key={l.productoId}><td>{l.nombre}</td><td className="num">{num(l.cantidad)} {l.unidad}</td>
            <td>{l.promocion?.grupos > 0 ? `${l.promocion.grupos} grupo(s) de ${l.promocion.cantidad} por ${usd(l.promocion.precio)}` : 'Sin promoción aplicada'}</td>
            <td className="num">{usd(l.costo)}</td><td className="num">{usd(l.precioMinimoUnitario)}{l.promocion && <small> · Grupo: {usd(l.promocion.precioMinimoGrupo)}</small>}</td><td className="num">{usd(l.venta)}</td>
            <td className="num">{usd(l.ganancia)}{l.venta < l.costo && <strong className="pendiente"> · Pérdida</strong>}</td></tr>)}</tbody></table></div>
        <p>Tasa: {TIPOS_TASA[venta.tipoTasa]?.nombre || venta.tipoTasa} · {Number(venta.tasa).toFixed(4)} Bs/USD
          {venta.tasaDetalle?.fecha && ` · Valor del ${venta.tasaDetalle.fecha}`}
          {venta.tasaDetalle?.fuenteExterna && ` · ${venta.tasaDetalle.fuenteExterna}`}</p>
        <p><strong>Total: {usd(carrito.total)} / {bs(equivalenteBs(carrito.total, venta.tasa))}</strong>
          {' · '}Costo: {usd(carrito.costo)} · Ganancia estimada: {usd(carrito.ganancia)}</p>
        {carrito.ivaDesglose.map(g => <p key={g.tipo + g.tasa}>Base {g.tipo} {g.tasa ? `${g.tasa} %` : ''}: {usd(g.base)} · IVA {usd(g.iva)}</p>)}
        <p>{cobro.opcion === 'ahora' ? `Cobrar ahora: ${monedaPago === 'Bs' ? bs(cobroValido.importePago) : usd(cobroValido.importePago)} · ${cobro.metodo}` : 'Quedará pendiente de cobro.'}</p>
        {carrito.pierdeDinero && <p className="pendiente">Hay artículos por debajo del costo.</p>}
        <div className="fila"><button className="sec" onClick={() => setVistaPrevia(null)}>Volver a editar</button>
          <button onClick={guardarVenta} disabled={ocupado || !!ventaPorRevisar || !ventaValida}>
            {ocupado ? 'Guardando…' : cobro.opcion === 'ahora' ? 'Confirmar venta y cobro' : 'Confirmar venta pendiente'}</button></div>
      </section>}
      {ventaPorRevisar && <p className="pendiente">Esta venta ya se guardó. <Link to={'/pedidos/' + ventaPorRevisar.id}>Revisa el pedido y el cobro</Link> antes de iniciar otra.</p>}
      {ventaPorRevisar && <button className="sec" onClick={() => {
        setVentaPorRevisar(null)
        setVistaPrevia(null)
        setApartadoId(null)
        setItems([nuevaLinea()])
        setVenta({ cliente: '', fecha: hoy(), tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
        setCobro({ opcion: 'ahora', metodo: '', moneda: '' })
        setMensaje('')
      }}>Iniciar otra venta</button>}
      <p className="ayuda">La tasa elegida queda guardada con la venta. Si eliges cobrar ahora, se usa también en ese cobro. En modo nube el cobro puede quedar pendiente de confirmación.</p>
    </div>
    <div className="tarjeta"><h2>Ventas al detal registradas</h2><div className="tabla-scroll"><table>
      <thead><tr><th>Fecha</th><th>Artículos</th><th>Cliente</th><th className="num">Venta USD / Bs</th><th className="num">Ganancia estimada</th><th></th></tr></thead>
      <tbody>{[...ventas].reverse().map(v => <tr key={v.id}><td>{v.fecha}</td><td>{(v.items || []).map(it => it.descripcion).join(', ')}</td><td>{v.cliente || '—'}</td>
        <td className="num">{usd(v.total)}{v.totalBs != null && <> / {bs(v.totalBs)}</>}</td><td className="num">{usd(v.ganancia)}</td><td><Link to={'/pedidos/' + v.id}>Ver y cobrar</Link>{' · '}
          <button className="sec mini" onClick={() => copiarComprobante(v)}>Copiar comprobante</button></td></tr>)}
        {!ventas.length && <tr><td colSpan={6}>Todavía no hay ventas al detal.</td></tr>}</tbody></table></div>
    </div>
    <div className="tarjeta"><h2>Devoluciones</h2>
      <p className="ayuda">Selecciona una venta y la cantidad que regresó. Solo los artículos recuperables vuelven al inventario. Si ya cobraste más que el nuevo total, registra aquí el método por el que entregas el reembolso.</p>
      <div className="fila"><Selector label="Venta" valor={devolucion.pedidoId} vacio="Elegir venta" onCambio={v => setDevolucion(x => ({ ...x, pedidoId:v, indice:'0' }))}
        opciones={ventas.filter(v => v.estado === 'entregado' && v.items?.some(it => it.cantidad > 0)).map(v => ({ value:v.id, label:`#${v.numero} · ${v.cliente || 'Sin cliente'} · ${v.fecha}` }))} />
        {(() => { const v = ventas.find(x => x.id === Number(devolucion.pedidoId)); return v && <>
          <Selector label="Artículo" valor={devolucion.indice} onCambio={indice => setDevolucion(x => ({ ...x, indice }))}
            opciones={v.items.map((it, i) => ({ value:String(i), label:`${it.descripcion} · ${it.cantidad} disponibles para devolver` })).filter((_, i) => v.items[i].cantidad > 0)} />
          <Campo label="Cantidad devuelta" tipo="number" valor={devolucion.cantidad} onCambio={cantidad => setDevolucion(x => ({ ...x, cantidad }))} />
        </> })()}</div>
      <div className="fila"><label className="campo"><span>Artículo recuperable</span><input type="checkbox" checked={devolucion.recuperable}
        onChange={e => setDevolucion(x => ({ ...x, recuperable:e.target.checked }))} /></label>
        <Selector label="Método del reembolso (si hubo cobro)" valor={devolucion.metodo} vacio="Sin dinero por devolver"
          onCambio={metodo => setDevolucion(x => ({ ...x, metodo }))} opciones={(config.metodosPago || []).map(m => ({ value:m.nombre, label:m.nombre }))} />
        {monedaMetodoPago(devolucion.metodo) === 'Bs' && <Campo label="Bolívares realmente entregados" tipo="number" valor={devolucion.importeReembolsoBs}
          onCambio={importeReembolsoBs => setDevolucion(x => ({ ...x, importeReembolsoBs }))} />}
        <button className="peligro" disabled={ocupado || !devolucion.pedidoId || !devolucion.cantidad} onClick={devolver}>Registrar devolución</button></div>
      {(() => { const v = ventas.find(x => x.id === Number(devolucion.pedidoId)), i = Number(devolucion.indice), q = Number(devolucion.cantidad)
        const it = v?.items?.[i], precio = v?.precios?.[i]
        if (!it || !precio || !Number.isSafeInteger(q) || q <= 0 || q > it.cantidad) return null
        const importe = q === it.cantidad ? precio.precio : Math.round(precio.precio * q / it.cantidad * 100) / 100
        const cobrado = (v.abonos || []).filter(a => !a.anulado).reduce((s, a) => s + Number(a.monto), 0)
        const reintegrar = Math.max(0, Math.round((cobrado - (v.total - importe)) * 100) / 100)
        return <p>Se reducirá la venta en <strong>{usd(importe)}</strong>. Nuevo total: {usd(v.total - importe)}.
          {' '}Reembolso a entregar: <strong>{usd(reintegrar)}</strong>{reintegrar > 0 && monedaMetodoPago(devolucion.metodo) === 'Bs' && Number(devolucion.importeReembolsoBs) > 0 &&
            <> / {bs(Number(devolucion.importeReembolsoBs))} a la tasa efectiva de {num(Number(devolucion.importeReembolsoBs) / reintegrar, 4)} Bs/USD</>}
          {reintegrar > 0 && !devolucion.metodo && <strong className="pendiente"> · Selecciona el método</strong>}.
          {devolucion.recuperable ? ' Las unidades volverán al inventario.' : ' Las unidades dañadas no volverán al inventario y su costo seguirá como pérdida.'}</p>
      })()}
    </div>
    <div className="tarjeta"><h2>Historial y reposición por artículo</h2>
      <p className="ayuda">El costo estimado para reponer usa la última compra registrada con delivery. Confirma el precio con tu distribuidor antes de comprar.</p>
      <div className="tabla-scroll"><table><thead><tr><th>Artículo</th><th className="num">Vendidas</th><th className="num">Ingresos</th><th className="num">Ganancia</th>
        <th className="num">Disponibles</th><th className="num">Mínimo</th><th className="num">Reposición estimada</th></tr></thead><tbody>
        {resumen.map(r => <tr key={r.producto.id}><td>{r.producto.nombre}{r.alerta && <strong className="pendiente"> · Reponer</strong>}</td>
          <td className="num">{num(r.unidades)} {r.producto.unidadUso}</td><td className="num">{usd(r.ingresos)}</td><td className="num">{usd(r.ganancia)}</td>
          <td className="num">{num(r.disponible)}{r.reservado > 0 && ` (${num(r.reservado)} apartadas)`}</td><td className="num">{r.producto.stockMinimo ?? 'Sin configurar'}</td>
          <td className="num">{r.reposicionCantidad == null ? 'Configura mínimo en Inventario' : r.costoReposicion == null ? 'Sin compra reciente' :
            `${num(r.reposicionCantidad)} × ${usd(r.costoReposicion)} = ${usd(r.reposicionCantidad * r.costoReposicion)}`}</td></tr>)}
        {!resumen.length && <tr><td colSpan={7}>No hay artículos todavía.</td></tr>}
      </tbody></table></div>
      {resumen.filter(r => r.ventas).map(r => <details key={r.producto.id}><summary>{r.producto.nombre}: ver precios de {r.ventas} renglones vendidos</summary>
        <ul>{ventas.filter(v => v.estado !== 'cancelado').flatMap(v => (v.items || []).map((it, i) => it.productoId === r.producto.id
          ? <li key={`${v.id}-${i}`}>{v.fecha} · Pedido #{v.numero} · {num(it.cantidad)} {it.descripcion} · {usd(v.precios?.[i]?.precio)} · Ganancia {usd(Number(v.precios?.[i]?.precio || 0) - Number(v.precios?.[i]?.costo || 0))}</li> : null).filter(Boolean))}</ul>
      </details>)}
    </div>
    {mensaje && <p role="status" className="tarjeta">{mensaje}</p>}
  </>
}
