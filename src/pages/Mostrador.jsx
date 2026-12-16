import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, crearVentaMostrador } from '../db.js'
import { Campo, Selector, useConfig } from '../components/ui.jsx'
import { calcularMostrador } from '../lib/mostrador.js'
import { equivalenteBs } from '../lib/pagos.js'
import { resumenSaldoPedido } from '../lib/cuentas-cobrar.js'
import { hoy, usd, bs } from '../lib/format.js'
import TasaOperacion from '../components/TasaOperacion.jsx'
import AbonoForm from '../components/AbonoForm.jsx'

export default function Mostrador() {
  const config = useConfig()
  const productos = useLiveQuery(() => db.productos.orderBy('nombre').toArray(), [], [])
  const plantillas = useLiveQuery(() => db.plantillas.orderBy('nombre').toArray(), [], [])
  const activos = useLiveQuery(() => db.activos.toArray(), [], [])
  const [items, setItems] = useState([])
  const [productoId, setProductoId] = useState('')
  const [plantillaId, setPlantillaId] = useState('')
  const [venta, setVenta] = useState({cliente:'',fecha:hoy(),tasa:null,tipoTasa:'bcv_usd',tasaDetalle:null})
  const [aplicarIva, setAplicarIva] = useState(false)
  const [pedidoId, setPedidoId] = useState(null)
  const [cobrar, setCobrar] = useState(false)
  const [ocupado, setOcupado] = useState(false)
  const [error, setError] = useState('')
  const pedido = useLiveQuery(() => pedidoId ? db.pedidos.get(pedidoId) : null,[pedidoId])
  const cobroPendiente = useLiveQuery(() => pedidoId ? db.cobrosPendientes.get(pedidoId) : null,[pedidoId])
  const datos = {productos:productos || [],plantillas:plantillas || [],activos:activos || [],config}
  let propuesta = null, fallo = ''
  if (productos && plantillas && activos && items.length) {
    try { propuesta = calcularMostrador(items,datos,aplicarIva) }
    catch (e) { fallo = e.message }
  }
  const cambiar = (indice,cambios) => {setItems(xs => xs.map((x,i) => i === indice ? {...x,...cambios} : x));setError('')}
  const totalBs = propuesta && equivalenteBs(propuesta.total,venta.tasa)

  async function guardar() {
    if (!propuesta || ocupado || pedidoId) return
    if (propuesta.pierdeDinero && !confirm('Una línea está por debajo del costo estimado. ¿Registrar la venta?')) return
    setOcupado(true);setError('')
    try {
      const id = await crearVentaMostrador({...venta,items,aplicarIva,totalEsperado:propuesta.total,costoEsperado:propuesta.costo})
      setPedidoId(id);setCobrar(true)
    } catch (e) {setError(e.message)}
    finally {setOcupado(false)}
  }

  return <>
    <div className="encabezado"><div><h1>Mostrador</h1><p>Productos y servicios en un mismo pedido. Después cobra en uno o varios métodos.</p></div>
      <Link className="boton sec" to="/plantillas">Configurar servicios</Link></div>
    {!pedidoId ? <div className="tarjeta">
      <div className="fila"><Selector label="Producto de Inventario" valor={productoId} vacio="Elige un producto" onCambio={setProductoId}
        opciones={(productos || []).filter(p => !p.archivado).map(p => ({value:String(p.id),label:p.nombre}))} />
        <button className="sec" disabled={!productoId} onClick={() => {
          if (items.some(x => x.tipo === 'producto' && Number(x.productoId) === Number(productoId))) return setError('Ese producto ya está en el carrito; cambia su cantidad.')
          setItems(xs => [...xs,{tipo:'producto',productoId:Number(productoId),cantidad:1,unidadVenta:'uso'}]);setProductoId('');setError('')
        }}>Añadir producto</button></div>
      <div className="fila"><Selector label="Servicio" valor={plantillaId} vacio="Elige una plantilla" onCambio={setPlantillaId}
        opciones={(plantillas || []).map(p => ({value:String(p.id),label:p.descripcion || p.nombre}))} />
        <button className="sec" disabled={!plantillaId} onClick={() => {
          if (items.some(x => x.tipo === 'servicio' && Number(x.plantillaId) === Number(plantillaId))) return setError('Ese servicio ya está en el carrito; cambia su cantidad.')
          setItems(xs => [...xs,{tipo:'servicio',plantillaId:Number(plantillaId),cantidad:1}]);setPlantillaId('');setError('')
        }}>Añadir servicio</button></div>
      {items.map((x,i) => {const p = x.tipo === 'producto' ? productos?.find(y => y.id === Number(x.productoId)) : plantillas?.find(y => y.id === Number(x.plantillaId))
        return <div className="fila subtabla" key={x.tipo + ':' + (x.productoId || x.plantillaId)}>
          <strong>{p?.nombre || p?.descripcion}</strong>
          {x.tipo === 'producto' && Number(p?.factor) > 1 && <Selector label="Unidad" valor={x.unidadVenta} onCambio={v => cambiar(i,{unidadVenta:v})}
            opciones={[{value:'uso',label:p.unidadUso},{value:'compra',label:p.unidadCompra}]} />}
          <Campo label={`Cantidad (${x.tipo === 'servicio' ? p?.unidadTarifa || 'unidad' : x.unidadVenta === 'compra' ? p?.unidadCompra : p?.unidadUso || 'unidad'})`}
            tipo="number" valor={x.cantidad} onCambio={v => cambiar(i,{cantidad:v})} />
          <button className="sec mini" onClick={() => setItems(xs => xs.filter((_,j) => j !== i))}>Quitar</button>
        </div>})}
      <label className="campo"><span>Calcular IVA según cada renglón</span><input type="checkbox" checked={aplicarIva} onChange={e => setAplicarIva(e.target.checked)} /></label>
      <div className="fila"><Campo label="Fecha" tipo="date" valor={venta.fecha} onCambio={fecha => setVenta(x => ({...x,fecha}))} />
        <Campo label="Cliente (opcional)" valor={venta.cliente} onCambio={cliente => setVenta(x => ({...x,cliente}))} /></div>
      <TasaOperacion valor={venta} fecha={venta.fecha} montoUsd={propuesta?.total} onCambio={v => setVenta(x => ({...x,...v}))} />
      {propuesta && <><table><thead><tr><th>Renglón</th><th className="num">Venta</th><th className="num">IVA</th><th className="num">Costo</th></tr></thead><tbody>
        {propuesta.lineas.map((l,i) => <tr key={i}><td>{l.cantidad} × {l.descripcion}</td><td className="num">{usd(l.base)}</td>
          <td className="num">{usd(l.iva)}</td><td className="num">{usd(l.costo)}</td></tr>)}
      </tbody></table><p><strong>Total: {usd(propuesta.total)}</strong>{totalBs != null && ` / ${bs(totalBs)}`}
        {' · '}Costo: {usd(propuesta.costo)} · Ganancia estimada antes de IVA: {usd(propuesta.ganancia)}</p>
        {propuesta.pierdeDinero && <p className="pendiente">Una línea está por debajo del costo.</p>}</>}
      {(fallo || error) && <p className="pendiente" role="alert">{fallo || error}</p>}
      <button disabled={!propuesta || !(Number(venta.tasa) > 0) || ocupado} onClick={guardar}>{ocupado ? 'Guardando…' : 'Registrar pedido y cobrar'}</button>
    </div> : <div className="tarjeta">
      <h2>Venta registrada</h2><p><Link to={'/pedidos/' + pedidoId}>Ver pedido #{pedido?.numero || pedidoId}</Link></p>
      {pedido && <><p>Total {usd(pedido.total)} · Pendiente {usd(resumenSaldoPedido(pedido)?.pendiente)}</p>
        {(pedido.abonos || []).filter(a => !a.anulado).map((a,i) => <p key={a.idOperacion || i}>{a.metodo}: {usd(a.monto)}{a.montoBs != null && ` / ${bs(a.montoBs)}`}</p>)}
        {cobroPendiente && <p className="pendiente">Hay un cobro pendiente de confirmación. Revísalo en el pedido antes de cobrar otra vez.</p>}
        {(resumenSaldoPedido(pedido)?.pendiente ?? 0) > .005 && !cobroPendiente && <><p className="ayuda">Para pago mixto, registra un abono parcial y luego otro método. Cada cobro conserva su propia tasa.</p>
          <button onClick={() => setCobrar(true)}>Registrar otro cobro</button></>}
        {cobrar && !cobroPendiente && <AbonoForm pedido={pedido} metodos={config.metodosPago || []} rapido onCerrar={() => setCobrar(false)} />}</>}
      <button className="sec" onClick={() => {setPedidoId(null);setItems([]);setCobrar(false);setVenta({cliente:'',fecha:hoy(),tasa:null,tipoTasa:'bcv_usd',tasaDetalle:null})}}>Nueva venta</button>
    </div>}
  </>
}
