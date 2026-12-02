import assert from 'node:assert/strict'
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, it } from 'node:test'
import { instalarNoShell, perfilDoPowershell, removerDoShell, situacaoDosShells } from '../../src/completar/instalar.mjs'
import { MARCA_DE_INICIO } from '../../src/completar/perfil.mjs'
import { arquivoDoPerfil, gerarScript, shellAtual, SHELLS } from '../../src/completar/shells.mjs'
import { criarProjetoTemporario } from '../_ajudantes/saida-falsa.mjs'

const SUGESTOES = ['codify dev', 'codify parar', 'codify setup']

/** Uma "máquina" falsa: pasta de usuário temporária e um pwsh que responde onde fica o $PROFILE. */
function maquina({ pwsh = null } = {}) {
  const casa = criarProjetoTemporario()
  const env = { USERPROFILE: casa, HOME: casa }
  const executar = async () => (pwsh ? { ok: true, saida: `${pwsh}\r\n`, erro: '' } : { ok: false, saida: '', erro: 'pwsh: não encontrado' })

  return { casa, env, executar, base: { env, plataforma: 'win32', executar, sugestoes: SUGESTOES } }
}

describe('gerarScript', () => {
  it('troca os marcadores pela lista de comandos, em cada shell', () => {
    assert.ok(gerarScript(SHELLS.powershell, SUGESTOES).includes('"codify dev", "codify parar", "codify setup"'))
    assert.ok(gerarScript(SHELLS.zsh, SUGESTOES).includes("('codify dev' 'codify parar' 'codify setup')"))
    assert.ok(gerarScript(SHELLS.bash, SUGESTOES).includes('_codify()'))
  })

  it('nenhum marcador sobra e o fim de linha é LF', () => {
    for (const shell of Object.values(SHELLS)) {
      const script = gerarScript(shell, SUGESTOES)

      assert.ok(!script.includes('@COMANDOS'), shell.id)
      assert.ok(!script.includes('\r'), shell.id)
    }
  })

  it('todos chamam o codify completar com a linha até o cursor', () => {
    for (const shell of Object.values(SHELLS)) {
      assert.match(gerarScript(shell, SUGESTOES), /codify completar "--linha=/, shell.id)
    }
  })
})

describe('shellAtual', () => {
  it('Git Bash → bash; zsh → zsh; Windows sem pista → powershell; Linux sem pista → bash', () => {
    assert.equal(shellAtual({ MSYSTEM: 'MINGW64', SHELL: '/usr/bin/bash' }, 'win32'), 'bash')
    assert.equal(shellAtual({ SHELL: '/bin/zsh' }, 'darwin'), 'zsh')
    assert.equal(shellAtual({}, 'win32'), 'powershell')
    assert.equal(shellAtual({}, 'linux'), 'bash')
  })
})

describe('arquivoDoPerfil', () => {
  it('o caminho que o próprio pwsh informou vence o padrão', () => {
    assert.equal(arquivoDoPerfil('powershell', { env: { USERPROFILE: 'C:\\u' }, plataforma: 'win32', perfilDoPowershell: 'D:\\OneDrive\\p.ps1' }), 'D:\\OneDrive\\p.ps1')
    assert.equal(arquivoDoPerfil('powershell', { env: { USERPROFILE: 'C:\\u' }, plataforma: 'win32' }), join('C:\\u', 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1'))
  })

  it('zsh respeita o ZDOTDIR; bash usa ~/.bashrc', () => {
    assert.equal(arquivoDoPerfil('zsh', { env: { HOME: '/h', ZDOTDIR: '/z' }, plataforma: 'linux' }), join('/z', '.zshrc'))
    assert.equal(arquivoDoPerfil('bash', { env: { HOME: '/h' }, plataforma: 'linux' }), join('/h', '.bashrc'))
  })
})

describe('perfilDoPowershell', () => {
  it('lê a última linha da saída; sem pwsh, null', async () => {
    assert.equal(await perfilDoPowershell({ executar: async () => ({ ok: true, saida: 'aviso\r\nC:\\p.ps1\r\n', erro: '' }) }), 'C:\\p.ps1')
    assert.equal(await perfilDoPowershell({ executar: async () => ({ ok: false, saida: '', erro: 'x' }) }), null)
  })
})

describe('instalarNoShell', () => {
  it('grava o script em ~/.codify e o bloco no perfil que o pwsh informou, criando as pastas', async () => {
    const { casa, base } = maquina()
    const perfil = join(casa, 'OneDrive', 'Documents', 'PowerShell', 'p.ps1')
    const { base: comPwsh } = maquina({ pwsh: perfil })
    comPwsh.env = base.env
    comPwsh.executar = async () => ({ ok: true, saida: `${perfil}\n`, erro: '' })

    const resultado = await instalarNoShell('powershell', comPwsh)

    assert.equal(resultado.perfil, perfil)
    assert.equal(resultado.alterado, true)
    assert.equal(resultado.backup, null)
    assert.ok(existsSync(join(casa, '.codify', 'completion.ps1')))
    assert.ok(readFileSync(perfil, 'utf8').includes(MARCA_DE_INICIO))
  })

  it('perfil existente: guarda uma cópia do original e preserva o conteúdo', async () => {
    const { casa, base } = maquina()
    const perfil = join(casa, 'Documents', 'PowerShell', 'Microsoft.PowerShell_profile.ps1')
    mkdirSync(join(casa, 'Documents', 'PowerShell'), { recursive: true })
    writeFileSync(perfil, 'Set-Alias a b\n')

    const resultado = await instalarNoShell('powershell', base)

    assert.equal(resultado.backup, `${perfil}.codify.bak`)
    assert.equal(readFileSync(resultado.backup, 'utf8'), 'Set-Alias a b\n')
    assert.ok(readFileSync(perfil, 'utf8').startsWith('Set-Alias a b\n'))
  })

  it('rodar de novo não duplica o bloco, não muda o perfil e não sobrescreve o backup original', async () => {
    const { casa, base } = maquina()
    const perfil = join(casa, '.zshrc')
    writeFileSync(perfil, 'export A=1\n')

    const primeiro = await instalarNoShell('zsh', base)
    const depoisDoPrimeiro = readFileSync(perfil, 'utf8')
    const segundo = await instalarNoShell('zsh', base)

    assert.equal(primeiro.alterado, true)
    assert.equal(segundo.alterado, false)
    assert.equal(readFileSync(perfil, 'utf8'), depoisDoPrimeiro)
    assert.equal(depoisDoPrimeiro.split(MARCA_DE_INICIO).length, 2)
    assert.equal(readFileSync(`${perfil}.codify.bak`, 'utf8'), 'export A=1\n')
  })

  it('o script de shell é reescrito toda vez (a lista de comandos pode ter mudado)', async () => {
    const { casa, base } = maquina()

    await instalarNoShell('bash', base)
    await instalarNoShell('bash', { ...base, sugestoes: ['codify dev', 'codify novo'] })

    assert.ok(readFileSync(join(casa, '.codify', 'completion.bash'), 'utf8').includes('_codify'))
  })

  it('sem pasta de usuário, explica o que fazer', async () => {
    await assert.rejects(instalarNoShell('bash', { env: {}, plataforma: 'linux', sugestoes: SUGESTOES }), /pasta de usuário/)
  })
})

describe('removerDoShell', () => {
  it('tira o bloco, apaga o script e devolve o perfil como era', async () => {
    const { casa, base } = maquina()
    const perfil = join(casa, '.bashrc')
    writeFileSync(perfil, 'alias l=ls\n')
    await instalarNoShell('bash', base)

    const resultado = await removerDoShell('bash', base)

    assert.equal(resultado.removido, true)
    assert.equal(readFileSync(perfil, 'utf8'), 'alias l=ls\n')
    assert.ok(!existsSync(join(casa, '.codify', 'completion.bash')))
  })

  it('sem nada instalado, não mexe em nada', async () => {
    const { base } = maquina()

    assert.equal((await removerDoShell('zsh', base)).removido, false)
  })
})

describe('situacaoDosShells', () => {
  it('diz quais perfis já têm o bloco', async () => {
    const { base } = maquina()
    await instalarNoShell('zsh', base)

    const situacao = await situacaoDosShells(base)

    assert.deepEqual(situacao.map(({ id, instalado }) => [id, instalado]), [['powershell', false], ['zsh', true], ['bash', false]])
  })
})
