import assert from 'node:assert/strict'
import { existsSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { executarCli } from '../../src/cli.mjs'
import { gravarSugestao, lerSugestao } from '../../src/completar/sugestao.mjs'
import { criarProjetoTemporario, criarSaidaFalsa } from '../_ajudantes/saida-falsa.mjs'

const PROJETO = {
  'orbita.config.mjs': `export default { nome: 'Teste', servicos: { server: { preset: 'vite' }, web: { preset: 'vite', cwd: 'web' }, admin: { cmd: 'x' } } }`,
  'package.json': JSON.stringify({ name: 'teste' }),
}

async function rodar(argv, { arquivos = PROJETO, env = {} } = {}) {
  const stdout = criarSaidaFalsa()
  const stderr = criarSaidaFalsa()
  const cwd = criarProjetoTemporario(arquivos)
  const codigo = await executarCli(argv, { cwd, stdout, stderr, env })

  return { codigo, saida: stdout.texto(), erro: stderr.texto(), cwd }
}

describe('codify completar', () => {
  it('escreve os candidatos, um por linha, sem banner', async () => {
    const { codigo, saida } = await rodar(['completar', '--linha=codify se'])

    assert.equal(codigo, 0)
    assert.equal(saida, 'setup\n')
  })

  it('--only= lê os serviços do orbita.config.mjs do projeto', async () => {
    const { saida } = await rodar(['completar', '--linha=codify dev --only='])

    assert.deepEqual(saida.trim().split('\n'), ['--only=server', '--only=web', '--only=admin'])
  })

  it('config quebrada: o Tab não falha nem escreve erro (só não sugere serviços)', async () => {
    const { codigo, saida, erro } = await rodar(['completar', '--linha=codify dev --only='], { arquivos: { ...PROJETO, 'orbita.config.mjs': 'export default {{' } })

    assert.equal(codigo, 0)
    assert.equal(saida, '')
    assert.equal(erro, '')
  })

  it('sem --linha, não escreve nada', async () => {
    assert.equal((await rodar(['completar'])).saida, '')
  })

  it('não aparece no help', async () => {
    const { saida } = await rodar(['help'])

    assert.ok(!saida.includes('codify completar'))
    assert.match(saida, /codify completion/)
  })
})

describe('codify completion', () => {
  it('<shell> só imprime o script (sem banner), pronto para ir num pipe', async () => {
    const { saida } = await rodar(['completion', 'zsh'])

    assert.ok(saida.startsWith('# Autocomplete do codify'))
    assert.match(saida, /_codify_comandos=\('codify dev'/)
  })

  it('sem ação ou com ação desconhecida, explica o uso', async () => {
    assert.match((await rodar(['completion'])).erro, /instalar \| remover/)
    assert.match((await rodar(['completion', 'fish'])).erro, /Não sei "fish"/)
  })

  it('instalar --shell=bash grava o script e o bloco; remover desfaz', async () => {
    const casa = criarProjetoTemporario()
    const env = { HOME: casa, USERPROFILE: casa }

    const instalado = await rodar(['completion', 'instalar', '--shell=bash'], { env })
    assert.equal(instalado.codigo, 0)
    assert.match(instalado.saida, /bash: script em/)
    assert.match(readFileSync(join(casa, '.bashrc'), 'utf8'), /codify órbita/)
    assert.ok(existsSync(join(casa, '.codify', 'completion.bash')))

    const removido = await rodar(['completion', 'remover', '--shell=bash'], { env })
    assert.match(removido.saida, /bash: removido de/)
    assert.equal(readFileSync(join(casa, '.bashrc'), 'utf8'), '')
  })

  it('--shell com valor inválido lista os válidos', async () => {
    const { erro } = await rodar(['completion', 'instalar', '--shell=fish'], { env: { HOME: '/x' } })

    assert.match(erro, /Shell desconhecido: fish/)
    assert.match(erro, /powershell, zsh, bash/)
  })
})

describe('sugestão pendente no roteador', () => {
  it('rodar o comando sugerido apaga a sugestão', async () => {
    const casa = criarProjetoTemporario()
    const env = { HOME: casa, USERPROFILE: casa }
    gravarSugestao('codify help', { env })

    await rodar(['help'], { env })

    assert.equal(lerSugestao({ env }), null)
  })

  it('o próprio `completar` não consome a sugestão (o Tab roda o tempo todo)', async () => {
    const casa = criarProjetoTemporario()
    const env = { HOME: casa, USERPROFILE: casa }
    gravarSugestao('codify completar', { env })

    await rodar(['completar', '--linha=codify '], { env })

    assert.equal(lerSugestao({ env }), 'codify completar')
  })
})
