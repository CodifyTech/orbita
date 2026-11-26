// Fala com o Metro do Expo pelo WebSocket `/message`, o mesmo que as teclas `r` e `m` do `expo start`
// usam: pede aos apps conectados para recarregar ou abrir o menu de dev. Sem dependências: o
// handshake e os quadros WebSocket (RFC 6455) são só os poucos bytes de que isto precisa.
//
// O Metro só repassa o pedido de quem conecta pelo loopback e sem um `Origin` de outro site; daqui
// não mandamos `Origin` nenhum.
import { randomBytes } from 'node:crypto'
import { request } from 'node:http'

/**
 * Um quadro de texto do cliente (mascarado, como a RFC exige do cliente).
 *
 * @param {string} texto
 * @param {Buffer} [mascara] 4 bytes
 */
export function quadroDeTexto(texto, mascara = randomBytes(4)) {
  return quadro(0x1, Buffer.from(texto, 'utf8'), mascara)
}

/** Quadro de fechamento (código 1000, normal). */
export const quadroDeFechar = (mascara = randomBytes(4)) => quadro(0x8, Buffer.from([0x03, 0xe8]), mascara)

function quadro(opcode, dados, mascara) {
  const n = dados.length
  const tamanho = n < 126 ? Buffer.from([0x80 | n]) : Buffer.from([0x80 | 126, n >> 8, n & 0xff])
  const corpo = Buffer.alloc(n)

  for (let i = 0; i < n; i++) {
    corpo[i] = dados[i] ^ mascara[i % 4]
  }

  return Buffer.concat([Buffer.from([0x80 | opcode]), tamanho, mascara, corpo])
}

/**
 * Lê o primeiro quadro de texto do servidor (sem máscara) do buffer.
 *
 * @param {Buffer} buffer
 * @returns {{ texto: string, resto: Buffer } | null} null = ainda não chegou inteiro
 */
export function lerQuadro(buffer) {
  if (buffer.length < 2) {
    return null
  }

  let n = buffer[1] & 0x7f
  let inicio = 2
  if (n === 126) {
    if (buffer.length < 4) {
      return null
    }
    n = buffer.readUInt16BE(2)
    inicio = 4
  } else if (n === 127) {
    if (buffer.length < 10) {
      return null
    }
    n = Number(buffer.readBigUInt64BE(2))
    inicio = 10
  }
  if (buffer.length < inicio + n) {
    return null
  }

  return { texto: buffer.subarray(inicio, inicio + n).toString('utf8'), resto: buffer.subarray(inicio + n) }
}

/**
 * Pede aos apps conectados ao Metro um `reload` ou o `devMenu`. Antes, pergunta ao Metro quantos
 * clientes estão ligados (`getpeers`), para dizer "nenhum app conectado" em vez de fingir que deu.
 *
 * @param {number} porta
 * @param {'reload' | 'devMenu'} metodo
 * @param {{ host?: string, timeout?: number }} [opcoes]
 * @returns {Promise<{ ok: boolean, apps: number, erro?: string }>}
 */
export function enviarAoMetro(porta, metodo, { host = '127.0.0.1', timeout = 4000 } = {}) {
  return new Promise(resolve => {
    let terminado = false
    const terminar = resultado => {
      if (!terminado) {
        terminado = true
        resolve(resultado)
      }
    }
    const pedido = request({
      host,
      port: porta,
      path: '/message',
      timeout,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Key': randomBytes(16).toString('base64'),
        'Sec-WebSocket-Version': '13',
      },
    })

    pedido.on('upgrade', (_resposta, socket) => {
      let recebido = Buffer.alloc(0)
      const fechar = resultado => {
        socket.write(quadroDeFechar())
        socket.end()
        terminar(resultado)
      }

      socket.setTimeout(timeout, () => fechar({ ok: false, apps: 0, erro: 'o Metro não respondeu' }))
      socket.on('error', erro => terminar({ ok: false, apps: 0, erro: erro.message }))
      socket.on('data', pedaco => {
        recebido = Buffer.concat([recebido, pedaco])
        const lido = lerQuadro(recebido)
        if (!lido) {
          return
        }

        const apps = contarApps(lido.texto)
        if (apps > 0) {
          socket.write(quadroDeTexto(JSON.stringify({ version: 2, method: metodo })))
        }
        fechar({ ok: apps > 0, apps })
      })
      socket.write(quadroDeTexto(JSON.stringify({ version: 2, id: 1, method: 'getpeers', target: 'server' })))
    })
    pedido.on('response', resposta => terminar({ ok: false, apps: 0, erro: `o Metro respondeu ${resposta.statusCode} em vez de abrir o WebSocket` }))
    pedido.on('timeout', () => pedido.destroy(new Error('o Metro não respondeu')))
    pedido.on('error', erro => terminar({ ok: false, apps: 0, erro: erro.message }))
    pedido.end()
  })
}

/** Resposta do `getpeers`: `{ id, result: { [clientId]: query } }` → quantos outros clientes. */
export function contarApps(texto) {
  try {
    return Object.keys(JSON.parse(texto).result ?? {}).length
  } catch {
    return 0
  }
}
