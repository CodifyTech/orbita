// `codify keystore`: cria o certificado digital (keystore) que assina o app Android. A lógica está em src/build/.
//
//   --app=<pasta>  qual app mobile (Expo ou Ionic), quando há mais de um
import { escolherApp } from '../build/index.mjs'
import { criarKeystore } from '../build/keystore.mjs'
import { montarContexto } from '../projeto/contexto.mjs'

/** @type {import('./tipos.mjs').Comando} */
export default {
  nome: 'keystore',
  opcoes: ['--app='],
  descricao: 'Cria o certificado digital (keystore) para assinar o app Android, com .gitignore e keystore.properties',
  async executar({ argumentos: { opcoes }, projeto, perguntas, saida, estilo, terminal, env }) {
    const contexto = montarContexto(projeto, { filtrar: false, perguntas, saida, estilo, terminal, env })
    const grupo = await escolherApp(contexto, { app: opcoes.app, perguntas })

    return (await criarKeystore({ pasta: grupo.cwd, perguntas, saida, estilo, env })) ? 0 : 1
  },
}
