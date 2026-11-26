// Como rodar o binário de um pacote instalado no app (expo, cap…) com o gerenciador do projeto.

/**
 * `npx expo …`, `pnpm exec cap …`, `bunx expo …` como [comando, args].
 *
 * @param {string} gerenciador  bun | npm | pnpm | yarn
 * @param {string} binario      ex.: "expo", "cap"
 * @param {string[]} args
 * @returns {[string, string[]]}
 */
export function comandoDoBinario(gerenciador, binario, args) {
  const prefixo = { npm: ['npx', []], pnpm: ['pnpm', ['exec']], yarn: ['yarn', []], bun: ['bunx', []] }[gerenciador] ?? ['npx', []]

  return [prefixo[0], [...prefixo[1], binario, ...args]]
}
