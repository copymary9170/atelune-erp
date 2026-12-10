// Code 39: patrones de nueve elementos (tres anchos) para etiquetas internas.
// Tabla de símbolos conforme a ZXing Code39Reader, licencia Apache-2.0.
const ALFABETO = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ-. $/+%'
const PATRONES = [0x034,0x121,0x061,0x160,0x031,0x130,0x070,0x025,0x124,0x064,
  0x109,0x049,0x148,0x019,0x118,0x058,0x00D,0x10C,0x04C,0x01C,
  0x103,0x043,0x142,0x013,0x112,0x052,0x007,0x106,0x046,0x016,
  0x181,0x0C1,0x1C0,0x091,0x190,0x0D0,0x085,0x184,0x0C4,0x0A8,
  0x0A2,0x08A,0x02A]
const INICIO_FIN = 0x094

export function codigo39(valor) {
  const texto = String(valor || '').trim().toUpperCase()
  if (!texto || [...texto].some(c => !ALFABETO.includes(c))) return null
  let x = 10
  const barras = []
  for (const patron of [INICIO_FIN, ...[...texto].map(c => PATRONES[ALFABETO.indexOf(c)]), INICIO_FIN]) {
    for (let i = 0; i < 9; i++) {
      const ancho = (patron & (1 << (8 - i))) ? 3 : 1
      if (i % 2 === 0) barras.push({ x, ancho })
      x += ancho
    }
    x += 1
  }
  return { texto, barras, ancho:x + 9 }
}
