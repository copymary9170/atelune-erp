import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, registrarCompraReventa, registrarVentaReventa } from '../db.js'
import { Campo, Selector, SelectorPago, useConfig } from '../components/ui.jsx'
import { calcularCompra } from '../lib/compras.js'
import { sugerirPrecioDetal } from '../lib/precio-detal.js'
import { monedaMetodoPago } from '../lib/pagos.js'
import { hoy, usd, bs, num } from '../lib/format.js'
import TasaOperacion from '../components/TasaOperacion.jsx'

const articuloVacio = () => ({ productoId: '', nombre: '', cantidad: null, importeFactura: null })

export default function Reventa() {
  const config = useConfig()
  const productos = useLiveQuery(() => db.productos.where('tipo').equals('reventa').toArray(), [], [])
  const proveedores = useLiveQuery(() => db.proveedores.orderBy('nombre').toArray(), [], [])
  const ventas = useLiveQuery(() => db.pedidos.filter(p => p.origen === 'reventa_directa').toArray(), [], [])
  const [margen, setMargen] = useState(null)
  const [compra, setCompra] = useState({ fecha: hoy(), proveedorId: '', proveedorNombre: '', referencia: '',
    monedaFactura: 'USD', monedaPago: '', pagadoCon: '', delivery: null, reparto: 'costo',
    tasa: null, tipoTasa: 'bcv_usd', tasaDetalle: null })
  const [articulos, setArticulos] = useState([articuloVacio()])
  const [venta, setVenta] = useState({ productoId: '', cantidad: null, cliente: '', fecha: hoy() })
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const margenActual = margen ?? config.margenReventaPct ?? 40
  const cambiaCompra = (campo, valor) => { setMensaje(''); setCompra(c => ({ ...c, [campo]: valor })) }
  const cambiaArticulo = (i, campo, valor) => setArticulos(ls => ls.map((a, j) => j === i ? { ...a, [campo]: valor } : a))
  const producto = id => productos.find(p => p.id === Number(id))
  const pagoFijo = monedaMetodoPago(compra.pagadoCon)
  let factura, errorFactura
  try { factura = calcularCompra({ ...compra, importes: articulos.map(a => a.importeFactura) }) }
  catch (error) { errorFactura = error.message }

  async function guardarMargen() {
    if (!(Number(margenActual) > 0 && Number(margenActual) < 100)) return setMensaje('El margen debe estar entre 0 y 100 %.')
    await db.config.update('general', { margenReventaPct: Number(margenActual) })
    setMensaje('Margen de reventa guardado. Los precios existentes se recalculan al registrar una nueva compra.')
  }

  async function guardarCompra() {
    setMensaje('')
    setOcupado(true)
    try {
      await registrarCompraReventa({ ...compra, articulos, margenPct: Number(margenActual) })
      setArticulos([articuloVacio()])
      setCompra(c => ({ ...c, referencia: '', delivery: null }))
      setMensaje('Compra registrada. Atelune creó los artículos nuevos y calculó sus precios al detal.')
    } catch (error) { setMensaje(error.message) }
    finally { setOcupado(false) }
  }

  async function guardarVenta() {
    setMensaje('')
    setOcupado(true)
    try {
      const { id, numero } = await registrarVentaReventa(venta)
      setVenta({ productoId: '', cantidad: null, cliente: '', fecha: hoy() })
      setMensaje(<>Venta registrada como <Link to={'/pedidos/' + id}>pedido #{numero}</Link>. Abre el pedido para registrar el cobro.</>)
    } catch (error) { setMensaje(error.message) }
    finally { setOcupado(false) }
  }

  const seleccionado = producto(venta.productoId)
  const totalVenta = seleccionado && Number(venta.cantidad) > 0 ? Number(seleccionado.precioVenta) * Number(venta.cantidad) : null
  const gananciaVenta = seleccionado && totalVenta != null ? totalVenta - Number(seleccionado.costoPromedio) * Number(venta.cantidad) : null

  return <>
    <div className="encabezado"><div><h1>Compra y venta al detal</h1>
      <p>Compra artículos listos para vender. Atelune calcula el precio y registra la venta sin cotización ni producción.</p></div></div>
    <div className="tarjeta">
      <h2>Regla de precio</h2>
      <div className="fila"><Campo label="Margen sobre la venta (%)" tipo="number" valor={margenActual} onCambio={setMargen} />
        <div className="campo auto"><label>&nbsp;</label><button className="sec" onClick={guardarMargen}>Guardar margen</button></div></div>
      <p className="ayuda">Por defecto 40 %: si un artículo cuesta $6 con delivery, el precio sugerido es $10 y la ganancia es $4. El precio se redondea hacia arriba al centavo.</p>
    </div>
    <div className="tarjeta">
      <h2>1. Comprar al distribuidor o proveedor</h2>
      <div className="fila">
        <Campo label="Fecha" tipo="date" valor={compra.fecha} onCambio={v => cambiaCompra('fecha', v)} />
        <Selector label="Proveedor guardado" valor={compra.proveedorId} onCambio={v => cambiaCompra('proveedorId', v)} vacio="Otro o sin proveedor" opciones={proveedores.map(p => ({ value: p.id, label: p.nombre }))} />
        {!compra.proveedorId && <Campo label="Distribuidor o tienda (opcional)" valor={compra.proveedorNombre} onCambio={v => cambiaCompra('proveedorNombre', v)} />}
        <Campo label="Factura o referencia" valor={compra.referencia} onCambio={v => cambiaCompra('referencia', v)} />
        <Selector label="Moneda de factura" valor={compra.monedaFactura} onCambio={v => cambiaCompra('monedaFactura', v)} opciones={[{value:'USD',label:'USD'},{value:'Bs',label:'Bs'}]} />
      </div>
      {articulos.map((a, i) => {
        const p = producto(a.productoId)
        const cantidad = Number(a.cantidad)
        const costo = factura?.lineas[i]?.costoTotalUsd
        const promedio = p && cantidad > 0 && costo != null
          ? (Number(p.stock) * Number(p.costoPromedio) + costo) / (Number(p.stock) + cantidad) : cantidad > 0 ? costo / cantidad : null
        const propuesta = promedio != null ? sugerirPrecioDetal(promedio, 1, margenActual) : null
        return <div className="subtabla" key={i}>
          <div className="fila">
            <Selector label="Artículo guardado" valor={a.productoId} vacio="Artículo nuevo" onCambio={v => cambiaArticulo(i, 'productoId', v)} opciones={productos.map(x => ({value:x.id,label:x.nombre}))} />
            {!a.productoId && <Campo label="Nombre del artículo nuevo" valor={a.nombre} onCambio={v => cambiaArticulo(i, 'nombre', v)} placeholder="Ej.: papel de regalo navideño" />}
            <Campo label="Unidades" tipo="number" valor={a.cantidad} onCambio={v => cambiaArticulo(i, 'cantidad', v)} />
            <Campo label={`Importe de estos artículos (${compra.monedaFactura})`} tipo="number" valor={a.importeFactura} onCambio={v => cambiaArticulo(i, 'importeFactura', v)} />
            <div className="campo auto"><label>&nbsp;</label><button className="peligro mini" disabled={articulos.length === 1} onClick={() => setArticulos(articulos.filter((_, j) => i !== j))}>Quitar</button></div>
          </div>
          {propuesta && <p className="ayuda">Costo con delivery: {usd(costo)} · Costo promedio por unidad: {usd(promedio)} · <strong>Precio al detal: {usd(propuesta.precioUnitario)}</strong> · Venta del lote: {usd(propuesta.precioUnitario * cantidad)} · Ganancia estimada: {usd((propuesta.precioUnitario - promedio) * cantidad)} · Margen real: {num(propuesta.margenRealPct, 2)} %</p>}
        </div>
      })}
      <button className="sec mini" onClick={() => setArticulos([...articulos, articuloVacio()])}>+ Otro artículo</button>
      <div className="fila">
        <Campo label={`Delivery total (${compra.monedaFactura})`} tipo="number" valor={compra.delivery} onCambio={v => cambiaCompra('delivery', v)} />
        {articulos.length > 1 && <Selector label="Distribuir delivery" valor={compra.reparto} onCambio={v => cambiaCompra('reparto', v)} opciones={[{value:'costo',label:'Según costo'},{value:'igual',label:'Por partes iguales'}]} />}
        <SelectorPago valor={compra.pagadoCon} onCambio={v => setCompra(c => ({...c,pagadoCon:v,monedaPago:''}))} metodos={config.metodosPago || []} />
        {compra.pagadoCon && !pagoFijo && !['credito','aporte'].includes(compra.pagadoCon) && <Selector label="Moneda de pago" valor={compra.monedaPago} vacio="Elegir" onCambio={v => cambiaCompra('monedaPago', v)} opciones={[{value:'USD',label:'USD'},{value:'Bs',label:'Bs'}]} />}
      </div>
      <TasaOperacion valor={compra} fecha={compra.fecha} opcional={compra.monedaFactura !== 'Bs' && pagoFijo !== 'Bs' && compra.monedaPago !== 'Bs'} onCambio={v => setCompra(c => ({...c,...v}))} />
      {factura ? <p>Total factura: <strong>{compra.monedaFactura === 'Bs' ? bs(factura.totalFactura) : usd(factura.totalFactura)}</strong> · Costo total: {usd(factura.totalUsd)}</p> : <p className="ayuda">{errorFactura}</p>}
      <button onClick={guardarCompra} disabled={ocupado || !factura}>Registrar compra y calcular precios</button>
    </div>
    <div className="tarjeta">
      <h2>2. Vender al detal</h2>
      <div className="fila">
        <Selector label="Artículo" valor={venta.productoId} vacio="Elegir artículo" onCambio={v => setVenta(x => ({...x,productoId:v}))} opciones={productos.map(p => ({value:p.id,label:`${p.nombre} · ${num(p.stock)} disponibles · ${Number(p.precioVenta)>0 ? usd(p.precioVenta) : 'precio pendiente'}`}))} />
        <Campo label="Unidades vendidas" tipo="number" valor={venta.cantidad} onCambio={v => setVenta(x => ({...x,cantidad:v}))} />
        <Campo label="Cliente (opcional)" valor={venta.cliente} onCambio={v => setVenta(x => ({...x,cliente:v}))} />
        <Campo label="Fecha" tipo="date" valor={venta.fecha} onCambio={v => setVenta(x => ({...x,fecha:v}))} />
      </div>
      {totalVenta != null && <p>Precio por unidad: <strong>{usd(seleccionado.precioVenta)}</strong> · Venta: <strong>{usd(totalVenta)}</strong> · Ganancia estimada: {usd(gananciaVenta)}</p>}
      <button onClick={guardarVenta} disabled={ocupado || !seleccionado}>Registrar venta</button>
      <p className="ayuda">La venta descuenta el inventario y aparece en pedidos, cuentas por cobrar y contabilidad. Puedes registrar su pago desde el pedido.</p>
    </div>
    <div className="tarjeta"><h2>Ventas al detal registradas</h2>
      <div className="tabla-scroll"><table><thead><tr><th>Fecha</th><th>Artículo</th><th>Cliente</th><th className="num">Venta</th><th className="num">Ganancia estimada</th><th></th></tr></thead>
        <tbody>{[...ventas].reverse().map(v => <tr key={v.id}><td>{v.fecha}</td><td>{v.items?.[0]?.descripcion}</td><td>{v.cliente || '—'}</td>
          <td className="num">{usd(v.total)}</td><td className="num">{usd(v.ganancia)}</td><td><Link to={'/pedidos/' + v.id}>Ver y cobrar</Link></td></tr>)}
          {!ventas.length && <tr><td colSpan={6}>Todavía no hay ventas al detal.</td></tr>}</tbody></table></div>
    </div>
    {mensaje && <p role="status" className="tarjeta">{mensaje}</p>}
  </>
}
