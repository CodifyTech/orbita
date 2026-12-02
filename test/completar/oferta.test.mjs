import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { instalarNoShell } from '../../src/completar/instalar.mjs'
import { ofertarAutocomplete } from '../../src/completar/oferta.mjs'
import { lerSugestao } from '../../src/completar/sugestao.mjs'
import { COMANDOS } from '../../src/comandos/index.mjs'
import { criarEstilo } from '../../src/ui/estilo.mjs'
import { criarProjetoTemporario, criarSaidaFalsa } from '../_ajudantes/saida-falsa.mjs'

const semPwsh = async () => ({ ok: false, saida: '', erro: 'sem pwsh' })

function cenario({ interativo = true, respostas = [], env = {} } = {}) {
  const casa = criarProjetoTemporario()
  const saida = criarSaidaFalsa()
  const perguntadas = []
  const contexto = {
    comandos: COMANDOS,
    saida,
    estilo: criarEstilo({ usaCor: false }),
    env: { USERPROFILE: casa, HOME: casa, ...env },
    executar: semPwsh,
    perguntas: {
      interativo,
      async marcar(pergunta, opcoes) {
        perguntadas.push({ pergunta, opcoes })

        return respostas
      },
    },
  }

  return { casa, saida, perguntadas, contexto }
}

describe('ofertarAutocomplete', () => {
  it('sempre grava a sugestão do próximo comando, mesmo sem terminal interativo (e sem perguntar)', async () => {
    const { contexto, perguntadas } = cenario({ interativo: false })

    await ofertarAutocomplete(contexto, { proximo: 'dev', plataforma: 'win32' })

    assert.equal(lerSugestao({ env: contexto.env, plataforma: 'win32' }), 'codify dev')
    assert.equal(perguntadas.length, 0)
  })

  it('pergunta quais shells ligar, com o shell atual já marcado, e mostra o perfil de cada um', async () => {
    const { contexto, perguntadas } = cenario({ env: { MSYSTEM: 'MINGW64' } })

    await ofertarAutocomplete(contexto, { proximo: 'dev', plataforma: 'win32' })

    const { opcoes } = perguntadas[0]
    assert.deepEqual(opcoes.map(({ valor, marcado }) => [valor, marcado]), [['powershell', false], ['zsh', false], ['bash', true]])
    assert.ok(opcoes.every(opcao => opcao.detalhe))
  })

  it('instala nos shells marcados', async () => {
    const { casa, contexto, saida } = cenario({ respostas: ['bash'] })

    await ofertarAutocomplete(contexto, { proximo: 'dev', plataforma: 'win32' })

    assert.match(readFileSync(join(casa, '.bashrc'), 'utf8'), /codify órbita/)
    assert.ok(existsSync(join(casa, '.codify', 'completion.bash')))
    assert.match(saida.texto(), /bash: perfil atualizado/)
  })

  it('recusar fica registrado e não pergunta de novo', async () => {
    const { casa, contexto, perguntadas } = cenario({ respostas: [] })

    await ofertarAutocomplete(contexto, { proximo: 'dev', plataforma: 'win32' })
    await ofertarAutocomplete(contexto, { proximo: 'dev', plataforma: 'win32' })

    assert.equal(perguntadas.length, 1)
    assert.ok(existsSync(join(casa, '.codify', 'autocomplete-recusado')))
  })

  it('quem já ligou não é perguntado: o script só é atualizado', async () => {
    const { casa, contexto, perguntadas } = cenario()
    await instalarNoShell('zsh', { env: contexto.env, plataforma: 'win32', executar: semPwsh, sugestoes: ['codify dev'] })

    await ofertarAutocomplete(contexto, { proximo: 'dev', plataforma: 'win32' })

    assert.equal(perguntadas.length, 0)
    assert.ok(readFileSync(join(casa, '.codify', 'completion.zsh'), 'utf8').includes("'codify setup'"))
  })
})
