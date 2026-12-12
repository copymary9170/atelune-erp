import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, crearVentaRapidaServicio } from '../db.js'
import { Campo, Selector, useConfig } from '../components/ui.jsx'
import { calcularCotizacionRapida } from '../lib/cotizaciones.js'
import { usd } from '../lib/format.js'

export default function VentaRapida() {
  const navigate = useNavigate()
  const config = useConfig()
  const plantillas = useLiveQuery(() => db.plantillas.orderBy('nombre').toArray(), [], [])
  const productos = useLiveQuery(() => db.productos.toArray(), [], [])
  const activos = useLiveQuery(() => db.activos.toArray(), [], [])
  const [plantillaId, setPlantillaId] = useState('')
  const [cantidad, setCantidad] = useState('1')
  const [cliente, setCliente] = useState('')
  const [error, setError] = useState('')
  const [guardando, setGuardando] = useState(false)
  const plantilla = plantillas?.find(p => p.id === Number(plantillaId))
  const calculo = plantilla && productos && activos
    ? calcularCotizacionRapida(plantilla, Number(cantidad), { productos, activos, config }) : null

  async function vender() {
    if (guardando || !calculo?.cotizacion) return
    setGuardando(true); setError('')
    try {
      const id = await crearVentaRapidaServicio({ plantillaId, cantidad, precioVisto:calculo.cotizacion.calculo.total, cliente })
      navigate('/pedidos/' + id)
    } catch (e) { setError(e.message) }
    finally { setGuardando(false) }
  }

  return <>
    <div className="encabezado"><div><h1>Venta rápida de servicios</h1>
      <p>Elige un servicio ya configurado. Se crea un pedido entregado; registra el cobro allí con su método y tasa.</p></div>
      <Link className="boton sec" to="/plantillas">Configurar servicios</Link></div>
    <div className="tarjeta"><div className="fila">
      <Selector label="Servicio" valor={plantillaId} vacio="Elige una plantilla" onCambio={v => { setPlantillaId(v); setError('') }}
        opciones={(plantillas || []).map(p => ({ value:String(p.id), label:p.descripcion || p.nombre }))} />
      <Campo label={`Cantidad (${plantilla?.unidadTarifa || 'unidades'})`} tipo="number" valor={cantidad} onCambio={setCantidad} />
      <Campo label="Cliente (opcional)" valor={cliente} onCambio={setCliente} />
    </div>
      {calculo?.cotizacion && <p>{plantilla?.tarifaUnidad ? 'Tarifa del catálogo' : 'Precio calculado'}: <strong>{usd(calculo.cotizacion.calculo.total)}</strong>
        {' · '}Costo estimado: {usd(calculo.cotizacion.calculo.costoTotal)}
        {calculo.cotizacion.calculo.total < calculo.cotizacion.calculo.costoTotal && <strong className="pendiente"> · Precio por debajo del costo</strong>}</p>}
      {calculo?.cotizacion?.items?.[0]?.materiales?.length > 0 && <p className="ayuda">Se descontarán los materiales de esta venta al registrarla.</p>}
      {!!calculo?.avisos?.length && <p role="alert" className="pendiente">{calculo.avisos.join(' ')}</p>}
      {error && <p role="alert" className="pendiente">{error}</p>}
      <button disabled={guardando || !calculo?.cotizacion} onClick={vender}>{guardando ? 'Guardando…' : 'Registrar venta y abrir cobro'}</button>
      <p className="ayuda">Documento interno de venta. Atelune no emite una factura fiscal.</p>
    </div>
  </>
}
