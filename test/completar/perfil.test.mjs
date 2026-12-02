import assert from 'node:assert/strict'
import { describe, it } from 'node:test'
import { aplicarBloco, MARCA_DE_FIM, MARCA_DE_INICIO, removerBloco, temBloco } from '../../src/completar/perfil.mjs'

const LINHAS = ['. completion.ps1']

describe('aplicarBloco', () => {
  it('perfil vazio: só o bloco', () => {
    assert.equal(aplicarBloco('', LINHAS), `${MARCA_DE_INICIO}\n. completion.ps1\n${MARCA_DE_FIM}\n`)
  })

  it('acrescenta no fim, separado do que já existe, sem mexer no resto', () => {
    const novo = aplicarBloco('Set-Alias a b\n', LINHAS)

    assert.equal(novo, `Set-Alias a b\n\n${MARCA_DE_INICIO}\n. completion.ps1\n${MARCA_DE_FIM}\n`)
  })

  it('arquivo sem quebra de linha no fim também fica separado', () => {
    assert.ok(aplicarBloco('Set-Alias a b', LINHAS).startsWith('Set-Alias a b\n\n# >>>'))
  })

  it('rodar de novo troca o conteúdo do bloco em vez de duplicar', () => {
    const primeiro = aplicarBloco('antes\n', LINHAS)
    const segundo = aplicarBloco(primeiro, ['. outro.ps1'])

    assert.equal(segundo.split(MARCA_DE_INICIO).length, 2)
    assert.ok(segundo.includes('. outro.ps1') && !segundo.includes('. completion.ps1'))
    assert.equal(aplicarBloco(segundo, ['. outro.ps1']), segundo)
  })

  it('mantém o CRLF dos perfis do Windows', () => {
    const novo = aplicarBloco('a\r\nb\r\n', LINHAS)

    assert.ok(!/[^\r]\n/.test(novo), 'nenhum LF solto')
    assert.ok(novo.includes(`${MARCA_DE_INICIO}\r\n`))
  })

  it('texto depois do bloco é preservado', () => {
    const texto = `${aplicarBloco('antes\n', LINHAS)}depois\n`

    assert.ok(aplicarBloco(texto, ['. x']).endsWith(`${MARCA_DE_FIM}\ndepois\n`))
  })
})

describe('removerBloco', () => {
  it('desfaz o aplicarBloco e deixa o perfil como era', () => {
    for (const original of ['', 'Set-Alias a b\n', 'a\nb\n\nc\n']) {
      assert.equal(removerBloco(aplicarBloco(original, LINHAS)), original)
    }
  })

  it('sem bloco devolve o texto igual', () => {
    assert.equal(removerBloco('nada\n'), 'nada\n')
    assert.equal(temBloco('nada\n'), false)
    assert.equal(temBloco(aplicarBloco('', LINHAS)), true)
  })

  it('preserva o que vem depois do bloco', () => {
    assert.equal(removerBloco(`${aplicarBloco('antes\n', LINHAS)}depois\n`), 'antes\ndepois\n')
  })
})
