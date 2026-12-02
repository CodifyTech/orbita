import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { apagarSugestao, consumirSugestao, gravarSugestao, interpretarSugestao, lerSugestao, pastaDeEstado, VALIDADE_DA_SUGESTAO_S } from '../../src/completar/sugestao.mjs'
import { criarProjetoTemporario } from '../_ajudantes/saida-falsa.mjs'

const novoEnv = () => ({ CODIFY_ESTADO: join(criarProjetoTemporario(), 'estado') })
const AGORA = 1_800_000_000_000

describe('pastaDeEstado', () => {
  it('CODIFY_ESTADO manda; senão, .codify na pasta do usuário (no Windows, a do perfil)', () => {
    assert.equal(pastaDeEstado({ CODIFY_ESTADO: '/x' }), '/x')
    assert.equal(pastaDeEstado({ HOME: '/home/ana', USERPROFILE: 'C:\\Users\\ana' }, 'linux'), join('/home/ana', '.codify'))
    assert.equal(pastaDeEstado({ HOME: '/c/x', USERPROFILE: 'C:\\Users\\ana' }, 'win32'), join('C:\\Users\\ana', '.codify'))
  })

  it('sem nenhuma pasta conhecida, devolve null (nada é gravado)', () => {
    assert.equal(pastaDeEstado({}), null)
    assert.equal(gravarSugestao('codify dev', { env: {} }), false)
    assert.equal(lerSugestao({ env: {} }), null)
  })
})

describe('sugestão pendente', () => {
  it('grava em duas linhas (segundos e comando) e lê de volta', () => {
    const env = novoEnv()

    assert.equal(gravarSugestao('codify dev', { env, agora: AGORA }), true)
    assert.equal(readFileSync(join(env.CODIFY_ESTADO, 'proxima'), 'utf8'), `${AGORA / 1000}\ncodify dev\n`)
    assert.equal(lerSugestao({ env, agora: AGORA + 1000 }), 'codify dev')
  })

  it('vence depois de um dia', () => {
    const env = novoEnv()
    gravarSugestao('codify dev', { env, agora: AGORA })

    assert.equal(lerSugestao({ env, agora: AGORA + (VALIDADE_DA_SUGESTAO_S - 1) * 1000 }), 'codify dev')
    assert.equal(lerSugestao({ env, agora: AGORA + (VALIDADE_DA_SUGESTAO_S + 1) * 1000 }), null)
  })

  it('interpretarSugestao recusa lixo e instante no futuro', () => {
    assert.equal(interpretarSugestao('', AGORA), null)
    assert.equal(interpretarSugestao('abc\ncodify dev', AGORA), null)
    assert.equal(interpretarSugestao(`${AGORA / 1000}\n`, AGORA), null)
    assert.equal(interpretarSugestao(`${AGORA / 1000 + 500}\ncodify dev`, AGORA), null)
    assert.equal(interpretarSugestao(`${AGORA / 1000}\r\ncodify dev\r\n`, AGORA), 'codify dev')
  })

  it('rodar o comando sugerido apaga a sugestão; outro comando não', () => {
    const env = novoEnv()
    gravarSugestao('codify dev', { env, agora: Date.now() })

    consumirSugestao('doctor', { env })
    assert.ok(existsSync(join(env.CODIFY_ESTADO, 'proxima')))

    consumirSugestao('dev', { env })
    assert.ok(!existsSync(join(env.CODIFY_ESTADO, 'proxima')))
  })

  it('apagar sem arquivo não falha', () => {
    assert.doesNotThrow(() => apagarSugestao({ env: novoEnv() }))
    assert.doesNotThrow(() => consumirSugestao('dev', { env: {} }))
  })
})
