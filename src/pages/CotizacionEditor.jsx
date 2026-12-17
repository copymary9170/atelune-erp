import { useEffect, useMemo, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import { useLiveQuery } from 'dexie-react-hooks'
import { db, crearPedidoDesdeCotizacion, codigoPedido, duplicarCotizacion } from '../db.js'
import { escalasInvalidas } from '../lib/escalas-cotizaciones.js'
import { Avisos, Campo, Selector } from '../components/ui.jsx'
import ItemEditor from '../components/ItemEditor.jsx'
import ComparadorCantidades from '../components/ComparadorCantidades.jsx'
import TasaOperacion from '../components/TasaOperacion.jsx'
import { useDatosCalculo } from './Plantillas.jsx'
import { ESTADOS, codigo } from './Cotizaciones.jsx'
import { calcularCotizacion, avisosCotizacion, faltantesDeCosto, tarifaInvalida } from '../lib/calc.js'
import { faltantesParaPedido } from '../lib/reservas-materiales.js'
import { usd, bs, pct, num } from '../lib/format.js'
import { TIPOS_TASA } from '../lib/tasas-multiples.js'
import { itemDesdePlantilla, itemVacio, resumenCalculo } from '../lib/cotizaciones.js'

export default function CotizacionEditor() {
  const { id } = useParams()
  const navigate = useNavigate()
  const guardada = useLiveQuery(() => db.cotizaciones.get(Number(id)).then((x) => x ?? null), [id])
  const plantillas = useLiveQuery(() => db.plantillas.orderBy('nombre').toArray(), [], [])
  const datos = useDatosCalculo()
  const clientes = useLiveQuery(() => db.clientes.orderBy('nombre').toArray(), [], [])
  const pedido = useLiveQuery(() => db.pedidos.where('cotizacionId').equals(Number(id)).first(), [id])
  const pedidosActivos = useLiveQuery(() => db.pedidos.toArray(), [], [])
  const [c, setC] = useState(null)
  const etiquetaTasa = TIPOS_TASA[c?.tasaDetalle?.tipo]?.nombre
  const [abierto, setAbierto] = useState(0)
  const [aviso, setAviso] = useState('')

  useEffect(() => { if (guardada && guardada.id === Number(id) && c?.id !== guardada.id) setC(guardada) }, [guardada, id, c])

  const r = useMemo(() => (c ? calcularCotizacion(c, datos) : null), [c, datos])
  const avisos = useMemo(() => (c ? avisosCotizacion(c, datos) : []), [c, datos])
  const faltantes = useMemo(() => (c ? faltantesDeCosto(c, datos) : []), [c, datos])
  const faltantesStock = useMemo(() => c ? faltantesParaPedido(c.items, datos.productos, pedidosActivos, datos.config) : [], [c, datos, pedidosActivos])
  const escalasConError = c?.items?.some(it => escalasInvalidas(it.escalasCantidad || [])) ?? false

  // Al navegar desde una cotización a su duplicado, no mostrar ni guardar
  // accidentalmente el estado del documento anterior durante la transición.
  if ((guardada === undefined && !c) || (c && c.id !== Number(id)))
    return <p className="muted">Cargando cotización…</p>
  if (!c) return <p>No se encontró la cotización.</p>

  const set = (k, v) => setC((x) => ({ ...x, [k]: v }))
  const setItem = (i, it) => set('items', c.items.map((x, j) => (j === i ? it : x)))
  const metodos = datos.config.metodosPago || []

  function agregar(plantillaId) {
    const p = plantillas.find((x) => x.id === Number(plantillaId))
    const nuevo = p ? itemDesdePlantilla(p) : itemVacio()
    set('items', [...c.items, nuevo])
    setAbierto(c.items.length)
  }

  async function guardar(siguiente) {
    if (c.items.some(tarifaInvalida)) { setAviso('Corrige la tarifa por unidad antes de guardar.'); return }
    if (r.ivaError) { setAviso(r.ivaError); return }
    if (escalasConError) { setAviso('Corrige los escalones por cantidad antes de guardar.'); return }
    await db.cotizaciones.put({ ...c, calculo: resumenCalculo(r) })
    setAviso('Guardada ✓')
    setTimeout(() => setAviso(''), 2000)
    if (siguiente) navigate(siguiente)
  }

  async function duplicar() {
    if (!confirm('¿Crear una nueva cotización borrador con estos datos? Se duplicará la última versión GUARDADA. Los cambios sin guardar no se copiarán.')) return
    try {
      const nuevaId = await duplicarCotizacion(c.id)
      navigate('/cotizaciones/' + nuevaId)
      setC(null)
    } catch (error) {
      setAviso(error?.message || 'No se pudo duplicar.')
    }
  }

  async function convertirEnPedido() {
    if (!c.items.length) return
    if (c.items.some(tarifaInvalida)) { setAviso('Corrige la tarifa por unidad antes de crear el pedido.'); return }
    if (r.ivaError) { setAviso(r.ivaError); return }
    if (/(?:\b(?:bs\.?|ves|bol[ií]var(?:es)?)\b|pago\s*m[oó]vil)/i.test(datos.config.metodosPago?.[c.metodoPagoIdx]?.nombre || '') && !(Number(c.tasa) > 0)) {
      setAviso('Selecciona una tasa completa antes de convertir un pedido que se cobrará en bolívares.')
      return
    }
    if (escalasConError) { setAviso('Corrige los escalones por cantidad antes de crear el pedido.'); return }
    await db.cotizaciones.put({ ...c, calculo: resumenCalculo(r) })
    const aviso = faltantes.length
      ? `ATENCIÓN: el costo está INCOMPLETO (${faltantes.join('; ')}). El pedido quedará marcado como «costo incompleto» y su utilidad será provisional hasta completar esos datos.\n\n`
      : ''
    if (!confirm(aviso + 'Se creará un pedido con estos trabajos y precios, y la cotización quedará como aprobada. ¿Continuar?')) return
    try {
      const pid = await crearPedidoDesdeCotizacion(c.id)
      navigate('/pedidos/' + pid)
    } catch (error) { setAviso(error.message) }
  }

  function elegirCliente(v) {
    const cl = clientes.find((x) => x.id === Number(v))
    setC((x) => ({
      ...x,
      clienteId: cl ? cl.id : null,
      cliente: cl ? cl.nombre : x.cliente,
      contactoCliente: cl ? [cl.telefono, cl.instagram].filter(Boolean).join(' · ') : x.contactoCliente,
    }))
  }

  async function guardarClienteNuevo() {
    if (!c.cliente?.trim()) return alert('Escribe primero el nombre del cliente.')
    const cid = await db.clientes.add({ nombre: c.cliente.trim(), telefono: c.contactoCliente || '' })
    setC((x) => ({ ...x, clienteId: cid }))
  }

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>{codigo(c.numero)}</h1>
          <p>Los cálculos usan los costos actuales de tu inventario y tus máquinas.</p>
        </div>
        <div className="acciones">
          {aviso && <span className="etiqueta-tipo ok">{aviso}</span>}
          <button className="sec" onClick={() => navigate('/cotizaciones')}>Volver</button>
          <button className="sec" onClick={duplicar}>Duplicar</button>
          <button className="sec" onClick={() => guardar(`/cotizaciones/${c.id}/imprimir`)} disabled={!c.items.length || escalasConError}>Ver / imprimir PDF</button>
          <button onClick={() => guardar()} disabled={escalasConError}>Guardar</button>
          {pedido
            ? <button className="sec" onClick={() => navigate('/pedidos/' + pedido.id)}>Ver {codigoPedido(pedido.numero)}</button>
            : <button onClick={convertirEnPedido} disabled={!c.items.length || escalasConError}>Convertir en pedido</button>}
        </div>
      </div>

      <div className="tarjeta">
        <div className="fila">
          <Selector label="Cliente registrado" valor={c.clienteId ?? ''} onCambio={elegirCliente} vacio="— Escribir a mano —"
            opciones={clientes.map((x) => ({ value: x.id, label: x.nombre }))} />
        </div>
        <div className="fila">
          <Campo label="Cliente" valor={c.cliente} onCambio={(v) => set('cliente', v)} />
          <Campo label="Contacto del cliente" valor={c.contactoCliente} onCambio={(v) => set('contactoCliente', v)} />
          <Campo className="auto" label="Fecha" tipo="date" valor={c.fecha} onCambio={(v) => set('fecha', v)} />
          <Selector className="auto" label="Estado" valor={c.estado} onCambio={(v) => set('estado', v)}
            opciones={Object.entries(ESTADOS).map(([value, label]) => ({ value, label }))} />
        </div>
        {!c.clienteId && c.cliente?.trim() && (
          <button className="sec mini" onClick={guardarClienteNuevo}>Guardar «{c.cliente.trim()}» como cliente</button>
        )}
      </div>

      {escalasConError && <p className="pendiente" role="alert">Corrige los descuentos por cantidad. No se podrá guardar ni convertir el pedido hasta que los escalones sean válidos.</p>}
      <Avisos lista={avisos} titulo="Para que el precio sea exacto, completa:" />
      {!!faltantesStock.length && !pedido && <div className="avisos" role="alert"><strong>Falta stock libre para aprobar esta cotización:</strong>
        <ul>{faltantesStock.map(f => <li key={f.productoId}>{f.nombre}: requiere {num(f.requerido)}, hay {num(f.libre)} libres</li>)}</ul>
        <p>Registra la compra o ajusta los materiales antes de convertirla en pedido.</p></div>}

      {c.items.map((it, i) => {
        const rr = r.renglones[i]
        return (
          <div className="tarjeta" key={i}>
            <div className="encabezado" style={{ marginBottom: abierto === i ? 14 : 0 }}>
              <div style={{ cursor: 'pointer', flex: 1 }} onClick={() => setAbierto(abierto === i ? -1 : i)}>
                <h3 style={{ marginBottom: 2 }}>{abierto === i ? '▾' : '▸'} {it.descripcion || `Trabajo ${i + 1}`}</h3>
                <span className="desglose">
                  {num(it.cantidad)} × {usd(rr.precioUnitario)} = <strong>{usd(rr.precio)}</strong> · costo {usd(rr.costo)} · margen base {num(rr.margenPct, 1)} %
                  {rr.descuentoCantidadPct > 0 && <span> · descuento cantidad {num(rr.descuentoCantidadPct)} %</span>}
                </span>
              </div>
              <button className="peligro mini" onClick={() => { if (confirm('¿Quitar este trabajo?')) set('items', c.items.filter((_, j) => j !== i)) }}>Quitar</button>
            </div>
            {abierto === i && (
              <>
                <ItemEditor item={it} onCambio={(v) => setItem(i, v)} {...datos} esCotizacion />
                <ComparadorCantidades cotizacion={c} indice={i} datos={datos} />
                <table className="resumen desglose" style={{ maxWidth: 520 }}>
                  <tbody>
                    <tr><td>Materiales (incluye merma {usd(rr.merma)})</td><td className="num">{usd(rr.materiales)}</td></tr>
                    <tr><td>Uso de máquinas</td><td className="num">{usd(rr.maquinas)}</td></tr>
                    <tr><td>Mano de obra (diseño + producción)</td><td className="num">{usd(rr.manoObra)}</td></tr>
                    <tr><td>Otros costos</td><td className="num">{usd(rr.extras)}</td></tr>
                    <tr><td>Parte de costos fijos</td><td className="num">{usd(rr.fijos)}</td></tr>
                    <tr><td><strong>Costo total</strong></td><td className="num"><strong>{usd(rr.costo)}</strong></td></tr>
                    <tr><td>Precio con margen</td><td className="num">{usd(rr.precioLista)}</td></tr>
                    {rr.descuentoCantidadPct > 0 && <tr><td>Descuento por cantidad (desde {rr.umbralCantidad})</td><td className="num">{num(rr.descuentoCantidadPct)} %</td></tr>}
                    {rr.descuento > 0 && <tr><td>Descuentos aplicados</td><td className="num">−{usd(rr.descuento)}</td></tr>}
                  </tbody>
                </table>
              </>
            )}
          </div>
        )
      })}

      <div className="tarjeta">
        <div className="fila">
          <Selector valor="" onCambio={(v) => v && agregar(v)} vacio={plantillas.length ? '+ Agregar desde plantilla…' : 'No hay plantillas aún'}
            opciones={plantillas.map((p) => ({ value: p.id, label: p.descripcion }))} />
          <div className="campo auto"><button className="sec" onClick={() => agregar()}>+ Trabajo en blanco</button></div>
        </div>
      </div>

      <div className="grid g2">
        <div className="tarjeta">
          <h2>Condiciones</h2>
          <div className="fila">
            <Campo label="Envío / delivery ($)" tipo="number" valor={c.envio} onCambio={(v) => set('envio', v)} />
            <Selector label="Método de pago" valor={c.metodoPagoIdx} onCambio={(v) => set('metodoPagoIdx', Number(v))}
              opciones={metodos.map((m, i) => ({ value: i, label: m.nombre + (m.comisionPct ? ` (+${m.comisionPct} %)` : '') }))} />
          </div>
          <TasaOperacion valor={c} fecha={c.fecha} montoUsd={r.total}
            opcional={!/efectivo\s*(?:bs|bol[ií]var(?:es)?)|pago\s*m[oó]vil/i.test(metodos[c.metodoPagoIdx]?.nombre || '')}
            onCambio={cambios => setC(actual => ({ ...actual, ...cambios }))} />
          <label style={{ display: 'flex', gap: 8, alignItems: 'center', color: 'var(--texto)' }}>
            <input type="checkbox" style={{ width: 'auto' }} checked={!!c.aplicarIva} onChange={(e) => set('aplicarIva', e.target.checked)} />
            Calcular IVA según la clasificación de cada trabajo
          </label>
          <Campo label="Notas para el cliente" tipo="textarea" valor={c.notas} onCambio={(v) => set('notas', v)} />
        </div>

        <div className="tarjeta">
          <h2>Resultado {faltantes.length > 0 && <span className="etiqueta-tipo bajo" style={{ fontSize: '.75rem', verticalAlign: 'middle' }}>costo incompleto</span>}</h2>
          {faltantes.length > 0 && <p className="pendiente" style={{ marginTop: -6 }}>La ganancia es provisional: faltan {faltantes.length} dato(s) de costo (ver arriba). No es lo mismo que costo cero.</p>}
          <table className="resumen">
            <tbody>
              <tr><td>Subtotal trabajos</td><td className="num">{usd(r.subtotal)}</td></tr>
              {r.envio > 0 && <tr><td>Envío</td><td className="num">{usd(r.envio)}</td></tr>}
              {r.comision > 0 && <tr><td>Comisión método de pago</td><td className="num">{usd(r.comision)}</td></tr>}
              {r.ivaDesglose.map(g => <tr key={g.tipo + ':' + g.tasa}><td>Base {g.tipo} {g.tasa ? `(${g.tasa} %)` : ''}</td><td className="num">{usd(g.base)} · IVA {usd(g.iva)}</td></tr>)}
              {r.ivaError && <tr><td colSpan={2} className="pendiente">{r.ivaError}</td></tr>}
              {r.iva > 0 && <tr><td>IVA total</td><td className="num">{usd(r.iva)}</td></tr>}
              <tr className="total"><td>Total</td><td className="num">{usd(r.total)}</td></tr>
              <tr><td>Total en bolívares {etiquetaTasa ? '(' + etiquetaTasa + ')' : ''}</td><td className="num">{r.totalBs != null ? bs(r.totalBs) : <span className="pendiente">falta tasa</span>}</td></tr>
            </tbody>
          </table>
          <hr style={{ border: 0, borderTop: '1px solid var(--linea)', margin: '14px 0' }} />
          <table className="resumen desglose">
            <tbody>
              <tr><td>Costo total (incluye {usd(r.fijos)} de costos fijos)</td><td className="num">{usd(r.costoTotal)}</td></tr>
              <tr><td><strong>Ganancia</strong></td><td className="num"><strong>{usd(r.ganancia)}</strong></td></tr>
              <tr><td>Margen real</td><td className="num">{pct(r.margenReal)}</td></tr>
            </tbody>
          </table>
        </div>
      </div>

      <div className="acciones">
        <button className="peligro" onClick={async () => {
          if (confirm(`¿Eliminar ${codigo(c.numero)}?`)) { await db.cotizaciones.delete(c.id); navigate('/cotizaciones') }
        }}>Eliminar cotización</button>
      </div>
    </>
  )
}
