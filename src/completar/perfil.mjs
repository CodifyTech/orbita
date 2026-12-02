// O bloco que o Órbita escreve no perfil do shell ($PROFILE, ~/.zshrc, ~/.bashrc). Funções puras:
// o bloco fica entre duas marcas, então rodar de novo troca o conteúdo em vez de duplicar, e
// `remover` apaga só o que o Órbita escreveu.

export const MARCA_DE_INICIO = '# >>> codify órbita >>>'
export const MARCA_DE_FIM = '# <<< codify órbita <<<'

const fimDeLinha = texto => (texto.includes('\r\n') ? '\r\n' : '\n')

/** Posição do bloco no texto: { de, ate } (ate inclui a marca de fim), ou null. */
function localizarBloco(texto) {
  const de = texto.indexOf(MARCA_DE_INICIO)
  const fim = de === -1 ? -1 : texto.indexOf(MARCA_DE_FIM, de)

  return fim === -1 ? null : { de, ate: fim + MARCA_DE_FIM.length }
}

export const temBloco = texto => localizarBloco(texto) !== null

/**
 * Põe o bloco no texto do perfil: troca o que já existe entre as marcas, ou acrescenta no fim
 * (separado do resto por uma linha em branco). Mantém o fim de linha do arquivo (CRLF ou LF).
 *
 * @param {string} texto conteúdo atual do perfil ('' se ele não existe)
 * @param {string[]} linhas o que vai entre as marcas
 * @returns {string}
 */
export function aplicarBloco(texto, linhas) {
  const eol = fimDeLinha(texto)
  const bloco = [MARCA_DE_INICIO, ...linhas, MARCA_DE_FIM].join(eol)
  const existente = localizarBloco(texto)

  if (existente) {
    return `${texto.slice(0, existente.de)}${bloco}${texto.slice(existente.ate)}`
  }

  const separador = texto.length === 0 ? '' : texto.endsWith(eol) ? eol : `${eol}${eol}`

  return `${texto}${separador}${bloco}${eol}`
}

/** Tira o bloco (e a linha em branco que o separava do resto). Sem bloco, devolve o texto igual. */
export function removerBloco(texto) {
  const existente = localizarBloco(texto)

  if (!existente) {
    return texto
  }

  const antes = texto.slice(0, existente.de)
  // Volta ao que havia antes: tira a linha em branco que o aplicarBloco pôs entre o perfil e o bloco.
  const semSeparador = antes.trim() === '' ? '' : antes.replace(/(\r?\n)\r?\n$/, '$1')
  const depois = texto.slice(existente.ate).replace(/^\r?\n/, '')

  return `${semSeparador}${depois}`
}
