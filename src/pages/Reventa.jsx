import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, registrarVentaReventa } from '../db.js'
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

export default function Reventa() {
  const config = useConfig()
  const productos = useLiveQuery(() => db.productos.orderBy('nombre').toArray(), [], [])
  const ventas = useLiveQuery(() => db.pedidos.filter(p => p.origen === 'reventa_directa').toArray(), [], [])
  const [margen, setMargen] = useState(null)
  const nuevaLinea = () => ({ productoId: '', unidadVenta: 'uso', cantidad: null,
    promocion: false, cantidadPromo: 3, precioPromo: 1 })
  const [items, setItems] = useState([nuevaLinea()])
  const [venta, setVenta] = useState({ cliente: '', fecha: hoy(), tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [ventaPorRevisar, setVentaPorRevisar] = useState(null)
  const [vistaPrevia, setVistaPrevia] = useState(null)
  const enviando = useRef(false)
  const [cobro, setCobro] = useState({ opcion: 'ahora', metodo: '', moneda: '' })
  const margenActual = margen ?? config.margenReventaPct ?? 40
  const margenGuardado = config.margenReventaPct ?? 40
  const cambioPendiente = Number(margenActual) !== Number(margenGuardado)
  const propuesta = p => prepararVentaInventario(p, 1, 'uso', margenGuardado)
  let carrito = null, errorCarrito = ''
  try { carrito = calcularCarritoReventa(items, productos, margenGuardado) }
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
  const firma = JSON.stringify({ items, venta, cobro, margenGuardado, carrito, monedaPago })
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
      creada = await registrarVentaReventa({ ...venta, items, totalEsperado: carrito.total, costoEsperado: carrito.costo })
      let estadoCobro = null
      if (cobro.opcion === 'ahora') {
        estadoCobro = await guardarCobro(creada.id, {
          fecha: venta.fecha, metodo: cobro.metodo, monedaPago, tasa: venta.tasa,
          tipoTasa: venta.tipoTasa, tasaDetalle: venta.tasaDetalle,
          modo: 'completo', saldoEsperado: carrito.total, idOperacion: crypto.randomUUID(),
        })
      }
      setItems([nuevaLinea()])
      setVistaPrevia(null)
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
        <td>{p.nombre}</td><td className="num">{num(p.stock)} {p.unidadUso}</td>
        <td className="num">{Number(p.costoPromedio) > 0 ? usd(p.costoPromedio) : 'Sin costo registrado'}</td>
        <td className="num">{Number(p.costoPromedio) > 0 ? usd(precioMinimoReventa(p.costoPromedio)) : '—'}</td>
        <td className="num">{s ? usd(s.precioUnitario) : 'Pendiente'}</td>
        <td className="num">{s ? usd(s.gananciaUnitario) : '—'}</td></tr> })}
        {!productos.length && <tr><td colSpan={6}>Todavía no hay artículos. Registra la compra en Inventario.</td></tr>}</tbody></table></div>
      <p className="ayuda">El mínimo cubre el costo promedio registrado en Inventario, incluido el delivery distribuido en la compra. Se redondea hacia arriba al centavo; vender al mínimo deja ganancia cercana a cero.</p>
    </div>
    <div className="tarjeta"><h2>Registrar venta</h2>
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
              <Campo label="Unidades por promoción" tipo="number" valor={item.cantidadPromo} onCambio={v => cambiarItem(i, { cantidadPromo:v })} />
              <Campo label="Precio del grupo (USD)" tipo="number" valor={item.precioPromo} onCambio={v => cambiarItem(i, { precioPromo:v })} />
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
        {' · '}Costo: {usd(carrito.costo)} · Ganancia estimada: {usd(carrito.ganancia)}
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
        <td className="num">{usd(v.total)}{v.totalBs != null && <> / {bs(v.totalBs)}</>}</td><td className="num">{usd(v.ganancia)}</td><td><Link to={'/pedidos/' + v.id}>Ver y cobrar</Link></td></tr>)}
        {!ventas.length && <tr><td colSpan={6}>Todavía no hay ventas al detal.</td></tr>}</tbody></table></div>
    </div>
    {mensaje && <p role="status" className="tarjeta">{mensaje}</p>}
  </>
}
