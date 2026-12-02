import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { criarEstilo } from '../../src/ui/estilo.mjs'
import { comProgressoParalelo, ultimaLinhaDe } from '../../src/ui/progresso-paralelo.mjs'
import { semAnsi } from '../../src/ui/tabela.mjs'
import { criarSaidaFalsa } from '../_ajudantes/saida-falsa.mjs'

const estilo = criarEstilo({ usaCor: false })
const espera = ms => new Promise(resolve => setTimeout(resolve, ms))

describe('ultimaLinhaDe', () => {
  it('pega a última linha com texto, mesmo com \\r de barra de progresso e cores', () => {
    assert.equal(ultimaLinhaDe('um\ndois\n'), 'dois')
    assert.equal(ultimaLinhaDe('10%\r50%\r100%'), '100%')
    assert.equal(ultimaLinhaDe('\x1b[32mpronto\x1b[0m\n\n'), 'pronto')
    assert.equal(ultimaLinhaDe(''), '')
  })
})

describe('comProgressoParalelo', () => {
  it('sem animação: avisa o começo de todas e o fim de cada uma, devolvendo os resultados na ordem', async () => {
    const saida = criarSaidaFalsa()
    const resultados = await comProgressoParalelo(
      [
        { texto: 'lenta', executar: async () => (await espera(30), { ok: true, id: 'a' }) },
        { texto: 'rápida', executar: async () => ({ ok: false, id: 'b' }) },
      ],
      { saida, terminal: { animar: false }, estilo },
    )

    assert.deepEqual(resultados.map(({ resultado }) => resultado.id), ['a', 'b'])
    const linhas = saida.texto().trim().split('\n').map(linha => linha.trim())
    assert.deepEqual(linhas.slice(0, 2), ['lenta…', 'rápida…'])
    assert.match(linhas[2], /^✖ rápida/)
    assert.match(linhas[3], /^✔ lenta/)
  })

  it('animado: redesenha o bloco com a última linha de cada tarefa e termina com ✔/✖', async () => {
    const saida = criarSaidaFalsa()
    await comProgressoParalelo(
      [
        { texto: 'composer', executar: async aoSaida => (aoSaida('Installing laravel/framework\n'), await espera(200), { ok: true }) },
        { texto: 'bun', executar: async () => (await espera(50), { ok: false }) },
      ],
      { saida, terminal: { animar: true }, estilo },
    )

    const texto = saida.texto()
    assert.ok(texto.includes('\x1b[2A'), 'sobe as 2 linhas para redesenhar o bloco')
    assert.match(semAnsi(texto), /composer.*Installing laravel\/framework/)
    const final = semAnsi(texto.slice(texto.lastIndexOf('\x1b[2A'))).split('\n').map(linha => linha.replace(/^.*\r/, '').trim())
    assert.match(final[0], /^✔ composer/)
    assert.match(final[1], /^✖ bun/)
    assert.ok(texto.endsWith('\x1b[?25h'), 'devolve o cursor')
  })
})
