import { useState } from 'react'
import { Link } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, registrarVentaReventa } from '../db.js'
import { Campo, Selector, useConfig } from '../components/ui.jsx'
import { sugerirPrecioDetal } from '../lib/precio-detal.js'
import { hoy, usd, num } from '../lib/format.js'

export default function Reventa() {
  const config = useConfig()
  const productos = useLiveQuery(() => db.productos.where('tipo').equals('reventa').toArray(), [], [])
  const ventas = useLiveQuery(() => db.pedidos.filter(p => p.origen === 'reventa_directa').toArray(), [], [])
  const [margen, setMargen] = useState(null)
  const [venta, setVenta] = useState({ productoId: '', cantidad: null, cliente: '', fecha: hoy() })
  const [mensaje, setMensaje] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const margenActual = margen ?? config.margenReventaPct ?? 40
  const margenGuardado = config.margenReventaPct ?? 40
  const cambioPendiente = Number(margenActual) !== Number(margenGuardado)
  const propuesta = p => p && Number(p.costoPromedio) > 0
    ? sugerirPrecioDetal(p.costoPromedio, 1, margenGuardado) : null
  const seleccionado = productos.find(p => p.id === Number(venta.productoId))
  const precio = propuesta(seleccionado)
  const cantidad = Number(venta.cantidad)

  async function guardarMargen() {
    if (!(Number(margenActual) > 0 && Number(margenActual) < 100)) return setMensaje('El margen debe estar entre 0 y 100 %.')
    try {
      await db.config.update('general', { margenReventaPct: Number(margenActual) })
      setMensaje('Margen guardado. Los precios se calcularon nuevamente desde Inventario.')
    } catch (error) { setMensaje(error.message) }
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

  return <>
    <div className="encabezado"><div><h1>Venta al detal</h1>
      <p>Las compras, proveedores, delivery y existencias se registran en <Link to="/inventario">Inventario</Link>. Este módulo lee esos datos para calcular y registrar la venta.</p></div></div>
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
        {!productos.length && <tr><td colSpan={5}>Todavía no hay artículos de reventa. Registra la compra en Inventario.</td></tr>}</tbody></table></div>
    </div>
    <div className="tarjeta"><h2>Registrar venta</h2><div className="fila">
      <Selector label="Artículo de Inventario" valor={venta.productoId} vacio="Elegir artículo" onCambio={v => setVenta(x => ({...x,productoId:v}))}
        opciones={productos.map(p => ({ value:p.id, label:`${p.nombre} · ${num(p.stock)} disponibles` }))} />
      <Campo label="Unidades vendidas" tipo="number" valor={venta.cantidad} onCambio={v => setVenta(x => ({...x,cantidad:v}))} />
      <Campo label="Cliente (opcional)" valor={venta.cliente} onCambio={v => setVenta(x => ({...x,cliente:v}))} />
      <Campo label="Fecha" tipo="date" valor={venta.fecha} onCambio={v => setVenta(x => ({...x,fecha:v}))} />
    </div>
      {precio && cantidad > 0 && <p>Precio por unidad: <strong>{usd(precio.precioUnitario)}</strong> · Venta: <strong>{usd(precio.precioUnitario * cantidad)}</strong> · Ganancia estimada: {usd((precio.precioUnitario - seleccionado.costoPromedio) * cantidad)}</p>}
      <button onClick={guardarVenta} disabled={ocupado || !precio || !(cantidad > 0)}>Registrar venta</button>
      <p className="ayuda">Descuenta inventario y crea un pedido entregado. El cobro se registra desde el pedido.</p>
    </div>
    <div className="tarjeta"><h2>Ventas al detal registradas</h2><div className="tabla-scroll"><table>
      <thead><tr><th>Fecha</th><th>Artículo</th><th>Cliente</th><th className="num">Venta</th><th className="num">Ganancia estimada</th><th></th></tr></thead>
      <tbody>{[...ventas].reverse().map(v => <tr key={v.id}><td>{v.fecha}</td><td>{v.items?.[0]?.descripcion}</td><td>{v.cliente || '—'}</td>
        <td className="num">{usd(v.total)}</td><td className="num">{usd(v.ganancia)}</td><td><Link to={'/pedidos/' + v.id}>Ver y cobrar</Link></td></tr>)}
        {!ventas.length && <tr><td colSpan={6}>Todavía no hay ventas al detal.</td></tr>}</tbody></table></div>
    </div>
    {mensaje && <p role="status" className="tarjeta">{mensaje}</p>}
  </>
}
