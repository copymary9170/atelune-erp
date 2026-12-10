import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, registrarVentaReventa } from '../db.js'
import { Campo, Selector, useConfig } from '../components/ui.jsx'
import { prepararVentaInventario } from '../lib/venta-inventario.js'
import { equivalenteBs } from '../lib/pagos.js'
import { monedaMetodoPago } from '../lib/pagos.js'
import { calcularCobro } from '../lib/cobros.js'
import { guardarCobro, mensajeOperacion } from '../nube.js'
import { hoy, usd, bs, num } from '../lib/format.js'
import TasaOperacion from '../components/TasaOperacion.jsx'

export default function Reventa() {
  const config = useConfig()
  const productos = useLiveQuery(() => db.productos.orderBy('nombre').toArray(), [], [])
  const ventas = useLiveQuery(() => db.pedidos.filter(p => p.origen === 'reventa_directa').toArray(), [], [])
  const [margen, setMargen] = useState(null)
  const [venta, setVenta] = useState({ productoId: '', unidadVenta: 'uso', cantidad: null, cliente: '', fecha: hoy(),
    tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const [ventaPorRevisar, setVentaPorRevisar] = useState(null)
  const enviando = useRef(false)
  const [cobro, setCobro] = useState({ opcion: 'ahora', metodo: '', moneda: '' })
  const margenActual = margen ?? config.margenReventaPct ?? 40
  const margenGuardado = config.margenReventaPct ?? 40
  const cambioPendiente = Number(margenActual) !== Number(margenGuardado)
  const propuesta = p => prepararVentaInventario(p, 1, 'uso', margenGuardado)
  const seleccionado = productos.find(p => p.id === Number(venta.productoId))
  const cantidad = Number(venta.cantidad)
  const precio = prepararVentaInventario(seleccionado, cantidad, venta.unidadVenta, margenGuardado)
  const monedaPago = monedaMetodoPago(cobro.metodo) || cobro.moneda
  let cobroValido = null, errorCobro = ''
  if (cobro.opcion === 'ahora' && precio) {
    try {
      cobroValido = calcularCobro({ modo: 'completo', metodo: cobro.metodo, monedaPago,
        tasa: venta.tasa }, precio.total)
    } catch (error) { errorCobro = error.message }
  }

  async function guardarMargen() {
    if (!(Number(margenActual) > 0 && Number(margenActual) < 100)) return setMensaje('El margen debe estar entre 0 y 100 %.')
    try {
      await db.config.update('general', { margenReventaPct: Number(margenActual) })
      setMensaje('Margen guardado. Los precios se calcularon nuevamente desde Inventario.')
    } catch (error) { setMensaje(error.message) }
  }

  async function guardarVenta() {
    if (enviando.current || ventaPorRevisar || !precio || (cobro.opcion === 'ahora' && !cobroValido)) return
    enviando.current = true
    setMensaje('')
    setOcupado(true)
    let creada = null
    try {
      creada = await registrarVentaReventa(venta)
      let estadoCobro = null
      if (cobro.opcion === 'ahora') {
        estadoCobro = await guardarCobro(creada.id, {
          fecha: venta.fecha, metodo: cobro.metodo, monedaPago, tasa: venta.tasa,
          tipoTasa: venta.tipoTasa, tasaDetalle: venta.tasaDetalle,
          modo: 'completo', saldoEsperado: precio.total, idOperacion: crypto.randomUUID(),
        })
      }
      setVenta({ productoId: '', unidadVenta: 'uso', cantidad: null, cliente: '', fecha: hoy(),
        tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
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
      <thead><tr><th>Artículo</th><th className="num">Stock</th><th className="num">Costo por unidad</th><th className="num">Precio al detal</th><th className="num">Ganancia por unidad</th></tr></thead>
      <tbody>{productos.map(p => { const s = propuesta(p); return <tr key={p.id}>
        <td>{p.nombre}</td><td className="num">{num(p.stock)} {p.unidadUso}</td>
        <td className="num">{Number(p.costoPromedio) > 0 ? usd(p.costoPromedio) : 'Sin costo registrado'}</td>
        <td className="num">{s ? usd(s.precioUnitario) : 'Pendiente'}</td>
        <td className="num">{s ? usd(s.gananciaUnitario) : '—'}</td></tr> })}
        {!productos.length && <tr><td colSpan={5}>Todavía no hay artículos. Registra la compra en Inventario.</td></tr>}</tbody></table></div>
    </div>
    <div className="tarjeta"><h2>Registrar venta</h2><div className="fila">
      <Selector label="Artículo de Inventario" valor={venta.productoId} vacio="Elegir artículo" onCambio={v => setVenta(x => ({...x,productoId:v,unidadVenta:'uso'}))}
        opciones={productos.map(p => ({ value:p.id, label:`${p.nombre} · ${num(p.stock)} ${p.unidadUso} disponibles` }))} />
      {seleccionado && <Selector label="Vender por" valor={venta.unidadVenta} onCambio={v => setVenta(x => ({...x,unidadVenta:v}))}
        opciones={[{value:'uso',label:seleccionado.unidadUso || 'unidad'},
          ...(Number(seleccionado.factor) > 1 ? [{value:'compra',label:seleccionado.unidadCompra || 'paquete'}] : [])]} />}
      <Campo label={`Cantidad (${venta.unidadVenta === 'compra' ? seleccionado?.unidadCompra || 'paquetes' : seleccionado?.unidadUso || 'unidades'})`} tipo="number" valor={venta.cantidad} onCambio={v => setVenta(x => ({...x,cantidad:v}))} />
      <Campo label="Cliente (opcional)" valor={venta.cliente} onCambio={v => setVenta(x => ({...x,cliente:v}))} />
      <Campo label="Fecha" tipo="date" valor={venta.fecha} onCambio={v => setVenta(x => ({...x,fecha:v,tasa:null,tasaDetalle:null,tasaBorrador:{}}))} />
    </div>
      <TasaOperacion valor={venta} fecha={venta.fecha} montoUsd={precio?.total} opcional={false}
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
      {precio && <p>Precio por {precio.unidad}: <strong>{usd(precio.precioUnitario)}</strong>
        {equivalenteBs(precio.precioUnitario, venta.tasa) != null && <> / <strong>{bs(equivalenteBs(precio.precioUnitario, venta.tasa))}</strong></>}
        {' · '}Venta: <strong>{usd(precio.total)}</strong>
        {equivalenteBs(precio.total, venta.tasa) != null && <> / <strong>{bs(equivalenteBs(precio.total, venta.tasa))}</strong></>}
        {' · '}Ganancia estimada: {usd(precio.total - precio.costoTotal)} · Salen {num(precio.unidadesUso)} {seleccionado.unidadUso} del inventario.</p>}
      {cobro.opcion === 'ahora' && precio && <p className={errorCobro ? 'pendiente' : 'ayuda'}>
        {errorCobro || `Se registrará el cobro completo de ${monedaPago === 'Bs' ? bs(cobroValido.importePago) : usd(cobroValido.importePago)} con ${cobro.metodo}.`}</p>}
      <button onClick={guardarVenta} disabled={ocupado || !!ventaPorRevisar || !precio || !(Number(venta.tasa) > 0) ||
        precio.unidadesUso > Number(seleccionado.stock) || (cobro.opcion === 'ahora' && !cobroValido)}>
        {ocupado ? 'Guardando…' : cobro.opcion === 'ahora' ? 'Registrar venta y cobro' : 'Registrar venta pendiente'}</button>
      {ventaPorRevisar && <p className="pendiente">Esta venta ya se guardó. <Link to={'/pedidos/' + ventaPorRevisar.id}>Revisa el pedido y el cobro</Link> antes de iniciar otra.</p>}
      {ventaPorRevisar && <button className="sec" onClick={() => {
        setVentaPorRevisar(null)
        setVenta({ productoId: '', unidadVenta: 'uso', cantidad: null, cliente: '', fecha: hoy(),
          tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
        setCobro({ opcion: 'ahora', metodo: '', moneda: '' })
        setMensaje('')
      }}>Iniciar otra venta</button>}
      <p className="ayuda">La tasa elegida queda guardada con la venta. Si eliges cobrar ahora, se usa también en ese cobro. En modo nube el cobro puede quedar pendiente de confirmación.</p>
    </div>
    <div className="tarjeta"><h2>Ventas al detal registradas</h2><div className="tabla-scroll"><table>
      <thead><tr><th>Fecha</th><th>Artículo</th><th>Cliente</th><th className="num">Venta USD / Bs</th><th className="num">Ganancia estimada</th><th></th></tr></thead>
      <tbody>{[...ventas].reverse().map(v => <tr key={v.id}><td>{v.fecha}</td><td>{v.items?.[0]?.descripcion}</td><td>{v.cliente || '—'}</td>
        <td className="num">{usd(v.total)}{v.totalBs != null && <> / {bs(v.totalBs)}</>}</td><td className="num">{usd(v.ganancia)}</td><td><Link to={'/pedidos/' + v.id}>Ver y cobrar</Link></td></tr>)}
        {!ventas.length && <tr><td colSpan={6}>Todavía no hay ventas al detal.</td></tr>}</tbody></table></div>
    </div>
    {mensaje && <p role="status" className="tarjeta">{mensaje}</p>}
  </>
}
