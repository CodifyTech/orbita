// `codify build`: gera o AAB de produção do app mobile (Expo ou Ionic) (prebuild --clean + bundleRelease), com ou sem
// certificado digital, mostrando cada etapa. A lógica está em src/build/.
//
//   --assinado        usa o certificado (keystore.properties); sem ele, oferece criar
//   --sem-assinatura  assina com a chave de debug (só para testar; a Play Store recusa)
//   --app=<pasta>     qual app mobile (Expo ou Ionic), quando há mais de um
import { construirAab } from '../build/index.mjs'
import { montarContexto } from '../projeto/contexto.mjs'

/** @type {import('./tipos.mjs').Comando} */
export default {
  nome: 'build',
  opcoes: ['--assinado', '--sem-assinatura', '--app='],
  descricao: 'Gera o AAB de produção do app mobile (Expo ou Ionic) (prebuild --clean + bundleRelease), com ou sem certificado digital',
  async executar({ argumentos: { opcoes }, projeto, perguntas, saida, estilo, terminal, env }) {
    const contexto = montarContexto(projeto, { filtrar: false, perguntas, saida, estilo, terminal, env })

    return construirAab(contexto, { app: opcoes.app, assinado: Boolean(opcoes.assinado), semAssinatura: Boolean(opcoes['sem-assinatura']) })
  },
}
