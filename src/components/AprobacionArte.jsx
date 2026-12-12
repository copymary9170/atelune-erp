import { useState } from 'react'
import { db } from '../db.js'
import { aprobacionActual } from '../lib/cola-produccion.js'

export default function AprobacionArte({ pedido }) {
  const [indice, setIndice] = useState(0)
  const [referencia, setReferencia] = useState('')
  const [responsable, setResponsable] = useState('')
  const [nota, setNota] = useState('')
  const [ocupado, setOcupado] = useState(false)
  const cerrado = ['entregado', 'cancelado'].includes(pedido.estado)
  async function registrar(estado) {
    if (!referencia.trim() || !responsable.trim()) return alert('Indica la referencia del arte y quién comunicó la decisión.')
    setOcupado(true)
    try {
      await db.transaction('rw', db.pedidos, async () => {
        const actual = await db.pedidos.get(pedido.id)
        if (!actual || ['entregado', 'cancelado'].includes(actual.estado)) throw new Error('El pedido ya está cerrado o no existe.')
        if (!actual.items?.[indice]) throw new Error('El trabajo ya no existe.')
        const clave = String(indice)
        const registros = actual.aprobacionesArte || {}
        const evento = { estado, referencia: referencia.trim(), responsable: responsable.trim(), nota: nota.trim(), fecha: new Date().toISOString() }
        await db.pedidos.update(actual.id, { aprobacionesArte: { ...registros, [clave]: [...(registros[clave] || []), evento] } })
      })
      setNota('')
    } catch (error) { alert(error.message) }
    finally { setOcupado(false) }
  }
  const historial = pedido.aprobacionesArte?.[String(indice)] || []
  const actual = aprobacionActual(pedido, indice)
  return <div className="tarjeta">
    <h2>Arte y conformidad del cliente</h2>
    <p className="muted">Registra la decisión comunicada por el cliente. La referencia puede ser un enlace o nombre de archivo; aquí no se carga el archivo ni se obtiene una firma digital.</p>
    <label>Trabajo <select value={indice} onChange={e => { setIndice(Number(e.target.value)); setReferencia(''); setNota('') }}>{(pedido.items || []).map((item, i) => <option key={i} value={i}>{i + 1}. {item.descripcion || 'Trabajo'}</option>)}</select></label>
    {pedido.items?.length > 0 && <>
      <p>Estado actual: <strong>{actual ? actual.estado === 'aprobado' ? 'Aprobado' : 'Pendiente de nueva aprobación' : 'Sin aprobación registrada'}</strong></p>
      <div className="fila">
        <label>Referencia o enlace del arte<input value={referencia} onChange={e => setReferencia(e.target.value)} placeholder="Ej.: diseño-v2.pdf o enlace" disabled={cerrado || ocupado} /></label>
        <label>Quién comunicó la decisión<input value={responsable} onChange={e => setResponsable(e.target.value)} placeholder="Nombre del cliente" disabled={cerrado || ocupado} /></label>
      </div>
      <label>Nota o medio de confirmación<input value={nota} onChange={e => setNota(e.target.value)} placeholder="Ej.: confirmó por WhatsApp" disabled={cerrado || ocupado} /></label>
      <div className="fila"><button type="button" disabled={cerrado || ocupado} onClick={() => registrar('aprobado')}>Registrar aprobación</button><button className="sec" type="button" disabled={cerrado || ocupado} onClick={() => registrar('revision')}>Solicitar revisión / nueva versión</button></div>
      {!!historial.length && <details><summary>Historial del arte ({historial.length})</summary><ul>{[...historial].reverse().map((e, i) => <li key={i}>{new Date(e.fecha).toLocaleString('es-VE')} · {e.estado === 'aprobado' ? 'Aprobado' : 'Revisión'} · {e.referencia} · {e.responsable}{e.nota ? ` · ${e.nota}` : ''}</li>)}</ul></details>}
    </>}
  </div>
}
