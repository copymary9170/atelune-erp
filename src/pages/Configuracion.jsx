import { useEffect, useRef, useState } from 'react'
import { useLiveQuery } from 'dexie-react-hooks'
import PerfilesTinta from '../components/PerfilesTinta.jsx'
import Seguridad from '../components/Seguridad.jsx'
import { db, anotarAuditoria, exportarRespaldo, importarRespaldo, probarRestauracionRespaldo, agregarDatos, reglaGeneral } from '../db.js'
import { Campo, useConfig } from '../components/ui.jsx'
import { totalCostosFijos, fijosPorPedido, personas as listaPersonas, validarRegla } from '../lib/calc.js'
import { CATEGORIAS_GASTO } from '../lib/contabilidad.js'
import { nubeConfigurada, supabase, useSesion, useEstadoNube, sincronizarAhora, metaActual, exportarRespaldoCobros } from '../nube.js'
import { usd, fecha, hoy } from '../lib/format.js'
import { agregarLineasComplementarias } from '../lib/produccion.js'

export default function Configuracion() {
  const guardada = useConfig()
  const [c, setC] = useState(guardada)
  const [estado, setEstado] = useState('')
  const [estadoCobros, setEstadoCobros] = useState('')
  const archivo = useRef()
  const archivoPrueba = useRef()
  const [pruebaRespaldo, setPruebaRespaldo] = useState(null)
  const productosInv = useLiveQuery(() => db.productos.orderBy('nombre').toArray(), [], [])
  const auditoria = useLiveQuery(() => db.auditoria.orderBy('registradoEn').reverse().limit(50).toArray(), [], [])
  const archivoCarga = useRef()

  async function agregarDesdeArchivo(e) {
    const f = e.target.files[0]
    if (!f) return
    try {
      const r = await agregarDatos(JSON.parse(await f.text()))
      alert(`Listo: se agregaron ${r.productos} productos y ${r.activos} equipos.` + (r.omitidos.length ? `\nYa existían (no se tocaron): ${r.omitidos.join(', ')}` : ''))
    } catch (err) {
      alert('No se pudo agregar: ' + err.message)
    }
    e.target.value = ''
  }

  // Las personas y la regla de reparto se completan con sus valores por defecto para poder editarlas.
  useEffect(() => setC({ ...guardada, personas: listaPersonas(guardada), reparto: reglaGeneral(guardada) }), [guardada])

  const set = (k, v) => setC((x) => ({ ...x, [k]: v }))
  const setLista = (k, i, campo, v) =>
    setC((x) => ({ ...x, [k]: x[k].map((e, j) => (j === i ? { ...e, [campo]: v } : e)) }))
  const quitar = (k, i) => setC((x) => ({ ...x, [k]: x[k].filter((_, j) => j !== i) }))
  const agregar = (k, nuevo) => setC((x) => ({ ...x, [k]: [...(x[k] || []), nuevo] }))

  async function guardar() {
    if (!(Number(c.margenReventaPct ?? 40) > 0 && Number(c.margenReventaPct ?? 40) < 100)) return alert('El margen de reventa debe estar entre 0 y 100 %.')
    const errorRegla = c.reparto.destinos.every((d) => d.pct == null || d.pct === '') ? null : validarRegla(c.reparto)
    if (errorRegla) return alert('Regla de reparto: ' + errorRegla)
    if (c.personas.some((p) => !p.nombre?.trim())) return alert('Escribe el nombre de cada persona.')
    const campos = ['nombreNegocio','contacto','mermaPorDefecto','costoKwh','lema','ivaPct','vigenciaDias',
      'condiciones','personas','reparto','costosFijos','pedidosEstimadosMes','lineas','margenReventaPct','metodosPago','perfilesTinta','categoriasGasto']
    await db.transaction('rw', db.config, db.auditoria, async () => {
      const actual = await db.config.get('general')
      const cambios = Object.fromEntries(campos.filter(k => Object.hasOwn(c,k)).map(k => [k,c[k]]))
      cambios.tarifaHora = c.personas[0]?.tarifaHora ?? null
      await db.config.put({ ...actual, ...cambios })
      const sensibles = ['ivaPct','lineas','margenReventaPct','metodosPago']
      const anterior = Object.fromEntries(sensibles.map(k => [k,actual[k]]))
      const nuevo = Object.fromEntries(sensibles.map(k => [k,cambios[k]]))
      if (JSON.stringify(anterior) !== JSON.stringify(nuevo))
        await anotarAuditoria({tipo:'configuracion_comercial',referencia:'general',anterior,nuevo})
    })
    setEstado('Cambios guardados ✓')
    setTimeout(() => setEstado(''), 2500)
  }

  async function descargar() {
    const datos = await exportarRespaldo()
    const blob = new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' })
    const a = document.createElement('a')
    a.href = URL.createObjectURL(blob)
    a.download = `atelune-respaldo-${datos.fecha.slice(0, 10)}.json`
    a.click()
    URL.revokeObjectURL(a.href)
  }

  async function descargarCobros() {
    try {
      const datos = await exportarRespaldoCobros()
      if (!datos.operaciones.length) return setEstadoCobros('Este dispositivo no tiene intentos de cobro para respaldar.')
      const a = document.createElement('a')
      a.href = URL.createObjectURL(new Blob([JSON.stringify(datos, null, 2)], { type: 'application/json' }))
      a.download = `atelune-cobros-pendientes-${hoy()}.json`
      a.click()
      URL.revokeObjectURL(a.href)
      setEstadoCobros(datos.operaciones.some(o => !o.solicitudCompleta)
        ? 'Respaldo de cobros descargado. Algunas solicitudes tienen campos omitidos y requieren conciliación manual.'
        : 'Respaldo de cobros descargado.')
    } catch (error) {
      setEstadoCobros(error.message)
    }
  }

  async function restaurar(e) {
    const f = e.target.files[0]
    if (!f) return
    if (!confirm('Restaurar reemplaza TODOS los datos actuales por los del respaldo. ¿Continuar?')) return
    try {
      await importarRespaldo(JSON.parse(await f.text()))
      setEstado('Respaldo restaurado ✓')
    } catch (err) {
      alert('No se pudo restaurar: ' + err.message)
    }
    e.target.value = ''
  }

  async function probarRespaldo(e) {
    const f = e.target.files[0]
    if (!f) return
    try { setPruebaRespaldo(await probarRestauracionRespaldo(JSON.parse(await f.text()))) }
    catch (error) { setPruebaRespaldo({error:error.message}) }
    e.target.value = ''
  }

  const siguienteIdPersona = Math.max(0, ...(c.personas || []).map((p) => p.id)) + 1
  function agregarPersona() {
    const id = siguienteIdPersona
    setC((x) => ({ ...x, personas: [...x.personas, { id, nombre: '', tarifaHora: null }],
      reparto: { destinos: [...x.reparto.destinos, { tipo: 'persona', personaId: id, pct: null }] } }))
  }
  function quitarPersona(id) {
    if (c.personas.length === 1) return alert('Debe quedar al menos una persona.')
    if (!confirm('¿Quitar a esta persona? Los pedidos ya creados conservan su información.')) return
    setC((x) => ({ ...x, personas: x.personas.filter((p) => p.id !== id),
      reparto: { destinos: x.reparto.destinos.filter((d) => d.personaId !== id) } }))
  }
  const setPct = (i, v) => setC((x) => ({ ...x, reparto: { destinos: x.reparto.destinos.map((d, j) => (j === i ? { ...d, pct: v } : d)) } }))
  const sumaRegla = (c.reparto?.destinos || []).reduce((s, d) => s + (Number(d.pct) || 0), 0)

  const siguienteIdLinea = Math.max(0, ...(c.lineas || []).map((l) => l.id)) + 1

  return (
    <>
      <div className="encabezado">
        <div>
          <h1>Configuración</h1>
          <p>Estos valores alimentan el cotizador. Los campos vacíos se muestran como pendientes.</p>
        </div>
        <div className="acciones">
          {estado && <span className="etiqueta-tipo ok">{estado}</span>}
          <button onClick={guardar}>Guardar cambios</button>
        </div>
      </div>

      <div className="grid g2">
        <div className="tarjeta">
          <h2>Negocio y mano de obra</h2>
          <Campo label="Nombre del negocio" valor={c.nombreNegocio} onCambio={(v) => set('nombreNegocio', v)} />
          <Campo label="Contacto (aparece en la cotización)" valor={c.contacto} onCambio={(v) => set('contacto', v)} placeholder="WhatsApp, Instagram, correo…" />
          <Campo label="Merma por defecto (%)" tipo="number" valor={c.mermaPorDefecto} onCambio={(v) => set('mermaPorDefecto', v)}
            ayuda="Desperdicio de materiales (pruebas, errores, recortes). Se puede cambiar en cada trabajo." />
          <Campo label="Costo de la electricidad ($ por kWh)" tipo="number" valor={c.costoKwh} onCambio={(v) => set('costoKwh', v)} />
        </div>

        <div className="tarjeta">
          <h2>Cotizaciones</h2>
          <Campo label="Lema (aparece bajo el nombre en la cotización)" valor={c.lema ?? ''} onCambio={(v) => set('lema', v)}
            placeholder="Papelería creativa · Impresión · Personalización" />
          <Campo label="IVA (%)" tipo="number" valor={c.ivaPct} onCambio={(v) => set('ivaPct', v)}
            ayuda="Solo se aplica si marcas «Aplicar IVA» en la cotización. Confírmalo con tu contador." />
          <Campo label="Vigencia de la cotización (días)" tipo="number" valor={c.vigenciaDias} onCambio={(v) => set('vigenciaDias', v)} />
          <Campo label="Condiciones (aparecen al pie de la cotización)" tipo="textarea" valor={c.condiciones} onCambio={(v) => set('condiciones', v)}
            placeholder="Ej.: abono para iniciar, tiempos de entrega, cambios de diseño…" />
        </div>
      </div>

      <div className="grid g2">
        <div className="tarjeta">
          <h2>Personas y mano de obra</h2>
          <p className="muted">Quién trabaja en el negocio y cuánto vale su hora. En cada trabajo eliges la persona responsable; su mano de obra se descuenta como costo antes de calcular la utilidad.</p>
          {(c.personas || []).map((p, i) => (
            <div className="fila" key={p.id}>
              <Campo label={i === 0 ? 'Nombre' : ''} valor={p.nombre} onCambio={(v) => setLista('personas', i, 'nombre', v)} />
              <Campo className="angosto" label={i === 0 ? '$ por hora' : ''} tipo="number" valor={p.tarifaHora} onCambio={(v) => setLista('personas', i, 'tarifaHora', v)} placeholder="pendiente" />
              <div className="campo auto"><button className="peligro mini" onClick={() => quitarPersona(p.id)}>×</button></div>
            </div>
          ))}
          <button className="sec" onClick={agregarPersona}>+ Agregar persona</button>
        </div>

        <div className="tarjeta">
          <h2>Regla general de reparto</h2>
          <p className="muted">Cómo se reparte la utilidad de cada pedido (después de costos y mano de obra). Debe sumar 100 %. Cada pedido copia esta regla al crearse y se puede cambiar solo para ese pedido.</p>
          {(c.reparto?.destinos || []).map((d, i) => (
            <div className="fila" key={i}>
              <div className="campo" style={{ alignSelf: 'center' }}>{d.tipo === 'reinversion' ? 'Reinversión (queda en el negocio)' : (c.personas.find((p) => p.id === d.personaId)?.nombre || 'Persona')}</div>
              <Campo className="angosto" tipo="number" valor={d.pct} onCambio={(v) => setPct(i, v)} placeholder="%" />
            </div>
          ))}
          <p className={Math.abs(sumaRegla - 100) < 0.001 ? 'ayuda' : 'pendiente'}>
            Suma: {sumaRegla} % {(c.reparto?.destinos || []).every((d) => d.pct == null || d.pct === '') ? '— [DATO PENDIENTE]: define tu regla' : Math.abs(sumaRegla - 100) < 0.001 ? '✓' : '— debe sumar 100 %'}
          </p>
        </div>
      </div>

      <div className="tarjeta">
        <h2>Costos fijos mensuales</h2>
        <p className="muted">Se reparten entre los pedidos del mes y se suman a cada cotización.</p>
        {(c.costosFijos || []).map((f, i) => (
          <div className="fila" key={i}>
            <Campo label={i === 0 ? 'Concepto' : ''} valor={f.nombre} onCambio={(v) => setLista('costosFijos', i, 'nombre', v)} placeholder="Internet, alquiler, software…" />
            <Campo className="angosto" label={i === 0 ? 'Monto ($/mes)' : ''} tipo="number" valor={f.monto} onCambio={(v) => setLista('costosFijos', i, 'monto', v)} />
            <div className="campo auto"><button className="peligro mini" onClick={() => quitar('costosFijos', i)}>Quitar</button></div>
          </div>
        ))}
        <div className="fila">
          <div className="auto"><button className="sec" onClick={() => agregar('costosFijos', { nombre: '', monto: null })}>+ Agregar costo fijo</button></div>
        </div>
        <div className="grid g3" style={{ marginTop: 14 }}>
          <Campo label="Pedidos estimados al mes" tipo="number" valor={c.pedidosEstimadosMes} onCambio={(v) => set('pedidosEstimadosMes', v)} />
          <div className="kpi"><div className="etiqueta">Total fijos al mes</div><div className="valor">{usd(totalCostosFijos(c))}</div></div>
          <div className="kpi"><div className="etiqueta">Se suma a cada pedido</div><div className="valor">{c.pedidosEstimadosMes ? usd(fijosPorPedido(c)) : <span className="pendiente">pendiente</span>}</div></div>
        </div>
      </div>

      <div className="grid g2">
        <div className="tarjeta">
          <h2>Líneas de servicio y margen</h2>
          <p className="muted">El margen es el % del precio de venta que queda como ganancia.</p>
          <Campo label="Margen de reventa de productos (%)" tipo="number" valor={c.margenReventaPct ?? 40} onCambio={v => set('margenReventaPct', v)} ayuda="Se aplica al costo promedio de Inventario, incluido el delivery." />
          {(c.lineas || []).map((l, i) => (
            <div className="fila" key={l.id}>
              <Campo valor={l.nombre} onCambio={(v) => setLista('lineas', i, 'nombre', v)} />
              <Campo className="angosto" tipo="number" valor={l.margenPct} onCambio={(v) => setLista('lineas', i, 'margenPct', v)} placeholder="% margen" />
            </div>
          ))}
          <button className="sec" onClick={() => agregar('lineas', { id: siguienteIdLinea, nombre: '', margenPct: null })}>+ Agregar línea</button>
          <button className="sec" onClick={() => setC(x => ({...x,lineas:agregarLineasComplementarias(x.lineas)}))}>Añadir plastificado, encuadernación, anillado, escaneo y fotocopia</button>
          <p className="ayuda">Revisa los márgenes y pulsa «Guardar cambios». Las líneas existentes conservan sus nombres y precios.</p>
        </div>

        <div className="tarjeta">
          <h2>Métodos de pago</h2>
          <p className="muted">Si un método cobra comisión, se suma al precio para que recibas lo calculado.</p>
          {(c.metodosPago || []).map((m, i) => (
            <div className="fila" key={i}>
              <Campo valor={m.nombre} onCambio={(v) => setLista('metodosPago', i, 'nombre', v)} />
              <Campo className="angosto" tipo="number" valor={m.comisionPct} onCambio={(v) => setLista('metodosPago', i, 'comisionPct', v)} placeholder="% comisión" />
              <div className="campo auto"><button className="peligro mini" onClick={() => quitar('metodosPago', i)}>×</button></div>
            </div>
          ))}
          <button className="sec" onClick={() => agregar('metodosPago', { nombre: '', comisionPct: null })}>+ Agregar método</button>
        </div>
      </div>

      <PerfilesTinta perfiles={c.perfilesTinta || []} productos={productosInv} onCambio={(v) => set('perfilesTinta', v)} />

      <div className="tarjeta">
        <h2>Categorías de gasto</h2>
        <p className="muted">Cada categoría es una cuenta de gasto en la contabilidad. Si cambias un nombre, los gastos ya registrados conservan el anterior.</p>
        {(c.categoriasGasto ?? CATEGORIAS_GASTO).map((cat, i) => (
          <div className="fila" key={i}>
            <Campo valor={cat} onCambio={(v) => set('categoriasGasto', (c.categoriasGasto ?? CATEGORIAS_GASTO).map((x, j) => (j === i ? v : x)))} />
            <div className="campo auto"><button className="peligro mini" onClick={() => set('categoriasGasto', (c.categoriasGasto ?? CATEGORIAS_GASTO).filter((_, j) => j !== i))}>×</button></div>
          </div>
        ))}
        <button className="sec" onClick={() => set('categoriasGasto', [...(c.categoriasGasto ?? CATEGORIAS_GASTO), ''])}>+ Agregar categoría</button>
      </div>

      <NubeTarjeta />
      <details className="tarjeta"><summary>Historial de cambios sensibles</summary>
        <p className="ayuda">Registra los cambios nuevos de precios, tasas y pagos con la cuenta local activa. No reconstruye cambios hechos antes de activar este historial.</p>
        <div className="tabla-scroll"><table><thead><tr><th>Fecha y hora</th><th>Tipo</th><th>Referencia</th><th>Cuenta</th><th>Antes → Después</th></tr></thead><tbody>
          {auditoria.map(a => <tr key={a.id}><td>{new Date(a.registradoEn).toLocaleString('es-VE',{timeZone:'America/Caracas'})}</td><td>{a.tipo}</td><td>{a.referencia}</td><td>{a.actor}</td>
            <td>{JSON.stringify(a.anterior) || '—'} → {JSON.stringify(a.nuevo) || '—'}{a.motivo && ` · ${a.motivo}`}</td></tr>)}
          {!auditoria.length && <tr><td colSpan={5}>Aún no hay cambios registrados.</td></tr>}
        </tbody></table></div>
      </details>
      {nubeConfigurada && <Seguridad />}

      <div className="tarjeta">
        <h2>Respaldo de datos</h2>
        <p>
          {nubeConfigurada
            ? 'Además de la nube, conviene descargar un respaldo de vez en cuando (por ejemplo, cada mes) y guardarlo en Google Drive o en tu computadora.'
            : <>Tus datos se guardan en este navegador. <strong>Descarga un respaldo con frecuencia</strong> (por ejemplo, cada semana) y guárdalo en Google Drive o en tu computadora. Si borras los datos del navegador o cambias de equipo, lo recuperas con «Restaurar».</>}
        </p>
        <p className="muted">Último respaldo: {c.ultimoRespaldo ? fecha(c.ultimoRespaldo) : 'nunca'}</p>
        <p className="ayuda">«Restaurar» reemplaza todo. «Agregar productos y equipos» solo suma los que no existan, sin borrar nada.</p>
        <div className="acciones">
          <button onClick={descargar}>Descargar respaldo</button>
          <button className="sec" onClick={() => archivoPrueba.current.click()}>Comprobar archivo sin restaurar…</button>
          <input ref={archivoPrueba} type="file" accept="application/json" hidden onChange={probarRespaldo} />
          <button className="sec" onClick={() => archivo.current.click()}>Restaurar desde archivo…</button>
          <input ref={archivo} type="file" accept="application/json" hidden onChange={restaurar} />
          <button className="sec" onClick={() => archivoCarga.current.click()}>Agregar productos y equipos desde archivo…</button>
          <input ref={archivoCarga} type="file" accept="application/json" hidden onChange={agregarDesdeArchivo} />
        </div>
        {pruebaRespaldo && <div className="subtabla" role="status">{pruebaRespaldo.error ? <p className="pendiente">{pruebaRespaldo.error}</p> : <>
          <p><strong>{pruebaRespaldo.restauracionProbada ? 'Restauración de prueba completada en una base temporal' : 'Requiere revisión'}</strong> · fecha del archivo: {pruebaRespaldo.fecha || 'sin fecha'}.</p>
          <p>{Object.entries(pruebaRespaldo.cantidades).map(([t,n]) => `${t}: ${n}`).join(' · ')}</p>
          {pruebaRespaldo.avisos.map((a,i) => <p className="pendiente" key={i}>{a}</p>)}
          <p className="ayuda">La prueba creó y borró una base temporal en este navegador. No modificó tus datos actuales.</p>
        </>}</div>}
        {nubeConfigurada && <>
          <h3>Cobros pendientes y en revisión</h3>
          <p className="ayuda">Guarda este archivo por separado en un lugar seguro. Contiene información de pagos para conciliar los intentos de este dispositivo.</p>
          <button type="button" className="sec" onClick={descargarCobros}>Descargar respaldo de cobros pendientes</button>
          {estadoCobros && <p role="status">{estadoCobros}</p>}
        </>}
      </div>
    </>
  )
}

function NubeTarjeta() {
  const sesion = useSesion()
  const { fase } = useEstadoNube()
  if (!nubeConfigurada) return (
    <div className="tarjeta">
      <h2>Nube</h2>
      <p className="muted">La nube no está configurada: los datos viven solo en este navegador.</p>
    </div>
  )
  const m = metaActual()
  return (
    <div className="tarjeta">
      <h2>Nube</h2>
      <p>Sesión iniciada como <strong>{sesion?.user?.email}</strong>. Tus datos se guardan en la nube y se ven igual en todos tus dispositivos.</p>
      <p className="muted">Estado: {fase === 'ok' ? 'sincronizado' : fase.replace('_', ' ')}{m?.ultimaSync && ' · última vez ' + new Date(m.ultimaSync).toLocaleString('es-VE')}{m?.version ? ' · versión ' + m.version : ''}</p>
      <div className="acciones">
        <button className="sec" onClick={() => sincronizarAhora()}>Sincronizar ahora</button>
        <button className="peligro" onClick={async () => {
          if (!confirm('¿Cerrar sesión en este dispositivo? Los datos quedan guardados en la nube.')) return
          await supabase.auth.signOut()
        }}>Cerrar sesión</button>
      </div>
    </div>
  )
}
