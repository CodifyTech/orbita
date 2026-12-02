import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { candidatosDe, comandosParaSugerir, separarLinha } from '../../src/completar/candidatos.mjs'
import { COMANDOS } from '../../src/comandos/index.mjs'

const sugerir = (linha, servicos = ['server', 'web', 'admin']) => {
  const { anteriores, atual } = separarLinha(linha)

  return candidatosDe({ anteriores, atual, comandos: COMANDOS, servicos: () => servicos })
}

describe('separarLinha', () => {
  it('a última palavra sem espaço depois é a que está sendo digitada', () => {
    assert.deepEqual(separarLinha('codify dev --on'), { anteriores: ['dev'], atual: '--on' })
  })

  it('com espaço no fim, a palavra atual é vazia', () => {
    assert.deepEqual(separarLinha('codify dev '), { anteriores: ['dev'], atual: '' })
    assert.deepEqual(separarLinha('codify '), { anteriores: [], atual: '' })
  })

  it('só "codify" ainda é o próprio comando sendo digitado', () => {
    assert.deepEqual(separarLinha('codify'), { anteriores: [], atual: '' })
  })
})

describe('candidatosDe', () => {
  it('depois do codify, sugere os comandos visíveis (sem os ocultos)', () => {
    const lista = sugerir('codify ')

    assert.ok(['dev', 'parar', 'doctor', 'setup', 'init', 'update', 'completion', 'help'].every(nome => lista.includes(nome)))
    assert.ok(!lista.includes('completar') && !lista.includes('banner'))
  })

  it('completa o começo de um comando', () => {
    assert.deepEqual(sugerir('codify se'), ['setup'])
    assert.deepEqual(sugerir('codify DO'), ['doctor'])
  })

  it('sugere as flags do comando, menos as que já foram usadas', () => {
    assert.deepEqual(sugerir('codify dev --o'), ['--only='])
    assert.ok(sugerir('codify dev --').includes('--no-restart'))
    assert.ok(!sugerir('codify dev --inline --').includes('--inline'))
    assert.ok(!sugerir('codify dev --only=web --').includes('--only='))
  })

  it('depois de --only= e --except= sugere os serviços da config', () => {
    assert.deepEqual(sugerir('codify dev --only='), ['--only=server', '--only=web', '--only=admin'])
    assert.deepEqual(sugerir('codify dev --except=w'), ['--except=web'])
  })

  it('numa lista com vírgula completa o último nome e não repete os que já estão', () => {
    assert.deepEqual(sugerir('codify dev --only=web,'), ['--only=web,server', '--only=web,admin'])
    assert.deepEqual(sugerir('codify dev --only=web,ad'), ['--only=web,admin'])
  })

  it('só lê os serviços quando o Tab pede (a config pode nem carregar)', () => {
    let leu = false
    const { anteriores, atual } = separarLinha('codify dev --in')
    const lista = candidatosDe({ anteriores, atual, comandos: COMANDOS, servicos: () => { leu = true; return [] } })

    assert.deepEqual(lista, ['--inline'])
    assert.equal(leu, false)
  })

  it('--only= só vale para os comandos que o declaram', () => {
    assert.deepEqual(sugerir('codify doctor --only='), [])
  })

  it('o completion sugere o que ele aceita', () => {
    assert.deepEqual(sugerir('codify completion '), ['powershell', 'zsh', 'bash', 'instalar', 'remover'])
    assert.deepEqual(sugerir('codify completion i'), ['instalar'])
    assert.deepEqual(sugerir('codify completion instalar --'), ['--shell='])
  })

  it('comando desconhecido, ou palavra solta depois de um comando sem subcomando, não sugere nada', () => {
    assert.deepEqual(sugerir('codify xyz '), [])
    assert.deepEqual(sugerir('codify dev '), [])
  })

  it('flags do próprio codify, antes do comando', () => {
    assert.deepEqual(sugerir('codify --v'), ['--version'])
  })
})

describe('comandosParaSugerir', () => {
  it('é o que o texto cinza oferece: "codify <comando>" dos comandos visíveis', () => {
    const lista = comandosParaSugerir(COMANDOS)

    assert.equal(lista[0], 'codify dev')
    assert.ok(lista.includes('codify setup'))
    assert.ok(!lista.some(item => item.includes('completar') || item.includes('banner')))
  })
})
